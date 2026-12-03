import type {
  Budget,
  Category,
  Client,
  ClientAssignment,
  Compensation,
  Contract,
  Equipment,
  FinancialAccount,
  Goal,
  Person,
  Settlement,
  Subscription,
  Transaction,
  Transfer,
} from "@/lib/types";
import { accountBalances, buildLedger, type LedgerEntry } from "./ledger";

/** Conjunto de dados de uma organização usado pelos cálculos (puro, sem acesso ao banco). */
export interface FinanceDataset {
  today: string;
  accounts: FinancialAccount[];
  categories: Category[];
  transactions: Transaction[];
  settlements: Settlement[];
  transfers: Transfer[];
  clients: Client[];
  contracts: Contract[];
  people: Person[];
  compensation: Compensation[];
  assignments: ClientAssignment[];
  subscriptions: Subscription[];
  equipment: Equipment[];
  goals: Goal[];
  budgets: Budget[];
}

export interface FinanceContext extends FinanceDataset {
  ledger: Map<string, LedgerEntry>;
  categoryById: Map<string, Category>;
  clientById: Map<string, Client>;
  balances: Map<string, number>;
}

export function emptyDataset(today: string): FinanceDataset {
  return {
    today,
    accounts: [],
    categories: [],
    transactions: [],
    settlements: [],
    transfers: [],
    clients: [],
    contracts: [],
    people: [],
    compensation: [],
    assignments: [],
    subscriptions: [],
    equipment: [],
    goals: [],
    budgets: [],
  };
}

export function createContext(ds: FinanceDataset): FinanceContext {
  return {
    ...ds,
    ledger: buildLedger(ds.transactions, ds.settlements, ds.today),
    categoryById: new Map(ds.categories.map((c) => [c.id, c])),
    clientById: new Map(ds.clients.map((c) => [c.id, c])),
    balances: accountBalances(ds.accounts, ds.transactions, ds.settlements, ds.transfers),
  };
}
