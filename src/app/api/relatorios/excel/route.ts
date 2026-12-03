import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/auth/context";
import { periodFromParams } from "@/lib/page";
import { formatDateTimeBR, todayISO } from "@/lib/dates";
import { loadReport } from "@/lib/reports/load";
import { reportFileName } from "@/lib/reports/format";

export const runtime = "nodejs";

/** Exporta um relatório em .xlsx (números reais, com formatação de moeda, data e percentual). */
export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx?.org) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const today = todayISO(new Date(), ctx.org.timezone);
  const report = await loadReport({ ...ctx, today }, sp.tipo ?? "", periodFromParams(sp, today));
  if (!report) return NextResponse.json({ error: "Relatório indisponível para o seu perfil" }, { status: 403 });

  const wb = new ExcelJS.Workbook();
  wb.creator = ctx.org.app_name || "AgencyFlow";
  wb.created = new Date();
  const ws = wb.addWorksheet(report.title.slice(0, 31), { views: [{ state: "frozen", ySplit: 4 }] });
  ws.addRow([`${report.orgName} — ${report.title}`]).font = { bold: true, size: 14 };
  ws.addRow([`${report.subtitle} · gerado em ${formatDateTimeBR(report.generatedAt)}`]).font = { color: { argb: "FF6B7280" } };
  ws.addRow([]);
  const header = ws.addRow(report.columns.map((c) => c.label));
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
    cell.border = { bottom: { style: "thin", color: { argb: "FFD1D5DB" } } };
  });

  const toExcel = (value: unknown, type: string) => {
    if (value === null || value === undefined || value === "") return null;
    if (type === "money") return Number(value) / 100;
    if (type === "percent" || type === "number") return Number(value);
    if (type === "date") {
      const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, d));
    }
    const text = String(value);
    return /^[=+\-@]/.test(text) ? `'${text}` : text; // evita fórmulas injetadas
  };
  for (const r of report.rows) ws.addRow(report.columns.map((c) => toExcel(r[c.key], c.type)));
  if (report.totals) {
    const t = ws.addRow(report.columns.map((c) => toExcel(report.totals![c.key], c.type)));
    t.font = { bold: true };
    t.eachCell((cell) => (cell.border = { top: { style: "thin", color: { argb: "FF9CA3AF" } } }));
  }
  report.columns.forEach((c, i) => {
    const column = ws.getColumn(i + 1);
    if (c.type === "money") column.numFmt = '"R$" #,##0.00;[Red]-"R$" #,##0.00';
    if (c.type === "percent") column.numFmt = "0.0%";
    if (c.type === "date") column.numFmt = "dd/mm/yyyy";
    const longest = Math.max(c.label.length, ...report.rows.slice(0, 500).map((r) => String(r[c.key] ?? "").length));
    column.width = Math.min(Math.max(c.type === "text" ? longest + 2 : 16, 10), 60);
  });
  if (report.notes?.length) {
    ws.addRow([]);
    for (const n of report.notes) ws.addRow([n]).font = { italic: true, color: { argb: "FF6B7280" } };
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${reportFileName(report, "xlsx")}"`,
      "Cache-Control": "no-store",
    },
  });
}
