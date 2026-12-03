"use client";

import * as React from "react";
import { FileDown, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, CardHeader } from "@/components/ui/primitives";
import { formatDateTimeBR } from "@/lib/dates";
import { formatCell, reportFileName, toCSV, type ReportTable } from "@/lib/reports/format";
import { cn } from "@/lib/utils";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportPDF(report: ReportTable, appName: string) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const landscape = report.columns.length > 5;
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt", format: "a4" });
  const width = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`${report.orgName} — ${report.title}`, 40, 44);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text(`${report.subtitle} · gerado em ${formatDateTimeBR(report.generatedAt)}`, 40, 60);
  const numeric = (t: string) => t === "money" || t === "number" || t === "percent";
  autoTable(doc, {
    startY: 74,
    head: [report.columns.map((c) => c.label)],
    body: report.rows.map((r) => report.columns.map((c) => formatCell(r[c.key] ?? null, c.type))),
    foot: report.totals ? [report.columns.map((c) => (report.totals![c.key] === undefined ? "" : formatCell(report.totals![c.key], c.type)))] : undefined,
    styles: { font: "helvetica", fontSize: 8, cellPadding: 4, overflow: "linebreak" },
    headStyles: { fillColor: [243, 244, 246], textColor: 30, fontStyle: "bold" },
    footStyles: { fillColor: [255, 255, 255], textColor: 30, fontStyle: "bold" },
    columnStyles: Object.fromEntries(report.columns.map((c, i) => [i, { halign: numeric(c.type) ? "right" : "left" }])),
    margin: { left: 40, right: 40 },
    didDrawPage: () => {
      const page = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(140);
      doc.text(`${appName} · página ${page}`, width - 40, doc.internal.pageSize.getHeight() - 20, { align: "right" });
    },
  });
  if (report.notes?.length) {
    const y = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;
    doc.setFontSize(8);
    doc.setTextColor(110);
    doc.text(doc.splitTextToSize(report.notes.join("\n"), width - 80), 40, y + 18);
  }
  doc.save(reportFileName(report, "pdf"));
}

export function ReportPreview({ report, description, excelHref, appName }: { report: ReportTable; description: string; excelHref: string; appName: string }) {
  const [pdfPending, startPdf] = React.useTransition();
  const numeric = (t: string) => t === "money" || t === "number" || t === "percent";
  return (
    <Card className="print-area min-w-0">
      <CardHeader
        title={
          <span>
            {report.title} <span className="font-normal text-muted-foreground">· {report.subtitle}</span>
          </span>
        }
        description={description}
        action={
          <div className="no-print flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={pdfPending}
              onClick={() =>
                startPdf(async () => {
                  try {
                    await exportPDF(report, appName);
                  } catch {
                    toast.error("Não foi possível gerar o PDF.");
                  }
                })
              }
            >
              <FileText className="size-4" /> PDF
            </Button>
            <a href={excelHref} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-muted">
              <FileSpreadsheet className="size-4" /> Excel
            </a>
            <Button size="sm" variant="outline" onClick={() => download(new Blob([toCSV(report)], { type: "text/csv;charset=utf-8" }), reportFileName(report, "csv"))}>
              <FileDown className="size-4" /> CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> Imprimir
            </Button>
          </div>
        }
      />
      <CardContent>
        <p className="mb-3 hidden text-xs text-muted-foreground print:block">
          {report.orgName} · gerado em {formatDateTimeBR(report.generatedAt)}
        </p>
        {report.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  {report.columns.map((c) => (
                    <th key={c.key} className={cn("whitespace-nowrap px-2 py-2 font-medium", numeric(c.type) && "text-right")}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {report.columns.map((c) => (
                      <td key={c.key} className={cn("px-2 py-1.5", numeric(c.type) && "tabular whitespace-nowrap text-right", c.type === "text" && String(r[c.key] ?? "").startsWith("   ") && "pl-6 text-muted-foreground")}>
                        {formatCell(r[c.key] ?? null, c.type)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {report.totals && (
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    {report.columns.map((c) => (
                      <td key={c.key} className={cn("px-2 py-2", numeric(c.type) && "tabular whitespace-nowrap text-right")}>
                        {report.totals![c.key] === undefined ? "" : formatCell(report.totals![c.key], c.type)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Sem dados para o período selecionado.</p>
        )}
        {report.notes?.map((n) => (
          <p key={n} className="mt-3 text-xs text-muted-foreground">
            {n}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
