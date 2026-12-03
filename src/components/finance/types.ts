import type { Category, EffectiveStatus, Settlement, Transaction } from "@/lib/types";

export interface FinanceLookups {
  categories: Array<Pick<Category, "id" | "name" | "kind" | "dre_group" | "is_pass_through" | "active">>;
  accounts: Array<{ id: string; name: string; type: string; active: boolean }>;
  clients: Array<{ id: string; name: string }>;
  people: Array<{ id: string; name: string }>;
}

export interface TxRow {
  tx: Transaction;
  paid: number;
  open: number;
  status: EffectiveStatus;
  daysOverdue: number;
  settlements: Settlement[];
  categoryName: string | null;
  counterpart: string | null;
}
