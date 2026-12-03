import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { param, periodFromParams, type SearchParams } from "@/lib/page";
import { buildDre, buildDreByMonth, type DreResult } from "@/lib/finance/dre";
import { formatMonthBR, previousPeriod } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import { DRE_GROUPS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { PageHeader, PeriodFilter } from "@/components/ui/data";
import { Card, CardHeader } from "@/components/ui/primitives";
import type { DreGroup } from "@/lib/types";

export const metadata = { title: "DRE gerencial" };

type Line = { label: string; get: (d: DreResult) => number; kind: "group" | "total" | "result"; group?: DreGroup; sign: 1 | -1 };

const LINES: Line[] = [
  { label: "Receita bruta de serviços", get: (d) => d.grossRevenue, kind: "group", group: "revenue", sign: 1 },
  { label: "(−) Deduções e impostos", get: (d) => d.deductions, kind: "group", group: "deduction", sign: -1 },
  { label: "= Receita líquida", get: (d) => d.netRevenue, kind: "total", sign: 1 },
  { label: "(−) Custos diretos dos serviços", get: (d) => d.directCosts, kind: "group", group: "direct_cost", sign: -1 },
  { label: "= Lucro bruto", get: (d) => d.grossProfit, kind: "total", sign: 1 },
  { label: "(−) Despesas operacionais", get: (d) => d.operatingExpenses, kind: "group", group: "operating", sign: -1 },
  { label: "(−) Depreciação de equipamentos", get: (d) => d.depreciation, kind: "group", sign: -1 },
  { label: "(−) Despesas administrativas", get: (d) => d.administrativeExpenses, kind: "group", group: "administrative", sign: -1 },
  { label: "= Resultado operacional", get: (d) => d.operatingResult, kind: "total", sign: 1 },
  { label: "(+) Outras receitas / financeiras", get: (d) => d.otherRevenue, kind: "group", group: "other_revenue", sign: 1 },
  { label: "(−) Despesas financeiras", get: (d) => d.financialExpenses, kind: "group", group: "financial", sign: -1 },
  { label: "= Resultado líquido gerencial", get: (d) => d.netResult, kind: "result", sign: 1 },
];

export default async function DrePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("finance.view");
  const sp = await searchParams;
  const period = periodFromParams(sp, ctx.today, "quarter");
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const dre = buildDre(fctx, period.from, period.to);
  const prevP = previousPeriod(period);
  const prev = buildDre(fctx, prevP.from, prevP.to);
  const months = period.kind === "month" ? [] : buildDreByMonth(fctx, period.from, period.to);

  const value = (l: Line, d: DreResult) => (l.kind === "group" ? l.sign * l.get(d) : l.get(d));
  const pctOfRevenue = (v: number, d: DreResult) => (d.grossRevenue ? formatPct(v / d.grossRevenue) : "—");

  return (
    <div>
      <PageHeader
        title="DRE gerencial"
        description={`Regime de competência · ${period.label}. Não inclui verbas de terceiros, transferências nem compras de equipamentos (que entram pela depreciação). Visão gerencial — não substitui a contabilidade oficial.`}
        actions={<PeriodFilter kind={period.kind} reference={param(sp, "ref") ?? ctx.today} from={period.from} to={period.to} />}
      />
      <Card className="mb-6">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-5 py-2.5 font-medium">Demonstrativo</th>
                <th className="px-4 py-2.5 text-right font-medium">{period.label}</th>
                <th className="px-4 py-2.5 text-right font-medium">% receita</th>
                <th className="px-4 py-2.5 text-right font-medium">Período anterior</th>
                <th className="px-4 py-2.5 text-right font-medium">Variação</th>
              </tr>
            </thead>
            <tbody>
              {LINES.map((l) => {
                const v = value(l, dre);
                const pv = value(l, prev);
                const cats = l.group ? dre.byCategory.filter((c) => c.group === l.group) : [];
                return (
                  <FragmentRows key={l.label}>
                    <tr className={cn("border-b", l.kind !== "group" && "bg-muted/40 font-semibold", l.kind === "result" && "text-base")}>
                      <td className="px-5 py-2.5">{l.label}</td>
                      <td className={cn("px-4 py-2.5 text-right tabular", l.kind === "result" && (v < 0 ? "text-danger" : "text-success"))}>{formatBRL(v)}</td>
                      <td className="px-4 py-2.5 text-right tabular text-muted-foreground">{pctOfRevenue(Math.abs(v), dre)}</td>
                      <td className="px-4 py-2.5 text-right tabular text-muted-foreground">{formatBRL(pv)}</td>
                      <td className="px-4 py-2.5 text-right tabular text-muted-foreground">{pv ? formatPct((v - pv) / Math.abs(pv)) : "—"}</td>
                    </tr>
                    {cats.map((c) => (
                      <tr key={`${l.label}-${c.categoryId}`} className="border-b text-muted-foreground">
                        <td className="py-1.5 pr-5 pl-10 text-xs">{c.name}</td>
                        <td className="px-4 py-1.5 text-right text-xs tabular">{formatBRL(l.sign * c.amount)}</td>
                        <td className="px-4 py-1.5 text-right text-xs tabular">{pctOfRevenue(c.amount, dre)}</td>
                        <td colSpan={2} />
                      </tr>
                    ))}
                  </FragmentRows>
                );
              })}
              <tr>
                <td className="px-5 py-2.5 text-sm font-medium">Margem líquida</td>
                <td className="px-4 py-2.5 text-right font-semibold tabular">{dre.margin === null ? "—" : formatPct(dre.margin)}</td>
                <td />
                <td className="px-4 py-2.5 text-right tabular text-muted-foreground">{prev.margin === null ? "—" : formatPct(prev.margin)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {months.length > 1 && (
        <Card>
          <CardHeader title="Mês a mês" />
          <div className="overflow-x-auto pb-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-5 py-2 font-medium">Linha</th>
                  {months.map((m) => (
                    <th key={m.month} className="px-3 py-2 text-right font-medium whitespace-nowrap">
                      {formatMonthBR(m.month, true)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LINES.map((l) => (
                  <tr key={l.label} className={cn("border-b last:border-0", l.kind !== "group" && "bg-muted/40 font-medium")}>
                    <td className="px-5 py-2 whitespace-nowrap">{l.label}</td>
                    {months.map((m) => {
                      const v = value(l, m.dre);
                      return (
                        <td key={m.month} className={cn("px-3 py-2 text-right tabular whitespace-nowrap", l.kind === "result" && v < 0 && "text-danger")}>
                          {formatBRL(v, { compact: true })}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        Classificação por grupo definida em cada categoria ({Object.values(DRE_GROUPS).slice(0, 4).join(", ")}...). Ajuste em Configurações → Categorias.
      </p>
    </div>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
