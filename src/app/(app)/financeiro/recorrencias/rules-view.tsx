"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, Select, Switch, Textarea } from "@/components/ui/primitives";
import { DataTable, MoneyInput, type Column } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { saveRecurringRule } from "@/actions/finance";
import { formatBRL } from "@/lib/money";
import { formatDateBR, monthName } from "@/lib/dates";
import { PAYMENT_METHODS } from "@/lib/labels";
import type { RecurringRule } from "@/lib/types";
import type { FinanceLookups } from "@/components/finance/types";

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: monthName(`2026-${String(i + 1).padStart(2, "0")}`) }));

function RuleDialog({ open, onClose, editing, lookups, today }: { open: boolean; onClose: () => void; editing: RecurringRule | null; lookups: FinanceLookups; today: string }) {
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      direction: editing?.direction ?? ("out" as "in" | "out"),
      description: editing?.description ?? "",
      category_id: editing?.category_id ?? "",
      supplier: editing?.supplier ?? "",
      client_id: editing?.client_id ?? "",
      amount: editing?.amount_cents ?? (null as number | null),
      frequency: editing?.frequency ?? ("monthly" as "monthly" | "yearly"),
      day: editing?.day_of_month ?? 5,
      month: editing?.month_of_year ?? 1,
      start_date: editing?.start_date ?? today,
      end_date: editing?.end_date ?? "",
      account_id: editing?.account_id ?? "",
      payment_method: editing?.payment_method ?? "",
      active: editing?.active ?? true,
      notes: editing?.notes ?? "",
      apply_to_open: true,
    }),
    [editing, today],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const cats = lookups.categories.filter((c) => c.kind === f.direction && c.active);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar recorrência" : "Nova recorrência"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              exec(
                () =>
                  saveRecurringRule({
                    id: editing?.id ?? null,
                    direction: f.direction,
                    description: f.description,
                    category_id: f.category_id || null,
                    supplier: f.supplier || null,
                    client_id: f.client_id || null,
                    person_id: null,
                    amount_cents: f.amount ?? 0,
                    frequency: f.frequency,
                    day_of_month: f.day,
                    month_of_year: f.frequency === "yearly" ? f.month : null,
                    start_date: f.start_date,
                    end_date: f.end_date || null,
                    account_id: f.account_id || null,
                    payment_method: f.payment_method || null,
                    active: f.active,
                    notes: f.notes || null,
                    apply_to_open: f.apply_to_open,
                  }),
                onClose,
              )
            }
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!editing && (
          <Field label="Tipo">
            <Select
              value={f.direction}
              onChange={(e) => setF({ ...f, direction: e.target.value as "in" | "out", category_id: "" })}
              options={[
                { value: "out", label: "Despesa" },
                { value: "in", label: "Receita" },
              ]}
            />
          </Field>
        )}
        <Field label="Descrição" required className={editing ? "sm:col-span-2" : ""}>
          <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ex.: Aluguel do escritório" />
        </Field>
        <Field label="Categoria">
          <Select value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })} placeholder="Sem categoria" options={cats.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Valor" required>
          <MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
        </Field>
        {f.direction === "out" ? (
          <Field label="Fornecedor">
            <Input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} />
          </Field>
        ) : (
          <Field label="Cliente">
            <Select value={f.client_id} onChange={(e) => setF({ ...f, client_id: e.target.value })} placeholder="—" options={lookups.clients.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
        )}
        <Field label="Frequência">
          <Select
            value={f.frequency}
            onChange={(e) => setF({ ...f, frequency: e.target.value as "monthly" | "yearly" })}
            options={[
              { value: "monthly", label: "Mensal" },
              { value: "yearly", label: "Anual" },
            ]}
          />
        </Field>
        <Field label="Dia do vencimento" hint="Em meses mais curtos, usa o último dia">
          <Input type="number" min={1} max={31} value={f.day} onChange={(e) => setF({ ...f, day: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })} />
        </Field>
        {f.frequency === "yearly" && (
          <Field label="Mês">
            <Select value={String(f.month)} onChange={(e) => setF({ ...f, month: Number(e.target.value) })} options={MONTHS} />
          </Field>
        )}
        <Field label="Início">
          <Input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
        </Field>
        <Field label="Término (opcional)">
          <Input type="date" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} />
        </Field>
        <Field label="Conta">
          <Select value={f.account_id} onChange={(e) => setF({ ...f, account_id: e.target.value })} placeholder="—" options={lookups.accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })} placeholder="—" options={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))} />
        </Field>
        {editing && (
          <>
            <div className="flex items-center justify-between rounded-lg border px-3 py-2 sm:col-span-2">
              <div>
                <p className="text-sm font-medium">Ativa</p>
                <p className="text-xs text-muted-foreground">Ao desativar, os lançamentos futuros ainda em aberto são cancelados (o histórico permanece).</p>
              </div>
              <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={f.apply_to_open} onChange={(e) => setF({ ...f, apply_to_open: e.target.checked })} />
              Aplicar valor e descrição aos lançamentos futuros ainda em aberto
            </label>
          </>
        )}
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}

export function RulesView({
  rules,
  lookups,
  canEdit,
  nextByRule,
  countByRule,
  today,
}: {
  rules: RecurringRule[];
  lookups: FinanceLookups;
  canEdit: boolean;
  nextByRule: Record<string, { date: string; status: string } | null>;
  countByRule: Record<string, number>;
  today: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<RecurringRule | null>(null);
  const catName = (id: string | null) => lookups.categories.find((c) => c.id === id)?.name ?? "—";
  const columns: Column<RecurringRule>[] = [
    {
      key: "desc",
      header: "Descrição",
      cell: (r) => (
        <div>
          <p className="font-medium">{r.description}</p>
          <p className="text-xs text-muted-foreground">
            {catName(r.category_id)}
            {r.supplier && ` · ${r.supplier}`}
          </p>
        </div>
      ),
      sortValue: (r) => r.description.toLowerCase(),
      searchValue: (r) => `${r.description} ${r.supplier ?? ""} ${catName(r.category_id)}`,
    },
    { key: "type", header: "Tipo", cell: (r) => <Badge tone={r.direction === "in" ? "success" : "neutral"}>{r.direction === "in" ? "Receita" : "Despesa"}</Badge> },
    {
      key: "freq",
      header: "Frequência",
      cell: (r) => (r.frequency === "monthly" ? `Mensal, dia ${r.day_of_month}` : `Anual, ${r.day_of_month}/${String(r.month_of_year).padStart(2, "0")}`),
    },
    { key: "next", header: "Próximo vencimento", cell: (r) => (nextByRule[r.id] ? formatDateBR(nextByRule[r.id]!.date) : "—"), sortValue: (r) => nextByRule[r.id]?.date ?? "9999" },
    { key: "count", header: "Gerados", align: "right", cell: (r) => countByRule[r.id] ?? 0 },
    { key: "amount", header: "Valor", align: "right", cell: (r) => formatBRL(r.amount_cents), sortValue: (r) => r.amount_cents },
    {
      key: "status",
      header: "Situação",
      cell: (r) => (!r.active ? <Badge tone="muted">Inativa</Badge> : r.end_date && r.end_date < today ? <Badge tone="neutral">Encerrada</Badge> : <Badge tone="success">Ativa</Badge>),
    },
  ];
  const monthlyOut = rules.filter((r) => r.active && r.direction === "out").reduce((a, r) => a + (r.frequency === "monthly" ? r.amount_cents : Math.round(r.amount_cents / 12)), 0);
  return (
    <Card>
      <DataTable
        rows={rules}
        columns={columns}
        rowKey={(r) => r.id}
        onRowClick={canEdit ? (r) => (setEditing(r), setOpen(true)) : undefined}
        toolbar={
          <>
            <span className="text-xs text-muted-foreground">Despesas recorrentes: {formatBRL(monthlyOut)}/mês</span>
            {canEdit && (
              <Button onClick={() => (setEditing(null), setOpen(true))}>
                <Plus /> Nova recorrência
              </Button>
            )}
          </>
        }
      />
      <RuleDialog open={open} onClose={() => setOpen(false)} editing={editing} lookups={lookups} today={today} />
    </Card>
  );
}
