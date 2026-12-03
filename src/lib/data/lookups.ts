import "server-only";
import type { FinanceContext } from "@/lib/finance/dataset";
import type { FinanceLookups, TxRow } from "@/components/finance/types";
import type { Transaction } from "@/lib/types";

export function financeLookups(ctx: FinanceContext): FinanceLookups {
  return {
    categories: ctx.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind, dre_group: c.dre_group, is_pass_through: c.is_pass_through, active: c.active })),
    accounts: ctx.accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, active: a.active })),
    clients: ctx.clients.map((c) => ({ id: c.id, name: c.company_name })),
    people: ctx.people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name })),
  };
}

/** Converte títulos do razão em linhas serializáveis para as tabelas. */
export function txRows(ctx: FinanceContext, filter: (tx: Transaction) => boolean): TxRow[] {
  const settlementsByTx = new Map<string, FinanceContext["settlements"]>();
  for (const s of ctx.settlements) {
    const list = settlementsByTx.get(s.transaction_id) ?? [];
    list.push(s);
    settlementsByTx.set(s.transaction_id, list);
  }
  const peopleById = new Map(ctx.people.map((p) => [p.id, p.full_name]));
  const rows: TxRow[] = [];
  for (const e of ctx.ledger.values()) {
    if (!filter(e.tx)) continue;
    const t = e.tx;
    rows.push({
      tx: t,
      paid: e.paid,
      open: e.open,
      status: e.status,
      daysOverdue: e.daysOverdue,
      settlements: (settlementsByTx.get(t.id) ?? []).sort((a, b) => a.paid_at.localeCompare(b.paid_at)),
      categoryName: t.category_id ? ctx.categoryById.get(t.category_id)?.name ?? null : null,
      counterpart:
        (t.client_id && ctx.clientById.get(t.client_id)?.company_name) ||
        (t.person_id && peopleById.get(t.person_id)) ||
        t.supplier ||
        null,
    });
  }
  return rows.sort((a, b) => a.tx.due_date.localeCompare(b.tx.due_date));
}
