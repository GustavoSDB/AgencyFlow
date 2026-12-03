"use server";

import { z } from "zod";
import { actionContext, ActionError, type AppContext } from "@/lib/auth/context";
import { addDays } from "@/lib/dates";
import { must, run } from "./_run";
import { financeWriter } from "./_finance-sync";
import { zCentsZero, zDate, zId, zOptDate, zOptId, zOptText, zReason, zText } from "@/lib/validation";
import type { Equipment } from "@/lib/types";

const purchaseSchema = z
  .object({
    supplier: zOptText(160),
    due_date: zDate,
    installments: z.number().int().min(1).max(36).default(1),
    account_id: zOptId,
    paid: z.boolean().default(false),
  })
  .nullable()
  .optional();

const equipmentSchema = z.object({
  id: zOptId,
  asset_code: zText("o código patrimonial", 1, 40),
  name: zText("o nome", 2, 160),
  category: zText("a categoria", 2, 60),
  brand: zOptText(80),
  model: zOptText(80),
  serial_number: zOptText(80),
  acquired_at: zOptDate,
  acquisition_cents: zCentsZero,
  warranty_until: zOptDate,
  useful_life_months: z.number().int().min(1).max(600).default(60),
  residual_percent: z.number().min(0).max(100).default(10),
  condition: z.enum(["new", "good", "fair", "poor"]),
  location: zOptText(120),
  responsible_person_id: zOptId,
  status: z.enum(["available", "in_use", "loaned", "maintenance", "damaged", "lost", "sold", "discarded"]),
  maintenance_interval_days: z.number().int().min(1).max(3650).nullable().optional().transform((v) => v ?? null),
  next_maintenance_at: zOptDate,
  notes: zOptText(4000),
  /** compra: gera o(s) lançamento(s) em contas a pagar (categoria de investimento) */
  purchase: purchaseSchema,
});

async function categoryId(ctx: AppContext, key: string) {
  const { data } = await ctx.supabase.from("categories").select("id").eq("org_id", ctx.org.id).eq("system_key", key).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

export async function saveEquipment(input: z.input<typeof equipmentSchema>) {
  return run(async () => {
    const ctx = await actionContext("equipment.edit");
    const d = equipmentSchema.parse(input);
    const { id, purchase, ...row } = d;
    if (row.maintenance_interval_days && !row.next_maintenance_at) {
      row.next_maintenance_at = addDays(row.acquired_at ?? ctx.today, row.maintenance_interval_days);
    }
    if (id) {
      must(await ctx.supabase.from("equipment").update(row).eq("id", id).eq("org_id", ctx.org.id));
      return { id, tx: 0 };
    }
    const created = must(await ctx.supabase.from("equipment").insert({ ...row, org_id: ctx.org.id }).select("id").single()) as { id: string };
    let tx = 0;
    if (purchase && row.acquisition_cents > 0) {
      const sb = financeWriter(ctx);
      if (!sb) throw new ActionError("Equipamento salvo, mas sem permissão para lançar a compra no financeiro.");
      const cat = await categoryId(ctx, "equipment");
      const n = purchase.installments;
      const base = Math.floor(row.acquisition_cents / n);
      const rest = row.acquisition_cents - base * n;
      const rows = Array.from({ length: n }, (_, i) => {
        const due = new Date(`${purchase.due_date}T12:00:00Z`);
        due.setUTCMonth(due.getUTCMonth() + i);
        const dueISO = due.toISOString().slice(0, 10);
        return {
          org_id: ctx.org.id,
          direction: "out",
          description: `Compra de equipamento: ${row.name} (${row.asset_code})${n > 1 ? ` ${i + 1}/${n}` : ""}`,
          category_id: cat,
          equipment_id: created.id,
          supplier: purchase.supplier,
          amount_cents: base + (i < rest ? 1 : 0),
          competence_date: row.acquired_at ?? ctx.today,
          due_date: dueISO,
          account_id: purchase.account_id,
          source: "equipment",
        };
      });
      const txs = must(await sb.from("transactions").insert(rows).select("id, amount_cents, due_date")) as Array<{ id: string; amount_cents: number; due_date: string }>;
      tx = txs.length;
      await ctx.supabase.from("equipment").update({ purchase_transaction_id: txs[0]?.id ?? null }).eq("id", created.id);
      if (purchase.paid && purchase.account_id && txs[0]) {
        must(await sb.from("settlements").insert({ org_id: ctx.org.id, transaction_id: txs[0].id, account_id: purchase.account_id, amount_cents: txs[0].amount_cents, paid_at: txs[0].due_date > ctx.today ? ctx.today : txs[0].due_date }));
      }
    }
    return { id: created.id, tx };
  }, (r) => (r.tx ? `Equipamento cadastrado e compra lançada no financeiro (${r.tx} parcela(s)).` : "Equipamento salvo."));
}

const maintenanceSchema = z.object({
  equipment_id: zId,
  date: zDate,
  type: z.enum(["preventive", "corrective"]),
  description: zText("a descrição", 2, 1000),
  provider: zOptText(160),
  cost_cents: zCentsZero,
  /** gera despesa no financeiro */
  register_expense: z.boolean().default(true),
  account_id: zOptId,
  paid: z.boolean().default(false),
  /** volta o equipamento para disponível/em uso ao concluir */
  completed: z.boolean().default(true),
});

export async function registerMaintenance(input: z.input<typeof maintenanceSchema>) {
  return run(async () => {
    const ctx = await actionContext("equipment.edit");
    const d = maintenanceSchema.parse(input);
    const eq = must(await ctx.supabase.from("equipment").select("*").eq("id", d.equipment_id).eq("org_id", ctx.org.id).single()) as Equipment;
    let transaction_id: string | null = null;
    if (d.register_expense && d.cost_cents > 0) {
      const sb = financeWriter(ctx);
      if (sb) {
        const tx = must(
          await sb
            .from("transactions")
            .insert({
              org_id: ctx.org.id,
              direction: "out",
              description: `Manutenção: ${eq.name} (${eq.asset_code})`,
              category_id: await categoryId(ctx, "maintenance"),
              equipment_id: eq.id,
              supplier: d.provider,
              amount_cents: d.cost_cents,
              competence_date: d.date,
              due_date: d.date,
              account_id: d.account_id,
              source: "equipment",
            })
            .select("id")
            .single(),
        ) as { id: string };
        transaction_id = tx.id;
        if (d.paid && d.account_id) {
          must(await sb.from("settlements").insert({ org_id: ctx.org.id, transaction_id: tx.id, account_id: d.account_id, amount_cents: d.cost_cents, paid_at: d.date > ctx.today ? ctx.today : d.date }));
        }
      }
    }
    must(
      await ctx.supabase.from("equipment_maintenance").insert({
        org_id: ctx.org.id,
        equipment_id: eq.id,
        date: d.date,
        type: d.type,
        description: d.description,
        provider: d.provider,
        cost_cents: d.cost_cents,
        transaction_id,
      }),
    );
    const patch: Partial<Equipment> = {};
    if (eq.maintenance_interval_days) patch.next_maintenance_at = addDays(d.date, eq.maintenance_interval_days);
    if (d.completed && eq.status === "maintenance") patch.status = eq.responsible_person_id ? "in_use" : "available";
    if (!d.completed) patch.status = "maintenance";
    if (Object.keys(patch).length) must(await ctx.supabase.from("equipment").update(patch).eq("id", eq.id));
  }, "Manutenção registrada.");
}

const loanSchema = z.object({
  equipment_id: zId,
  person_id: zOptId,
  borrower_name: zOptText(160),
  loaned_at: zDate,
  due_back_at: zOptDate,
  notes: zOptText(1000),
});

export async function loanEquipment(input: z.input<typeof loanSchema>) {
  return run(async () => {
    const ctx = await actionContext("equipment.edit");
    const d = loanSchema.parse(input);
    if (!d.person_id && !d.borrower_name) throw new ActionError("Informe com quem está o equipamento.");
    const eq = must(await ctx.supabase.from("equipment").select("status").eq("id", d.equipment_id).eq("org_id", ctx.org.id).single()) as Pick<Equipment, "status">;
    if (!["available", "in_use"].includes(eq.status)) throw new ActionError("Equipamento indisponível para empréstimo.");
    const { data: open } = await ctx.supabase.from("equipment_loans").select("id").eq("equipment_id", d.equipment_id).is("returned_at", null);
    if (open?.length) throw new ActionError("Este equipamento já está emprestado.");
    must(await ctx.supabase.from("equipment_loans").insert({ ...d, org_id: ctx.org.id }));
    must(await ctx.supabase.from("equipment").update({ status: "loaned" }).eq("id", d.equipment_id));
  }, "Empréstimo registrado.");
}

export async function returnEquipment(input: { loan_id: string; returned_at: string; condition?: Equipment["condition"]; notes?: string }) {
  return run(async () => {
    const ctx = await actionContext("equipment.edit");
    const d = z.object({ loan_id: zId, returned_at: zDate, condition: z.enum(["new", "good", "fair", "poor"]).optional(), notes: zOptText(1000) }).parse(input);
    const loan = must(await ctx.supabase.from("equipment_loans").select("*").eq("id", d.loan_id).eq("org_id", ctx.org.id).single()) as { equipment_id: string; notes: string | null };
    must(
      await ctx.supabase
        .from("equipment_loans")
        .update({ returned_at: d.returned_at, notes: [loan.notes, d.notes].filter(Boolean).join("\n") || null })
        .eq("id", d.loan_id),
    );
    const eq = must(await ctx.supabase.from("equipment").select("responsible_person_id").eq("id", loan.equipment_id).single()) as { responsible_person_id: string | null };
    must(
      await ctx.supabase
        .from("equipment")
        .update({ status: eq.responsible_person_id ? "in_use" : "available", ...(d.condition ? { condition: d.condition } : {}) })
        .eq("id", loan.equipment_id),
    );
  }, "Devolução registrada.");
}

/** Baixa patrimonial (venda, descarte, perda, dano): mantém o registro e o histórico. */
export async function disposeEquipment(input: { id: string; status: "sold" | "discarded" | "lost" | "damaged"; reason: string; sale_cents?: number | null; account_id?: string | null; date: string }) {
  return run(async () => {
    const ctx = await actionContext("equipment.edit");
    const d = z
      .object({ id: zId, status: z.enum(["sold", "discarded", "lost", "damaged"]), reason: zReason, sale_cents: zCentsZero.nullable().optional(), account_id: zOptId, date: zDate })
      .parse(input);
    const eq = must(await ctx.supabase.from("equipment").select("*").eq("id", d.id).eq("org_id", ctx.org.id).single()) as Equipment;
    must(
      await ctx.supabase
        .from("equipment")
        .update({ status: d.status, notes: [eq.notes, `${d.date}: ${d.reason}`].filter(Boolean).join("\n") })
        .eq("id", d.id),
    );
    if (d.status === "sold" && d.sale_cents) {
      const sb = financeWriter(ctx);
      if (sb) {
        const { data: cat } = await ctx.supabase.from("categories").select("id").eq("org_id", ctx.org.id).eq("kind", "in").eq("dre_group", "other_revenue").limit(1).maybeSingle();
        const tx = must(
          await sb
            .from("transactions")
            .insert({
              org_id: ctx.org.id,
              direction: "in",
              description: `Venda de equipamento: ${eq.name} (${eq.asset_code})`,
              category_id: cat?.id ?? null,
              equipment_id: eq.id,
              amount_cents: d.sale_cents,
              competence_date: d.date,
              due_date: d.date,
              account_id: d.account_id,
              source: "equipment",
            })
            .select("id")
            .single(),
        ) as { id: string };
        if (d.account_id) must(await sb.from("settlements").insert({ org_id: ctx.org.id, transaction_id: tx.id, account_id: d.account_id, amount_cents: d.sale_cents, paid_at: d.date > ctx.today ? ctx.today : d.date }));
      }
    }
    await ctx.supabase.from("equipment_loans").update({ returned_at: d.date }).eq("equipment_id", d.id).is("returned_at", null);
  }, "Baixa patrimonial registrada.");
}
