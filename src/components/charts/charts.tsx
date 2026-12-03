"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from "recharts";
import { Table2, BarChart3 } from "lucide-react";
import { formatBRL, formatPct } from "@/lib/money";
import { formatDateBR, formatMonthBR } from "@/lib/dates";
import { Card, CardHeader, Button } from "@/components/ui/primitives";

/**
 * Gráficos: paleta categórica em ordem fixa (--chart-1..8, validada para daltonismo),
 * um único eixo Y, marcas finas, tooltip em todos, e alternância para tabela (acessibilidade).
 */

export type ValueFormat = "money" | "percent" | "number";

export interface SeriesDef {
  key: string;
  label: string;
  /** índice da cor categórica (1..8) — segue a entidade, nunca a posição */
  color: number;
}

const fmt = (v: number | null | undefined, f: ValueFormat) =>
  v === null || v === undefined ? "—" : f === "money" ? formatBRL(v) : f === "percent" ? formatPct(v) : new Intl.NumberFormat("pt-BR").format(v);

const axisFmt = (v: number, f: ValueFormat) =>
  f === "money" ? formatBRL(v, { compact: true }) : f === "percent" ? formatPct(v, 0) : new Intl.NumberFormat("pt-BR", { notation: "compact" }).format(v);

const color = (n: number) => `var(--chart-${n})`;
const axisProps = {
  stroke: "var(--border)",
  tick: { fill: "var(--muted-foreground)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

function ChartTooltip({
  active,
  payload,
  label,
  format,
  labelFormatter,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; dataKey?: string }>;
  label?: string;
  format: ValueFormat;
  labelFormatter?: (l: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium">{labelFormatter ? labelFormatter(String(label)) : label}</p>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block size-2 rounded-sm" style={{ background: p.color }} />
            {p.name}
          </span>
          <span className="tabular font-medium text-foreground">{fmt(p.value, format)}</span>
        </div>
      ))}
    </div>
  );
}

function Legend({ series }: { series: SeriesDef[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-3 px-5 pb-1 text-xs text-muted-foreground">
      {series.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: color(s.color) }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function DataTableView({
  data,
  xKey,
  xLabel,
  series,
  format,
  xFormatter,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  xLabel: string;
  series: SeriesDef[];
  format: ValueFormat;
  xFormatter?: (v: string) => string;
}) {
  return (
    <div className="max-h-72 overflow-auto px-5 pb-4">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-1.5 font-medium">{xLabel}</th>
            {series.map((s) => (
              <th key={s.key} className="py-1.5 text-right font-medium">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => (
            <tr key={i} className="border-b last:border-0">
              <td className="py-1.5">{xFormatter ? xFormatter(String(row[xKey])) : String(row[xKey])}</td>
              {series.map((s) => (
                <td key={s.key} className="py-1.5 text-right tabular">
                  {fmt(row[s.key] as number, format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartCard({
  title,
  description,
  data,
  xKey,
  xLabel = "Período",
  series,
  format = "money",
  kind,
  height = 240,
  xFormatter,
  xFormat,
  zeroLine,
  emptyText = "Sem dados no período.",
}: {
  title: string;
  description?: string;
  data: Array<Record<string, unknown>>;
  xKey: string;
  xLabel?: string;
  series: SeriesDef[];
  format?: ValueFormat;
  kind: "bar" | "line" | "area";
  height?: number;
  xFormatter?: (v: string) => string;
  /** formatação do eixo X serializável (para uso a partir de Server Components) */
  xFormat?: "month" | "date";
  zeroLine?: boolean;
  emptyText?: string;
}) {
  const [table, setTable] = React.useState(false);
  const xf =
    xFormatter ??
    ((v: string) =>
      xFormat === "date" || /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDateBR(v).slice(0, 5) : /^\d{4}-\d{2}$/.test(v) ? formatMonthBR(v, true) : v);
  const hasData = data.some((d) => series.some((s) => Number(d[s.key] ?? 0) !== 0));
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        action={
          <Button variant="ghost" size="icon-sm" onClick={() => setTable((t) => !t)} aria-label={table ? "Ver gráfico" : "Ver tabela"} title={table ? "Ver gráfico" : "Ver tabela"}>
            {table ? <BarChart3 /> : <Table2 />}
          </Button>
        }
      />
      <Legend series={series} />
      {!hasData ? (
        <p className="px-5 pb-8 pt-6 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : table ? (
        <DataTableView data={data} xKey={xKey} xLabel={xLabel} series={series} format={format} xFormatter={xf} />
      ) : (
        <div className="px-2 pb-3" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            {kind === "bar" ? (
              <BarChart data={data} barGap={2} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
                <XAxis dataKey={xKey} {...axisProps} tickFormatter={xf} />
                <YAxis {...axisProps} width={64} tickFormatter={(v) => axisFmt(v, format)} />
                <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltip format={format} labelFormatter={xf} />} />
                {zeroLine && <ReferenceLine y={0} stroke="var(--muted-foreground)" />}
                {series.map((s) => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} fill={color(s.color)} radius={[4, 4, 0, 0]} maxBarSize={28} />
                ))}
              </BarChart>
            ) : kind === "area" ? (
              <AreaChart data={data}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey={xKey} {...axisProps} tickFormatter={xf} minTickGap={24} />
                <YAxis {...axisProps} width={64} tickFormatter={(v) => axisFmt(v, format)} />
                <Tooltip content={<ChartTooltip format={format} labelFormatter={xf} />} />
                {zeroLine && <ReferenceLine y={0} stroke="var(--danger)" strokeDasharray="4 4" />}
                {series.map((s) => (
                  <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color(s.color)} strokeWidth={2} fill={color(s.color)} fillOpacity={0.12} dot={false} activeDot={{ r: 4 }} />
                ))}
              </AreaChart>
            ) : (
              <LineChart data={data}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey={xKey} {...axisProps} tickFormatter={xf} />
                <YAxis {...axisProps} width={64} tickFormatter={(v) => axisFmt(v, format)} />
                <Tooltip content={<ChartTooltip format={format} labelFormatter={xf} />} />
                {zeroLine && <ReferenceLine y={0} stroke="var(--muted-foreground)" />}
                {series.map((s) => (
                  <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color(s.color)} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

/** Barras horizontais ranqueadas (distribuição por categoria, receita por cliente). */
export function RankedBars({
  title,
  description,
  items,
  format = "money",
  max = 8,
  colorIndex = 1,
}: {
  title: string;
  description?: string;
  items: Array<{ name: string; value: number; extra?: string }>;
  format?: ValueFormat;
  max?: number;
  colorIndex?: number;
}) {
  const top = items.slice(0, max);
  const rest = items.slice(max);
  const rows = rest.length ? [...top, { name: `Outras (${rest.length})`, value: rest.reduce((a, r) => a + r.value, 0), other: true }] : top;
  const total = items.reduce((a, r) => a + r.value, 0);
  const peak = Math.max(...rows.map((r) => r.value), 1);
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <div className="space-y-2.5 px-5 pb-5">
        {!rows.length && <p className="py-6 text-center text-sm text-muted-foreground">Sem dados no período.</p>}
        {rows.map((r) => (
          <div key={r.name} className="group" title={`${r.name}: ${fmt(r.value, format)}`}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate">{r.name}</span>
              <span className="shrink-0 tabular text-muted-foreground">
                {fmt(r.value, format)}
                {total > 0 && format === "money" && <span className="ml-1.5">· {formatPct(r.value / total, 0)}</span>}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-opacity group-hover:opacity-80"
                style={{ width: `${(r.value / peak) * 100}%`, background: "other" in r ? "var(--chart-other)" : color(colorIndex) }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
