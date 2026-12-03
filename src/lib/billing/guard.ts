import { FORBIDDEN_PATTERNS } from "./templates";

/** Valida a mensagem personalizada pela IA contra a original (valores, datas e linguagem). */
const MONEY_RE = /R\$\s?[\d.]+,\d{2}/g;
const DATE_RE = /\b\d{2}\/\d{2}\/\d{4}\b/g;

export function validatePersonalized(original: string, candidate: string): string | null {
  const text = candidate.trim();
  if (!text) return "Resposta vazia";
  if (text.length > 1200) return "Mensagem longa demais";
  const allowedMoney = new Set((original.match(MONEY_RE) ?? []).map((m) => m.replace(/\s/g, "")));
  for (const m of text.match(MONEY_RE) ?? []) {
    if (!allowedMoney.has(m.replace(/\s/g, ""))) return `Valor não presente na mensagem original: ${m}`;
  }
  const allowedDates = new Set(original.match(DATE_RE) ?? []);
  for (const d of text.match(DATE_RE) ?? []) {
    if (!allowedDates.has(d)) return `Data não presente na mensagem original: ${d}`;
  }
  for (const re of FORBIDDEN_PATTERNS) {
    if (re.test(text) && !re.test(original)) return `Expressão não permitida: ${re.source}`;
  }
  return null;
}

