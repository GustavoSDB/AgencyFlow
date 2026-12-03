import { addDays, diffDays } from "@/lib/dates";
import { nextRenewal, subscriptionMonthlyBRL } from "@/lib/finance/schedule";
import type { ClientAssignment, Compensation, Department, Person, Subscription, TimeEntry } from "@/lib/types";

// ----------------------------------------------------------------------
// Ferramentas e assinaturas
// ----------------------------------------------------------------------
export function activeSubscriptions(subs: Subscription[]) {
  return subs.filter((s) => s.status === "active" || s.status === "trial");
}

export function subscriptionsSummary(subs: Subscription[], today: string, renewalWindowDays = 30) {
  const active = activeSubscriptions(subs);
  const monthly = active.reduce((acc, s) => acc + subscriptionMonthlyBRL(s), 0);
  const upcoming = active
    .map((s) => ({ sub: s, next: nextRenewal(s, today) }))
    .filter((r) => r.next <= addDays(today, renewalWindowDays))
    .sort((a, b) => a.next.localeCompare(b.next));
  const lowUsage = active.filter((s) => s.usage_level === "low" || (s.seats > 0 && s.seats_used / s.seats < 0.5));
  const freeSeats = active.reduce((acc, s) => acc + Math.max(s.seats - s.seats_used, 0), 0);
  // possíveis redundâncias: mais de uma assinatura ativa na mesma categoria
  const byCategory = new Map<string, Subscription[]>();
  for (const s of active) {
    const key = s.category.trim().toLowerCase();
    byCategory.set(key, [...(byCategory.get(key) ?? []), s]);
  }
  const redundant = [...byCategory.values()].filter((list) => list.length > 1);
  return { monthly, annual: monthly * 12, upcoming, lowUsage, freeSeats, redundant, activeCount: active.length };
}

// ----------------------------------------------------------------------
// Pessoas: custos e capacidade
// ----------------------------------------------------------------------
export function personCost(comp: Compensation | undefined) {
  if (!comp) return 0;
  return comp.base_pay_cents + comp.benefits_cents;
}

export function teamCosts(people: Person[], compensation: Compensation[], departments: Department[]) {
  const compBy = new Map(compensation.map((c) => [c.person_id, c]));
  const active = people.filter((p) => p.status !== "terminated");
  const byDepartment = new Map<string, { name: string; cost: number; headcount: number }>();
  let total = 0;
  for (const p of active) {
    const cost = personCost(compBy.get(p.id));
    total += cost;
    const dep = departments.find((d) => d.id === p.department_id);
    const key = dep?.id ?? "none";
    const row = byDepartment.get(key) ?? { name: dep?.name ?? "Sem departamento", cost: 0, headcount: 0 };
    row.cost += cost;
    row.headcount += 1;
    byDepartment.set(key, row);
  }
  return { total, byDepartment: [...byDepartment.values()].sort((a, b) => b.cost - a.cost), headcount: active.length };
}

/**
 * Capacidade: horas mensais disponíveis (capacidade semanal × 4,33) versus horas alocadas a clientes.
 * Acima de 100% = sobrecarga; abaixo de 60% = capacidade ociosa.
 */
export function capacity(people: Person[], assignments: ClientAssignment[], entries: TimeEntry[] = [], month?: string) {
  return people
    .filter((p) => p.status !== "terminated")
    .map((p) => {
      const available = Number(p.weekly_capacity_hours) * 4.33;
      const list = assignments.filter((a) => a.person_id === p.id);
      const allocated = list.reduce((acc, a) => acc + Number(a.monthly_hours || 0), 0);
      const logged = month
        ? entries.filter((e) => e.person_id === p.id && e.date.startsWith(month)).reduce((acc, e) => acc + Number(e.hours), 0)
        : 0;
      const load = available > 0 ? allocated / available : null;
      return {
        person: p,
        clients: list.length,
        available: Math.round(available),
        allocated,
        logged,
        load,
        level: load === null ? "unknown" : load > 1 ? "overloaded" : load < 0.6 ? "idle" : "balanced",
      } as const;
    });
}

/** Dias até uma data (negativo = já passou). */
export function daysUntil(today: string, date: string | null | undefined): number | null {
  return date ? diffDays(date, today) : null;
}
