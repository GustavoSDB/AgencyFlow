import type {
  Category,
  Client,
  Contract,
  Equipment,
  FinancialAccount,
  Settlement,
  Subscription,
  Transaction,
  Transfer,
} from "@/lib/types";
import { createContext, emptyDataset, type FinanceDataset } from "@/lib/finance/dataset";

let seq = 0;
const id = (p: string) => `${p}-${++seq}`;
export const ORG = "org-1";

export function account(over: Partial<FinancialAccount> = {}): FinancialAccount {
  return {
    id: id("acc"),
    org_id: ORG,
    name: "Banco",
    type: "bank",
    institution: null,
    opening_balance_cents: 0,
    opening_date: "2026-01-01",
    include_in_balance: true,
    active: true,
    color: null,
    notes: null,
    ...over,
  };
}

export function category(over: Partial<Category> = {}): Category {
  return {
    id: id("cat"),
    org_id: ORG,
    kind: "out",
    name: "Categoria",
    dre_group: "operating",
    is_fixed: false,
    is_personnel: false,
    is_tools: false,
    is_pass_through: false,
    system_key: null,
    active: true,
    ...over,
  };
}

export function tx(over: Partial<Transaction> = {}): Transaction {
  return {
    id: id("tx"),
    org_id: ORG,
    direction: "in",
    description: "Lançamento",
    category_id: null,
    client_id: null,
    contract_id: null,
    person_id: null,
    subscription_id: null,
    equipment_id: null,
    recurring_rule_id: null,
    supplier: null,
    amount_cents: 100_000,
    competence_date: "2026-12-01",
    due_date: "2026-12-10",
    status: "pending",
    payment_method: null,
    account_id: null,
    responsible_person_id: null,
    is_pass_through: false,
    source: "manual",
    recurrence_key: null,
    renegotiated_from: null,
    notes: null,
    canceled_at: null,
    cancel_reason: null,
    created_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

export function settlement(t: Transaction, acc: FinancialAccount, amount: number, paidAt: string, over: Partial<Settlement> = {}): Settlement {
  return {
    id: id("st"),
    org_id: ORG,
    transaction_id: t.id,
    account_id: acc.id,
    amount_cents: amount,
    paid_at: paidAt,
    method: "pix",
    notes: null,
    reconciled: false,
    reconciled_at: null,
    reversed_at: null,
    reversal_reason: null,
    created_at: `${paidAt}T12:00:00Z`,
    ...over,
  };
}

export function transfer(from: FinancialAccount, to: FinancialAccount, amount: number, date: string, over: Partial<Transfer> = {}): Transfer {
  return {
    id: id("tr"),
    org_id: ORG,
    from_account_id: from.id,
    to_account_id: to.id,
    amount_cents: amount,
    date,
    description: null,
    reconciled: false,
    reversed_at: null,
    reversal_reason: null,
    created_at: `${date}T12:00:00Z`,
    ...over,
  };
}

export function client(over: Partial<Client> = {}): Client {
  return {
    id: id("cli"),
    org_id: ORG,
    company_name: "Padaria Bom Pão",
    contact_name: "Maria Souza",
    document: null,
    phone: null,
    whatsapp: "11999998888",
    email: null,
    address: null,
    segment: null,
    status: "active",
    start_date: "2026-01-01",
    end_date: null,
    due_day: 10,
    payment_method: "pix",
    account_manager_id: null,
    notes: null,
    billing_paused: false,
    billing_pause_reason: null,
    negotiation_status: "none",
    contact_opt_out: false,
    preferred_channel: "whatsapp",
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

export function contract(over: Partial<Contract> = {}): Contract {
  return {
    id: id("ctr"),
    org_id: ORG,
    client_id: "cli-x",
    title: "Gestão de redes sociais",
    type: "recurring",
    services: [],
    category_id: null,
    amount_cents: 250_000,
    installments: 1,
    start_date: "2026-10-01",
    end_date: null,
    billing_start_date: null,
    due_day: 10,
    payment_method: "pix",
    account_id: null,
    adjustment_index: null,
    next_adjustment_date: null,
    auto_renew: false,
    renewal_notice_days: 30,
    status: "active",
    canceled_at: null,
    cancel_reason: null,
    notes: null,
    created_at: "2026-10-01T00:00:00Z",
    ...over,
  };
}

export function subscription(over: Partial<Subscription> = {}): Subscription {
  return {
    id: id("sub"),
    org_id: ORG,
    name: "Canva Pro",
    category: "Design",
    vendor: "Canva",
    plan: "Pro",
    amount_cents: 5_000,
    currency: "BRL",
    fx_rate: 1,
    billing_cycle: "monthly",
    next_renewal_at: "2026-12-15",
    seats: 1,
    seats_used: 1,
    user_person_ids: [],
    payment_method: "card",
    account_id: null,
    category_id: null,
    responsible_person_id: null,
    status: "active",
    usage_level: "medium",
    generate_expenses: true,
    canceled_at: null,
    notes: null,
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

export function equipment(over: Partial<Equipment> = {}): Equipment {
  return {
    id: id("eq"),
    org_id: ORG,
    asset_code: "PAT-001",
    name: "Câmera",
    category: "Câmeras",
    brand: null,
    model: null,
    serial_number: null,
    acquired_at: "2026-01-15",
    acquisition_cents: 1_200_000,
    warranty_until: null,
    useful_life_months: 60,
    residual_percent: 10,
    condition: "good",
    location: null,
    responsible_person_id: null,
    status: "in_use",
    maintenance_interval_days: null,
    next_maintenance_at: null,
    purchase_transaction_id: null,
    notes: null,
    ...over,
  };
}

export function ctx(today: string, over: Partial<FinanceDataset>) {
  return createContext({ ...emptyDataset(today), ...over });
}
