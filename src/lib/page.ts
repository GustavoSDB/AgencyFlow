import { resolvePeriod, type Period, type PeriodKind } from "@/lib/dates";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function param(sp: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const v = sp[key];
  return Array.isArray(v) ? v[0] : v;
}

const KINDS: PeriodKind[] = ["month", "quarter", "semester", "year", "custom"];

/** Lê o período (periodo/ref/de/ate) da URL; padrão = mês corrente. */
export function periodFromParams(sp: Record<string, string | string[] | undefined>, today: string, fallback: PeriodKind = "month"): Period {
  const k = param(sp, "periodo") as PeriodKind | undefined;
  const kind = k && KINDS.includes(k) ? k : fallback;
  const ref = param(sp, "ref");
  const reference = ref && /^\d{4}-\d{2}-\d{2}$/.test(ref) ? ref : today;
  return resolvePeriod(kind, reference, param(sp, "de"), param(sp, "ate"));
}
