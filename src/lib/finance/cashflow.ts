import { addDays, formatDateBR, formatMonthBR, inRange, monthKey, weekStart } from "@/lib/dates";
import type { FinanceContext } from "./dataset";
import { activeSettlements, accountBalances, passThroughHeld, totalBalance } from "./ledger";

/**
 * Fluxo de caixa — regime de CAIXA.
 *  realizado = baixas efetivas (data do pagamento/recebimento)
 *  projetado = saldos em aberto pela data de vencimento
 * Transferências entre contas não entram (não alteram o caixa total).
 * Recebíveis vencidos NÃO entram na projeção (não são dinheiro disponível);
 * contas a pagar vencidas entram no primeiro dia da projeção (precisam ser pagas).
 */

export type Granularity = "day" | "week" | "month" | "year";

export interface CashflowBucket {
  key: string;
  label: string;
  realizedIn: number;
  realizedOut: number;
  projectedIn: number;
  projectedOut: number;
  net: number;
  /** saldo acumulado ao final do período */
  balance: number;
}

function bucketKey(date: string, g: Granularity): string {
  switch (g) {
    case "day":
      return date;
    case "week":
      return weekStart(date);
    case "month":
      return monthKey(date);
    case "year":
      return date.slice(0, 4);
  }
}

function bucketLabel(key: string, g: Granularity): string {
  switch (g) {
    case "day":
      return formatDateBR(key);
    case "week":
      return `Semana de ${formatDateBR(key)}`;
    case "month":
      return formatMonthBR(key);
    case "year":
      return key;
  }
}

function includedAccountIds(ctx: FinanceContext): Set<string> {
  return new Set(ctx.accounts.filter((a) => a.include_in_balance).map((a) => a.id));
}

export function buildCashflow(ctx: FinanceContext, from: string, to: string, g: Granularity): CashflowBucket[] {
  const today = ctx.today;
  const included = includedAccountIds(ctx);
  const opening = totalBalance(
    ctx.accounts,
    accountBalances(ctx.accounts, ctx.transactions, ctx.settlements, ctx.transfers, addDays(from, -1)),
  );
  const buckets = new Map<string, CashflowBucket>();
  const ensure = (date: string) => {
    const key = bucketKey(date, g);
    let b = buckets.get(key);
    if (!b) {
      b = { key, label: bucketLabel(key, g), realizedIn: 0, realizedOut: 0, projectedIn: 0, projectedOut: 0, net: 0, balance: 0 };
      buckets.set(key, b);
    }
    return b;
  };

  // garante buckets contínuos
  for (let d = from; d <= to; d = addDays(d, 1)) ensure(d);

  const txById = new Map(ctx.transactions.map((t) => [t.id, t]));
  for (const s of activeSettlements(ctx.settlements)) {
    if (!inRange(s.paid_at, from, to) || !included.has(s.account_id)) continue;
    const tx = txById.get(s.transaction_id);
    if (!tx) continue;
    const b = ensure(s.paid_at);
    if (tx.direction === "in") b.realizedIn += s.amount_cents;
    else b.realizedOut += s.amount_cents;
  }

  // transferências de/para contas fora do saldo (ex.: investimento) alteram o caixa considerado
  for (const t of ctx.transfers) {
    if (t.reversed_at || !inRange(t.date, from, to)) continue;
    const fromIn = included.has(t.from_account_id);
    const toIn = included.has(t.to_account_id);
    if (fromIn === toIn) continue;
    const b = ensure(t.date);
    if (toIn) b.realizedIn += t.amount_cents;
    else b.realizedOut += t.amount_cents;
  }

  for (const entry of ctx.ledger.values()) {
    if (entry.open <= 0) continue;
    const tx = entry.tx;
    let date = tx.due_date;
    if (date < today) {
      if (tx.direction === "in") continue; // vencido a receber: fora da projeção
      date = today; // vencido a pagar: considerado hoje
    }
    if (!inRange(date, from, to) || date < today) continue;
    const b = ensure(date);
    if (tx.direction === "in") b.projectedIn += entry.open;
    else b.projectedOut += entry.open;
  }

  const sorted = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));
  let running = opening;
  for (const b of sorted) {
    b.net = b.realizedIn - b.realizedOut + b.projectedIn - b.projectedOut;
    running += b.net;
    b.balance = running;
  }
  return sorted;
}

export interface CashProjection {
  days: number;
  until: string;
  balanceNow: number;
  ownBalanceNow: number;
  inflows: number;
  outflows: number;
  overduePayables: number;
  overdueReceivablesExcluded: number;
  projected: number;
  lowest: { date: string; balance: number };
  firstNegativeDate: string | null;
}

/** Previsão de saldo para os próximos N dias. */
export function projectCash(ctx: FinanceContext, days: number): CashProjection {
  const today = ctx.today;
  const until = addDays(today, days);
  const balanceNow = totalBalance(ctx.accounts, ctx.balances);
  const ownBalanceNow = balanceNow - passThroughHeld(ctx.transactions, ctx.settlements, ctx.categoryById);
  let inflows = 0;
  let outflows = 0;
  let overduePayables = 0;
  let overdueReceivablesExcluded = 0;
  const daily = new Map<string, number>();
  for (const entry of ctx.ledger.values()) {
    if (entry.open <= 0) continue;
    const tx = entry.tx;
    if (tx.due_date < today) {
      if (tx.direction === "in") overdueReceivablesExcluded += entry.open;
      else {
        overduePayables += entry.open;
        outflows += entry.open;
        daily.set(today, (daily.get(today) ?? 0) - entry.open);
      }
      continue;
    }
    if (tx.due_date > until) continue;
    if (tx.direction === "in") inflows += entry.open;
    else outflows += entry.open;
    daily.set(tx.due_date, (daily.get(tx.due_date) ?? 0) + (tx.direction === "in" ? entry.open : -entry.open));
  }
  let running = balanceNow;
  let lowest = { date: today, balance: balanceNow };
  let firstNegativeDate: string | null = null;
  for (let d = today; d <= until; d = addDays(d, 1)) {
    running += daily.get(d) ?? 0;
    if (running < lowest.balance) lowest = { date: d, balance: running };
    if (running < 0 && !firstNegativeDate) firstNegativeDate = d;
  }
  return {
    days,
    until,
    balanceNow,
    ownBalanceNow,
    inflows,
    outflows,
    overduePayables,
    overdueReceivablesExcluded,
    projected: balanceNow + inflows - outflows,
    lowest,
    firstNegativeDate,
  };
}

/** Série diária projetada (para o gráfico de fluxo de caixa projetado). */
export function dailyProjectionSeries(ctx: FinanceContext, days: number) {
  const buckets = buildCashflow(ctx, ctx.today, addDays(ctx.today, days), "day");
  const balanceNow = totalBalance(ctx.accounts, ctx.balances);
  // buildCashflow parte do saldo de ontem + realizado de hoje; ajusta para o saldo atual
  let running = balanceNow;
  return buckets.map((b) => {
    running += b.projectedIn - b.projectedOut;
    return { date: b.key, label: b.label, entradas: b.projectedIn, saidas: b.projectedOut, saldo: running };
  });
}
