import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { param, periodFromParams, type SearchParams } from "@/lib/page";
import { REPORTS } from "@/lib/reports/build";
import { loadReport } from "@/lib/reports/load";
import { PageHeader, PeriodFilter } from "@/components/ui/data";
import { Card, CardContent, Notice } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { ReportPreview } from "./report-view";

export const metadata = { title: "Relatórios" };

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("reports.view");
  const sp = await searchParams;
  const available = REPORTS.filter((r) => ctx.perms.has(r.perm));
  const kind = available.find((r) => r.kind === param(sp, "tipo"))?.kind ?? available[0]?.kind;
  const def = available.find((r) => r.kind === kind);
  const period = periodFromParams(sp, ctx.today);
  const report = kind ? await loadReport(ctx, kind, period) : null;
  const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const linkFor = (k: string) => {
    const q = new URLSearchParams(query);
    q.set("tipo", k);
    return `/relatorios?${q.toString()}`;
  };
  const excelQuery = new URLSearchParams(query);
  if (kind) excelQuery.set("tipo", kind);

  return (
    <div>
      <PageHeader
        title="Relatórios"
        description="Escolha o relatório e o período. Exporte em PDF, Excel ou CSV, ou imprima."
        actions={def?.periodic && <PeriodFilter kind={period.kind} reference={param(sp, "ref") ?? ctx.today} from={period.from} to={period.to} />}
      />
      {!available.length && <Notice tone="warning">Seu perfil não tem acesso a nenhum relatório.</Notice>}
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Card className="no-print h-fit">
          <CardContent className="p-2">
            <nav aria-label="Relatórios" className="grid gap-0.5">
              {available.map((r) => (
                <Link
                  key={r.kind}
                  href={linkFor(r.kind)}
                  scroll={false}
                  className={cn("rounded-md px-3 py-2 text-sm transition-colors", r.kind === kind ? "bg-brand/10 font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
                >
                  {r.label}
                </Link>
              ))}
            </nav>
          </CardContent>
        </Card>
        {report && def ? (
          <ReportPreview report={report} description={def.description} excelHref={`/api/relatorios/excel?${excelQuery.toString()}`} appName={ctx.org.app_name || "AgencyFlow"} />
        ) : (
          available.length > 0 && <Notice tone="warning">Relatório indisponível.</Notice>
        )}
      </div>
    </div>
  );
}
