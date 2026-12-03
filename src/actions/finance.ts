"use server";

import { z } from "zod";
import { actionContext, ActionError } from "@/lib/auth/context";
import { addMonths, todayISO } from "@/lib/dates";
import { splitCents } from "@/lib/money";
import { must, run } from "./_run";
import { cancelOpenGenerated } from "./_finance-sync";
import { zCents, zCentsZero, zDate, zId, zOptDate, zOptId, zOptText, zReason, zText } from "@/lib/validation";
import type { Transaction } from "@/lib/types";

// ======================================================================
// Lançamentos (receitas e despesas)
// ======================================================================

const txSchema = z.object({
  id: zOptId,
  direction: z.enum(["in", "out"]),
  description: zText("a descrição", 2, 200),
  category_id: zOptId,
  client_id: zOptId,
  contract_id: zOptId,
  person_id: zOptId,
  subscription_id: zOptId,
  equipment_id: zOptId,
  supplier: zOptText(200),
  amount_cents: zCents,
  competence_date: zDate,
  due_date: zDate,
  status: z.enum(["planned", "pending"]).default("pending"),
  payment_method: zOptText(40),
  account_id: zOptId,
  responsible_person_id: zOptId,
  is_pass_through: z.boolean().default(false),
  notes: zOptText(),
  /** criação: divide em N parcelas mensais */
  installments: z.number().int().min(1).max(120).default(1),
  /** criação: registra a baixa imediatamente (já pago/recebido) */
  settle: z
    .object({ account_id: zId, paid_at: zDate })
    .nullable()
    .optional(),
});
export type TxInput = z.input<typeof txSchema>;

export async function saveTransaction(input: TxInput) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = txSchema.parse(input);
    const base = {
      direction: d.direction,
      description: d.description,
      category_id: d.category_id,
      client_id: d.client_id,
      contract_id: d.contract_id,
      person_id: d.person_id,
      subscription_id: d.subscription_id,
      equipment_id: d.equipment_id,
      supplier: d.supplier,
      payment_method: d.payment_method,
      account_id: d.account_id,
      responsible_person_id: d.responsible_person_id,
      is_pass_through: d.is_pass_through,
      notes: d.notes,
    };

    if (d.id) {
      const current = must(await ctx.supabase.from("transactions").select("*").eq("id", d.id).eq("org_id", ctx.org.id).single()) as Transaction;
      if (current.status === "canceled" || current.status === "renegotiated") throw new ActionError("Lançamentos cancelados ou renegociados não podem ser editados.");
      must(
        await ctx.supabase
          .from("transactions")
          .update({
            ...base,
            direction: current.direction,
            amount_cents: d.amount_cents,
            competence_date: d.competence_date,
            due_date: d.due_date,
            status: current.status === "planned" || current.status === "pending" ? d.status : current.status,
          })
          .eq("id", d.id)
          .eq("org_id", ctx.org.id),
      );
      return { ids: [d.id] };
    }

    const parts = splitCents(d.amount_cents, d.installments);
    const rows = parts.map((amount, i) => ({
      ...base,
      org_id: ctx.org.id,
      description: d.installments > 1 ? `${d.description} (${i + 1}/${d.installments})` : d.description,
      amount_cents: amount,
      competence_date: addMonths(d.competence_date, i),
      due_date: addMonths(d.due_date, i),
      status: d.settle ? "pending" : d.status,
      source: "manual",
    }));
    const created = must(await ctx.supabase.from("transactions").insert(rows).select("id, amount_cents")) as Array<{ id: string; amount_cents: number }>;
    if (d.settle) {
      if (d.settle.paid_at > ctx.today) throw new ActionError("A data do pagamento não pode ser futura.");
      // registra a baixa apenas da primeira parcela (as demais seguem em aberto)
      const first = created[0];
      must(
        await ctx.supabase.from("settlements").insert({
          org_id: ctx.org.id,
          transaction_id: first.id,
          account_id: d.settle.account_id,
          amount_cents: first.amount_cents,
          paid_at: d.settle.paid_at,
          method: d.payment_method,
        }),
      );
    }
    return { ids: created.map((c) => c.id) };
  }, (r) => (r.ids.length > 1 ? `${r.ids.length} parcelas criadas.` : "Lançamento salvo."));
}

const settleSchema = z.object({
  transaction_id: zId,
  account_id: zId,
  amount_cents: zCents,
  paid_at: zDate,
  method: zOptText(40),
  notes: zOptText(500),
});

/** Baixa total ou parcial de um título. O banco impede baixas acima do saldo em aberto. */
export async function settleTransaction(input: z.input<typeof settleSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = settleSchema.parse(input);
    if (d.paid_at > todayISO(new Date(), ctx.org.timezone)) throw new ActionError("A data do pagamento não pode ser futura.");
    must(await ctx.supabase.from("settlements").insert({ ...d, org_id: ctx.org.id }));
  }, "Baixa registrada.");
}

/** Estorno: preserva o histórico (a baixa fica marcada como estornada). */
export async function reverseSettlement(input: { id: string; reason: string }) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = z.object({ id: zId, reason: zReason }).parse(input);
    must(
      await ctx.supabase
        .from("settlements")
        .update({ reversed_at: new Date().toISOString(), reversal_reason: d.reason })
        .eq("id", d.id)
        .eq("org_id", ctx.org.id)
        .is("reversed_at", null),
    );
  }, "Baixa estornada. O histórico foi preservado.");
}

/** Cancelamento: nunca exclui; exige motivo e que não haja baixas ativas. */
export async function cancelTransaction(input: { id: string; reason: string }) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = z.object({ id: zId, reason: zReason }).parse(input);
    must(
      await ctx.supabase
        .from("transactions")
        .update({ status: "canceled", canceled_at: new Date().toISOString(), cancel_reason: d.reason })
        .eq("id", d.id)
        .eq("org_id", ctx.org.id),
    );
    // mensagens de cobrança pendentes deste título deixam de valer
    await ctx.supabase
      .from("billing_messages")
      .update({ status: "canceled", cancel_reason: "Título cancelado" })
      .eq("transaction_id", d.id)
      .in("status", ["scheduled", "awaiting_approval", "approved"]);
  }, "Lançamento cancelado.");
}

const renegotiateSchema = z.object({
  id: zId,
  reason: zReason,
  installments: z
    .array(z.object({ amount_cents: zCents, due_date: zDate }))
    .min(1, "Informe ao menos uma parcela")
    .max(60),
});

/**
 * Renegociação: o título original fica como "renegociado" (histórico preservado; conta apenas o que já foi pago)
 * e novas parcelas são criadas, vinculadas a ele.
 */
export async function renegotiateTransaction(input: z.input<typeof renegotiateSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = renegotiateSchema.parse(input);
    const tx = must(await ctx.supabase.from("transactions").select("*").eq("id", d.id).eq("org_id", ctx.org.id).single()) as Transaction;
    if (["canceled", "renegotiated", "paid"].includes(tx.status)) throw new ActionError("Este título não pode ser renegociado.");
    const rows = d.installments.map((p, i) => ({
      org_id: ctx.org.id,
      direction: tx.direction,
      description: `${tx.description} — renegociação ${i + 1}/${d.installments.length}`,
      category_id: tx.category_id,
      client_id: tx.client_id,
      contract_id: tx.contract_id,
      person_id: tx.person_id,
      supplier: tx.supplier,
      amount_cents: p.amount_cents,
      competence_date: tx.competence_date,
      due_date: p.due_date,
      status: "pending",
      payment_method: tx.payment_method,
      account_id: tx.account_id,
      is_pass_through: tx.is_pass_through,
      source: "renegotiation",
      renegotiated_from: tx.id,
      notes: `Renegociação: ${d.reason}`,
    }));
    must(await ctx.supabase.from("transactions").insert(rows));
    must(
      await ctx.supabase
        .from("transactions")
        .update({ status: "renegotiated", notes: [tx.notes, `Renegociado em ${ctx.today}: ${d.reason}`].filter(Boolean).join("\n") })
        .eq("id", tx.id),
    );
    await ctx.supabase
      .from("billing_messages")
      .update({ status: "canceled", cancel_reason: "Título renegociado" })
      .eq("transaction_id", tx.id)
      .in("status", ["scheduled", "awaiting_approval", "approved"]);
  }, "Renegociação registrada.");
}

/** Conciliação manual (baixa ou transferência conferida com o extrato). */
export async function setReconciled(input: { kind: "settlement" | "transfer"; id: string; value: boolean }) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = z.object({ kind: z.enum(["settlement", "transfer"]), id: zId, value: z.boolean() }).parse(input);
    must(
      await ctx.supabase
        .from(d.kind === "settlement" ? "settlements" : "transfers")
        .update({ reconciled: d.value, reconciled_at: d.value ? new Date().toISOString() : null })
        .eq("id", d.id)
        .eq("org_id", ctx.org.id),
    );
  });
}

// ======================================================================
// Contas financeiras e transferências
// ======================================================================

const accountSchema = z.object({
  id: zOptId,
  name: zText("o nome", 2, 80),
  type: z.enum(["bank", "wallet", "cash", "reserve", "investment", "credit_card"]),
  institution: zOptText(80),
  opening_balance_cents: z.number().int(),
  opening_date: zDate,
  include_in_balance: z.boolean(),
  active: z.boolean().default(true),
  notes: zOptText(),
});

export async function saveAccount(input: z.input<typeof accountSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = accountSchema.parse(input);
    const { id, ...row } = d;
    if (id) must(await ctx.supabase.from("financial_accounts").update(row).eq("id", id).eq("org_id", ctx.org.id));
    else must(await ctx.supabase.from("financial_accounts").insert({ ...row, org_id: ctx.org.id }));
  }, "Conta salva.");
}

const transferSchema = z.object({
  from_account_id: zId,
  to_account_id: zId,
  amount_cents: zCents,
  date: zDate,
  description: zOptText(200),
});

/** Transferência entre contas: não é receita nem despesa. */
export async function createTransfer(input: z.input<typeof transferSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = transferSchema.parse(input);
    if (d.from_account_id === d.to_account_id) throw new ActionError("Escolha contas diferentes.");
    must(await ctx.supabase.from("transfers").insert({ ...d, org_id: ctx.org.id }));
  }, "Transferência registrada.");
}

export async function reverseTransfer(input: { id: string; reason: string }) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = z.object({ id: zId, reason: zReason }).parse(input);
    must(
      await ctx.supabase
        .from("transfers")
        .update({ reversed_at: new Date().toISOString(), reversal_reason: d.reason })
        .eq("id", d.id)
        .eq("org_id", ctx.org.id)
        .is("reversed_at", null),
    );
  }, "Transferência estornada.");
}

// ======================================================================
// Categorias
// ======================================================================

const categorySchema = z.object({
  id: zOptId,
  kind: z.enum(["in", "out"]),
  name: zText("o nome", 2, 80),
  dre_group: z.enum(["revenue", "other_revenue", "deduction", "direct_cost", "operating", "administrative", "financial", "investment"]),
  is_fixed: z.boolean(),
  is_personnel: z.boolean(),
  is_tools: z.boolean(),
  is_pass_through: z.boolean(),
  active: z.boolean().default(true),
});

export async function saveCategory(input: z.input<typeof categorySchema>) {
  return run(async () => {
    const ctx = await actionContext(["finance.edit", "settings.manage"]);
    const d = categorySchema.parse(input);
    const { id, ...row } = d;
    if (id) {
      const { kind: _k, ...rest } = row;
      void _k;
      must(await ctx.supabase.from("categories").update(rest).eq("id", id).eq("org_id", ctx.org.id));
    } else must(await ctx.supabase.from("categories").insert({ ...row, org_id: ctx.org.id }));
  }, "Categoria salva.");
}

// ======================================================================
// Despesas/receitas recorrentes
// ======================================================================

const ruleSchema = z.object({
  id: zOptId,
  direction: z.enum(["in", "out"]),
  description: zText("a descrição", 2, 200),
  category_id: zOptId,
  supplier: zOptText(200),
  client_id: zOptId,
  person_id: zOptId,
  amount_cents: zCents,
  frequency: z.enum(["monthly", "yearly"]),
  day_of_month: z.number().int().min(1).max(31),
  month_of_year: z.number().int().min(1).max(12).nullable().optional().transform((v) => v ?? null),
  start_date: zDate,
  end_date: zOptDate,
  account_id: zOptId,
  payment_method: zOptText(40),
  active: z.boolean().default(true),
  notes: zOptText(),
  /** ao alterar valor: atualizar também os lançamentos futuros ainda em aberto */
  apply_to_open: z.boolean().default(true),
});

export async function saveRecurringRule(input: z.input<typeof ruleSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = ruleSchema.parse(input);
    const { id, apply_to_open, ...row } = d;
    if (row.frequency === "yearly" && !row.month_of_year) throw new ActionError("Informe o mês da cobrança anual.");
    if (row.end_date && row.end_date < row.start_date) throw new ActionError("O término deve ser após o início.");
    if (id) {
      must(await ctx.supabase.from("recurring_rules").update(row).eq("id", id).eq("org_id", ctx.org.id));
      // lançamentos futuros sem baixa acompanham a alteração (os já pagos permanecem como estão)
      const { data: open } = await ctx.supabase
        .from("transactions")
        .select("id, due_date")
        .eq("org_id", ctx.org.id)
        .eq("recurring_rule_id", id)
        .in("status", ["planned", "pending"])
        .gte("due_date", ctx.today);
      const future = open ?? [];
      if (!row.active) {
        await cancelOpenGenerated(ctx.supabase as never, ctx.org.id, { column: "recurring_rule_id", value: id, fromDue: ctx.today }, "Recorrência desativada");
      } else if (row.end_date && future.some((t) => t.due_date > row.end_date!)) {
        await cancelOpenGenerated(ctx.supabase as never, ctx.org.id, { column: "recurring_rule_id", value: id, fromCompetence: row.end_date }, "Recorrência encerrada");
      }
      if (apply_to_open && row.active) {
        const keep = future.filter((t) => !row.end_date || t.due_date <= row.end_date).map((t) => t.id);
        if (keep.length)
          must(
            await ctx.supabase
              .from("transactions")
              .update({ amount_cents: row.amount_cents, description: row.description, category_id: row.category_id, supplier: row.supplier })
              .in("id", keep),
          );
      }
    } else {
      must(await ctx.supabase.from("recurring_rules").insert({ ...row, org_id: ctx.org.id }));
    }
  }, "Recorrência salva. Os lançamentos previstos são gerados automaticamente, sem duplicidade.");
}

// ======================================================================
// Planejamento: metas, orçamentos e regras de distribuição
// ======================================================================

const goalSchema = z.object({
  id: zOptId,
  type: z.enum(["revenue_monthly", "profit_monthly", "emergency_reserve", "working_capital", "equipment_investment", "growth_clients", "growth_mrr", "expense_reduction"]),
  name: zText("o nome", 2, 120),
  target_cents: zCentsZero,
  start_date: zOptDate,
  end_date: zOptDate,
  account_id: zOptId,
  notes: zOptText(),
});

export async function saveGoal(input: z.input<typeof goalSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const { id, ...row } = goalSchema.parse(input);
    if (id) must(await ctx.supabase.from("goals").update(row).eq("id", id).eq("org_id", ctx.org.id));
    else must(await ctx.supabase.from("goals").insert({ ...row, org_id: ctx.org.id }));
  }, "Meta salva.");
}

export async function deleteGoal(id: string) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    must(await ctx.supabase.from("goals").delete().eq("id", zId.parse(id)).eq("org_id", ctx.org.id));
  }, "Meta removida.");
}

export async function saveBudget(input: { category_id: string; monthly_limit_cents: number | null }) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const d = z.object({ category_id: zId, monthly_limit_cents: zCentsZero.nullable() }).parse(input);
    if (d.monthly_limit_cents === null) {
      must(await ctx.supabase.from("budgets").delete().eq("org_id", ctx.org.id).eq("category_id", d.category_id));
    } else {
      must(
        await ctx.supabase
          .from("budgets")
          .upsert({ org_id: ctx.org.id, category_id: d.category_id, monthly_limit_cents: d.monthly_limit_cents }, { onConflict: "org_id,category_id" }),
      );
    }
  }, "Orçamento atualizado.");
}

const allocationSchema = z
  .array(z.object({ name: zText("o nome", 1, 60), percent: z.number().min(0).max(100), account_id: zOptId }))
  .max(12)
  .refine((list) => Math.round(list.reduce((a, r) => a + r.percent, 0) * 100) <= 10000, "A soma dos percentuais não pode passar de 100%.");

export async function saveAllocationRules(input: z.input<typeof allocationSchema>) {
  return run(async () => {
    const ctx = await actionContext("finance.edit");
    const list = allocationSchema.parse(input);
    must(await ctx.supabase.from("allocation_rules").delete().eq("org_id", ctx.org.id));
    if (list.length)
      must(await ctx.supabase.from("allocation_rules").insert(list.map((r, i) => ({ ...r, org_id: ctx.org.id, position: i }))));
  }, "Regras de distribuição salvas.");
}
