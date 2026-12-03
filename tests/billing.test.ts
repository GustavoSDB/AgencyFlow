import { describe, expect, it } from "vitest";
import {
  checkBeforeSend,
  isWithinSendWindow,
  nextSendSlot,
  normalizePhone,
  planMessages,
  type BillingSettingsLike,
} from "@/lib/billing/engine";
import { buildVars, renderTemplate } from "@/lib/billing/templates";
import { buildLedger } from "@/lib/finance/ledger";
import type { BillingStep } from "@/lib/types";
import { account, client, settlement, tx } from "./factories";

const settings: BillingSettingsLike = {
  enabled: true,
  require_approval: false,
  business_hours_start: "09:00",
  business_hours_end: "18:00",
  skip_weekends: true,
  skip_holidays: true,
  max_messages_per_client_week: 2,
  min_hours_between_messages: 48,
};

const step = (offset: number, over: Partial<BillingStep> = {}): BillingStep => ({
  id: `step${offset}`,
  org_id: "org-1",
  name: `Etapa ${offset}`,
  offset_days: offset,
  template: "Olá, [nome]! Vencimento em [data], referente a [mês]. Valor: [valor].",
  wa_template_name: null,
  wa_template_language: "pt_BR",
  handoff_to_human: false,
  active: true,
  position: offset,
  ...over,
});

const steps = [step(-3), step(0), step(3), step(7), step(15, { handoff_to_human: true })];
const holidays = new Set(["2026-12-25"]);

// quinta-feira, 03/12/2026, 10h em Brasília
const NOW = new Date("2026-12-03T13:00:00Z");
const TODAY = "2026-12-03";

describe("mensagens", () => {
  it("preenche o modelo com os dados originais", () => {
    const vars = buildVars({
      contactName: "Maria Souza",
      companyName: "Padaria",
      dueDate: "2026-12-10",
      competenceDate: "2026-12-01",
      openCents: 150_000,
      paymentInstructions: "PIX: 00.000.000/0001-00",
      orgName: "Agência",
    });
    const text = renderTemplate("Olá, [nome]! [data] [mês] [valor] [dados de pagamento]", vars);
    expect(text.replace(/\s/g, " ")).toBe("Olá, Maria! 10/12/2026 dezembro/2026 R$ 1.500,00 PIX: 00.000.000/0001-00");
  });

  it("normaliza telefones brasileiros", () => {
    expect(normalizePhone("(11) 99999-8888")).toBe("5511999998888");
    expect(normalizePhone("+55 11 99999-8888")).toBe("5511999998888");
    expect(normalizePhone("123")).toBeNull();
  });
});

describe("planejamento da régua", () => {
  const cli = client();
  const clients = new Map([[cli.id, cli]]);

  it("agenda apenas as etapas na janela e de forma idempotente", () => {
    const t = tx({ client_id: cli.id, due_date: "2026-12-06" }); // -3 => hoje
    const ledger = [...buildLedger([t], [], TODAY).values()];
    const existing = new Set<string>();
    const base = { orgId: "org-1", orgName: "Agência", paymentInstructions: null, now: NOW, today: TODAY, settings, steps, receivables: ledger, clients, existingKeys: existing, holidays };
    const first = planMessages(base);
    // -3 (hoje) e a etapa do vencimento (em 3 dias), pré-agendada para 9h do dia 06/12... que é domingo:
    // vai para segunda 07/12 às 9h (fim de semana pulado)
    expect(first.map((m) => m.offset_days)).toEqual([-3, 0]);
    expect(first[0].scheduled_for).toBe(NOW.toISOString());
    expect(first[1].scheduled_for).toBe("2026-12-07T12:00:00.000Z");
    expect(first[0].status).toBe("scheduled");
    expect(first[0].phone).toBe("5511999998888");
    expect(planMessages(base)).toHaveLength(0); // já existe a chave
  });

  it("não agenda para cliente pago, em negociação, suspenso ou com opt-out", () => {
    const acc = account();
    const paid = tx({ client_id: cli.id, due_date: "2026-12-03" });
    const negotiating = client({ negotiation_status: "negotiating" });
    const paused = client({ billing_paused: true });
    const optOut = client({ contact_opt_out: true });
    const others = [negotiating, paused, optOut].map((c) => tx({ client_id: c.id, due_date: "2026-12-03" }));
    const ledger = [...buildLedger([paid, ...others], [settlement(paid, acc, paid.amount_cents, "2026-12-02")], TODAY).values()];
    const drafts = planMessages({
      orgId: "org-1", orgName: "A", paymentInstructions: null, now: NOW, today: TODAY, settings, steps, receivables: ledger,
      clients: new Map([cli, negotiating, paused, optOut].map((c) => [c.id, c])), existingKeys: new Set(), holidays,
    });
    expect(drafts).toHaveLength(0);
  });

  it("exige aprovação manual quando configurado e encaminha etapa de 15 dias para atendimento humano", () => {
    const t = tx({ client_id: cli.id, due_date: "2026-11-18" }); // +15 = hoje
    const ledger = [...buildLedger([t], [], TODAY).values()];
    const drafts = planMessages({
      orgId: "org-1", orgName: "A", paymentInstructions: null, now: NOW, today: TODAY, settings: { ...settings, require_approval: true }, steps, receivables: ledger,
      clients, existingKeys: new Set(), holidays,
    });
    expect(drafts.map((d) => [d.offset_days, d.status])).toEqual([[15, "handed_off"]]);
  });

  it("controle geral desligado não agenda nada", () => {
    const t = tx({ client_id: cli.id, due_date: "2026-12-03" });
    const drafts = planMessages({
      orgId: "org-1", orgName: "A", paymentInstructions: null, now: NOW, today: TODAY, settings: { ...settings, enabled: false }, steps,
      receivables: [...buildLedger([t], [], TODAY).values()], clients, existingKeys: new Set(), holidays,
    });
    expect(drafts).toHaveLength(0);
  });
});

describe("horário comercial, fins de semana e feriados", () => {
  it("adia envio fora do horário para o próximo dia útil às 9h", () => {
    // sexta 18h30 (Brasília) -> segunda 9h
    const fridayEvening = new Date("2026-12-04T21:30:00Z");
    expect(isWithinSendWindow(fridayEvening, settings, holidays)).toBe(false);
    expect(nextSendSlot(fridayEvening, "2026-12-04", settings, holidays)).toBe("2026-12-07T12:00:00.000Z");
  });

  it("pula feriados", () => {
    const christmasEve = new Date("2026-12-24T22:00:00Z"); // 19h de 24/12
    expect(nextSendSlot(christmasEve, "2026-12-24", settings, holidays)).toBe("2026-12-28T12:00:00.000Z");
  });

  it("envia imediatamente dentro do horário", () => {
    expect(nextSendSlot(NOW, TODAY, settings, holidays)).toBe(NOW.toISOString());
  });
});

describe("verificação imediatamente antes do envio", () => {
  const cli = client();
  const acc = account();
  const message = { status: "scheduled" as const, offset_days: 3, client_id: cli.id };

  function entryFor(paidCents = 0, over = {}) {
    const t = tx({ client_id: cli.id, due_date: "2026-11-30", ...over });
    const s = paidCents ? [settlement(t, acc, paidCents, "2026-12-02")] : [];
    return buildLedger([t], s, TODAY).get(t.id)!;
  }

  it("cancela quando o pagamento foi confirmado", () => {
    const d = checkBeforeSend({ message, settings, entry: entryFor(100_000), client: cli, sentToClient: [], now: NOW, today: TODAY, holidays });
    expect(d).toEqual({ action: "cancel", reason: "Pagamento confirmado" });
  });

  it("envia quando tudo está em ordem", () => {
    const d = checkBeforeSend({ message, settings, entry: entryFor(), client: cli, sentToClient: [], now: NOW, today: TODAY, holidays });
    expect(d.action).toBe("send");
  });

  it("pagamento parcial mantém o lembrete", () => {
    const d = checkBeforeSend({ message, settings, entry: entryFor(10_000), client: cli, sentToClient: [], now: NOW, today: TODAY, holidays });
    expect(d.action).toBe("send");
  });

  it("suspende em negociação ou contestação", () => {
    const d = checkBeforeSend({ message, settings, entry: entryFor(), client: { ...cli, negotiation_status: "disputed" }, sentToClient: [], now: NOW, today: TODAY, holidays });
    expect(d.action).toBe("cancel");
  });

  it("respeita intervalo mínimo e limite semanal", () => {
    const recent = checkBeforeSend({ message, settings, entry: entryFor(), client: cli, sentToClient: ["2026-12-02T13:00:00Z"], now: NOW, today: TODAY, holidays });
    expect(recent).toMatchObject({ action: "defer", until: "2026-12-04T13:00:00.000Z" });
    const many = checkBeforeSend({
      message, settings: { ...settings, min_hours_between_messages: 1 }, entry: entryFor(), client: cli,
      sentToClient: ["2026-11-28T13:00:00Z", "2026-12-01T13:00:00Z"], now: NOW, today: TODAY, holidays,
    });
    expect(many.action).toBe("defer");
  });

  it("mantém mensagens aguardando aprovação e não envia com automação desligada", () => {
    expect(checkBeforeSend({ message: { ...message, status: "awaiting_approval" }, settings, entry: entryFor(), client: cli, sentToClient: [], now: NOW, today: TODAY, holidays }).action).toBe("hold");
    expect(checkBeforeSend({ message, settings: { ...settings, enabled: false }, entry: entryFor(), client: cli, sentToClient: [], now: NOW, today: TODAY, holidays }).action).toBe("hold");
  });

  it("falha sem WhatsApp válido e cancela etapas expiradas", () => {
    expect(checkBeforeSend({ message, settings, entry: entryFor(), client: { ...cli, whatsapp: null }, sentToClient: [], now: NOW, today: TODAY, holidays }).action).toBe("fail");
    expect(checkBeforeSend({ message: { ...message, offset_days: -3 }, settings, entry: entryFor(0, { due_date: "2026-11-20" }), client: cli, sentToClient: [], now: NOW, today: TODAY, holidays }).action).toBe("cancel");
  });
});
