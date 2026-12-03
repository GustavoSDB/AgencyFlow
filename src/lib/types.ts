/** Tipos das linhas do banco (espelham as migrations em supabase/migrations). */

export type Role = "owner" | "admin" | "finance" | "manager" | "collaborator";
export type Direction = "in" | "out";
export type TxStatus = "planned" | "pending" | "partial" | "paid" | "canceled" | "renegotiated";
/** Situação exibida: inclui "overdue", derivada do vencimento */
export type EffectiveStatus = TxStatus | "overdue";

export interface Organization {
  id: string;
  name: string;
  app_name: string;
  logo_url: string | null;
  primary_color: string;
  document: string | null;
  is_demo: boolean;
  timezone: string;
  payment_instructions: string | null;
  settings: Record<string, unknown>;
  created_at: string;
}

export interface Membership {
  id: string;
  org_id: string;
  user_id: string;
  role: Role;
  permissions: Record<string, boolean>;
  person_id: string | null;
  active: boolean;
  created_at: string;
}

export type AccountType = "bank" | "wallet" | "cash" | "reserve" | "investment" | "credit_card";

export interface FinancialAccount {
  id: string;
  org_id: string;
  name: string;
  type: AccountType;
  institution: string | null;
  opening_balance_cents: number;
  opening_date: string;
  include_in_balance: boolean;
  active: boolean;
  color: string | null;
  notes: string | null;
}

export type DreGroup =
  | "revenue"
  | "other_revenue"
  | "deduction"
  | "direct_cost"
  | "operating"
  | "administrative"
  | "financial"
  | "investment";

export interface Category {
  id: string;
  org_id: string;
  kind: Direction;
  name: string;
  dre_group: DreGroup;
  is_fixed: boolean;
  is_personnel: boolean;
  is_tools: boolean;
  is_pass_through: boolean;
  system_key: string | null;
  active: boolean;
}

export type TxSource =
  | "manual"
  | "contract"
  | "recurring_rule"
  | "subscription"
  | "payroll"
  | "equipment"
  | "renegotiation"
  | "import"
  | "demo";

export interface Transaction {
  id: string;
  org_id: string;
  direction: Direction;
  description: string;
  category_id: string | null;
  client_id: string | null;
  contract_id: string | null;
  person_id: string | null;
  subscription_id: string | null;
  equipment_id: string | null;
  recurring_rule_id: string | null;
  supplier: string | null;
  amount_cents: number;
  competence_date: string;
  due_date: string;
  status: TxStatus;
  payment_method: string | null;
  account_id: string | null;
  responsible_person_id: string | null;
  is_pass_through: boolean;
  source: TxSource;
  recurrence_key: string | null;
  renegotiated_from: string | null;
  notes: string | null;
  canceled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
}

export interface Settlement {
  id: string;
  org_id: string;
  transaction_id: string;
  account_id: string;
  amount_cents: number;
  paid_at: string;
  method: string | null;
  notes: string | null;
  reconciled: boolean;
  reconciled_at: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface Transfer {
  id: string;
  org_id: string;
  from_account_id: string;
  to_account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
  reconciled: boolean;
  reversed_at: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface RecurringRule {
  id: string;
  org_id: string;
  direction: Direction;
  description: string;
  category_id: string | null;
  supplier: string | null;
  client_id: string | null;
  person_id: string | null;
  amount_cents: number;
  frequency: "monthly" | "yearly";
  day_of_month: number;
  month_of_year: number | null;
  start_date: string;
  end_date: string | null;
  account_id: string | null;
  payment_method: string | null;
  active: boolean;
  notes: string | null;
}

export interface Budget {
  id: string;
  org_id: string;
  category_id: string;
  monthly_limit_cents: number;
}

export type GoalType =
  | "revenue_monthly"
  | "profit_monthly"
  | "emergency_reserve"
  | "working_capital"
  | "equipment_investment"
  | "growth_clients"
  | "growth_mrr"
  | "expense_reduction";

export interface Goal {
  id: string;
  org_id: string;
  type: GoalType;
  name: string;
  target_cents: number;
  start_date: string | null;
  end_date: string | null;
  account_id: string | null;
  notes: string | null;
}

export interface AllocationRule {
  id: string;
  org_id: string;
  name: string;
  percent: number;
  account_id: string | null;
  position: number;
}

export type ClientStatus = "active" | "negotiating" | "inactive" | "suspended" | "ended";

export interface Client {
  id: string;
  org_id: string;
  company_name: string;
  contact_name: string | null;
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  segment: string | null;
  status: ClientStatus;
  start_date: string | null;
  end_date: string | null;
  due_day: number | null;
  payment_method: string | null;
  account_manager_id: string | null;
  notes: string | null;
  billing_paused: boolean;
  billing_pause_reason: string | null;
  negotiation_status: "none" | "negotiating" | "disputed";
  contact_opt_out: boolean;
  preferred_channel: "whatsapp" | "email" | "phone";
  created_at: string;
}

export interface ClientInteraction {
  id: string;
  org_id: string;
  client_id: string;
  type: "note" | "call" | "meeting" | "email" | "whatsapp" | "billing" | "system";
  content: string;
  occurred_at: string;
  created_by: string | null;
}

export type ContractStatus = "draft" | "active" | "suspended" | "canceled" | "ended";

export interface Contract {
  id: string;
  org_id: string;
  client_id: string;
  title: string;
  type: "recurring" | "one_time";
  services: string[];
  category_id: string | null;
  amount_cents: number;
  installments: number;
  start_date: string;
  end_date: string | null;
  billing_start_date: string | null;
  due_day: number;
  payment_method: string | null;
  account_id: string | null;
  adjustment_index: string | null;
  next_adjustment_date: string | null;
  auto_renew: boolean;
  renewal_notice_days: number;
  status: ContractStatus;
  canceled_at: string | null;
  cancel_reason: string | null;
  notes: string | null;
  created_at: string;
}

export interface ContractEvent {
  id: string;
  org_id: string;
  contract_id: string;
  type: "created" | "amendment" | "adjustment" | "renewal" | "value_change" | "status_change" | "cancellation";
  description: string | null;
  old_amount_cents: number | null;
  new_amount_cents: number | null;
  old_end_date: string | null;
  new_end_date: string | null;
  effective_date: string | null;
  created_at: string;
}

export interface DocumentRow {
  id: string;
  org_id: string;
  entity_type: string;
  entity_id: string;
  kind: string;
  name: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
}

export interface Department {
  id: string;
  org_id: string;
  name: string;
}

export type EmploymentType = "clt" | "pj" | "freelancer" | "intern" | "partner";

export interface Person {
  id: string;
  org_id: string;
  user_id: string | null;
  full_name: string;
  role_title: string | null;
  department_id: string | null;
  phone: string | null;
  email: string | null;
  hire_date: string | null;
  termination_date: string | null;
  employment_type: EmploymentType;
  skills: string[];
  status: "active" | "vacation" | "leave" | "terminated";
  weekly_capacity_hours: number;
  notes: string | null;
}

export interface Compensation {
  person_id: string;
  org_id: string;
  base_pay_cents: number;
  pay_day: number;
  benefits_cents: number;
  benefits_description: string | null;
  payment_info_encrypted: string | null;
  generate_payroll: boolean;
  payroll_start_date: string | null;
}

export interface CompensationHistory {
  id: string;
  person_id: string;
  base_pay_cents: number;
  benefits_cents: number;
  effective_date: string;
  reason: string | null;
  created_at: string;
}

export interface TimeOff {
  id: string;
  org_id: string;
  person_id: string;
  type: "vacation" | "absence" | "sick_leave" | "day_off" | "other";
  start_date: string;
  end_date: string;
  status: "requested" | "approved" | "rejected";
  notes: string | null;
}

export interface TimeEntry {
  id: string;
  org_id: string;
  person_id: string;
  client_id: string | null;
  date: string;
  hours: number;
  description: string | null;
}

export interface ClientAssignment {
  id: string;
  org_id: string;
  person_id: string;
  client_id: string;
  role: string | null;
  monthly_hours: number;
}

export type EquipmentStatus =
  | "available"
  | "in_use"
  | "loaned"
  | "maintenance"
  | "damaged"
  | "lost"
  | "sold"
  | "discarded";

export interface Equipment {
  id: string;
  org_id: string;
  asset_code: string;
  name: string;
  category: string;
  brand: string | null;
  model: string | null;
  serial_number: string | null;
  acquired_at: string | null;
  acquisition_cents: number;
  warranty_until: string | null;
  useful_life_months: number;
  residual_percent: number;
  condition: "new" | "good" | "fair" | "poor";
  location: string | null;
  responsible_person_id: string | null;
  status: EquipmentStatus;
  maintenance_interval_days: number | null;
  next_maintenance_at: string | null;
  purchase_transaction_id: string | null;
  notes: string | null;
}

export interface EquipmentMaintenance {
  id: string;
  equipment_id: string;
  date: string;
  type: "preventive" | "corrective";
  description: string;
  provider: string | null;
  cost_cents: number;
  transaction_id: string | null;
}

export interface EquipmentLoan {
  id: string;
  equipment_id: string;
  person_id: string | null;
  borrower_name: string | null;
  loaned_at: string;
  due_back_at: string | null;
  returned_at: string | null;
  notes: string | null;
}

export interface Subscription {
  id: string;
  org_id: string;
  name: string;
  category: string;
  vendor: string | null;
  plan: string | null;
  amount_cents: number;
  currency: "BRL" | "USD" | "EUR";
  fx_rate: number;
  billing_cycle: "monthly" | "quarterly" | "yearly";
  next_renewal_at: string;
  seats: number;
  seats_used: number;
  user_person_ids: string[];
  payment_method: string | null;
  account_id: string | null;
  category_id: string | null;
  responsible_person_id: string | null;
  status: "active" | "trial" | "paused" | "canceled";
  usage_level: "high" | "medium" | "low";
  generate_expenses: boolean;
  canceled_at: string | null;
  notes: string | null;
  created_at: string;
}

export type BillingTone = "cordial" | "formal" | "consultivo" | "humanizado" | "objetivo";

export interface BillingSettings {
  org_id: string;
  enabled: boolean;
  mode: "simulation" | "api";
  require_approval: boolean;
  business_hours_start: string;
  business_hours_end: string;
  skip_weekends: boolean;
  skip_holidays: boolean;
  max_messages_per_client_week: number;
  min_hours_between_messages: number;
  tone: BillingTone;
  use_ai_personalization: boolean;
  sender_name: string | null;
}

export interface BillingStep {
  id: string;
  org_id: string;
  name: string;
  offset_days: number;
  template: string;
  wa_template_name: string | null;
  wa_template_language: string;
  handoff_to_human: boolean;
  active: boolean;
  position: number;
}

export type MessageStatus =
  | "scheduled"
  | "awaiting_approval"
  | "approved"
  | "sending"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "canceled"
  | "simulated"
  | "handed_off"
  | "manual_sent";

export interface BillingMessage {
  id: string;
  org_id: string;
  client_id: string;
  transaction_id: string;
  step_id: string | null;
  step_name: string | null;
  offset_days: number | null;
  scheduled_for: string;
  status: MessageStatus;
  phone: string | null;
  body: string;
  idempotency_key: string;
  provider_message_id: string | null;
  error: string | null;
  cancel_reason: string | null;
  attempts: number;
  approved_by: string | null;
  approved_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Holiday {
  id: string;
  org_id: string | null;
  date: string;
  name: string;
}

export interface NotificationRow {
  id: string;
  org_id: string;
  type: string;
  severity: "info" | "success" | "warning" | "danger";
  title: string;
  body: string | null;
  link: string | null;
  required_perm: string | null;
  user_id: string | null;
  dedupe_key: string;
  created_at: string;
}

export interface NotificationSetting {
  org_id: string;
  type: string;
  enabled: boolean;
  lead_days: number;
}

export interface AuditLog {
  id: number;
  org_id: string;
  user_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
}

/** Retorno padrão das server actions */
export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };
