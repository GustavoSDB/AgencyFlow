/**
 * Datas de calendário trafegam como texto ISO "AAAA-MM-DD" (sem fuso).
 * O "hoje" é sempre calculado no fuso de Brasília.
 */

export const TIMEZONE = "America/Sao_Paulo";

const isoFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayISO(now: Date = new Date(), timeZone = TIMEZONE): string {
  if (timeZone === TIMEZONE) return isoFormatter.format(now);
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Partes de data/hora locais (fuso informado) de um instante. */
export function zonedParts(now: Date, timeZone = TIMEZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  return { date, hour: Number(get("hour")), minute: Number(get("minute")) };
}

/** Converte data + "HH:MM" no fuso informado para um instante UTC. */
export function zonedTimeToUtc(dateISO: string, time: string, timeZone = TIMEZONE): Date {
  const [h, m] = time.split(":").map(Number);
  const { y, mo, d } = parse(dateISO);
  const guess = new Date(Date.UTC(y, mo - 1, d, h, m || 0));
  // descobre o deslocamento do fuso naquele instante
  const local = zonedParts(guess, timeZone);
  const localAsUtc = Date.UTC(
    Number(local.date.slice(0, 4)),
    Number(local.date.slice(5, 7)) - 1,
    Number(local.date.slice(8, 10)),
    local.hour,
    local.minute,
  );
  const offset = localAsUtc - guess.getTime();
  return new Date(guess.getTime() - offset);
}

function parse(iso: string) {
  const [y, mo, d] = iso.slice(0, 10).split("-").map(Number);
  return { y, mo, d };
}

function fmt(y: number, mo: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function isValidISODate(iso: string | null | undefined): iso is string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const { y, mo, d } = parse(iso);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Dia do mês ajustado ao último dia quando o mês é mais curto (ex.: dia 31 em fevereiro). */
export function dateForDay(year: number, month: number, day: number): string {
  return fmt(year, month, Math.min(day, daysInMonth(year, month)));
}

export function addDays(iso: string, days: number): string {
  const { y, mo, d } = parse(iso);
  const dt = new Date(Date.UTC(y, mo - 1, d + days));
  return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonths(iso: string, months: number, keepDay?: number): string {
  const { y, mo, d } = parse(iso);
  const total = y * 12 + (mo - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return dateForDay(ny, nm, keepDay ?? d);
}

export function diffDays(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  return Math.round((Date.UTC(pa.y, pa.mo - 1, pa.d) - Date.UTC(pb.y, pb.mo - 1, pb.d)) / 86_400_000);
}

/** 0 = domingo ... 6 = sábado */
export function weekday(iso: string): number {
  const { y, mo, d } = parse(iso);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

export function isWeekend(iso: string): boolean {
  const w = weekday(iso);
  return w === 0 || w === 6;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function monthEnd(iso: string): string {
  const { y, mo } = parse(iso);
  return fmt(y, mo, daysInMonth(y, mo));
}

/** Segunda-feira da semana da data. */
export function weekStart(iso: string): string {
  const w = weekday(iso);
  return addDays(iso, w === 0 ? -6 : 1 - w);
}

export function monthsBetween(fromISO: string, toISO: string): string[] {
  const keys: string[] = [];
  let cur = monthStart(fromISO);
  const end = monthStart(toISO);
  while (cur <= end) {
    keys.push(monthKey(cur));
    cur = addMonths(cur, 1, 1);
  }
  return keys;
}

export function inRange(iso: string | null | undefined, from: string, to: string): boolean {
  return !!iso && iso >= from && iso <= to;
}

export function maxISO(...dates: Array<string | null | undefined>): string | null {
  const valid = dates.filter((d): d is string => !!d);
  return valid.length ? valid.reduce((a, b) => (a > b ? a : b)) : null;
}

export function minISO(...dates: Array<string | null | undefined>): string | null {
  const valid = dates.filter((d): d is string => !!d);
  return valid.length ? valid.reduce((a, b) => (a < b ? a : b)) : null;
}

// ----------------------------------------------------------------------
// Formatação pt-BR
// ----------------------------------------------------------------------
const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function formatDateBR(iso: string | null | undefined): string {
  if (!iso) return "—";
  const { y, mo, d } = parse(iso);
  return `${String(d).padStart(2, "0")}/${String(mo).padStart(2, "0")}/${y}`;
}

export function formatDateTimeBR(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const dt = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

/** "2026-12" -> "dezembro/2026" */
export function formatMonthBR(key: string, short = false): string {
  const y = key.slice(0, 4);
  const m = Number(key.slice(5, 7));
  return short ? `${MONTHS_SHORT[m - 1]}/${y.slice(2)}` : `${MONTHS[m - 1]}/${y}`;
}

export function monthName(key: string): string {
  return MONTHS[Number(key.slice(5, 7)) - 1];
}

/** "DD/MM/AAAA" -> ISO; retorna null se inválido */
export function parseDateBR(text: string): string | null {
  const m = text.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return isValidISODate(iso) ? iso : null;
}

// ----------------------------------------------------------------------
// Períodos de filtro
// ----------------------------------------------------------------------
export type PeriodKind = "month" | "quarter" | "semester" | "year" | "custom";

export interface Period {
  kind: PeriodKind;
  from: string;
  to: string;
  label: string;
}

export function resolvePeriod(kind: PeriodKind, reference: string, from?: string, to?: string): Period {
  const { y, mo } = parse(reference);
  switch (kind) {
    case "quarter": {
      const q = Math.floor((mo - 1) / 3);
      const start = fmt(y, q * 3 + 1, 1);
      return { kind, from: start, to: monthEnd(addMonths(start, 2, 1)), label: `${q + 1}º trimestre/${y}` };
    }
    case "semester": {
      const s = mo <= 6 ? 0 : 1;
      const start = fmt(y, s * 6 + 1, 1);
      return { kind, from: start, to: monthEnd(addMonths(start, 5, 1)), label: `${s + 1}º semestre/${y}` };
    }
    case "year":
      return { kind, from: fmt(y, 1, 1), to: fmt(y, 12, 31), label: `Ano de ${y}` };
    case "custom": {
      const f = isValidISODate(from) ? from : monthStart(reference);
      const t = isValidISODate(to) && to >= f ? to : monthEnd(reference);
      return { kind, from: f, to: t, label: `${formatDateBR(f)} a ${formatDateBR(t)}` };
    }
    case "month":
    default:
      return { kind: "month", from: monthStart(reference), to: monthEnd(reference), label: formatMonthBR(monthKey(reference)) };
  }
}

/** Período imediatamente anterior, com a mesma duração em meses (para comparações). */
export function previousPeriod(p: Period): Period {
  const months = monthsBetween(p.from, p.to).length;
  const from = addMonths(p.from, -months, 1);
  const to = monthEnd(addMonths(p.from, -1, 1));
  return { kind: "custom", from, to, label: `${formatDateBR(from)} a ${formatDateBR(to)}` };
}
