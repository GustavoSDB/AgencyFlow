import { describe, expect, it } from "vitest";
import { buildSchedule, nextRenewal, subscriptionMonthlyBRL, type ScheduleInput } from "@/lib/finance/schedule";
import { category, contract, subscription } from "./factories";
import type { Compensation, Person } from "@/lib/types";

const cats = [
  category({ kind: "in", name: "Mensalidades", system_key: "monthly_fee", dre_group: "revenue" }),
  category({ name: "Assinaturas", system_key: "subscriptions" }),
  category({ name: "Salários", system_key: "payroll" }),
  category({ name: "Benefícios", system_key: "benefits" }),
];

function input(over: Partial<ScheduleInput>): ScheduleInput {
  return {
    orgId: "org-1",
    today: "2026-12-03",
    horizonMonths: 2,
    contracts: [],
    recurringRules: [],
    subscriptions: [],
    people: [],
    compensation: [],
    categories: cats,
    ...over,
  };
}

describe("geração automática de lançamentos", () => {
  it("contrato mensal gera contas a receber até o horizonte, com chaves únicas", () => {
    const c = contract({ start_date: "2026-11-15", due_day: 10 });
    const drafts = buildSchedule(input({ contracts: [c] }));
    expect(drafts.map((d) => d.recurrence_key)).toEqual([
      `contract:${c.id}:2026-11`,
      `contract:${c.id}:2026-12`,
      `contract:${c.id}:2027-01`,
      `contract:${c.id}:2027-02`,
    ]);
    // primeiro vencimento cairia antes do início: passa para o mês seguinte
    expect(drafts[0].due_date).toBe("2026-12-10");
    expect(drafts[1].due_date).toBe("2026-12-10");
    expect(drafts.every((d) => d.direction === "in" && d.amount_cents === 250_000)).toBe(true);
  });

  it("é idempotente: gerar duas vezes produz as mesmas chaves", () => {
    const c = contract({ start_date: "2026-12-01" });
    const a = buildSchedule(input({ contracts: [c] })).map((d) => d.recurrence_key);
    const b = buildSchedule(input({ contracts: [c] })).map((d) => d.recurrence_key);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
  });

  it("respeita a data de início do faturamento e o cancelamento", () => {
    const c = contract({ start_date: "2025-01-01", billing_start_date: "2026-12-01", canceled_at: "2027-01-20", status: "active" });
    const keys = buildSchedule(input({ contracts: [c] })).map((d) => d.recurrence_key.split(":")[2]);
    expect(keys).toEqual(["2026-12", "2027-01"]);
    const suspended = contract({ status: "suspended" });
    expect(buildSchedule(input({ contracts: [suspended] }))).toHaveLength(0);
  });

  it("contrato pontual gera parcelas que somam o total", () => {
    const c = contract({ type: "one_time", amount_cents: 1_000_000, installments: 3, start_date: "2026-12-01", due_day: 5 });
    const drafts = buildSchedule(input({ contracts: [c] }));
    expect(drafts).toHaveLength(3);
    expect(drafts.reduce((a, d) => a + d.amount_cents, 0)).toBe(1_000_000);
    expect(drafts.map((d) => d.due_date)).toEqual(["2026-12-05", "2027-01-05", "2027-02-05"]);
  });

  it("assinatura anual em dólar gera uma despesa convertida por renovação", () => {
    const s = subscription({ amount_cents: 24_000, currency: "USD", fx_rate: 5.5, billing_cycle: "yearly", next_renewal_at: "2027-01-20" });
    const drafts = buildSchedule(input({ subscriptions: [s] }));
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ amount_cents: 132_000, due_date: "2027-01-20", direction: "out" });
    expect(subscriptionMonthlyBRL(s)).toBe(11_000);
    expect(nextRenewal({ next_renewal_at: "2025-03-31", billing_cycle: "monthly" }, "2026-12-03")).toBe("2026-12-31");
  });

  it("assinaturas pausadas ou canceladas não geram despesas", () => {
    expect(buildSchedule(input({ subscriptions: [subscription({ status: "paused" }), subscription({ status: "canceled" })] }))).toHaveLength(0);
  });

  it("folha gera remuneração e benefícios com vencimento no mês seguinte; freelancer não gera", () => {
    const p: Person = {
      id: "p1", org_id: "org-1", user_id: null, full_name: "Ana Lima", role_title: null, department_id: null, phone: null,
      email: null, hire_date: "2026-06-01", termination_date: null, employment_type: "clt", skills: [], status: "active",
      weekly_capacity_hours: 40, notes: null,
    };
    const comp: Compensation = {
      person_id: "p1", org_id: "org-1", base_pay_cents: 400_000, pay_day: 5, benefits_cents: 60_000, benefits_description: null,
      payment_info_encrypted: null, generate_payroll: true, payroll_start_date: "2026-12-01",
    };
    const drafts = buildSchedule(input({ people: [p, { ...p, id: "p2", employment_type: "freelancer" }], compensation: [comp, { ...comp, person_id: "p2" }] }));
    expect(drafts.filter((d) => d.person_id === "p2")).toHaveLength(0);
    const dec = drafts.filter((d) => d.competence_date === "2026-12-01");
    expect(dec.map((d) => d.recurrence_key).sort()).toEqual(["benefits:p1:2026-12", "payroll:p1:2026-12"]);
    expect(dec[0].due_date).toBe("2027-01-05");
  });
});
