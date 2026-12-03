import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { periodFromParams, type SearchParams } from "@/lib/page";
import { addMonths, formatDateBR, monthStart, monthsBetween, previousPeriod } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import { computeKpis, expensesByCategory, monthlySeries, revenueByClient, upcoming } from "@/lib/finance/metrics";
import { dailyProjectionSeries } from "@/lib/finance/cashflow";
import { EMPLOYMENT_TYPES } from "@/lib/labels";
import { PageHeader, PeriodFilter } from "@/components/ui/data";
import { Badge, Card, CardHeader, Notice } from "@/components/ui/primitives";
import { ChartCard, RankedBars } from "@/components/charts/charts";
import { Section, Stat, StatGrid } from "@/components/app/stat";

export const metadata = { title: "Visão geral" };

function delta(current: number, previous: number) {
  if (!previous) return null;
  const pct = (current - previous) / Math.abs(previous);
  return `${pct >= 0 ? "+" : ""}${formatPct(pct)} vs. período anterior`;
}

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext();
  if (!ctx.perms.has("dashboard.view")) redirect("/minha-area");
  const sp = await searchParams;
  const period = periodFromParams(sp, ctx.today);
  const prev = previousPeriod(period);
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);

  const k = computeKpis(fctx, period.from, period.to);
  const kPrev = computeKpis(fctx, prev.from, prev.to);
  // gráficos mensais: no mínimo 12 meses terminando no fim do período selecionado
  const chartFrom = monthsBetween(period.from, period.to).length >= 12 ? period.from : addMonths(monthStart(period.to), -11, 1);
  const series = monthlySeries(fctx, chartFrom, period.to);
  const categories = expensesByCategory(fctx, period.from, period.to);
  const byClient = revenueByClient(fctx, period.from, period.to);
  const projection = dailyProjectionSeries(fctx, 90);
  const next7 = upcoming(fctx, 7).slice(0, 8);
  const p30 = k.projection.d30;
  const p90 = k.projection.d90;
  const hasAnyData = fctx.transactions.length > 0 || fctx.accounts.some((a) => a.opening_balance_cents !== 0);

  return (
    <div>
      <PageHeader
        title="Visão geral"
        description={`${period.label} · valores em regime de competência, exceto saldo, recebimentos e projeções (regime de caixa).`}
        actions={<PeriodFilter kind={period.kind} reference={sp.ref ? String(sp.ref) : ctx.today} from={period.from} to={period.to} />}
      />

      {!hasAnyData && (
        <Notice tone="info" title="Comece cadastrando seus dados">
          Cadastre as <Link className="underline" href="/financeiro/contas">contas financeiras</Link> com o saldo inicial, depois{" "}
          <Link className="underline" href="/clientes">clientes</Link> e <Link className="underline" href="/contratos">contratos</Link> — as
          mensalidades são geradas automaticamente. Para explorar o sistema com dados fictícios, crie um ambiente de demonstração em{" "}
          <Link className="underline" href="/configuracoes?aba=demonstracao">Configurações</Link>.
        </Notice>
      )}

      {(p90.firstNegativeDate || k.overdueReceivables > 0 || k.overduePayables > 0) && (
        <div className="mb-2 grid gap-3 lg:grid-cols-2">
          {p90.firstNegativeDate && (
            <Notice tone="danger" title="Risco de saldo insuficiente">
              Pela projeção, o saldo ficará negativo em {formatDateBR(p90.firstNegativeDate)} (menor saldo previsto:{" "}
              {formatBRL(p90.lowest.balance)} em {formatDateBR(p90.lowest.date)}). Recebimentos vencidos não entram na projeção.{" "}
              <Link className="underline" href="/financeiro/fluxo-de-caixa">Ver fluxo de caixa</Link>
            </Notice>
          )}
          {(k.overdueReceivables > 0 || k.overduePayables > 0) && (
            <Notice tone="warning" title="Valores em atraso">
              {k.overdueReceivables > 0 && (
                <>
                  {formatBRL(k.overdueReceivables)} a receber de {k.overdueClients} cliente(s).{" "}
                </>
              )}
              {k.overduePayables > 0 && <>{formatBRL(k.overduePayables)} em contas a pagar vencidas. </>}
              <Link className="underline" href="/financeiro?aba=receber&status=overdue">Ver detalhes</Link>
            </Notice>
          )}
        </div>
      )}

      <Section title="Caixa" description="Saldo real nas contas que compõem o caixa e previsão considerando os vencimentos em aberto.">
        <StatGrid>
          <Stat label="Saldo atual" value={formatBRL(k.balance)} tone={k.balance < 0 ? "danger" : undefined} href="/financeiro/contas" />
          <Stat
            label="Saldo próprio disponível"
            value={formatBRL(k.ownBalance)}
            hint={k.passThroughHeld ? `${formatBRL(k.passThroughHeld)} são verbas de clientes (repasse)` : "Sem verbas de terceiros retidas"}
            tone={k.ownBalance < 0 ? "danger" : undefined}
          />
          <Stat label="Previsão em 30 dias" value={formatBRL(p30.projected)} hint={`+${formatBRL(p30.inflows)} / −${formatBRL(p30.outflows)}`} tone={p30.projected < 0 ? "danger" : undefined} />
          <Stat
            label="Previsão em 60 / 90 dias"
            value={formatBRL(k.projection.d60.projected)}
            hint={`90 dias: ${formatBRL(p90.projected)}`}
            tone={k.projection.d60.projected < 0 ? "danger" : undefined}
            href="/financeiro/fluxo-de-caixa"
          />
        </StatGrid>
      </Section>

      <Section title="Resultado do período">
        <StatGrid>
          <Stat label="Faturamento" value={formatBRL(k.billing)} hint={delta(k.billing, kPrev.billing) ?? "Receitas de serviços por competência"} />
          <Stat label="Receita recorrente mensal (MRR)" value={formatBRL(k.mrr)} hint={delta(k.mrr, kPrev.mrr) ?? "Contratos recorrentes ativos"} />
          <Stat label="Receitas recebidas" value={formatBRL(k.received)} hint="Entradas efetivas no período" />
          <Stat label="Receitas previstas" value={formatBRL(k.expected)} hint="Em aberto com vencimento no período" href="/financeiro?aba=receber" />
          <Stat label="Despesas totais" value={formatBRL(k.expensesTotal)} hint={delta(k.expensesTotal, kPrev.expensesTotal) ?? "Inclui depreciação"} />
          <Stat
            label="Lucro líquido gerencial"
            value={formatBRL(k.netProfit)}
            tone={k.netProfit < 0 ? "danger" : "success"}
            hint={delta(k.netProfit, kPrev.netProfit) ?? "Conforme DRE gerencial"}
            href={`/financeiro/dre?periodo=${period.kind}&ref=${period.from}`}
          />
          <Stat label="Margem de lucro" value={k.margin === null ? "—" : formatPct(k.margin)} tone={k.margin !== null && k.margin < 0 ? "danger" : undefined} hint="Lucro ÷ receita líquida" />
          <Stat label="Investimentos" value={formatBRL(k.investments)} hint="Equipamentos e ativos (fora do resultado)" />
        </StatGrid>
      </Section>

      <Section title="Despesas por natureza">
        <StatGrid>
          <Stat label="Despesas fixas" value={formatBRL(k.expensesFixed)} />
          <Stat label="Despesas variáveis" value={formatBRL(k.expensesVariable)} />
          <Stat label="Custos com pessoas" value={formatBRL(k.expensesPersonnel)} hint="Folha, freelancers, pró-labore, comissões" />
          <Stat label="Ferramentas e assinaturas" value={formatBRL(k.expensesTools)} href="/ferramentas" />
        </StatGrid>
      </Section>

      <Section title="Contas e inadimplência">
        <StatGrid>
          <Stat label="Contas a receber" value={formatBRL(k.receivablesOpen)} hint={`${formatBRL(k.receivablesInPeriod)} vencem no período`} href="/financeiro?aba=receber" />
          <Stat label="Contas a pagar" value={formatBRL(k.payablesOpen)} hint={`${formatBRL(k.payablesInPeriod)} vencem no período`} href="/financeiro?aba=pagar" />
          <Stat
            label="Valores em atraso"
            value={formatBRL(k.overdueReceivables)}
            tone={k.overdueReceivables ? "danger" : undefined}
            hint={`${k.overdueClients} cliente(s) · a pagar vencido: ${formatBRL(k.overduePayables)}`}
            href="/cobrancas?aba=inadimplentes"
          />
          <Stat
            label="Taxa de inadimplência"
            value={k.delinquencyRate === null ? "—" : formatPct(k.delinquencyRate)}
            tone={k.delinquencyRate && k.delinquencyRate > 0.05 ? "warning" : undefined}
            hint="Em atraso ÷ vencido no período"
          />
          <Stat label="Clientes ativos" value={k.activeClients} href="/clientes" />
          <Stat
            label="Colaboradores"
            value={k.peopleCount}
            hint={
              Object.entries(k.peopleByType)
                .map(([t, n]) => `${n} ${EMPLOYMENT_TYPES[t as keyof typeof EMPLOYMENT_TYPES] ?? t}`)
                .join(" · ") || "Nenhum cadastrado"
            }
            href="/pessoas"
          />
        </StatGrid>
      </Section>

      <Section title="Evolução" description="Últimos 12 meses até o fim do período selecionado.">
        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard
            title="Receitas × despesas"
            kind="bar"
            data={series as unknown as Array<Record<string, unknown>>}
            xKey="month"
            xLabel="Mês"
            series={[
              { key: "revenue", label: "Receitas", color: 1 },
              { key: "expenses", label: "Despesas", color: 2 },
            ]}
          />
          <ChartCard
            title="Lucro líquido gerencial"
            kind="bar"
            zeroLine
            data={series as unknown as Array<Record<string, unknown>>}
            xKey="month"
            xLabel="Mês"
            series={[{ key: "profit", label: "Lucro", color: 3 }]}
          />
          <ChartCard
            title="Faturamento e receita recorrente"
            kind="line"
            data={series as unknown as Array<Record<string, unknown>>}
            xKey="month"
            xLabel="Mês"
            series={[
              { key: "revenue", label: "Faturamento", color: 1 },
              { key: "mrr", label: "MRR", color: 4 },
            ]}
          />
          <ChartCard
            title="Crescimento da carteira"
            description="Clientes com contrato recorrente ativo"
            kind="line"
            format="number"
            data={series as unknown as Array<Record<string, unknown>>}
            xKey="month"
            xLabel="Mês"
            series={[{ key: "activeClients", label: "Clientes ativos", color: 5 }]}
          />
          <ChartCard
            title="Inadimplência"
            description="Percentual em atraso sobre o valor já vencido no mês"
            kind="line"
            format="percent"
            data={series.map((p) => ({ month: p.month, delinquency: p.delinquency ?? 0 }))}
            xKey="month"
            xLabel="Mês"
            series={[{ key: "delinquency", label: "Inadimplência", color: 6 }]}
            emptyText="Sem atrasos registrados no período."
          />
          <ChartCard
            title="Fluxo de caixa projetado (90 dias)"
            description="Saldo diário previsto pelos vencimentos em aberto"
            kind="area"
            zeroLine
            xFormat="date"
            data={projection}
            xKey="date"
            xLabel="Data"
            series={[{ key: "saldo", label: "Saldo previsto", color: 7 }]}
          />
        </div>
      </Section>

      <Section title="Distribuição no período">
        <div className="grid gap-4 xl:grid-cols-2">
          <RankedBars title="Despesas por categoria" items={categories.map((c) => ({ name: c.name, value: c.value }))} colorIndex={2} />
          <RankedBars title="Receita por cliente" items={byClient.map((c) => ({ name: c.name, value: c.value }))} colorIndex={1} />
        </div>
      </Section>

      <Section title="Vencidos e próximos 7 dias">
        <Card>
          <CardHeader
            title="Vencimentos"
            action={
              <Link href="/financeiro" className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
                Ver todos <ArrowRight className="size-3" />
              </Link>
            }
          />
          {next7.length ? (
            <ul className="divide-y px-5 pb-3">
              {next7.map((e) => (
                <li key={e.tx.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate">{e.tx.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateBR(e.tx.due_date)}
                      {e.tx.client_id && ` · ${fctx.clientById.get(e.tx.client_id)?.company_name ?? ""}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {e.status === "overdue" && (
                      <Badge tone="danger">
                        <AlertTriangle className="size-3" /> Vencido
                      </Badge>
                    )}
                    <Badge tone={e.tx.direction === "in" ? "success" : "neutral"}>{e.tx.direction === "in" ? "Receber" : "Pagar"}</Badge>
                    <span className="w-28 text-right tabular font-medium">{formatBRL(e.open)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-6 pt-2 text-sm text-muted-foreground">Nenhum vencimento nos próximos 7 dias.</p>
          )}
        </Card>
      </Section>
    </div>
  );
}
