import { inRange, monthEnd, monthStart } from "@/lib/dates";
import { percentOf } from "@/lib/money";
import type { AllocationRule, Goal, GoalType } from "@/lib/types";
import type { FinanceContext } from "./dataset";
import { buildDre } from "./dre";
import { competenceAmount, isPassThrough, passThroughHeld, totalBalance } from "./ledger";
import { computeKpis, contractActiveOn, mrrAt } from "./metrics";

export const GOAL_LABELS: Record<GoalType, string> = {
  revenue_monthly: "Faturamento mensal",
  profit_monthly: "Lucro mensal",
  emergency_reserve: "Reserva de emergência",
  working_capital: "Capital de giro",
  equipment_investment: "Investimento em equipamentos",
  growth_clients: "Crescimento — clientes ativos",
  growth_mrr: "Crescimento — receita recorrente (MRR)",
  expense_reduction: "Redução de despesas (teto mensal)",
};

export interface GoalProgress {
  goal: Goal;
  current: number;
  target: number;
  pct: number;
  achieved: boolean;
  unit: "money" | "count";
  criteria: string;
}

export function goalProgress(ctx: FinanceContext, goal: Goal): GoalProgress {
  const today = ctx.today;
  const mFrom = monthStart(today);
  const mTo = monthEnd(today);
  const target = goal.target_cents;
  let current = 0;
  let unit: GoalProgress["unit"] = "money";
  let criteria = "";
  let lowerIsBetter = false;

  switch (goal.type) {
    case "revenue_monthly":
      current = computeKpis(ctx, mFrom, mTo).billing;
      criteria = "Faturamento por competência do mês atual (sem verbas de terceiros).";
      break;
    case "profit_monthly":
      current = buildDre(ctx, mFrom, mTo).netResult;
      criteria = "Resultado líquido da DRE gerencial do mês atual.";
      break;
    case "emergency_reserve":
    case "working_capital":
      if (goal.account_id) {
        current = ctx.balances.get(goal.account_id) ?? 0;
        criteria = "Saldo atual da conta vinculada à meta.";
      } else {
        current = totalBalance(ctx.accounts, ctx.balances) - passThroughHeld(ctx.transactions, ctx.settlements, ctx.categoryById);
        criteria = "Saldo próprio total (sem verbas de terceiros).";
      }
      break;
    case "equipment_investment": {
      const from = goal.start_date ?? `${today.slice(0, 4)}-01-01`;
      const to = goal.end_date ?? `${today.slice(0, 4)}-12-31`;
      if (goal.account_id) {
        current = ctx.balances.get(goal.account_id) ?? 0;
        criteria = "Saldo reservado na conta vinculada.";
      } else {
        for (const e of ctx.ledger.values()) {
          const cat = e.tx.category_id ? ctx.categoryById.get(e.tx.category_id) : undefined;
          if (e.tx.direction === "out" && cat?.dre_group === "investment" && inRange(e.tx.competence_date, from, to)) {
            current += competenceAmount(e);
          }
        }
        criteria = "Compras de equipamentos registradas no período da meta.";
      }
      break;
    }
    case "growth_clients":
      unit = "count";
      current = new Set(ctx.contracts.filter((c) => contractActiveOn(c, today)).map((c) => c.client_id)).size;
      criteria = "Clientes com contrato recorrente ativo hoje.";
      break;
    case "growth_mrr":
      current = mrrAt(ctx.contracts, today);
      criteria = "Soma dos contratos recorrentes ativos hoje.";
      break;
    case "expense_reduction":
      lowerIsBetter = true;
      for (const e of ctx.ledger.values()) {
        const cat = e.tx.category_id ? ctx.categoryById.get(e.tx.category_id) : undefined;
        if (e.tx.direction !== "out" || isPassThrough(e.tx, ctx.categoryById) || cat?.dre_group === "investment") continue;
        if (inRange(e.tx.competence_date, mFrom, mTo)) current += competenceAmount(e);
      }
      criteria = "Despesas do mês atual por competência; a meta é ficar abaixo do teto.";
      break;
  }

  const pct = lowerIsBetter ? (current <= 0 ? 1 : Math.min(target / current, 1)) : target > 0 ? current / target : 0;
  return {
    goal,
    current,
    target,
    pct,
    achieved: lowerIsBetter ? current <= target : current >= target,
    unit,
    criteria,
  };
}

/** Distribui um valor conforme as regras percentuais; centavos restantes vão para a última regra. */
export function allocate(amountCents: number, rules: AllocationRule[]) {
  const sorted = [...rules].sort((a, b) => a.position - b.position);
  const result = sorted.map((r) => ({ rule: r, amount: percentOf(amountCents, Number(r.percent)) }));
  const totalPct = sorted.reduce((acc, r) => acc + Number(r.percent), 0);
  if (result.length && Math.abs(totalPct - 100) < 0.001) {
    const diff = amountCents - result.reduce((acc, r) => acc + r.amount, 0);
    result[result.length - 1].amount += diff;
  }
  return { items: result, totalPct };
}

/** Quantos novos clientes (ticket médio atual) faltam para atingir uma meta de faturamento mensal. */
export function clientsNeededForGoal(ctx: FinanceContext, goalMonthlyCents: number) {
  const active = ctx.contracts.filter((c) => contractActiveOn(c, ctx.today));
  const mrr = active.reduce((acc, c) => acc + c.amount_cents, 0);
  const clients = new Set(active.map((c) => c.client_id)).size;
  const avgTicket = clients ? Math.round(mrr / clients) : 0;
  const gap = Math.max(goalMonthlyCents - mrr, 0);
  return { mrr, clients, avgTicket, gap, needed: avgTicket ? Math.ceil(gap / avgTicket) : null };
}

/** Situação dos orçamentos por categoria no mês de referência. */
export function budgetStatus(ctx: FinanceContext, referenceISO: string) {
  const from = monthStart(referenceISO);
  const to = monthEnd(referenceISO);
  const spent = new Map<string, number>();
  for (const e of ctx.ledger.values()) {
    if (e.tx.direction !== "out" || !e.tx.category_id || !inRange(e.tx.competence_date, from, to)) continue;
    spent.set(e.tx.category_id, (spent.get(e.tx.category_id) ?? 0) + competenceAmount(e));
  }
  return ctx.budgets.map((b) => {
    const s = spent.get(b.category_id) ?? 0;
    return {
      budget: b,
      category: ctx.categoryById.get(b.category_id)?.name ?? "Categoria",
      spent: s,
      limit: b.monthly_limit_cents,
      pct: b.monthly_limit_cents ? s / b.monthly_limit_cents : null,
      exceeded: s > b.monthly_limit_cents,
    };
  });
}
