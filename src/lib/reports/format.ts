import { formatDateBR } from "@/lib/dates";
import { formatBRL, formatNumber, formatPct } from "@/lib/money";

/** Estrutura comum a todos os relatórios: a mesma tabela alimenta tela, CSV, Excel, PDF e impressão. */
export type ColType = "text" | "money" | "date" | "number" | "percent";
export type Cell = string | number | null;

export interface ReportColumn {
  key: string;
  label: string;
  type: ColType;
}

export interface ReportTable {
  kind: string;
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: Array<Record<string, Cell>>;
  totals?: Record<string, Cell>;
  notes?: string[];
  generatedAt: string;
  orgName: string;
}

/** Valor formatado para leitura (tela, PDF). Dinheiro em centavos; percentuais como fração (0,25 = 25%). */
export function formatCell(value: Cell, type: ColType): string {
  if (value === null || value === undefined || value === "") return "—";
  // evita "−R$ 0,00" / "-0,0%" quando o valor é zero negativo
  if (typeof value === "number" && Object.is(value, -0)) value = 0;
  switch (type) {
    case "money":
      return formatBRL(Number(value));
    case "date":
      return formatDateBR(String(value));
    case "percent":
      return formatPct(Number(value));
    case "number":
      return formatNumber(Number(value));
    default:
      return String(value);
  }
}

/** Valor para CSV no padrão brasileiro (Excel pt-BR): decimal com vírgula, sem símbolo de moeda. */
export function csvCell(value: Cell, type: ColType): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (type === "money") text = (Number(value) / 100).toFixed(2).replace(".", ",");
  else if (type === "percent") text = (Number(value) * 100).toFixed(2).replace(".", ",");
  else if (type === "number") text = String(value).replace(".", ",");
  else if (type === "date") text = formatDateBR(String(value));
  else text = String(value);
  // proteção contra injeção de fórmulas em planilhas
  if (/^[=+\-@\t\r]/.test(text) && type === "text") text = `'${text}`;
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCSV(report: ReportTable): string {
  const header = report.columns.map((c) => csvCell(c.label, "text")).join(";");
  const lines = report.rows.map((r) => report.columns.map((c) => csvCell(r[c.key] ?? null, c.type)).join(";"));
  if (report.totals) lines.push(report.columns.map((c) => csvCell(report.totals![c.key] ?? null, c.type)).join(";"));
  // BOM para o Excel reconhecer UTF-8 (acentos)
  return "﻿" + [header, ...lines].join("\r\n");
}

export function reportFileName(report: Pick<ReportTable, "kind" | "subtitle">, ext: string) {
  const slug = `${report.kind}-${report.subtitle}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 80);
  return `agencyflow-${slug}.${ext}`;
}
