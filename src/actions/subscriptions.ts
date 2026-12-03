"use server";

import { z } from "zod";
import { actionContext, ActionError } from "@/lib/auth/context";
import { convertToBRL } from "@/lib/money";
import { must, run } from "./_run";
import { cancelOpenGenerated, financeWriter, scheduleNow, updateOpenAmounts } from "./_finance-sync";
import { zCentsZero, zDate, zId, zOptDate, zOptId, zOptText, zReason, zText } from "@/lib/validation";
import type { Subscription } from "@/lib/types";

const SECRET_HINT = /(senha|password|passwd|pwd)\s*[:=]/i;

const subSchema = z.object({
  id: zOptId,
  name: zText("o nome", 2, 120),
  category: zText("a categoria", 2, 60),
  vendor: zOptText(120),
  plan: zOptText(120),
  amount_cents: zCentsZero,
  currency: z.enum(["BRL", "USD", "EUR"]),
  fx_rate: z.number().positive().max(100).default(1),
  billing_cycle: z.enum(["monthly", "quarterly", "yearly"]),
  next_renewal_at: zDate,
  seats: z.number().int().min(0).max(10000),
  seats_used: z.number().int().min(0).max(10000),
  user_person_ids: z.array(zId).max(500).default([]),
  payment_method: zOptText(40),
  account_id: zOptId,
  category_id: zOptId,
  responsible_person_id: zOptId,
  status: z.enum(["active", "trial", "paused", "canceled"]),
  usage_level: z.enum(["high", "medium", "low"]),
  generate_expenses: z.boolean(),
  notes: zOptText(4000),
});

export async function saveSubscription(input: z.input<typeof subSchema>) {
  return run(async () => {
    const ctx = await actionContext("subscriptions.edit");
    const d = subSchema.parse(input);
    if (d.notes && SECRET_HINT.test(d.notes)) {
      throw new ActionError("Não registre senhas aqui. Use o gerenciador de senhas da empresa e anote apenas onde a credencial está guardada.");
    }
    const { id, ...row } = { ...d, fx_rate: d.currency === "BRL" ? 1 : d.fx_rate, canceled_at: d.status === "canceled" ? ctx.today : null };
    const sb = financeWriter(ctx);
    if (id) {
      const current = must(await ctx.supabase.from("subscriptions").select("*").eq("id", id).eq("org_id", ctx.org.id).single()) as Subscription;
      must(await ctx.supabase.from("subscriptions").update({ ...row, canceled_at: row.status === "canceled" ? current.canceled_at ?? ctx.today : null }).eq("id", id));
      if (sb) {
        const scheduleChanged =
          current.billing_cycle !== row.billing_cycle || current.next_renewal_at.slice(8, 10) !== row.next_renewal_at.slice(8, 10) || current.next_renewal_at > row.next_renewal_at;
        if (["canceled", "paused"].includes(row.status) || !row.generate_expenses || scheduleChanged) {
          // datas de cobrança mudaram: substitui as previsões futuras em aberto (evita duplicidade)
          await cancelOpenGenerated(sb, ctx.org.id, { column: "subscription_id", value: id, fromDue: ctx.today, source: "subscription" }, row.status === "canceled" ? "Assinatura cancelada" : row.status === "paused" ? "Assinatura pausada" : !row.generate_expenses ? "Geração de despesas desativada" : "Datas de cobrança alteradas");
        } else if (current.amount_cents !== row.amount_cents || Number(current.fx_rate) !== row.fx_rate) {
          await updateOpenAmounts(sb, ctx.org.id, { column: "subscription_id", value: id, fromDue: ctx.today, source: "subscription" }, convertToBRL(row.amount_cents, row.fx_rate));
        }
      }
    } else {
      must(await ctx.supabase.from("subscriptions").insert({ ...row, org_id: ctx.org.id }));
    }
    const r = row.generate_expenses && ["active", "trial"].includes(row.status) ? await scheduleNow(ctx) : { created: 0 };
    return r;
  }, (r) => `Assinatura salva.${r.created ? ` ${r.created} cobrança(s) prevista(s) lançada(s) em contas a pagar.` : ""}`);
}

export async function cancelSubscription(input: { id: string; reason: string; date: string }) {
  return run(async () => {
    const ctx = await actionContext("subscriptions.edit");
    const d = z.object({ id: zId, reason: zReason, date: zOptDate }).parse(input);
    const current = must(await ctx.supabase.from("subscriptions").select("notes").eq("id", d.id).eq("org_id", ctx.org.id).single()) as { notes: string | null };
    must(
      await ctx.supabase
        .from("subscriptions")
        .update({ status: "canceled", canceled_at: d.date ?? ctx.today, notes: [current.notes, `Cancelada: ${d.reason}`].filter(Boolean).join("\n") })
        .eq("id", d.id),
    );
    const sb = financeWriter(ctx);
    if (sb) await cancelOpenGenerated(sb, ctx.org.id, { column: "subscription_id", value: d.id, fromDue: d.date ?? ctx.today, source: "subscription" }, `Assinatura cancelada: ${d.reason}`);
  }, "Assinatura cancelada. Cobranças futuras removidas da previsão.");
}
