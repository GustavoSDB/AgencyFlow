"use server";

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { actionContext, ActionError, type AppContext } from "@/lib/auth/context";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { buildLedger } from "@/lib/finance/ledger";
import { addDays, diffDays, formatDateTimeBR } from "@/lib/dates";
import { checkBeforeSend, normalizePhone, waMeLink } from "@/lib/billing/engine";
import { validatePersonalized } from "@/lib/billing/guard";
import { buildVars, FORBIDDEN_PATTERNS, renderTemplate } from "@/lib/billing/templates";
import { isWhatsAppConfigured } from "@/lib/billing/whatsapp";
import { personalizeMessage } from "@/lib/ai/personalize";
import { dispatchBilling, planBilling } from "@/lib/jobs";
import { must, run } from "./_run";
import { zId, zReason, zText } from "@/lib/validation";
import type { BillingMessage, BillingSettings, BillingStep, Client, Settlement, Transaction } from "@/lib/types";

const SENT_STATUSES = ["sent", "delivered", "read", "manual_sent"];
const EDITABLE = ["scheduled", "awaiting_approval", "approved", "handed_off", "failed", "simulated"];

/** Leitura de títulos para a régua: usa o cliente do usuário quando ele vê o financeiro. */
function billingReader(ctx: AppContext): SupabaseClient {
  if (ctx.perms.has("finance.view") || !hasServiceRole()) return ctx.supabase as unknown as SupabaseClient;
  return createAdminClient();
}

function assertAny(ctx: AppContext, perms: Array<Parameters<AppContext["perms"]["has"]>[0]>) {
  if (!perms.some((p) => ctx.perms.has(p))) throw new ActionError("Você não tem permissão para esta operação.");
}

function assertTemplateSafe(text: string) {
  for (const re of FORBIDDEN_PATTERNS) {
    if (re.test(text)) {
      throw new ActionError(`O modelo contém uma expressão não permitida em mensagens de cobrança (“${text.match(re)?.[0]}”). Use linguagem cordial, sem ameaças, multas ou condições.`);
    }
  }
}

async function loadSettings(ctx: AppContext): Promise<BillingSettings> {
  const s = must(await ctx.supabase.from("billing_settings").select("*").eq("org_id", ctx.org.id).maybeSingle()) as BillingSettings | null;
  if (!s) throw new ActionError("Configurações da régua não encontradas.");
  return s;
}

async function loadMessage(ctx: AppContext, id: string): Promise<BillingMessage> {
  const m = must(await ctx.supabase.from("billing_messages").select("*").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()) as BillingMessage | null;
  if (!m) throw new ActionError("Mensagem não encontrada.");
  return m;
}

// ----------------------------------------------------------------------
// Configurações e régua
// ----------------------------------------------------------------------
const settingsSchema = z
  .object({
    enabled: z.boolean(),
    mode: z.enum(["simulation", "api"]),
    require_approval: z.boolean(),
    business_hours_start: z.string().regex(/^\d{2}:\d{2}$/, { error: "Horário inválido" }),
    business_hours_end: z.string().regex(/^\d{2}:\d{2}$/, { error: "Horário inválido" }),
    skip_weekends: z.boolean(),
    skip_holidays: z.boolean(),
    max_messages_per_client_week: z.number().int().min(1).max(14),
    min_hours_between_messages: z.number().int().min(1).max(336),
    tone: z.enum(["cordial", "formal", "consultivo", "humanizado", "objetivo"]),
    use_ai_personalization: z.boolean(),
    sender_name: z.string().trim().max(80).nullable(),
  })
  .refine((s) => s.business_hours_start < s.business_hours_end, { error: "O início do horário comercial deve ser anterior ao fim." });

export async function saveBillingSettings(input: z.input<typeof settingsSchema>) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    const d = settingsSchema.parse(input);
    if (d.mode === "api" && !isWhatsAppConfigured()) {
      throw new ActionError("A API oficial do WhatsApp ainda não está configurada no servidor (WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID). Mantenha o modo de simulação até concluir a configuração.");
    }
    if (d.mode === "api" && !d.require_approval) {
      const { data: steps } = await ctx.supabase.from("billing_steps").select("name, wa_template_name, handoff_to_human, active").eq("org_id", ctx.org.id);
      const missing = ((steps ?? []) as BillingStep[]).filter((s) => s.active && !s.handoff_to_human && !s.wa_template_name);
      if (missing.length) throw new ActionError(`Para envio automático pela API, informe o modelo aprovado pela Meta nas etapas: ${missing.map((s) => s.name).join(", ")}.`);
    }
    must(await ctx.supabase.from("billing_settings").update({ ...d, sender_name: d.sender_name || null }).eq("org_id", ctx.org.id));
    if (!d.enabled) {
      // controle geral desligado: nada mais é enviado; pendentes ficam retidas (não canceladas)
      return { paused: true };
    }
    return { paused: false };
  }, (r) => (r.paused ? "Automações de cobrança desativadas. Nenhuma mensagem será enviada até reativar." : "Configurações da régua salvas."));
}

const stepSchema = z.object({
  id: z.uuid().nullable(),
  name: zText("o nome da etapa", 2, 80),
  offset_days: z.number().int().min(-30).max(90),
  template: zText("a mensagem", 10, 1000),
  wa_template_name: z.string().trim().max(120).nullable(),
  wa_template_language: z.string().trim().min(2).max(10).default("pt_BR"),
  handoff_to_human: z.boolean(),
  active: z.boolean(),
});

export async function saveBillingStep(input: z.input<typeof stepSchema>) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    const { id, ...d } = stepSchema.parse(input);
    assertTemplateSafe(d.template);
    if (d.wa_template_name && !/^[a-z0-9_]+$/.test(d.wa_template_name)) {
      throw new ActionError("O nome do modelo da Meta usa apenas letras minúsculas, números e sublinhado (ex.: lembrete_vencimento).");
    }
    const row = { ...d, wa_template_name: d.wa_template_name || null, position: d.offset_days };
    if (id) must(await ctx.supabase.from("billing_steps").update(row).eq("id", id).eq("org_id", ctx.org.id));
    else must(await ctx.supabase.from("billing_steps").insert({ ...row, org_id: ctx.org.id }));
  }, "Etapa da régua salva.");
}

export async function deleteBillingStep(id: string) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    zId.parse(id);
    // mensagens pendentes desta etapa são canceladas; o histórico é preservado
    must(
      await ctx.supabase
        .from("billing_messages")
        .update({ status: "canceled", cancel_reason: "Etapa removida da régua" })
        .eq("org_id", ctx.org.id)
        .eq("step_id", id)
        .in("status", ["scheduled", "awaiting_approval", "approved"]),
    );
    must(await ctx.supabase.from("billing_steps").delete().eq("id", id).eq("org_id", ctx.org.id));
  }, "Etapa removida. Mensagens pendentes dela foram canceladas.");
}

// ----------------------------------------------------------------------
// Fila de mensagens
// ----------------------------------------------------------------------
export async function approveMessages(ids: string[]) {
  return run(async () => {
    const ctx = await actionContext("billing.approve");
    const list = z.array(zId).min(1).max(200).parse(ids);
    const rows = must(
      await ctx.supabase
        .from("billing_messages")
        .update({ status: "approved", approved_by: ctx.user.id, approved_at: new Date().toISOString() })
        .eq("org_id", ctx.org.id)
        .in("id", list)
        .eq("status", "awaiting_approval")
        .select("id"),
    ) as Array<{ id: string }>;
    return rows.length;
  }, (n) => `${n} mensagem(ns) aprovada(s). Serão processadas no próximo horário permitido, com nova verificação do pagamento antes do envio.`);
}

export async function cancelMessages(input: { ids: string[]; reason: string }) {
  return run(async () => {
    const ctx = await actionContext();
    assertAny(ctx, ["billing.manage", "billing.approve"]);
    const d = z.object({ ids: z.array(zId).min(1).max(200), reason: zReason }).parse(input);
    const rows = must(
      await ctx.supabase
        .from("billing_messages")
        .update({ status: "canceled", cancel_reason: d.reason })
        .eq("org_id", ctx.org.id)
        .in("id", d.ids)
        .in("status", ["scheduled", "awaiting_approval", "approved", "handed_off", "failed", "simulated"])
        .select("id"),
    ) as Array<{ id: string }>;
    return rows.length;
  }, (n) => `${n} mensagem(ns) cancelada(s).`);
}

export async function editMessageBody(input: { id: string; body: string }) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    const d = z.object({ id: zId, body: zText("a mensagem", 10, 1200) }).parse(input);
    const msg = await loadMessage(ctx, d.id);
    if (!EDITABLE.includes(msg.status)) throw new ActionError("Esta mensagem não pode mais ser editada.");
    const problem = validatePersonalized(msg.body, d.body);
    if (problem) throw new ActionError(`Edição não permitida: ${problem}. Valores e datas devem ser os do título original.`);
    const settings = await loadSettings(ctx);
    // edição após aprovação exige nova aprovação
    const status = msg.status === "approved" && settings.require_approval ? "awaiting_approval" : msg.status;
    must(await ctx.supabase.from("billing_messages").update({ body: d.body.trim(), status, approved_by: status === "approved" ? msg.approved_by : null }).eq("id", d.id));
  }, "Mensagem atualizada.");
}

export async function retryMessage(id: string) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    zId.parse(id);
    const msg = await loadMessage(ctx, id);
    if (msg.status !== "failed") throw new ActionError("Somente mensagens com falha podem ser reenviadas.");
    const settings = await loadSettings(ctx);
    must(
      await ctx.supabase
        .from("billing_messages")
        .update({ status: settings.require_approval ? "awaiting_approval" : "scheduled", error: null, failed_at: null, scheduled_for: new Date().toISOString() })
        .eq("id", id),
    );
  }, "Mensagem devolvida para a fila.");
}

export async function closeHandoff(input: { id: string; note: string }) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    const d = z.object({ id: zId, note: zReason }).parse(input);
    const msg = await loadMessage(ctx, d.id);
    if (msg.status !== "handed_off") throw new ActionError("Esta mensagem não está em atendimento humano.");
    must(await ctx.supabase.from("billing_messages").update({ status: "canceled", cancel_reason: `Atendimento concluído: ${d.note}` }).eq("id", d.id));
    must(
      await ctx.supabase.from("client_interactions").insert({
        org_id: ctx.org.id,
        client_id: msg.client_id,
        type: "billing",
        content: `Atendimento de cobrança (${msg.step_name ?? "régua"}): ${d.note}`,
        created_by: ctx.user.id,
      }),
    );
  }, "Atendimento registrado no histórico do cliente.");
}

/**
 * Envio MANUAL pelo WhatsApp (modo simulação ou sem API): revalida o título e as regras
 * de segurança com dados frescos e devolve o link wa.me com a mensagem preenchida.
 * O envio é feito pela própria pessoa no WhatsApp — o sistema nunca o apresenta como automático.
 */
export async function prepareManualSend(id: string) {
  return run(async () => {
    const ctx = await actionContext("billing.approve");
    zId.parse(id);
    const msg = await loadMessage(ctx, id);
    if (!EDITABLE.includes(msg.status)) throw new ActionError("Esta mensagem já foi enviada ou cancelada.");
    const settings = await loadSettings(ctx);
    const sb = billingReader(ctx);
    const now = new Date();
    const [{ data: tx }, { data: setts }, { data: client }, { data: recent }, { data: hol }] = await Promise.all([
      sb.from("transactions").select("*").eq("id", msg.transaction_id).eq("org_id", ctx.org.id).maybeSingle(),
      sb.from("settlements").select("*").eq("transaction_id", msg.transaction_id).eq("org_id", ctx.org.id),
      ctx.supabase.from("clients").select("*").eq("id", msg.client_id).maybeSingle(),
      ctx.supabase
        .from("billing_messages")
        .select("sent_at")
        .eq("org_id", ctx.org.id)
        .eq("client_id", msg.client_id)
        .in("status", SENT_STATUSES)
        .gte("sent_at", new Date(now.getTime() - 8 * 86_400_000).toISOString()),
      ctx.supabase.from("holidays").select("date").or(`org_id.is.null,org_id.eq.${ctx.org.id}`),
    ]);
    const entry = tx ? buildLedger([tx as Transaction], (setts ?? []) as Settlement[], ctx.today).get((tx as Transaction).id) : undefined;
    const decision = checkBeforeSend({
      message: { ...msg, status: "approved" },
      settings: { ...settings, enabled: true },
      entry,
      client: (client ?? undefined) as Client | undefined,
      sentToClient: (recent ?? []).map((r: { sent_at: string | null }) => r.sent_at).filter(Boolean) as string[],
      now,
      today: ctx.today,
      holidays: new Set((hol ?? []).map((h: { date: string }) => h.date)),
    });
    if (decision.action === "cancel") {
      must(await ctx.supabase.from("billing_messages").update({ status: "canceled", cancel_reason: decision.reason }).eq("id", id));
      throw new ActionError(`Envio bloqueado e mensagem cancelada: ${decision.reason}.`);
    }
    if (decision.action === "fail") throw new ActionError(decision.reason);
    if (decision.action === "defer") throw new ActionError(`${decision.reason}. Próximo horário permitido: ${formatDateTimeBR(decision.until)}.`);
    const phone = normalizePhone((client as Client).whatsapp);
    return { url: waMeLink(phone, msg.body), phone };
  });
}

export async function markManualSent(id: string) {
  return run(async () => {
    const ctx = await actionContext("billing.approve");
    zId.parse(id);
    const msg = await loadMessage(ctx, id);
    if (!EDITABLE.includes(msg.status)) throw new ActionError("Esta mensagem já foi enviada ou cancelada.");
    const now = new Date().toISOString();
    must(
      await ctx.supabase
        .from("billing_messages")
        .update({ status: "manual_sent", sent_at: now, approved_by: msg.approved_by ?? ctx.user.id, approved_at: msg.approved_at ?? now, error: null })
        .eq("id", id),
    );
    if (ctx.perms.has("billing.manage") || ctx.perms.has("clients.edit")) {
      await ctx.supabase.from("client_interactions").insert({
        org_id: ctx.org.id,
        client_id: msg.client_id,
        type: "whatsapp",
        content: `Lembrete "${msg.step_name ?? "manual"}" enviado manualmente pelo WhatsApp (${ctx.profile.full_name ?? ctx.user.email}).`,
        created_by: ctx.user.id,
      });
    }
  }, "Envio manual registrado.");
}

/** Cria um lembrete avulso para um título vencido, a partir de uma etapa da régua. */
export async function createManualMessage(input: { transaction_id: string; step_id: string }) {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    const d = z.object({ transaction_id: zId, step_id: zId }).parse(input);
    const sb = billingReader(ctx);
    const [tx, step] = await Promise.all([
      sb.from("transactions").select("*").eq("id", d.transaction_id).eq("org_id", ctx.org.id).maybeSingle().then((r) => r.data as Transaction | null),
      ctx.supabase.from("billing_steps").select("*").eq("id", d.step_id).eq("org_id", ctx.org.id).maybeSingle().then((r) => r.data as BillingStep | null),
    ]);
    if (!tx || tx.direction !== "in" || !tx.client_id) throw new ActionError("Título a receber não encontrado.");
    if (!step) throw new ActionError("Etapa não encontrada.");
    const { data: setts } = await sb.from("settlements").select("*").eq("transaction_id", tx.id).eq("org_id", ctx.org.id);
    const entry = buildLedger([tx], (setts ?? []) as Settlement[], ctx.today).get(tx.id)!;
    if (entry.open <= 0 || ["canceled", "renegotiated"].includes(tx.status)) throw new ActionError("Este título não está em aberto.");
    const client = must(await ctx.supabase.from("clients").select("*").eq("id", tx.client_id).single()) as Client;
    const body = renderTemplate(
      step.template,
      buildVars({
        contactName: client.contact_name,
        companyName: client.company_name,
        dueDate: tx.due_date,
        competenceDate: tx.competence_date,
        openCents: entry.open,
        paymentInstructions: ctx.org.payment_instructions,
        orgName: ctx.org.name,
      }),
    );
    must(
      await ctx.supabase.from("billing_messages").insert({
        org_id: ctx.org.id,
        client_id: client.id,
        transaction_id: tx.id,
        step_id: step.id,
        step_name: `${step.name} (avulsa)`,
        offset_days: diffDays(ctx.today, tx.due_date),
        scheduled_for: new Date().toISOString(),
        status: "awaiting_approval",
        phone: normalizePhone(client.whatsapp),
        body,
        idempotency_key: `manual:${tx.id}:${ctx.today}`,
      }),
    );
  }, "Lembrete criado e enviado para aprovação.");
}

/** Sugestão de texto personalizada pela IA (não salva: a pessoa revisa e decide). */
export async function suggestPersonalization(id: string) {
  return run(async () => {
    const ctx = await actionContext(["billing.manage", "ai.use"]);
    zId.parse(id);
    const msg = await loadMessage(ctx, id);
    const settings = await loadSettings(ctx);
    const sb = billingReader(ctx);
    const [{ data: client }, { data: txs }, { count }] = await Promise.all([
      ctx.supabase.from("clients").select("*").eq("id", msg.client_id).maybeSingle(),
      sb.from("transactions").select("*").eq("org_id", ctx.org.id).eq("client_id", msg.client_id).eq("direction", "in").gte("due_date", addDays(ctx.today, -365)),
      ctx.supabase.from("billing_messages").select("id", { count: "exact", head: true }).eq("transaction_id", msg.transaction_id).in("status", SENT_STATUSES),
    ]);
    const c = client as Client | null;
    if (!c) throw new ActionError("Cliente não encontrado.");
    const list = (txs ?? []) as Transaction[];
    const { data: setts } = list.length ? await sb.from("settlements").select("*").in("transaction_id", list.map((t) => t.id)) : { data: [] };
    const ledger = buildLedger(list, (setts ?? []) as Settlement[], ctx.today);
    const late = [...ledger.values()].filter((e) => e.status === "overdue" || (e.lastPaidAt && e.lastPaidAt > e.tx.due_date)).length;
    const result = await personalizeMessage({
      baseMessage: msg.body,
      clientName: c.contact_name ?? c.company_name,
      relationshipMonths: c.start_date ? Math.max(0, Math.round(diffDays(ctx.today, c.start_date) / 30)) : null,
      latePaymentsLast12m: late,
      daysOverdue: ledger.get(msg.transaction_id)?.daysOverdue ?? 0,
      communicationsSent: count ?? 0,
      tone: settings.tone,
    });
    return result;
  });
}

/** Executa agora o planejamento da régua (e, para quem pode aprovar, o processamento da fila). */
export async function runBillingNow() {
  return run(async () => {
    const ctx = await actionContext("billing.manage");
    const settings = await loadSettings(ctx);
    if (!settings.enabled) throw new ActionError("Ative o controle geral das automações para executar a régua.");
    const sb = billingReader(ctx);
    const now = new Date();
    const plan = await planBilling(sb, ctx.org, now);
    let dispatched = { processed: 0, sent: 0 };
    if (ctx.perms.has("billing.approve")) dispatched = await dispatchBilling(sb, ctx.org, now);
    return { planned: plan.planned, ...dispatched, mode: settings.mode };
  }, (r) => {
    const parts = [`${r.planned} nova(s) mensagem(ns) planejada(s)`];
    if (r.processed) parts.push(r.mode === "simulation" ? `${r.processed} processada(s) em simulação (nenhuma enviada)` : `${r.sent} enviada(s) pela API`);
    return `${parts.join("; ")}.`;
  });
}
