"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Badge, Button, Card, Select } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data";
import { formatBRL } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import { TX_STATUS } from "@/lib/labels";
import type { EffectiveStatus } from "@/lib/types";
import type { FinanceLookups, TxRow } from "./types";
import { RenegotiateDialog, SettleDialog, TransactionDetail, TransactionDialog, type TxDefaults } from "./transaction-dialogs";

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Todas as situações" },
  { value: "open", label: "Em aberto" },
  { value: "overdue", label: "Vencidos" },
  { value: "planned", label: "Previstos" },
  { value: "pending", label: "Pendentes" },
  { value: "partial", label: "Parciais" },
  { value: "paid", label: "Quitados" },
  { value: "renegotiated", label: "Renegociados" },
  { value: "canceled", label: "Cancelados" },
];

function matchStatus(status: EffectiveStatus, open: number, filter: string) {
  if (!filter) return true;
  if (filter === "open") return open > 0;
  return status === filter;
}

export function TransactionsTable({
  rows,
  lookups,
  canEdit,
  defaults,
  initialStatus = "",
  showDirection = false,
  title,
  newLabel,
  compact,
}: {
  rows: TxRow[];
  lookups: FinanceLookups;
  canEdit: boolean;
  defaults?: TxDefaults;
  initialStatus?: string;
  showDirection?: boolean;
  title?: string;
  newLabel?: string;
  compact?: boolean;
}) {
  const [status, setStatus] = React.useState(initialStatus);
  const [creating, setCreating] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [settleId, setSettleId] = React.useState<string | null>(null);
  const [renegId, setRenegId] = React.useState<string | null>(null);
  const byId = React.useMemo(() => new Map(rows.map((r) => [r.tx.id, r])), [rows]);
  const visible = React.useMemo(() => rows.filter((r) => matchStatus(r.status, r.open, status)), [rows, status]);

  const totals = visible.reduce(
    (acc, r) => {
      if (r.status === "canceled") return acc;
      const sign = r.tx.direction === "in" ? 1 : -1;
      acc.amount += sign * (r.status === "renegotiated" ? r.paid : r.tx.amount_cents);
      acc.paid += sign * r.paid;
      acc.open += sign * r.open;
      return acc;
    },
    { amount: 0, paid: 0, open: 0 },
  );

  const columns: Column<TxRow>[] = [
    {
      key: "due",
      header: "Vencimento",
      cell: (r) => (
        <span className={r.status === "overdue" ? "text-danger" : ""}>
          {formatDateBR(r.tx.due_date)}
          {r.status === "overdue" && <span className="block text-xs">{r.daysOverdue} dia(s) em atraso</span>}
        </span>
      ),
      sortValue: (r) => r.tx.due_date,
    },
    {
      key: "description",
      header: "Descrição",
      cell: (r) => (
        <div className="min-w-48">
          <p className="font-medium">{r.tx.description}</p>
          <p className="text-xs text-muted-foreground">
            {[r.categoryName, r.counterpart].filter(Boolean).join(" · ") || "—"}
            {r.tx.is_pass_through && " · verba de terceiros"}
          </p>
        </div>
      ),
      sortValue: (r) => r.tx.description.toLowerCase(),
      searchValue: (r) => `${r.tx.description} ${r.categoryName ?? ""} ${r.counterpart ?? ""} ${r.tx.notes ?? ""}`,
    },
    ...(showDirection
      ? [
          {
            key: "direction",
            header: "Tipo",
            cell: (r: TxRow) => <Badge tone={r.tx.direction === "in" ? "success" : "neutral"}>{r.tx.direction === "in" ? "Receita" : "Despesa"}</Badge>,
            sortValue: (r: TxRow) => r.tx.direction,
          },
        ]
      : []),
    {
      key: "status",
      header: "Situação",
      cell: (r) => {
        const s = TX_STATUS[r.status];
        return <Badge tone={s.tone}>{r.tx.direction === "in" ? s.in : s.out}</Badge>;
      },
      sortValue: (r) => r.status,
    },
    { key: "amount", header: "Valor", align: "right", cell: (r) => formatBRL(r.tx.amount_cents), sortValue: (r) => r.tx.amount_cents },
    {
      key: "open",
      header: "Em aberto",
      align: "right",
      cell: (r) => (r.open ? <span className="font-medium">{formatBRL(r.open)}</span> : <span className="text-muted-foreground">—</span>),
      sortValue: (r) => r.open,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (r) =>
        canEdit && r.open > 0 ? (
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              setSettleId(r.tx.id);
            }}
          >
            {r.tx.direction === "in" ? "Receber" : "Pagar"}
          </Button>
        ) : null,
    },
  ];

  const editing = editingId ? byId.get(editingId)?.tx ?? null : null;

  return (
    <Card>
      {title && (
        <div className="flex items-center justify-between px-5 pt-4">
          <h3 className="text-sm font-semibold">{title}</h3>
        </div>
      )}
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(r) => r.tx.id}
        onRowClick={(r) => setDetailId(r.tx.id)}
        searchPlaceholder={compact ? false : "Buscar por descrição, cliente, categoria..."}
        pageSize={compact ? 10 : 25}
        toolbar={
          <>
            <Select aria-label="Situação" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_FILTERS} />
            {canEdit && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> {newLabel ?? "Novo lançamento"}
              </Button>
            )}
          </>
        }
        footer={
          visible.length > 0 ? (
            <tr className="border-t bg-muted/40 text-sm font-medium">
              <td className="px-4 py-2.5" colSpan={showDirection ? 4 : 3}>
                Total ({visible.length}){showDirection && " — receitas menos despesas"}
              </td>
              <td className="px-4 py-2.5 text-right tabular">{formatBRL(totals.amount)}</td>
              <td className="px-4 py-2.5 text-right tabular">{formatBRL(totals.open)}</td>
              <td />
            </tr>
          ) : undefined
        }
      />
      <TransactionDialog open={creating} onClose={() => setCreating(false)} lookups={lookups} defaults={defaults} />
      <TransactionDialog open={!!editing} onClose={() => setEditingId(null)} lookups={lookups} editing={editing} />
      <TransactionDetail
        row={detailId ? byId.get(detailId) ?? null : null}
        onClose={() => setDetailId(null)}
        lookups={lookups}
        canEdit={canEdit}
        onEdit={(r) => {
          setDetailId(null);
          setEditingId(r.tx.id);
        }}
        onSettle={(r) => {
          setDetailId(null);
          setSettleId(r.tx.id);
        }}
        onRenegotiate={(r) => {
          setDetailId(null);
          setRenegId(r.tx.id);
        }}
      />
      <SettleDialog row={settleId ? byId.get(settleId) ?? null : null} onClose={() => setSettleId(null)} lookups={lookups} />
      <RenegotiateDialog row={renegId ? byId.get(renegId) ?? null : null} onClose={() => setRenegId(null)} />
    </Card>
  );
}
