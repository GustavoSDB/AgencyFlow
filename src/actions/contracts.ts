"use server";

import { z } from "zod";
import { actionContext, ActionError, type AppContext } from "@/lib/auth/context";
import { addDays, monthStart } from "@/lib/dates";
import { must, run } from "./_run";
import { cancelOpenGenerated, financeWriter, scheduleNow, updateOpenAmounts } from "./_finance-sync";
import { zCents, zDate, zId, zOptDate, zOptId, zOptText, zReason, zText } from "@/lib/validation";
import type { Contract } from "@/lib/types";

const contractSchema = z.object({
  id: zOptId,
  client_id: zId,
  title: zText("o título", 2, 160),
  type: z.enum(["recurring", "one_time"]),
  services: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  category_id: zOptId,
  amount_cents: zCents,
  installments: z.number().int().min(1).max(60).default(1),
  start_date: zDate,
  end_date: zOptDate,
  billing_start_date: zOptDate,
  due_day: z.number().int().min(1).max(31),
  payment_method: zOptText(40),
  account_id: zOptId,
  adjustment_index: zOptText(40),
  next_adjustment_date: zOptDate,
  auto_renew: z.boolean().default(false),
  renewal_notice_days: z.number().int().min(0).max(365).default(30),
  status: z.enum(["draft", "active"]).default("active"),
  notes: zOptText(4000),
});
export type ContractInput = z.input<typeof contractSchema>;

async function loadContract(ctx: AppContext, id: string) {
  return must(await ctx.supabase.from("contracts").select("*").eq("id", id).eq("org_id", ctx.org.id).single()) as Contract;
}

async function event(ctx: AppContext, contractId: string, e: Record<string, unknown>) {
  must(await ctx.supabase.from("contract_events").insert({ org_id: ctx.org.id, contract_id: contractId, ...e }));
}

function scheduleMessage(r: { created: number; deferred: boolean }) {
  if (r.deferred) return " As mensalidades serão geradas pela rotina diária.";
  return r.created ? ` ${r.created} lançamento(s) a receber gerado(s).` : "";
}

/** Cria ou atualiza dados cadastrais do contrato. Valores/vigência mudam pelas ações específicas (com histórico). */
export async function saveContract(input: ContractInput) {
  return run(async () => {
    const ctx = await actionContext("contracts.edit");
    const d = contractSchema.parse(input);
    if (d.end_date && d.end_date < d.start_date) throw new ActionError("O término deve ser posterior ao início.");
    const { id, ...row } = d;
    if (id) {
      const current = await loadContract(ctx, id);
      if (["canceled", "ended"].includes(current.status)) throw new ActionError("Contratos cancelados ou encerrados não podem ser editados.");
      // valor, tipo, parcelas e vigência têm fluxo próprio (aditivo, reajuste, renovação)
      const { amount_cents: _a, type: _t, installments: _i, end_date: _e, start_date: _s, status, ...editable } = row;
      void _a, void _t, void _i, void _e, void _s;
      must(
        await ctx.supabase
          .from("contracts")
          .update({ ...editable, status: current.status === "draft" ? status : current.status })
          .eq("id", id),
      );
      if (current.status === "draft" && status === "active") {
        await event(ctx, id, { type: "status_change", description: "Contrato ativado", effective_date: ctx.today });
      }
      const r = await scheduleNow(ctx);
      return { id, msg: `Contrato atualizado.${scheduleMessage(r)}` };
    }
    const created = must(await ctx.supabase.from("contracts").insert({ ...row, org_id: ctx.org.id }).select("id").single()) as { id: string };
    await event(ctx, created.id, { type: "created", description: "Contrato cadastrado", new_amount_cents: row.amount_cents, new_end_date: row.end_date, effective_date: row.start_date });
    const r = row.status === "active" ? await scheduleNow(ctx) : { created: 0, deferred: false };
    return { id: created.id, msg: `Contrato criado.${scheduleMessage(r)}` };
  }, (r) => r.msg);
}

const valueSchema = z.object({
  id: zId,
  kind: z.enum(["adjustment", "value_change", "amendment"]),
  new_amount_cents: zCents,
  effective_date: zDate,
  description: zText("a descrição", 3, 2000),
  next_adjustment_date: zOptDate,
});

/**
 * Reajuste, alteração de valor ou aditivo com novo valor.
 * As mensalidades futuras ainda sem baixa passam a usar o novo valor; as pagas permanecem.
 */
export async function changeContractValue(input: z.input<typeof valueSchema>) {
  return run(async () => {
    const ctx = await actionContext("contracts.edit");
    const d = valueSchema.parse(input);
    const c = await loadContract(ctx, d.id);
    if (c.status !== "active" && c.status !== "suspended") throw new ActionError("Somente contratos vigentes ou suspensos podem ser alterados.");
    must(
      await ctx.supabase
        .from("contracts")
        .update({ amount_cents: d.new_amount_cents, ...(d.next_adjustment_date !== null ? { next_adjustment_date: d.next_adjustment_date } : {}) })
        .eq("id", c.id),
    );
    await event(ctx, c.id, {
      type: d.kind,
      description: d.description,
      old_amount_cents: c.amount_cents,
      new_amount_cents: d.new_amount_cents,
      effective_date: d.effective_date,
    });
    let updated = 0;
    if (c.type === "recurring") {
      const sb = financeWriter(ctx);
      // mensalidades com competência a partir do mês de vigência do novo valor
      if (sb) updated = await updateOpenAmounts(sb, ctx.org.id, { column: "contract_id", value: c.id, fromDue: d.effective_date, source: "contract" }, d.new_amount_cents);
    }
    return { updated };
  }, (r) => `Valor atualizado. ${r.updated} mensalidade(s) futura(s) ajustada(s); valores já pagos foram preservados.`);
}

/** Aditivo sem mudança de valor (escopo, serviços, condições). */
export async function addAmendment(input: { id: string; description: string; effective_date: string; services?: string[] }) {
  return run(async () => {
    const ctx = await actionContext("contracts.edit");
    const d = z.object({ id: zId, description: zText("a descrição", 3, 2000), effective_date: zDate, services: z.array(z.string().trim().min(1)).optional() }).parse(input);
    const c = await loadContract(ctx, d.id);
    if (d.services) must(await ctx.supabase.from("contracts").update({ services: d.services }).eq("id", c.id));
    await event(ctx, c.id, { type: "amendment", description: d.description, effective_date: d.effective_date });
  }, "Aditivo registrado.");
}

export async function renewContract(input: { id: string; new_end_date: string; description?: string }) {
  return run(async () => {
    const ctx = await actionContext("contracts.edit");
    const d = z.object({ id: zId, new_end_date: zDate, description: zOptText(1000) }).parse(input);
    const c = await loadContract(ctx, d.id);
    if (!["active", "ended"].includes(c.status)) throw new ActionError("Somente contratos vigentes ou encerrados podem ser renovados.");
    if (c.end_date && d.new_end_date <= c.end_date) throw new ActionError("A nova data de término deve ser posterior à atual.");
    must(await ctx.supabase.from("contracts").update({ end_date: d.new_end_date, status: "active" }).eq("id", c.id));
    await event(ctx, c.id, {
      type: "renewal",
      description: d.description ?? "Renovação do contrato",
      old_end_date: c.end_date,
      new_end_date: d.new_end_date,
      effective_date: c.end_date ? addDays(c.end_date, 1) : ctx.today,
    });
    const r = await scheduleNow(ctx);
    return r;
  }, (r) => `Contrato renovado.${scheduleMessage(r)}`);
}

const statusSchema = z.object({
  id: zId,
  action: z.enum(["suspend", "reactivate", "cancel", "end"]),
  date: zDate,
  reason: zReason,
  /** cancelamento: também cancelar a mensalidade do mês da data informada */
  include_current_month: z.boolean().default(false),
});

/**
 * Suspensão, reativação, cancelamento e encerramento.
 * Mensalidades futuras sem baixa são canceladas (histórico preservado); valores em aberto vencidos continuam cobráveis.
 */
export async function changeContractStatus(input: z.input<typeof statusSchema>) {
  return run(async () => {
    const ctx = await actionContext("contracts.edit");
    const d = statusSchema.parse(input);
    const c = await loadContract(ctx, d.id);
    const sb = financeWriter(ctx);
    let canceled = 0;
    const cutoff = d.include_current_month ? addDays(monthStart(d.date), -1) : d.date;

    switch (d.action) {
      case "suspend":
        if (c.status !== "active") throw new ActionError("Somente contratos vigentes podem ser suspensos.");
        must(await ctx.supabase.from("contracts").update({ status: "suspended" }).eq("id", c.id));
        if (sb) canceled = await cancelOpenGenerated(sb, ctx.org.id, { column: "contract_id", value: c.id, fromCompetence: cutoff, source: "contract" }, `Contrato suspenso: ${d.reason}`);
        await event(ctx, c.id, { type: "status_change", description: `Suspensão: ${d.reason}`, effective_date: d.date });
        break;
      case "reactivate":
        if (c.status !== "suspended") throw new ActionError("Somente contratos suspensos podem ser reativados.");
        // cobra a partir da data de reativação (meses suspensos não são gerados novamente)
        must(await ctx.supabase.from("contracts").update({ status: "active", billing_start_date: d.date }).eq("id", c.id));
        await event(ctx, c.id, { type: "status_change", description: `Reativação: ${d.reason}`, effective_date: d.date });
        await scheduleNow(ctx);
        break;
      case "cancel":
      case "end":
        if (["canceled", "ended"].includes(c.status)) throw new ActionError("Contrato já está encerrado.");
        must(
          await ctx.supabase
            .from("contracts")
            .update(
              d.action === "cancel"
                ? { status: "canceled", canceled_at: d.date, cancel_reason: d.reason }
                : { status: "ended", end_date: c.end_date && c.end_date < d.date ? c.end_date : d.date },
            )
            .eq("id", c.id),
        );
        if (sb) canceled = await cancelOpenGenerated(sb, ctx.org.id, { column: "contract_id", value: c.id, fromCompetence: cutoff, source: "contract" }, `Contrato ${d.action === "cancel" ? "cancelado" : "encerrado"}: ${d.reason}`);
        await event(ctx, c.id, { type: d.action === "cancel" ? "cancellation" : "status_change", description: `${d.action === "cancel" ? "Cancelamento" : "Encerramento"}: ${d.reason}`, effective_date: d.date, old_end_date: c.end_date });
        break;
    }
    return { canceled };
  }, (r) => (r.canceled ? `Situação atualizada. ${r.canceled} mensalidade(s) futura(s) cancelada(s), com histórico preservado.` : "Situação do contrato atualizada."));
}
