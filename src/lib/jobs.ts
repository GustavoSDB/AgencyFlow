import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, addMonths, diffDays, todayISO } from "@/lib/dates";
import { buildSchedule } from "@/lib/finance/schedule";
import { createContext } from "@/lib/finance/dataset";
import { buildLedger, isPassThrough } from "@/lib/finance/ledger";
import { loadDataset } from "@/lib/data/dataset";
import { buildNotifications } from "@/lib/notifications/build";
import { checkBeforeSend, planMessages } from "@/lib/billing/engine";
import { buildVars, templateParameters } from "@/lib/billing/templates";
import { isWhatsAppConfigured, sendTemplateMessage } from "@/lib/billing/whatsapp";
import { personalizeMessage } from "@/lib/ai/personalize";
import type {
  BillingMessage,
  BillingSettings,
  BillingStep,
  Category,
  Client,
  Compensation,
  Contract,
  EquipmentLoan,
  NotificationSetting,
  Organization,
  Person,
  RecurringRule,
  Settlement,
  Subscription,
  Transaction,
} from "@/lib/types";

/**
 * Rotinas automáticas. Funcionam com o cliente do usuário (RLS aplicado) ou com o
 * cliente administrativo nas rotinas agendadas (/api/cron/daily). Todas são
 * idempotentes: podem rodar várias vezes sem duplicar lançamentos, alertas ou mensagens.
 */

type Sb = SupabaseClient;

async function all<T>(sb: Sb, table: string, orgId: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select("*").eq("org_id", orgId).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// ----------------------------------------------------------------------
// Lançamentos automáticos (contratos, recorrências, assinaturas, folha)
// ----------------------------------------------------------------------
export async function runSchedule(sb: Sb, orgId: string, today: string, horizonMonths = 3) {
  const [contracts, recurringRules, subscriptions, people, compensation, categories] = await Promise.all([
    all<Contract>(sb, "contracts", orgId),
    all<RecurringRule>(sb, "recurring_rules", orgId),
    all<Subscription>(sb, "subscriptions", orgId),
    all<Person>(sb, "people", orgId),
    all<Compensation>(sb, "people_compensation", orgId),
    all<Category>(sb, "categories", orgId),
  ]);
  const drafts = buildSchedule({ orgId, today, horizonMonths, contracts, recurringRules, subscriptions, people, compensation, categories });
  let created = 0;
  for (const chunk of chunks(drafts, 500)) {
    const { data, error } = await sb
      .from("transactions")
      .upsert(chunk, { onConflict: "org_id,recurrence_key", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`Geração de lançamentos: ${error.message}`);
    created += data?.length ?? 0;
  }
  return { evaluated: drafts.length, created };
}

/** Renova automaticamente contratos com renovação automática cujo término chegou. */
export async function autoRenewContracts(sb: Sb, orgId: string, today: string) {
  const { data } = await sb
    .from("contracts")
    .select("*")
    .eq("org_id", orgId)
    .eq("status", "active")
    .eq("auto_renew", true)
    .lte("end_date", today);
  let renewed = 0;
  for (const c of (data ?? []) as Contract[]) {
    if (!c.end_date) continue;
    let newEnd = c.end_date;
    while (newEnd <= today) newEnd = addMonths(newEnd, 12);
    const { error } = await sb.from("contracts").update({ end_date: newEnd }).eq("id", c.id).eq("end_date", c.end_date);
    if (error) continue;
    await sb.from("contract_events").insert({
      org_id: orgId,
      contract_id: c.id,
      type: "renewal",
      description: "Renovação automática por 12 meses",
      old_end_date: c.end_date,
      new_end_date: newEnd,
      effective_date: addDays(c.end_date, 1),
    });
    renewed++;
  }
  return { renewed };
}

// ----------------------------------------------------------------------
// Régua de cobrança
// ----------------------------------------------------------------------
const SENT_STATUSES = ["sent", "delivered", "read", "manual_sent"];

export async function planBilling(sb: Sb, org: Organization, now: Date) {
  const { data: settingsRow } = await sb.from("billing_settings").select("*").eq("org_id", org.id).maybeSingle();
  const settings = settingsRow as BillingSettings | null;
  if (!settings?.enabled) return { planned: 0, reason: "Automações desativadas" };
  const today = todayISO(now, org.timezone);
  const [steps, clients, transactions, settlements, categories, existing, holidaysRes] = await Promise.all([
    all<BillingStep>(sb, "billing_steps", org.id),
    all<Client>(sb, "clients", org.id),
    all<Transaction>(sb, "transactions", org.id),
    all<Settlement>(sb, "settlements", org.id),
    all<Category>(sb, "categories", org.id),
    all<Pick<BillingMessage, "idempotency_key">>(sb, "billing_messages", org.id),
    sb.from("holidays").select("date").or(`org_id.is.null,org_id.eq.${org.id}`),
  ]);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const ledger = buildLedger(transactions.filter((t) => t.direction === "in"), settlements, today);
  const drafts = planMessages({
    orgId: org.id,
    orgName: org.name,
    paymentInstructions: org.payment_instructions,
    now,
    today,
    settings,
    steps,
    receivables: [...ledger.values()],
    clients: new Map(clients.map((c) => [c.id, c])),
    existingKeys: new Set(existing.map((e) => e.idempotency_key)),
    holidays: new Set((holidaysRes.data ?? []).map((h: { date: string }) => h.date)),
    isPassThrough: (e) => isPassThrough(e.tx, catMap),
  });

  if (settings.use_ai_personalization) {
    for (const d of drafts) {
      if (d.status === "handed_off") continue;
      const entry = ledger.get(d.transaction_id);
      const client = clients.find((c) => c.id === d.client_id);
      if (!entry || !client) continue;
      const late = transactions.filter(
        (t) => t.client_id === client.id && t.direction === "in" && t.due_date >= addDays(today, -365) && (ledger.get(t.id)?.status === "overdue" || ledger.get(t.id)?.lastPaidAt && ledger.get(t.id)!.lastPaidAt! > t.due_date),
      ).length;
      const result = await personalizeMessage({
        baseMessage: d.body,
        clientName: client.contact_name ?? client.company_name,
        relationshipMonths: client.start_date ? Math.max(0, Math.round(diffDays(today, client.start_date) / 30)) : null,
        latePaymentsLast12m: late,
        daysOverdue: entry.daysOverdue,
        communicationsSent: existing.filter((e) => e.idempotency_key.startsWith(`${d.transaction_id}:`)).length,
        tone: settings.tone,
      });
      d.body = result.body;
    }
  }

  let planned = 0;
  for (const chunk of chunks(drafts, 200)) {
    const { data, error } = await sb
      .from("billing_messages")
      .upsert(chunk, { onConflict: "org_id,idempotency_key", ignoreDuplicates: true })
      .select("id, client_id, status, step_name");
    if (error) throw new Error(`Régua de cobrança: ${error.message}`);
    planned += data?.length ?? 0;
    const handoffs = (data ?? []).filter((m) => m.status === "handed_off");
    if (handoffs.length) {
      await sb.from("client_interactions").insert(
        handoffs.map((m) => ({
          org_id: org.id,
          client_id: m.client_id,
          type: "billing",
          content: `Régua de cobrança: ${m.step_name}. Situação encaminhada para atendimento humano.`,
        })),
      );
    }
  }
  return { planned };
}

/** Processa as mensagens programadas/aprovadas cujo horário chegou. */
export async function dispatchBilling(sb: Sb, org: Organization, now: Date) {
  const { data: settingsRow } = await sb.from("billing_settings").select("*").eq("org_id", org.id).maybeSingle();
  const settings = settingsRow as BillingSettings | null;
  if (!settings?.enabled) return { processed: 0, sent: 0, reason: "Automações desativadas" };
  const today = todayISO(now, org.timezone);
  const { data: due } = await sb
    .from("billing_messages")
    .select("*")
    .eq("org_id", org.id)
    .in("status", ["scheduled", "approved"])
    .lte("scheduled_for", now.toISOString())
    .order("scheduled_for")
    .limit(100);
  const messages = (due ?? []) as BillingMessage[];
  if (!messages.length) return { processed: 0, sent: 0 };

  const { data: hol } = await sb.from("holidays").select("date").or(`org_id.is.null,org_id.eq.${org.id}`);
  const holidays = new Set((hol ?? []).map((h: { date: string }) => h.date));
  const stepIds = [...new Set(messages.map((m) => m.step_id).filter(Boolean))] as string[];
  const { data: stepRows } = stepIds.length ? await sb.from("billing_steps").select("*").in("id", stepIds) : { data: [] };
  const steps = new Map(((stepRows ?? []) as BillingStep[]).map((s) => [s.id, s]));
  let sent = 0;

  for (const msg of messages) {
    // dados FRESCOS imediatamente antes do envio
    const [{ data: tx }, { data: setts }, { data: client }, { data: recent }] = await Promise.all([
      sb.from("transactions").select("*").eq("id", msg.transaction_id).maybeSingle(),
      sb.from("settlements").select("*").eq("transaction_id", msg.transaction_id),
      sb.from("clients").select("*").eq("id", msg.client_id).maybeSingle(),
      sb
        .from("billing_messages")
        .select("sent_at")
        .eq("client_id", msg.client_id)
        .in("status", SENT_STATUSES)
        .gte("sent_at", new Date(now.getTime() - 8 * 86_400_000).toISOString()),
    ]);
    const entry = tx ? buildLedger([tx as Transaction], (setts ?? []) as Settlement[], today).get(tx.id) : undefined;
    const decision = checkBeforeSend({
      message: msg,
      settings,
      entry,
      client: (client ?? undefined) as Client | undefined,
      sentToClient: (recent ?? []).map((r: { sent_at: string }) => r.sent_at).filter(Boolean),
      now,
      today,
      holidays,
    });

    if (decision.action === "hold") continue;
    if (decision.action === "cancel") {
      await sb.from("billing_messages").update({ status: "canceled", cancel_reason: decision.reason }).eq("id", msg.id);
      continue;
    }
    if (decision.action === "fail") {
      await sb.from("billing_messages").update({ status: "failed", error: decision.reason, failed_at: now.toISOString() }).eq("id", msg.id);
      continue;
    }
    if (decision.action === "defer") {
      await sb.from("billing_messages").update({ scheduled_for: decision.until }).eq("id", msg.id);
      continue;
    }

    // trava otimista: só um processo envia a mesma mensagem
    const { data: claimed } = await sb
      .from("billing_messages")
      .update({ status: "sending", attempts: msg.attempts + 1 })
      .eq("id", msg.id)
      .in("status", ["scheduled", "approved"])
      .select("id");
    if (!claimed?.length) continue;

    if (settings.mode === "simulation") {
      await sb
        .from("billing_messages")
        .update({ status: "simulated", sent_at: null, error: null })
        .eq("id", msg.id);
      continue;
    }

    const step = msg.step_id ? steps.get(msg.step_id) : undefined;
    let result: { ok: boolean; providerMessageId?: string; error?: string };
    if (!isWhatsAppConfigured()) {
      result = { ok: false, error: "WhatsApp Business não configurado (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID)" };
    } else if (!step?.wa_template_name) {
      result = { ok: false, error: "Etapa sem modelo aprovado pela Meta (nome do modelo não informado)" };
    } else {
      const t = tx as Transaction;
      const c = client as Client;
      const vars = buildVars({
        contactName: c.contact_name,
        companyName: c.company_name,
        dueDate: t.due_date,
        competenceDate: t.competence_date,
        openCents: entry!.open,
        paymentInstructions: org.payment_instructions,
        orgName: org.name,
      });
      result = await sendTemplateMessage({
        to: msg.phone ?? "",
        templateName: step.wa_template_name,
        language: step.wa_template_language,
        bodyParameters: templateParameters(vars),
      });
    }
    if (result.ok) {
      sent++;
      await sb
        .from("billing_messages")
        .update({ status: "sent", sent_at: now.toISOString(), provider_message_id: result.providerMessageId ?? null, error: null })
        .eq("id", msg.id);
      await sb.from("client_interactions").insert({
        org_id: org.id,
        client_id: msg.client_id,
        type: "whatsapp",
        content: `Lembrete "${msg.step_name}" enviado via WhatsApp.`,
      });
    } else {
      await sb
        .from("billing_messages")
        .update({ status: "failed", error: result.error, failed_at: now.toISOString() })
        .eq("id", msg.id);
    }
  }
  return { processed: messages.length, sent };
}

// ----------------------------------------------------------------------
// Notificações
// ----------------------------------------------------------------------
export async function runNotifications(sb: Sb, orgId: string, today: string) {
  const [dataset, settings, loans, messages] = await Promise.all([
    loadDataset(sb, orgId, today),
    all<NotificationSetting>(sb, "notification_settings", orgId),
    all<EquipmentLoan>(sb, "equipment_loans", orgId),
    sb
      .from("billing_messages")
      .select("id, status, client_id, step_name, error, updated_at, created_at")
      .eq("org_id", orgId)
      .in("status", ["failed", "handed_off"])
      .gte("updated_at", new Date(Date.now() - 3 * 86_400_000).toISOString()),
  ]);
  const drafts = buildNotifications({
    orgId,
    ctx: createContext(dataset),
    settings,
    loans,
    messages: (messages.data ?? []) as NotificationInputMessage[],
  });
  let created = 0;
  for (const chunk of chunks(drafts, 300)) {
    const { data, error } = await sb
      .from("notifications")
      .upsert(chunk, { onConflict: "org_id,dedupe_key", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`Notificações: ${error.message}`);
    created += data?.length ?? 0;
  }
  return { evaluated: drafts.length, created };
}

type NotificationInputMessage = Parameters<typeof buildNotifications>[0]["messages"][number];

/** Rotina diária completa de uma organização. */
export async function runDaily(sb: Sb, org: Organization, now = new Date()) {
  const today = todayISO(now, org.timezone);
  const renew = await autoRenewContracts(sb, org.id, today);
  const schedule = await runSchedule(sb, org.id, today);
  const billingPlan = await planBilling(sb, org, now);
  const billingSend = await dispatchBilling(sb, org, now);
  const notifications = await runNotifications(sb, org.id, today);
  return { renew, schedule, billingPlan, billingSend, notifications };
}
