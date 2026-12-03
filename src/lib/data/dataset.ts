import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createContext, type FinanceContext, type FinanceDataset } from "@/lib/finance/dataset";
import { listOrg } from "./fetch";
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

/**
 * Carrega os dados da organização para os cálculos.
 * Com o cliente do usuário, o RLS filtra o que ele pode ver (ex.: remunerações).
 */
export async function loadDataset(supabase: ServerSupabase | SupabaseClient, orgId: string, today: string): Promise<FinanceDataset> {
  const sb = supabase as ServerSupabase;
  const [
    accounts,
    categories,
    transactions,
    settlements,
    transfers,
    clients,
    contracts,
    people,
    compensation,
    assignments,
    subscriptions,
    equipment,
    goals,
    budgets,
  ] = await Promise.all([
    listOrg<FinancialAccount>(sb, "financial_accounts", orgId),
    listOrg<Category>(sb, "categories", orgId, "name"),
    listOrg<Transaction>(sb, "transactions", orgId, "due_date"),
    listOrg<Settlement>(sb, "settlements", orgId, "paid_at"),
    listOrg<Transfer>(sb, "transfers", orgId, "date"),
    listOrg<Client>(sb, "clients", orgId, "company_name"),
    listOrg<Contract>(sb, "contracts", orgId),
    listOrg<Person>(sb, "people", orgId, "full_name"),
    listOrg<Compensation>(sb, "people_compensation", orgId, "person_id"),
    listOrg<ClientAssignment>(sb, "client_assignments", orgId),
    listOrg<Subscription>(sb, "subscriptions", orgId, "name"),
    listOrg<Equipment>(sb, "equipment", orgId, "asset_code"),
    listOrg<Goal>(sb, "goals", orgId),
    listOrg<Budget>(sb, "budgets", orgId, "id"),
  ]);
  return {
    today,
    accounts,
    categories,
    transactions,
    settlements,
    transfers,
    clients,
    contracts,
    people,
    compensation,
    assignments,
    subscriptions,
    equipment,
    goals,
    budgets,
  };
}

export async function loadFinanceContext(supabase: ServerSupabase | SupabaseClient, orgId: string, today: string): Promise<FinanceContext> {
  return createContext(await loadDataset(supabase, orgId, today));
}
