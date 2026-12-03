import { monthsBetween } from "@/lib/dates";
import type { Equipment } from "@/lib/types";

/**
 * Depreciação gerencial linear (estimativa, não substitui a contabilidade fiscal):
 *   base depreciável = custo × (1 − residual%)
 *   cota mensal      = base ÷ vida útil (meses)
 * A depreciação começa no mês seguinte ao da aquisição.
 */

const REMOVED: Equipment["status"][] = ["sold", "discarded", "lost"];

export function monthlyDepreciation(eq: Pick<Equipment, "acquisition_cents" | "residual_percent" | "useful_life_months">): number {
  const base = eq.acquisition_cents * (1 - Number(eq.residual_percent) / 100);
  return eq.useful_life_months > 0 ? base / eq.useful_life_months : 0;
}

/** Meses completos de depreciação até a data de referência. */
export function monthsDepreciated(acquiredAt: string, asOf: string, usefulLife: number): number {
  const am = Number(acquiredAt.slice(0, 4)) * 12 + Number(acquiredAt.slice(5, 7));
  const rm = Number(asOf.slice(0, 4)) * 12 + Number(asOf.slice(5, 7));
  return Math.max(0, Math.min(usefulLife, rm - am));
}

export interface AssetValuation {
  cost: number;
  accumulated: number;
  bookValue: number;
  residualFloor: number;
  monthsUsed: number;
  lifeRemainingMonths: number;
  fullyDepreciated: boolean;
}

export function valuateAsset(eq: Equipment, asOf: string): AssetValuation {
  const cost = eq.acquisition_cents;
  const residualFloor = Math.round(cost * (Number(eq.residual_percent) / 100));
  if (!eq.acquired_at || cost === 0) {
    return { cost, accumulated: 0, bookValue: REMOVED.includes(eq.status) ? 0 : cost, residualFloor, monthsUsed: 0, lifeRemainingMonths: eq.useful_life_months, fullyDepreciated: false };
  }
  const months = monthsDepreciated(eq.acquired_at, asOf, eq.useful_life_months);
  const accumulated = Math.round(monthlyDepreciation(eq) * months);
  const bookValue = REMOVED.includes(eq.status) ? 0 : Math.max(cost - accumulated, residualFloor);
  return {
    cost,
    accumulated,
    bookValue,
    residualFloor,
    monthsUsed: months,
    lifeRemainingMonths: eq.useful_life_months - months,
    fullyDepreciated: months >= eq.useful_life_months,
  };
}

/** Depreciação lançada em um intervalo (por mês de competência). */
export function depreciationInPeriod(equipment: Equipment[], from: string, to: string): number {
  const months = monthsBetween(from, to);
  let total = 0;
  for (const eq of equipment) {
    if (!eq.acquired_at || eq.acquisition_cents === 0) continue;
    const quota = monthlyDepreciation(eq);
    const startIndex = Number(eq.acquired_at.slice(0, 4)) * 12 + Number(eq.acquired_at.slice(5, 7)) + 1;
    const endIndex = startIndex + eq.useful_life_months - 1;
    for (const key of months) {
      const idx = Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
      if (idx >= startIndex && idx <= endIndex) total += quota;
    }
  }
  return Math.round(total);
}

export function patrimonySummary(equipment: Equipment[], asOf: string) {
  let cost = 0;
  let book = 0;
  let accumulated = 0;
  for (const eq of equipment) {
    if (REMOVED.includes(eq.status)) continue;
    const v = valuateAsset(eq, asOf);
    cost += v.cost;
    book += v.bookValue;
    accumulated += v.accumulated;
  }
  return { cost, book, accumulated, count: equipment.filter((e) => !REMOVED.includes(e.status)).length };
}
