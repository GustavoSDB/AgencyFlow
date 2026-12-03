import { addDays, inRange, monthEnd, monthsBetween, minISO } from "@/lib/dates";
import type { Contract, Transaction } from "@/lib/types";
import type { FinanceContext } from "./dataset";
import { activeSettlements, competenceAmount, isPassThrough, passThroughHeld, totalBalance } from "./ledger";
import { buildDre } from "./dre";
import { projectCash } from "./cashflow";

/** Contrato recorrente ativo em uma data (considera início, término e cancelamento). */
export function contractActiveOn(c: Contract, date: string): boolean {
  if (c.type !== "recurring" || c.status === "draft") return false;
  if (c.start_date > date) return false;
  if (c.end_date && c.end_date < date) return false;
  if (c.canceled_at && c.canceled_at <= date) return false;
  if ((c.status === "canceled" || c.status === "ended") && !c.canceled_at && !c.end_date) return false;
  if (c.status === "suspended") return false;
  return true;
}

/** Receita recorrente mensal (MRR) = soma dos contratos recorrentes ativos na data. */
export function mrrAt(contracts: Contract[], date: string): number {
  return contracts.filter((c) => contractActiveOn(c, date)).reduce((acc, c) => acc + c.amount_cents, 0);
}

function categoryFlags(ctx: FinanceContext, tx: Transaction) {
  const cat = tx.category_id ? ctx.categoryById.get(tx.category_id) : undefined;
  return {
    group: cat?.dre_group ?? (tx.direction === "in" ? "revenue" : "operating"),
    fixed: cat?.is_fixed ?? false,
    personnel: cat?.is_personnel ?? !!tx.person_id,
    tools: cat?.is_tools ?? !!tx.subscription_id,
  };
}

export interface DashboardKpis {
  period: { from: string; to: string };
  balance: number;
  passThroughHeld: number;
  ownBalance: number;
  billing: number;
  mrr: number;
  received: number;
  expected: number;
  expensesTotal: number;
  expensesFixed: number;
  expensesVariable: number;
  expensesPersonnel: number;
  expensesTools: number;
  investments: number;
  netProfit: number;
  margin: number | null;
  payablesOpen: number;
  payablesInPeriod: number;
  receivablesOpen: number;
  receivablesInPeriod: number;
  overdueReceivables: number;
  overduePayables: number;
  overdueClients: number;
  delinquencyRate: number | null;
  activeClients: number;
  peopleCount: number;
  peopleByType: Record<string, number>;
  projection: { d30: ReturnType<typeof projectCash>; d60: ReturnType<typeof projectCash>; d90: ReturnType<typeof projectCash> };
}

export function computeKpis(ctx: FinanceContext, from: string, to: string): DashboardKpis {
  const today = ctx.today;
  let billing = 0;
  let expected = 0;
  let expensesTotal = 0;
  let expensesFixed = 0;
  let expensesPersonnel = 0;
  let expensesTools = 0;
  let investments = 0;
  let payablesOpen = 0;
  let payablesInPeriod = 0;
  let receivablesOpen = 0;
  let receivablesInPeriod = 0;
  let overdueReceivables = 0;
  let overduePayables = 0;
  let dueUntilTodayInPeriod = 0;
  let overdueInPeriod = 0;
  const overdueClientIds = new Set<string>();

  for (const entry of ctx.ledger.values()) {
    const tx = entry.tx;
    const passThrough = isPassThrough(tx, ctx.categoryById);
    const flags = categoryFlags(ctx, tx);
    const competence = competenceAmount(entry);

    if (!passThrough && inRange(tx.competence_date, from, to) && competence) {
      if (tx.direction === "in") {
        if (flags.group === "revenue") billing += competence;
      } else if (flags.group === "investment") {
        investments += competence;
      } else {
        expensesTotal += competence;
        if (flags.fixed) expensesFixed += competence;
        if (flags.personnel) expensesPersonnel += competence;
        if (flags.tools) expensesTools += competence;
      }
    }

    if (entry.open > 0) {
      if (tx.direction === "in") {
        receivablesOpen += entry.open;
        if (inRange(tx.due_date, from, to)) {
          receivablesInPeriod += entry.open;
          expected += entry.open;
        }
        if (entry.status === "overdue") {
          overdueReceivables += entry.open;
          if (tx.client_id) overdueClientIds.add(tx.client_id);
        }
      } else {
        payablesOpen += entry.open;
        if (inRange(tx.due_date, from, to)) payablesInPeriod += entry.open;
        if (entry.status === "overdue") overduePayables += entry.open;
      }
    }

    // inadimplência: títulos a receber do período cujo vencimento já passou
    if (tx.direction === "in" && !passThrough && tx.status !== "canceled" && tx.status !== "renegotiated") {
      if (inRange(tx.due_date, from, to) && tx.due_date < today) {
        dueUntilTodayInPeriod += tx.amount_cents;
        if (entry.status === "overdue") overdueInPeriod += entry.open;
      }
    }
  }

  const txById = new Map(ctx.transactions.map((t) => [t.id, t]));
  let received = 0;
  for (const s of activeSettlements(ctx.settlements)) {
    if (!inRange(s.paid_at, from, to)) continue;
    const tx = txById.get(s.transaction_id);
    if (tx && tx.direction === "in" && !isPassThrough(tx, ctx.categoryById)) received += s.amount_cents;
  }

  const dre = buildDre(ctx, from, to);
  const balance = totalBalance(ctx.accounts, ctx.balances);
  const held = passThroughHeld(ctx.transactions, ctx.settlements, ctx.categoryById);
  const peopleActive = ctx.people.filter((p) => p.status !== "terminated");
  const peopleByType: Record<string, number> = {};
  for (const p of peopleActive) peopleByType[p.employment_type] = (peopleByType[p.employment_type] ?? 0) + 1;

  return {
    period: { from, to },
    balance,
    passThroughHeld: held,
    ownBalance: balance - held,
    billing,
    mrr: mrrAt(ctx.contracts, minISO(to, today) ?? today),
    received,
    expected,
    expensesTotal: expensesTotal + dre.depreciation,
    expensesFixed,
    expensesVariable: expensesTotal - expensesFixed,
    expensesPersonnel,
    expensesTools,
    investments,
    netProfit: dre.netResult,
    margin: dre.margin,
    payablesOpen,
    payablesInPeriod,
    receivablesOpen,
    receivablesInPeriod,
    overdueReceivables,
    overduePayables,
    overdueClients: overdueClientIds.size,
    delinquencyRate: dueUntilTodayInPeriod ? overdueInPeriod / dueUntilTodayInPeriod : null,
    activeClients: ctx.clients.filter((c) => c.status === "active").length,
    peopleCount: peopleActive.length,
    peopleByType,
    projection: { d30: projectCash(ctx, 30), d60: projectCash(ctx, 60), d90: projectCash(ctx, 90) },
  };
}

export interface MonthPoint {
  month: string;
  revenue: number;
  expenses: number;
  profit: number;
  received: number;
  paid: number;
  mrr: number;
  activeClients: number;
  overdue: number;
  dueAmount: number;
  delinquency: number | null;
}

/** Séries mensais para os gráficos do painel. */
export function monthlySeries(ctx: FinanceContext, from: string, to: string): MonthPoint[] {
  const keys = monthsBetween(from, to);
  const points = new Map<string, MonthPoint>(
    keys.map((k) => [
      k,
      { month: k, revenue: 0, expenses: 0, profit: 0, received: 0, paid: 0, mrr: 0, activeClients: 0, overdue: 0, dueAmount: 0, delinquency: null },
    ]),
  );
  for (const entry of ctx.ledger.values()) {
    const tx = entry.tx;
    if (isPassThrough(tx, ctx.categoryById)) continue;
    const comp = points.get(tx.competence_date.slice(0, 7));
    const flags = categoryFlags(ctx, tx);
    const amount = competenceAmount(entry);
    if (comp && amount) {
      if (tx.direction === "in") {
        if (flags.group === "revenue") comp.revenue += amount;
      } else if (flags.group !== "investment") comp.expenses += amount;
    }
    const due = points.get(tx.due_date.slice(0, 7));
    if (due && tx.direction === "in" && tx.status !== "canceled" && tx.status !== "renegotiated" && tx.due_date < ctx.today) {
      due.dueAmount += tx.amount_cents;
      if (entry.status === "overdue") due.overdue += entry.open;
    }
  }
  const txById = new Map(ctx.transactions.map((t) => [t.id, t]));
  for (const s of activeSettlements(ctx.settlements)) {
    const p = points.get(s.paid_at.slice(0, 7));
    const tx = txById.get(s.transaction_id);
    if (!p || !tx || isPassThrough(tx, ctx.categoryById)) continue;
    if (tx.direction === "in") p.received += s.amount_cents;
    else p.paid += s.amount_cents;
  }
  for (const p of points.values()) {
    const end = monthEnd(`${p.month}-01`);
    const ref = end > ctx.today && `${p.month}-01` <= ctx.today ? ctx.today : end;
    const dre = buildDre(ctx, `${p.month}-01`, end);
    p.expenses += dre.depreciation;
    p.profit = dre.netResult;
    p.mrr = mrrAt(ctx.contracts, ref);
    p.activeClients = new Set(ctx.contracts.filter((c) => contractActiveOn(c, ref)).map((c) => c.client_id)).size;
    p.delinquency = p.dueAmount ? p.overdue / p.dueAmount : null;
  }
  return [...points.values()];
}

export function expensesByCategory(ctx: FinanceContext, from: string, to: string) {
  const map = new Map<string, { name: string; value: number }>();
  for (const entry of ctx.ledger.values()) {
    const tx = entry.tx;
    if (tx.direction !== "out" || !inRange(tx.competence_date, from, to)) continue;
    if (isPassThrough(tx, ctx.categoryById)) continue;
    const cat = tx.category_id ? ctx.categoryById.get(tx.category_id) : undefined;
    if (cat?.dre_group === "investment") continue;
    const amount = competenceAmount(entry);
    if (!amount) continue;
    const key = cat?.id ?? "none";
    const row = map.get(key) ?? { name: cat?.name ?? "Sem categoria", value: 0 };
    row.value += amount;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

export function revenueByClient(ctx: FinanceContext, from: string, to: string) {
  const map = new Map<string, { clientId: string | null; name: string; value: number }>();
  let total = 0;
  for (const entry of ctx.ledger.values()) {
    const tx = entry.tx;
    if (tx.direction !== "in" || !inRange(tx.competence_date, from, to)) continue;
    if (isPassThrough(tx, ctx.categoryById)) continue;
    const amount = competenceAmount(entry);
    if (!amount) continue;
    total += amount;
    const key = tx.client_id ?? "none";
    const row = map.get(key) ?? {
      clientId: tx.client_id,
      name: tx.client_id ? ctx.clientById.get(tx.client_id)?.company_name ?? "Cliente" : "Sem cliente",
      value: 0,
    };
    row.value += amount;
    map.set(key, row);
  }
  return [...map.values()]
    .map((r) => ({ ...r, share: total ? r.value / total : 0 }))
    .sort((a, b) => b.value - a.value);
}

/** Custo mensal de um colaborador (remuneração base + benefícios). */
export function personMonthlyCost(ctx: FinanceContext, personId: string): number {
  const comp = ctx.compensation.find((c) => c.person_id === personId);
  return comp ? comp.base_pay_cents + comp.benefits_cents : 0;
}

export interface ClientProfitability {
  clientId: string;
  name: string;
  revenue: number;
  directCosts: number;
  teamCost: number;
  profit: number;
  margin: number | null;
  share: number;
}

/**
 * Rentabilidade por cliente no período:
 *   receita (competência) − custos diretos vinculados ao cliente − custo da equipe alocada.
 * Custo da equipe: custo mensal de cada pessoa × meses do período × (horas alocadas ao cliente ÷ horas alocadas da pessoa).
 * Sem horas informadas, o custo é dividido igualmente entre os clientes da pessoa.
 */
export function clientProfitability(ctx: FinanceContext, from: string, to: string): ClientProfitability[] {
  const months = monthsBetween(from, to).length;
  const revenue = new Map<string, number>();
  const direct = new Map<string, number>();
  let totalRevenue = 0;
  for (const entry of ctx.ledger.values()) {
    const tx = entry.tx;
    if (!tx.client_id || !inRange(tx.competence_date, from, to)) continue;
    if (isPassThrough(tx, ctx.categoryById)) continue;
    const amount = competenceAmount(entry);
    if (tx.direction === "in") {
      revenue.set(tx.client_id, (revenue.get(tx.client_id) ?? 0) + amount);
      totalRevenue += amount;
    } else {
      direct.set(tx.client_id, (direct.get(tx.client_id) ?? 0) + amount);
    }
  }
  const team = new Map<string, number>();
  const byPerson = new Map<string, typeof ctx.assignments>();
  for (const a of ctx.assignments) {
    const list = byPerson.get(a.person_id) ?? [];
    list.push(a);
    byPerson.set(a.person_id, list);
  }
  for (const [personId, list] of byPerson) {
    const cost = personMonthlyCost(ctx, personId) * months;
    if (!cost) continue;
    const totalHours = list.reduce((acc, a) => acc + Number(a.monthly_hours || 0), 0);
    for (const a of list) {
      const share = totalHours > 0 ? Number(a.monthly_hours || 0) / totalHours : 1 / list.length;
      team.set(a.client_id, (team.get(a.client_id) ?? 0) + Math.round(cost * share));
    }
  }
  const ids = new Set([...revenue.keys(), ...direct.keys(), ...team.keys()]);
  return [...ids]
    .map((id) => {
      const r = revenue.get(id) ?? 0;
      const d = direct.get(id) ?? 0;
      const t = team.get(id) ?? 0;
      const profit = r - d - t;
      return {
        clientId: id,
        name: ctx.clientById.get(id)?.company_name ?? "Cliente",
        revenue: r,
        directCosts: d,
        teamCost: t,
        profit,
        margin: r ? profit / r : null,
        share: totalRevenue ? r / totalRevenue : 0,
      };
    })
    .sort((a, b) => b.profit - a.profit);
}

/** Despesas por categoria comparando dois períodos (para "quais despesas aumentaram"). */
export function expenseChanges(ctx: FinanceContext, current: { from: string; to: string }, previous: { from: string; to: string }) {
  const cur = new Map(expensesByCategory(ctx, current.from, current.to).map((r) => [r.name, r.value]));
  const prev = new Map(expensesByCategory(ctx, previous.from, previous.to).map((r) => [r.name, r.value]));
  const names = new Set([...cur.keys(), ...prev.keys()]);
  return [...names]
    .map((name) => {
      const c = cur.get(name) ?? 0;
      const p = prev.get(name) ?? 0;
      return { name, current: c, previous: p, diff: c - p, pct: p ? (c - p) / p : null };
    })
    .sort((a, b) => b.diff - a.diff);
}

/** Próximos vencimentos (a pagar e a receber). */
export function upcoming(ctx: FinanceContext, days: number, direction?: "in" | "out") {
  const until = addDays(ctx.today, days);
  return [...ctx.ledger.values()]
    .filter((e) => e.open > 0 && e.tx.due_date <= until && (!direction || e.tx.direction === direction))
    .sort((a, b) => a.tx.due_date.localeCompare(b.tx.due_date));
}
