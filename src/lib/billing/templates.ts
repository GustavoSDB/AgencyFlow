import { formatDateBR, formatMonthBR, monthKey } from "@/lib/dates";
import { formatBRL } from "@/lib/money";

export interface TemplateVars {
  nome: string;
  data: string; // DD/MM/AAAA
  mes: string; // "dezembro/2026"
  valor: string; // "R$ 1.500,00"
  dadosPagamento: string;
  empresa: string;
}

export const PLACEHOLDERS: Array<{ token: string; description: string }> = [
  { token: "[nome]", description: "Nome do responsável (ou da empresa cliente)" },
  { token: "[data]", description: "Data de vencimento (DD/MM/AAAA)" },
  { token: "[mês]", description: "Mês de referência da mensalidade" },
  { token: "[valor]", description: "Valor em aberto" },
  { token: "[dados de pagamento]", description: "Dados de pagamento definidos nas configurações" },
  { token: "[empresa]", description: "Nome da sua agência" },
];

export function buildVars(input: {
  contactName: string | null;
  companyName: string;
  dueDate: string;
  competenceDate: string;
  openCents: number;
  paymentInstructions: string | null;
  orgName: string;
}): TemplateVars {
  const firstName = input.contactName?.trim().split(/\s+/)[0];
  return {
    nome: firstName || input.companyName,
    data: formatDateBR(input.dueDate),
    mes: formatMonthBR(monthKey(input.competenceDate)),
    valor: formatBRL(input.openCents),
    dadosPagamento: input.paymentInstructions?.trim() || "(dados de pagamento não configurados)",
    empresa: input.orgName,
  };
}

export function renderTemplate(template: string, vars: TemplateVars): string {
  return template
    .replace(/\[nome\]/gi, vars.nome)
    .replace(/\[data\]/gi, vars.data)
    .replace(/\[m[eê]s\]/gi, vars.mes)
    .replace(/\[valor\]/gi, vars.valor)
    .replace(/\[dados de pagamento\]/gi, vars.dadosPagamento)
    .replace(/\[empresa\]/gi, vars.empresa);
}

/** Parâmetros na ordem usada pelos modelos aprovados na Meta: {{1}} nome, {{2}} data, {{3}} valor, {{4}} mês. */
export function templateParameters(vars: TemplateVars): string[] {
  return [vars.nome, vars.data, vars.valor, vars.mes];
}

/** Expressões que nunca devem aparecer em uma mensagem de cobrança da agência. */
export const FORBIDDEN_PATTERNS: RegExp[] = [
  /\bprotesto\b/i,
  /\bserasa\b/i,
  /\bspc\b/i,
  /\bnegativa(r|ção|do)\b/i,
  /\bjudicial\b/i,
  /\bprocesso\b/i,
  /\bmulta\b/i,
  /\bjuros\b/i,
  /\bdesconto\b/i,
  /\bcorte\b/i,
  /\bsuspens(ão|o|a)\b/i,
  /\burgente\b/i,
  /\búltimo aviso\b/i,
];
