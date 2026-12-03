/**
 * Valores monetários são SEMPRE centavos inteiros (number seguro até 2^53).
 * Nunca use float para somar dinheiro: converta para centavos na entrada.
 */

// signDisplay "negative": nunca mostra "-R$ 0,00" para zero negativo ou valores que arredondam para zero
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", signDisplay: "negative" });
const brlCompact = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
  signDisplay: "negative",
});

export function formatBRL(cents: number | null | undefined, opts: { compact?: boolean; signed?: boolean } = {}): string {
  const value = (cents ?? 0) / 100;
  const text = opts.compact ? brlCompact.format(value) : brl.format(value);
  if (opts.signed && (cents ?? 0) > 0) return `+${text}`;
  return text;
}

export function formatCurrency(cents: number, currency: string): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(cents / 100);
}

/**
 * Converte texto digitado pelo usuário em centavos.
 * Aceita "1.234,56", "1234,56", "1234.56", "R$ 1.234", "-50,5".
 * Retorna NaN para entradas inválidas.
 */
export function toCents(input: string | number | null | undefined): number {
  if (input === null || input === undefined) return NaN;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return NaN;
    return Math.round(input * 100);
  }
  let s = input.trim().replace(/R\$\s?/i, "").replace(/\s/g, "");
  if (!s) return NaN;
  const negative = s.startsWith("-");
  s = s.replace(/^[-+]/, "");
  if (!/^[\d.,]+$/.test(s)) return NaN;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let intPart: string;
  let decPart = "";
  if (lastComma > -1 && lastComma > lastDot) {
    // vírgula é o separador decimal (padrão brasileiro)
    intPart = s.slice(0, lastComma).replace(/\./g, "");
    decPart = s.slice(lastComma + 1);
  } else if (lastDot > -1 && lastComma === -1) {
    // apenas pontos: decimal se houver 1-2 dígitos após o último ponto e um único ponto
    const after = s.slice(lastDot + 1);
    const dots = (s.match(/\./g) ?? []).length;
    if (dots === 1 && after.length > 0 && after.length <= 2) {
      intPart = s.slice(0, lastDot);
      decPart = after;
    } else {
      intPart = s.replace(/\./g, "");
    }
  } else if (lastDot > lastComma && lastComma > -1) {
    // formato 1,234.56
    intPart = s.slice(0, lastDot).replace(/,/g, "");
    decPart = s.slice(lastDot + 1);
  } else {
    intPart = s;
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(decPart) || decPart.length > 2) return NaN;
  const cents = Number(intPart || "0") * 100 + Number((decPart + "00").slice(0, 2));
  return negative ? -cents : cents;
}

/** Valor em centavos -> texto editável "1234,56" */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const s = `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}

export function sumCents(values: Array<number | null | undefined>): number {
  let total = 0;
  for (const v of values) total += v ?? 0;
  return total;
}

/** Divide um total em N parcelas inteiras; a diferença de centavos vai para as primeiras parcelas. */
export function splitCents(total: number, parts: number): number[] {
  if (parts <= 0) throw new Error("Quantidade de parcelas inválida");
  const base = Math.floor(total / parts);
  const remainder = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** Aplica percentual (ex.: 15 = 15%) com arredondamento comercial. */
export function percentOf(cents: number, percent: number): number {
  return Math.round((cents * percent) / 100);
}

/** Converte valor em moeda estrangeira (centavos) para centavos de R$. */
export function convertToBRL(amountCents: number, fxRate: number): number {
  return Math.round(amountCents * fxRate);
}

export function ratio(part: number, whole: number): number | null {
  if (!whole) return null;
  return part / whole;
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    signDisplay: "negative",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(value);
}
