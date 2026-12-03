import { addMonths, dateForDay, formatMonthBR, maxISO, minISO, monthEnd, monthKey, monthStart } from "@/lib/dates";
import { convertToBRL, splitCents } from "@/lib/money";
import type {
  Category,
  Compensation,
  Contract,
  Person,
  RecurringRule,
  Subscription,
  TxSource,
} from "@/lib/types";

/**
 * Geração automática de lançamentos futuros.
 * Cada lançamento recebe uma `recurrence_key` determinística; o banco possui
 * UNIQUE (org_id, recurrence_key) e a gravação usa "ON CONFLICT DO NOTHING":
 * rodar a geração várias vezes NUNCA duplica títulos, e títulos cancelados
 * manualmente não são recriados.
 */

export interface TxDraft {
  org_id: string;
  direction: "in" | "out";
  description: string;
  category_id: string | null;
  client_id: string | null;
  contract_id: string | null;
  person_id: string | null;
  subscription_id: string | null;
  recurring_rule_id: string | null;
  supplier: string | null;
  amount_cents: number;
  competence_date: string;
  due_date: string;
  status: "pending";
  payment_method: string | null;
  account_id: string | null;
  source: TxSource;
  recurrence_key: string;
}

export interface ScheduleInput {
  orgId: string;
  today: string;
  horizonMonths?: number;
  contracts: Contract[];
  recurringRules: RecurringRule[];
  subscriptions: Subscription[];
  people: Person[];
  compensation: Compensation[];
  categories: Category[];
}

const CYCLE_MONTHS: Record<Subscription["billing_cycle"], number> = { monthly: 1, quarterly: 3, yearly: 12 };

function systemCategory(categories: Category[], key: string): string | null {
  return categories.find((c) => c.system_key === key)?.id ?? null;
}

function monthsFrom(startISO: string, endISO: string): string[] {
  const keys: string[] = [];
  let cur = monthStart(startISO);
  while (cur <= endISO) {
    keys.push(monthKey(cur));
    cur = addMonths(cur, 1, 1);
  }
  return keys;
}

/** Vencimento da mensalidade de um mês; se cair antes do início do contrato, passa para o mês seguinte. */
export function contractDueDate(contract: Pick<Contract, "due_day" | "start_date">, key: string): string {
  const [y, m] = key.split("-").map(Number);
  const due = dateForDay(y, m, contract.due_day);
  if (due < contract.start_date) return addMonths(due, 1, contract.due_day);
  return due;
}

export function contractDrafts(c: Contract, input: ScheduleInput, horizonEnd: string): TxDraft[] {
  if (c.status === "draft") return [];
  const category = c.category_id ?? systemCategory(input.categories, c.type === "recurring" ? "monthly_fee" : "one_time_service");
  const base = {
    org_id: input.orgId,
    direction: "in" as const,
    category_id: category,
    client_id: c.client_id,
    contract_id: c.id,
    person_id: null,
    subscription_id: null,
    recurring_rule_id: null,
    supplier: null,
    status: "pending" as const,
    payment_method: c.payment_method,
    account_id: c.account_id,
    source: "contract" as const,
  };

  if (c.type === "one_time") {
    if (c.status !== "active") return [];
    const parts = splitCents(c.amount_cents, c.installments);
    const firstKey = monthKey(maxISO(c.start_date, c.billing_start_date) ?? c.start_date);
    return parts.map((amount, i) => {
      const key = monthKey(addMonths(`${firstKey}-01`, i, 1));
      const due = contractDueDate(c, key);
      return {
        ...base,
        description: c.installments > 1 ? `${c.title} — parcela ${i + 1}/${c.installments}` : c.title,
        amount_cents: amount,
        competence_date: `${key}-01` < c.start_date ? c.start_date : `${key}-01`,
        due_date: due,
        recurrence_key: `contract:${c.id}:p${i + 1}`,
      };
    });
  }

  // recorrente: suspensos/cancelados/encerrados não geram novos meses
  if (c.status !== "active") return [];
  const start = maxISO(c.start_date, c.billing_start_date) ?? c.start_date;
  const stop = minISO(c.end_date, c.canceled_at, horizonEnd) ?? horizonEnd;
  if (stop < start) return [];
  return monthsFrom(start, stop).map((key) => ({
    ...base,
    description: `${c.title} — ${formatMonthBR(key)}`,
    amount_cents: c.amount_cents,
    competence_date: `${key}-01`,
    due_date: contractDueDate(c, key),
    recurrence_key: `contract:${c.id}:${key}`,
  }));
}

export function ruleDrafts(r: RecurringRule, input: ScheduleInput, horizonEnd: string): TxDraft[] {
  if (!r.active) return [];
  const stop = minISO(r.end_date, horizonEnd) ?? horizonEnd;
  if (stop < r.start_date) return [];
  const targetMonth = r.month_of_year ?? Number(r.start_date.slice(5, 7));
  return monthsFrom(r.start_date, stop)
    .filter((key) => r.frequency === "monthly" || Number(key.slice(5, 7)) === targetMonth)
    .map((key) => {
      const [y, m] = key.split("-").map(Number);
      let due = dateForDay(y, m, r.day_of_month);
      if (due < r.start_date) due = r.start_date;
      return {
        org_id: input.orgId,
        direction: r.direction,
        description: `${r.description} — ${formatMonthBR(key)}`,
        category_id: r.category_id,
        client_id: r.client_id,
        contract_id: null,
        person_id: r.person_id,
        subscription_id: null,
        recurring_rule_id: r.id,
        supplier: r.supplier,
        amount_cents: r.amount_cents,
        competence_date: `${key}-01`,
        due_date: due,
        status: "pending" as const,
        payment_method: r.payment_method,
        account_id: r.account_id,
        source: "recurring_rule" as const,
        recurrence_key: `rule:${r.id}:${key}`,
      };
    });
}

/** Datas de cobrança de uma assinatura a partir da data-âncora de renovação. */
export function subscriptionOccurrences(s: Pick<Subscription, "next_renewal_at" | "billing_cycle">, until: string): string[] {
  const step = CYCLE_MONTHS[s.billing_cycle];
  const day = Number(s.next_renewal_at.slice(8, 10));
  const dates: string[] = [];
  for (let i = 0; i < 240; i++) {
    const d = addMonths(s.next_renewal_at, i * step, day);
    if (d > until) break;
    dates.push(d);
  }
  return dates;
}

/** Próxima renovação a partir de hoje. */
export function nextRenewal(s: Pick<Subscription, "next_renewal_at" | "billing_cycle">, today: string): string {
  const step = CYCLE_MONTHS[s.billing_cycle];
  const day = Number(s.next_renewal_at.slice(8, 10));
  let d = s.next_renewal_at;
  for (let i = 1; d < today && i < 600; i++) d = addMonths(s.next_renewal_at, i * step, day);
  return d;
}

/** Custo mensal equivalente em R$ (anual ÷ 12, trimestral ÷ 3). */
export function subscriptionMonthlyBRL(s: Pick<Subscription, "amount_cents" | "fx_rate" | "billing_cycle">): number {
  return Math.round(convertToBRL(s.amount_cents, Number(s.fx_rate)) / CYCLE_MONTHS[s.billing_cycle]);
}

export function subscriptionDrafts(s: Subscription, input: ScheduleInput, horizonEnd: string): TxDraft[] {
  if (!s.generate_expenses || s.status === "paused" || s.status === "canceled") return [];
  if (s.amount_cents <= 0) return [];
  const amount = convertToBRL(s.amount_cents, Number(s.fx_rate));
  const category = s.category_id ?? systemCategory(input.categories, "subscriptions");
  return subscriptionOccurrences(s, horizonEnd).map((date) => ({
    org_id: input.orgId,
    direction: "out" as const,
    description: `${s.name}${s.plan ? ` (${s.plan})` : ""} — renovação ${s.billing_cycle === "monthly" ? formatMonthBR(monthKey(date)) : date.split("-").reverse().join("/")}`,
    category_id: category,
    client_id: null,
    contract_id: null,
    person_id: null,
    subscription_id: s.id,
    recurring_rule_id: null,
    supplier: s.vendor,
    amount_cents: amount,
    competence_date: monthStart(date),
    due_date: date,
    status: "pending" as const,
    payment_method: s.payment_method,
    account_id: s.account_id,
    source: "subscription" as const,
    recurrence_key: `sub:${s.id}:${date}`,
  }));
}

/**
 * Folha: competência no mês trabalhado; vencimento no dia de pagamento do mês seguinte.
 * Freelancers não geram folha automática (pagamentos avulsos por entrega).
 */
export function payrollDrafts(p: Person, comp: Compensation | undefined, input: ScheduleInput, horizonEnd: string): TxDraft[] {
  if (!comp || !comp.generate_payroll || p.employment_type === "freelancer") return [];
  if (p.status === "terminated" && !p.termination_date) return [];
  const start = maxISO(p.hire_date, comp.payroll_start_date ?? monthStart(input.today)) ?? monthStart(input.today);
  const stop = minISO(p.termination_date, horizonEnd) ?? horizonEnd;
  if (stop < start) return [];
  const payCat = systemCategory(input.categories, p.employment_type === "partner" ? "prolabore" : "payroll");
  const benefitsCat = systemCategory(input.categories, "benefits");
  const drafts: TxDraft[] = [];
  for (const key of monthsFrom(start, stop)) {
    const next = addMonths(`${key}-01`, 1, 1);
    const due = dateForDay(Number(next.slice(0, 4)), Number(next.slice(5, 7)), comp.pay_day);
    const common = {
      org_id: input.orgId,
      direction: "out" as const,
      client_id: null,
      contract_id: null,
      person_id: p.id,
      subscription_id: null,
      recurring_rule_id: null,
      supplier: p.full_name,
      competence_date: `${key}-01`,
      due_date: due,
      status: "pending" as const,
      payment_method: null,
      account_id: null,
      source: "payroll" as const,
    };
    if (comp.base_pay_cents > 0) {
      drafts.push({
        ...common,
        description: `${p.employment_type === "partner" ? "Pró-labore" : "Remuneração"} — ${p.full_name} — ${formatMonthBR(key)}`,
        category_id: payCat,
        amount_cents: comp.base_pay_cents,
        recurrence_key: `payroll:${p.id}:${key}`,
      });
    }
    if (comp.benefits_cents > 0) {
      drafts.push({
        ...common,
        description: `Benefícios — ${p.full_name} — ${formatMonthBR(key)}`,
        category_id: benefitsCat,
        amount_cents: comp.benefits_cents,
        recurrence_key: `benefits:${p.id}:${key}`,
      });
    }
  }
  return drafts;
}

export function buildSchedule(input: ScheduleInput): TxDraft[] {
  const horizonEnd = monthEnd(addMonths(input.today, input.horizonMonths ?? 3, 1));
  const compByPerson = new Map(input.compensation.map((c) => [c.person_id, c]));
  const drafts = [
    ...input.contracts.flatMap((c) => contractDrafts(c, input, horizonEnd)),
    ...input.recurringRules.flatMap((r) => ruleDrafts(r, input, horizonEnd)),
    ...input.subscriptions.flatMap((s) => subscriptionDrafts(s, input, horizonEnd)),
    ...input.people.flatMap((p) => payrollDrafts(p, compByPerson.get(p.id), input, horizonEnd)),
  ];
  // proteção extra contra chaves repetidas na mesma execução
  const seen = new Set<string>();
  return drafts.filter((d) => (seen.has(d.recurrence_key) ? false : (seen.add(d.recurrence_key), true)));
}
