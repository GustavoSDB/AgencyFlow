import { addDays, diffDays, isWeekend, zonedParts, zonedTimeToUtc, TIMEZONE } from "@/lib/dates";
import type { LedgerEntry } from "@/lib/finance/ledger";
import type { BillingMessage, BillingSettings, BillingStep, Client } from "@/lib/types";
import { buildVars, renderTemplate } from "./templates";

/**
 * Régua de cobrança — regras puras (testadas em tests/billing.test.ts).
 *
 * Planejamento: cria, de forma idempotente (chave título+etapa), as mensagens das
 * etapas cuja data-alvo (vencimento + deslocamento) está na janela de planejamento.
 *
 * Envio: imediatamente antes de cada envio, `checkBeforeSend` reavalia o título e o
 * cliente com dados frescos do banco. Pagamento confirmado, negociação, contestação,
 * suspensão ou opt-out cancelam a mensagem; horário comercial, fins de semana,
 * feriados e limite de frequência adiam o envio.
 */

export const PLAN_LOOKBACK_DAYS = 2;
export const PLAN_LOOKAHEAD_DAYS = 3;
export const STALE_AFTER_DAYS = 3;

export type BillingSettingsLike = Pick<
  BillingSettings,
  | "enabled"
  | "require_approval"
  | "business_hours_start"
  | "business_hours_end"
  | "skip_weekends"
  | "skip_holidays"
  | "max_messages_per_client_week"
  | "min_hours_between_messages"
>;

export interface MessageDraft {
  org_id: string;
  client_id: string;
  transaction_id: string;
  step_id: string;
  step_name: string;
  offset_days: number;
  scheduled_for: string;
  status: "scheduled" | "awaiting_approval" | "handed_off";
  phone: string | null;
  body: string;
  idempotency_key: string;
}

export function idempotencyKey(transactionId: string, offsetDays: number): string {
  return `${transactionId}:${offsetDays}`;
}

/** Normaliza telefone brasileiro para E.164 sem "+" (ex.: 5511999998888). */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if (digits.length >= 12 && digits.length <= 15) return digits;
  return null;
}

function hhmm(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function isBusinessDay(date: string, s: Pick<BillingSettingsLike, "skip_weekends" | "skip_holidays">, holidays: Set<string>) {
  if (s.skip_weekends && isWeekend(date)) return false;
  if (s.skip_holidays && holidays.has(date)) return false;
  return true;
}

/**
 * Próximo instante permitido para envio a partir de `now`, nunca antes de `notBeforeDate`.
 * Retorna ISO UTC.
 */
export function nextSendSlot(now: Date, notBeforeDate: string, s: BillingSettingsLike, holidays: Set<string>, timeZone = TIMEZONE): string {
  const local = zonedParts(now, timeZone);
  const start = hhmm(s.business_hours_start);
  const end = hhmm(s.business_hours_end);
  const nowMin = local.hour * 60 + local.minute;
  let date = notBeforeDate > local.date ? notBeforeDate : local.date;
  for (let i = 0; i < 60; i++) {
    if (isBusinessDay(date, s, holidays)) {
      if (date === local.date) {
        if (nowMin < start) return zonedTimeToUtc(date, s.business_hours_start, timeZone).toISOString();
        if (nowMin < end) return now.toISOString();
      } else {
        return zonedTimeToUtc(date, s.business_hours_start, timeZone).toISOString();
      }
    }
    date = addDays(date, 1);
  }
  return zonedTimeToUtc(date, s.business_hours_start, timeZone).toISOString();
}

export function isWithinSendWindow(now: Date, s: BillingSettingsLike, holidays: Set<string>, timeZone = TIMEZONE): boolean {
  const local = zonedParts(now, timeZone);
  const minutes = local.hour * 60 + local.minute;
  return (
    isBusinessDay(local.date, s, holidays) &&
    minutes >= hhmm(s.business_hours_start) &&
    minutes < hhmm(s.business_hours_end)
  );
}

/** Motivo pelo qual um cliente não deve receber lembretes automáticos (ou null). */
export function clientBlockReason(client: Client): string | null {
  if (client.billing_paused) return client.billing_pause_reason ? `Cobrança suspensa: ${client.billing_pause_reason}` : "Cobrança suspensa para este cliente";
  if (client.negotiation_status === "negotiating") return "Cliente em negociação";
  if (client.negotiation_status === "disputed") return "Cobrança contestada pelo cliente";
  if (client.contact_opt_out) return "Cliente optou por não receber mensagens (LGPD)";
  if (client.preferred_channel !== "whatsapp") return "Cliente prefere outro canal de comunicação";
  return null;
}

export interface PlanInput {
  orgId: string;
  orgName: string;
  paymentInstructions: string | null;
  now: Date;
  today: string;
  settings: BillingSettingsLike;
  steps: BillingStep[];
  receivables: LedgerEntry[];
  clients: Map<string, Client>;
  existingKeys: Set<string>;
  holidays: Set<string>;
  isPassThrough?: (entry: LedgerEntry) => boolean;
}

export function planMessages(input: PlanInput): MessageDraft[] {
  if (!input.settings.enabled) return [];
  const drafts: MessageDraft[] = [];
  const steps = input.steps.filter((s) => s.active).sort((a, b) => a.offset_days - b.offset_days);
  for (const entry of input.receivables) {
    const tx = entry.tx;
    if (tx.direction !== "in" || entry.open <= 0 || !tx.client_id) continue;
    if (tx.status === "canceled" || tx.status === "renegotiated") continue;
    if (input.isPassThrough?.(entry)) continue;
    const client = input.clients.get(tx.client_id);
    if (!client || clientBlockReason(client)) continue;
    const phone = normalizePhone(client.whatsapp);

    for (const step of steps) {
      const target = addDays(tx.due_date, step.offset_days);
      const delta = diffDays(target, input.today);
      if (delta < -PLAN_LOOKBACK_DAYS || delta > PLAN_LOOKAHEAD_DAYS) continue;
      const key = idempotencyKey(tx.id, step.offset_days);
      if (input.existingKeys.has(key)) continue;
      const vars = buildVars({
        contactName: client.contact_name,
        companyName: client.company_name,
        dueDate: tx.due_date,
        competenceDate: tx.competence_date,
        openCents: entry.open,
        paymentInstructions: input.paymentInstructions,
        orgName: input.orgName,
      });
      drafts.push({
        org_id: input.orgId,
        client_id: client.id,
        transaction_id: tx.id,
        step_id: step.id,
        step_name: step.name,
        offset_days: step.offset_days,
        scheduled_for: step.handoff_to_human
          ? input.now.toISOString()
          : nextSendSlot(input.now, target, input.settings, input.holidays),
        status: step.handoff_to_human ? "handed_off" : input.settings.require_approval ? "awaiting_approval" : "scheduled",
        phone,
        body: renderTemplate(step.template, vars),
        idempotency_key: key,
      });
      input.existingKeys.add(key);
    }
  }
  return drafts;
}

export type SendDecision =
  | { action: "send" }
  | { action: "cancel"; reason: string }
  | { action: "fail"; reason: string }
  | { action: "defer"; until: string; reason: string }
  | { action: "hold"; reason: string };

export interface SendCheckInput {
  message: Pick<BillingMessage, "status" | "offset_days" | "client_id">;
  settings: BillingSettingsLike;
  /** dados FRESCOS do título, lidos imediatamente antes do envio */
  entry: LedgerEntry | undefined;
  client: Client | undefined;
  /** instantes (ISO) de mensagens já enviadas a este cliente */
  sentToClient: string[];
  now: Date;
  today: string;
  holidays: Set<string>;
}

export function checkBeforeSend(input: SendCheckInput): SendDecision {
  const { message, settings, entry, client, now } = input;
  if (!settings.enabled) return { action: "hold", reason: "Automações desativadas no controle geral" };
  if (message.status === "awaiting_approval") return { action: "hold", reason: "Aguardando aprovação manual" };
  if (!entry) return { action: "cancel", reason: "Título não encontrado" };
  if (entry.tx.status === "canceled") return { action: "cancel", reason: "Título cancelado" };
  if (entry.tx.status === "renegotiated") return { action: "cancel", reason: "Título renegociado" };
  if (entry.open <= 0 || entry.status === "paid") return { action: "cancel", reason: "Pagamento confirmado" };
  if (!client) return { action: "cancel", reason: "Cliente não encontrado" };
  const block = clientBlockReason(client);
  if (block) return { action: "cancel", reason: block };

  const target = addDays(entry.tx.due_date, message.offset_days ?? 0);
  if (diffDays(input.today, target) > STALE_AFTER_DAYS) {
    return { action: "cancel", reason: "Etapa expirada (data-alvo passou há mais de 3 dias)" };
  }
  if (!normalizePhone(client.whatsapp)) return { action: "fail", reason: "Cliente sem número de WhatsApp válido" };

  if (!isWithinSendWindow(now, settings, input.holidays)) {
    return { action: "defer", until: nextSendSlot(now, input.today, settings, input.holidays), reason: "Fora do horário comercial, fim de semana ou feriado" };
  }

  const sent = input.sentToClient.map((s) => new Date(s).getTime()).sort((a, b) => b - a);
  const minGap = settings.min_hours_between_messages * 3_600_000;
  if (sent.length && now.getTime() - sent[0] < minGap) {
    return { action: "defer", until: new Date(sent[0] + minGap).toISOString(), reason: "Intervalo mínimo entre mensagens ao mesmo cliente" };
  }
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const lastWeek = sent.filter((t) => t > weekAgo);
  if (lastWeek.length >= settings.max_messages_per_client_week) {
    const oldest = lastWeek[lastWeek.length - 1];
    return { action: "defer", until: new Date(oldest + 7 * 86_400_000).toISOString(), reason: "Limite semanal de mensagens ao cliente" };
  }
  return { action: "send" };
}

/** Link wa.me com a mensagem preenchida (modo simulação / envio manual). */
export function waMeLink(phone: string | null, body: string): string {
  const p = normalizePhone(phone) ?? "";
  return `https://wa.me/${p}?text=${encodeURIComponent(body)}`;
}
