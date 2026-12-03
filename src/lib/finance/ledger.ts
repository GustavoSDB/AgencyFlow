import type {
  Category,
  EffectiveStatus,
  FinancialAccount,
  Settlement,
  Transaction,
  Transfer,
} from "@/lib/types";

/** Situação consolidada de um título (receita ou despesa). */
export interface LedgerEntry {
  tx: Transaction;
  paid: number;
  /** saldo ainda em aberto (0 para cancelados/renegociados/quitados) */
  open: number;
  status: EffectiveStatus;
  lastPaidAt: string | null;
  daysOverdue: number;
}

export function activeSettlements(settlements: Settlement[]): Settlement[] {
  return settlements.filter((s) => !s.reversed_at);
}

export function groupSettlements(settlements: Settlement[]): Map<string, Settlement[]> {
  const map = new Map<string, Settlement[]>();
  for (const s of activeSettlements(settlements)) {
    const list = map.get(s.transaction_id);
    if (list) list.push(s);
    else map.set(s.transaction_id, [s]);
  }
  return map;
}

export function effectiveStatus(tx: Transaction, paid: number, today: string): EffectiveStatus {
  if (tx.status === "canceled" || tx.status === "renegotiated") return tx.status;
  if (paid >= tx.amount_cents) return "paid";
  if (tx.due_date < today) return "overdue";
  if (paid > 0) return "partial";
  if (tx.status === "planned") return "planned";
  return "pending";
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

export function buildLedger(transactions: Transaction[], settlements: Settlement[], today: string): Map<string, LedgerEntry> {
  const byTx = groupSettlements(settlements);
  const ledger = new Map<string, LedgerEntry>();
  for (const tx of transactions) {
    const list = byTx.get(tx.id) ?? [];
    const paid = list.reduce((acc, s) => acc + s.amount_cents, 0);
    const status = effectiveStatus(tx, paid, today);
    const closed = status === "canceled" || status === "renegotiated" || status === "paid";
    const open = closed ? 0 : Math.max(tx.amount_cents - paid, 0);
    const lastPaidAt = list.reduce<string | null>((acc, s) => (!acc || s.paid_at > acc ? s.paid_at : acc), null);
    ledger.set(tx.id, {
      tx,
      paid,
      open,
      status,
      lastPaidAt,
      daysOverdue: status === "overdue" ? daysBetween(today, tx.due_date) : 0,
    });
  }
  return ledger;
}

/**
 * Valor que conta no regime de competência:
 *  - cancelado: 0
 *  - renegociado: apenas o que já havia sido baixado (o saldo passa ao novo título)
 *  - demais: valor integral
 */
export function competenceAmount(entry: LedgerEntry): number {
  if (entry.tx.status === "canceled") return 0;
  if (entry.tx.status === "renegotiated") return entry.paid;
  return entry.tx.amount_cents;
}

export function isPassThrough(tx: Transaction, categories: Map<string, Category>): boolean {
  if (tx.is_pass_through) return true;
  const cat = tx.category_id ? categories.get(tx.category_id) : undefined;
  return !!cat?.is_pass_through;
}

/** Saldo de cada conta (regime de caixa) até uma data (inclusive). */
export function accountBalances(
  accounts: FinancialAccount[],
  transactions: Transaction[],
  settlements: Settlement[],
  transfers: Transfer[],
  asOf?: string,
): Map<string, number> {
  const direction = new Map(transactions.map((t) => [t.id, t.direction]));
  const balances = new Map<string, number>();
  for (const a of accounts) {
    balances.set(a.id, !asOf || a.opening_date <= asOf ? a.opening_balance_cents : 0);
  }
  for (const s of activeSettlements(settlements)) {
    if (asOf && s.paid_at > asOf) continue;
    if (!balances.has(s.account_id)) continue;
    const sign = direction.get(s.transaction_id) === "in" ? 1 : -1;
    balances.set(s.account_id, (balances.get(s.account_id) ?? 0) + sign * s.amount_cents);
  }
  for (const t of transfers) {
    if (t.reversed_at) continue;
    if (asOf && t.date > asOf) continue;
    if (balances.has(t.from_account_id)) balances.set(t.from_account_id, balances.get(t.from_account_id)! - t.amount_cents);
    if (balances.has(t.to_account_id)) balances.set(t.to_account_id, balances.get(t.to_account_id)! + t.amount_cents);
  }
  return balances;
}

/** Saldo total das contas marcadas como "compõe o saldo". */
export function totalBalance(accounts: FinancialAccount[], balances: Map<string, number>): number {
  return accounts.filter((a) => a.include_in_balance).reduce((acc, a) => acc + (balances.get(a.id) ?? 0), 0);
}

/**
 * Verbas de terceiros em poder da agência (mídia paga recebida e ainda não repassada).
 * Não são dinheiro próprio: o painel as subtrai do saldo disponível.
 */
export function passThroughHeld(
  transactions: Transaction[],
  settlements: Settlement[],
  categories: Map<string, Category>,
  asOf?: string,
): number {
  const txById = new Map(transactions.map((t) => [t.id, t]));
  let held = 0;
  for (const s of activeSettlements(settlements)) {
    if (asOf && s.paid_at > asOf) continue;
    const tx = txById.get(s.transaction_id);
    if (!tx || !isPassThrough(tx, categories)) continue;
    held += tx.direction === "in" ? s.amount_cents : -s.amount_cents;
  }
  return held;
}
