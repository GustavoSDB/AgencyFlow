import { depreciationInPeriod } from "@/lib/assets/depreciation";
import { inRange, monthEnd, monthsBetween } from "@/lib/dates";
import type { DreGroup } from "@/lib/types";
import type { FinanceContext } from "./dataset";
import { competenceAmount, isPassThrough } from "./ledger";

/**
 * DRE gerencial — regime de COMPETÊNCIA (data de competência do título).
 * Exclui: verbas de terceiros (mídia de clientes), investimentos (compra de bens) e transferências.
 * Inclui a depreciação gerencial dos equipamentos como despesa operacional.
 */
export interface DreResult {
  from: string;
  to: string;
  grossRevenue: number;
  deductions: number;
  netRevenue: number;
  directCosts: number;
  grossProfit: number;
  operatingExpenses: number;
  depreciation: number;
  administrativeExpenses: number;
  operatingResult: number;
  otherRevenue: number;
  financialExpenses: number;
  netResult: number;
  /** resultado líquido ÷ receita bruta */
  margin: number | null;
  byCategory: Array<{ categoryId: string | null; name: string; group: DreGroup; amount: number }>;
}

function groupOf(ctx: FinanceContext, categoryId: string | null, direction: "in" | "out"): DreGroup {
  const cat = categoryId ? ctx.categoryById.get(categoryId) : undefined;
  if (cat) return cat.dre_group;
  return direction === "in" ? "revenue" : "operating";
}

export function buildDre(ctx: FinanceContext, from: string, to: string): DreResult {
  const sums: Record<DreGroup, number> = {
    revenue: 0,
    other_revenue: 0,
    deduction: 0,
    direct_cost: 0,
    operating: 0,
    administrative: 0,
    financial: 0,
    investment: 0,
  };
  const byCat = new Map<string, { categoryId: string | null; name: string; group: DreGroup; amount: number }>();

  for (const entry of ctx.ledger.values()) {
    const tx = entry.tx;
    if (!inRange(tx.competence_date, from, to)) continue;
    if (isPassThrough(tx, ctx.categoryById)) continue;
    const amount = competenceAmount(entry);
    if (!amount) continue;
    const group = groupOf(ctx, tx.category_id, tx.direction);
    // receitas lançadas em categoria de despesa (ou vice-versa) não invertem o sinal
    sums[group] += amount;
    const key = tx.category_id ?? `none-${tx.direction}`;
    const cat = tx.category_id ? ctx.categoryById.get(tx.category_id) : undefined;
    const row = byCat.get(key) ?? {
      categoryId: tx.category_id,
      name: cat?.name ?? (tx.direction === "in" ? "Receitas sem categoria" : "Despesas sem categoria"),
      group,
      amount: 0,
    };
    row.amount += amount;
    byCat.set(key, row);
  }

  const depreciation = depreciationInPeriod(ctx.equipment, from, to);
  const grossRevenue = sums.revenue;
  const netRevenue = grossRevenue - sums.deduction;
  const grossProfit = netRevenue - sums.direct_cost;
  const operatingResult = grossProfit - sums.operating - depreciation - sums.administrative;
  const netResult = operatingResult + sums.other_revenue - sums.financial;

  return {
    from,
    to,
    grossRevenue,
    deductions: sums.deduction,
    netRevenue,
    directCosts: sums.direct_cost,
    grossProfit,
    operatingExpenses: sums.operating,
    depreciation,
    administrativeExpenses: sums.administrative,
    operatingResult,
    otherRevenue: sums.other_revenue,
    financialExpenses: sums.financial,
    netResult,
    margin: grossRevenue ? netResult / grossRevenue : null,
    byCategory: [...byCat.values()].filter((r) => r.group !== "investment").sort((a, b) => b.amount - a.amount),
  };
}

/** DRE mês a mês dentro do intervalo. */
export function buildDreByMonth(ctx: FinanceContext, from: string, to: string) {
  return monthsBetween(from, to).map((key) => {
    const start = `${key}-01`;
    const end = monthEnd(start);
    return { month: key, dre: buildDre(ctx, start < from ? from : start, end > to ? to : end) };
  });
}
