import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { param, periodFromParams, type SearchParams } from "@/lib/page";
import { buildCashflow, type Granularity } from "@/lib/finance/cashflow";
import { computeKpis } from "@/lib/finance/metrics";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";
import { LinkTabs, PageHeader, PeriodFilter } from "@/components/ui/data";
import { Card, CardHeader, Notice } from "@/components/ui/primitives";
import { ChartCard } from "@/components/charts/charts";
import { Stat, StatGrid } from "@/components/app/stat";

export const metadata = { title: "Fluxo de caixa" };

const VIEWS: Array<{ value: Granularity; label: string }> = [
  { value: "day", label: "Diário" },
  { value: "week", label: "Semanal" },
  { value: "month", label: "Mensal" },
  { value: "year", label: "Anual" },
];

export default async function CashflowPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("finance.view");
  const sp = await searchParams;
  const view = VIEWS.find((v) => v.value === param(sp, "visao"))?.value ?? "month";
  const defaultKind = view === "day" || view === "week" ? "month" : view === "year" ? "year" : "semester";
  const period = periodFromParams(sp, ctx.today, defaultKind);
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const buckets = buildCashflow(fctx, period.from, period.to, view);
  const k = computeKpis(fctx, period.from, period.to);
  const projections = [k.projection.d30, k.projection.d60, k.projection.d90];
  const negative = projections.find((p) => p.firstNegativeDate);

  const totals = buckets.reduce(
    (a, b) => ({ ri: a.ri + b.realizedIn, ro: a.ro + b.realizedOut, pi: a.pi + b.projectedIn, po: a.po + b.projectedOut }),
    { ri: 0, ro: 0, pi: 0, po: 0 },
  );

  return (
    <div>
      <PageHeader
        title="Fluxo de caixa"
        description={`Regime de caixa · ${period.label}. Realizado = baixas efetivas; projetado = saldos em aberto pelo vencimento. Transferências não alteram o caixa total.`}
        actions={<PeriodFilter kind={period.kind} reference={param(sp, "ref") ?? ctx.today} from={period.from} to={period.to} />}
      />
      {negative && (
        <div className="mb-4">
          <Notice tone="danger" title="Alerta de insuficiência de saldo">
            A projeção indica saldo negativo a partir de {formatDateBR(negative.firstNegativeDate)}. Menor saldo previsto: {formatBRL(negative.lowest.balance)} em{" "}
            {formatDateBR(negative.lowest.date)}. Considere antecipar recebimentos, renegociar pagamentos ou usar a reserva.
          </Notice>
        </div>
      )}
      <StatGrid className="mb-6">
        <Stat label="Saldo atual" value={formatBRL(k.balance)} hint={`Próprio: ${formatBRL(k.ownBalance)}`} />
        {projections.map((p) => (
          <Stat
            key={p.days}
            label={`Previsto em ${p.days} dias (${formatDateBR(p.until)})`}
            value={formatBRL(p.projected)}
            tone={p.projected < 0 ? "danger" : undefined}
            hint={`Entradas ${formatBRL(p.inflows)} · saídas ${formatBRL(p.outflows)}${p.overdueReceivablesExcluded ? ` · ${formatBRL(p.overdueReceivablesExcluded)} vencidos a receber não considerados` : ""}`}
          />
        ))}
      </StatGrid>

      <LinkTabs param="visao" current={view} tabs={VIEWS} />

      <div className="grid gap-4">
        <ChartCard
          title="Entradas e saídas"
          description="Realizado até hoje e projetado a partir de hoje"
          kind="bar"
          xKey="key"
          xFormat={view === "day" || view === "week" ? "date" : undefined}
          data={buckets.map((b) => ({ key: b.key, realizedIn: b.realizedIn, realizedOut: b.realizedOut, projectedIn: b.projectedIn, projectedOut: b.projectedOut }))}
          series={[
            { key: "realizedIn", label: "Entradas realizadas", color: 1 },
            { key: "projectedIn", label: "Entradas projetadas", color: 4 },
            { key: "realizedOut", label: "Saídas realizadas", color: 2 },
            { key: "projectedOut", label: "Saídas projetadas", color: 6 },
          ]}
        />
        <ChartCard
          title="Saldo ao final de cada período"
          kind="line"
          zeroLine
          xKey="key"
          xFormat={view === "day" || view === "week" ? "date" : undefined}
          data={buckets.map((b) => ({ key: b.key, balance: b.balance }))}
          series={[{ key: "balance", label: "Saldo", color: 7 }]}
        />
        <Card>
          <CardHeader title="Detalhamento" />
          <div className="overflow-x-auto px-1 pb-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Período</th>
                  <th className="px-4 py-2 text-right font-medium">Entradas realizadas</th>
                  <th className="px-4 py-2 text-right font-medium">Saídas realizadas</th>
                  <th className="px-4 py-2 text-right font-medium">Entradas projetadas</th>
                  <th className="px-4 py-2 text-right font-medium">Saídas projetadas</th>
                  <th className="px-4 py-2 text-right font-medium">Resultado</th>
                  <th className="px-4 py-2 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {buckets.map((b) => (
                  <tr key={b.key} className="border-b last:border-0">
                    <td className="px-4 py-2 whitespace-nowrap">{b.label}</td>
                    <td className="px-4 py-2 text-right tabular">{formatBRL(b.realizedIn)}</td>
                    <td className="px-4 py-2 text-right tabular">{formatBRL(b.realizedOut)}</td>
                    <td className="px-4 py-2 text-right tabular text-muted-foreground">{formatBRL(b.projectedIn)}</td>
                    <td className="px-4 py-2 text-right tabular text-muted-foreground">{formatBRL(b.projectedOut)}</td>
                    <td className={cn("px-4 py-2 text-right tabular", b.net < 0 && "text-danger")}>{formatBRL(b.net, { signed: true })}</td>
                    <td className={cn("px-4 py-2 text-right tabular font-medium", b.balance < 0 && "text-danger")}>{formatBRL(b.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/40 font-medium">
                  <td className="px-4 py-2">Total</td>
                  <td className="px-4 py-2 text-right tabular">{formatBRL(totals.ri)}</td>
                  <td className="px-4 py-2 text-right tabular">{formatBRL(totals.ro)}</td>
                  <td className="px-4 py-2 text-right tabular">{formatBRL(totals.pi)}</td>
                  <td className="px-4 py-2 text-right tabular">{formatBRL(totals.po)}</td>
                  <td className="px-4 py-2 text-right tabular">{formatBRL(totals.ri + totals.pi - totals.ro - totals.po, { signed: true })}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
