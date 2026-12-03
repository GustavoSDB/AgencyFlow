"use client";

import * as React from "react";
import { ArrowRightLeft, Plus } from "lucide-react";
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, Select, Switch, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, DataTable, MoneyInput, type Column } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { createTransfer, reverseTransfer, saveAccount, setReconciled } from "@/actions/finance";
import { formatBRL } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import { ACCOUNT_TYPES } from "@/lib/labels";
import type { FinancialAccount, Transfer } from "@/lib/types";

type AccountRow = FinancialAccount & { balance: number };
export interface ReconRow {
  kind: "settlement" | "transfer";
  id: string;
  date: string;
  account_id: string;
  description: string;
  amount: number;
  reconciled: boolean;
}

function AccountDialog({ open, onClose, editing, today }: { open: boolean; onClose: () => void; editing: AccountRow | null; today: string }) {
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      name: editing?.name ?? "",
      type: editing?.type ?? "bank",
      institution: editing?.institution ?? "",
      opening_balance_cents: editing?.opening_balance_cents ?? 0,
      negative: (editing?.opening_balance_cents ?? 0) < 0,
      opening_date: editing?.opening_date ?? today,
      include_in_balance: editing?.include_in_balance ?? true,
      active: editing?.active ?? true,
      notes: editing?.notes ?? "",
    }),
    [editing, today],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Editar conta" : "Nova conta financeira"}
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
                  saveAccount({
                    id: editing?.id ?? null,
                    name: f.name,
                    type: f.type,
                    institution: f.institution || null,
                    opening_balance_cents: Math.abs(f.opening_balance_cents) * (f.negative ? -1 : 1),
                    opening_date: f.opening_date,
                    include_in_balance: f.include_in_balance,
                    active: f.active,
                    notes: f.notes || null,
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
        <Field label="Nome" required>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Conta PJ Banco X" />
        </Field>
        <Field label="Tipo">
          <Select
            value={f.type}
            onChange={(e) => {
              const type = e.target.value as AccountRow["type"];
              setF({ ...f, type, include_in_balance: type === "credit_card" ? false : f.include_in_balance });
            }}
            options={Object.entries(ACCOUNT_TYPES).map(([value, label]) => ({ value, label }))}
          />
        </Field>
        <Field label="Instituição">
          <Input value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} />
        </Field>
        <Field label="Data do saldo inicial">
          <Input type="date" value={f.opening_date} onChange={(e) => setF({ ...f, opening_date: e.target.value })} />
        </Field>
        <Field label="Saldo inicial" hint={f.type === "credit_card" ? "Para cartões, informe a fatura em aberto como saldo negativo." : undefined}>
          <MoneyInput value={Math.abs(f.opening_balance_cents)} onChange={(v) => setF({ ...f, opening_balance_cents: v ?? 0 })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <Checkbox checked={f.negative} onChange={(e) => setF({ ...f, negative: e.target.checked })} /> Saldo negativo
        </label>
        <div className="flex items-center justify-between rounded-lg border px-3 py-2 sm:col-span-2">
          <div>
            <p className="text-sm font-medium">Compõe o saldo de caixa</p>
            <p className="text-xs text-muted-foreground">Desative para cartões de crédito ou contas que não representam dinheiro disponível.</p>
          </div>
          <Switch checked={f.include_in_balance} onCheckedChange={(v) => setF({ ...f, include_in_balance: v })} />
        </div>
        {editing && (
          <div className="flex items-center justify-between rounded-lg border px-3 py-2 sm:col-span-2">
            <div>
              <p className="text-sm font-medium">Conta ativa</p>
              <p className="text-xs text-muted-foreground">Contas inativas são mantidas no histórico, mas não aparecem para novos lançamentos.</p>
            </div>
            <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} />
          </div>
        )}
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}

function TransferDialog({ open, onClose, accounts, today }: { open: boolean; onClose: () => void; accounts: AccountRow[]; today: string }) {
  const { pending, exec } = useAction();
  const active = accounts.filter((a) => a.active);
  const [f, setF] = React.useState({ from: "", to: "", amount: null as number | null, date: today, description: "" });
  React.useEffect(() => {
    if (open) setF({ from: active[0]?.id ?? "", to: active[1]?.id ?? "", amount: null, date: today, description: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const options = active.map((a) => ({ value: a.id, label: `${a.name} (${formatBRL(a.balance)})` }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Transferência entre contas"
      description="Movimentação interna: altera o saldo das contas, mas não é receita nem despesa. Use também para pagar a fatura do cartão."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            disabled={!f.amount || !f.from || !f.to || f.from === f.to}
            onClick={() => exec(() => createTransfer({ from_account_id: f.from, to_account_id: f.to, amount_cents: f.amount!, date: f.date, description: f.description || null }), onClose)}
          >
            Transferir
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="De">
          <Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} options={options} />
        </Field>
        <Field label="Para">
          <Select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} options={options} />
        </Field>
        <Field label="Valor">
          <MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
        </Field>
        <Field label="Data">
          <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Descrição" className="sm:col-span-2">
          <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ex.: Aporte na reserva de emergência" />
        </Field>
      </div>
    </Dialog>
  );
}

export function AccountsView({
  tab,
  accounts,
  transfers,
  recon,
  canEdit,
  today,
}: {
  tab: "contas" | "transferencias" | "conciliacao";
  accounts: AccountRow[];
  transfers: Transfer[];
  recon: ReconRow[];
  canEdit: boolean;
  today: string;
}) {
  const { pending, exec } = useAction();
  const [editing, setEditing] = React.useState<AccountRow | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [transferring, setTransferring] = React.useState(false);
  const [reversing, setReversing] = React.useState<string | null>(null);
  const [reconAccount, setReconAccount] = React.useState("");
  const [onlyPending, setOnlyPending] = React.useState(true);
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? "—";

  if (tab === "contas") {
    return (
      <>
        <div className="mb-3 flex justify-end gap-2">
          {canEdit && (
            <>
              <Button variant="outline" onClick={() => setTransferring(true)}>
                <ArrowRightLeft /> Transferir
              </Button>
              <Button onClick={() => setCreating(true)}>
                <Plus /> Nova conta
              </Button>
            </>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => (
            <Card key={a.id} className={`p-4 ${a.active ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {ACCOUNT_TYPES[a.type]}
                    {a.institution && ` · ${a.institution}`}
                  </p>
                </div>
                <div className="flex gap-1">
                  {!a.include_in_balance && <Badge tone="muted">Fora do caixa</Badge>}
                  {!a.active && <Badge tone="muted">Inativa</Badge>}
                </div>
              </div>
              <p className={`mt-3 text-2xl font-semibold tabular ${a.balance < 0 ? "text-danger" : ""}`}>{formatBRL(a.balance)}</p>
              <p className="text-xs text-muted-foreground">
                Saldo inicial {formatBRL(a.opening_balance_cents)} em {formatDateBR(a.opening_date)}
              </p>
              {canEdit && (
                <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={() => setEditing(a)}>
                  Editar
                </Button>
              )}
            </Card>
          ))}
        </div>
        <AccountDialog open={creating || !!editing} onClose={() => (setCreating(false), setEditing(null))} editing={editing} today={today} />
        <TransferDialog open={transferring} onClose={() => setTransferring(false)} accounts={accounts} today={today} />
      </>
    );
  }

  if (tab === "transferencias") {
    const columns: Column<Transfer>[] = [
      { key: "date", header: "Data", cell: (t) => formatDateBR(t.date), sortValue: (t) => t.date },
      { key: "from", header: "De", cell: (t) => name(t.from_account_id), searchValue: (t) => name(t.from_account_id) },
      { key: "to", header: "Para", cell: (t) => name(t.to_account_id), searchValue: (t) => name(t.to_account_id) },
      { key: "desc", header: "Descrição", cell: (t) => t.description ?? "—", searchValue: (t) => t.description ?? "" },
      {
        key: "amount",
        header: "Valor",
        align: "right",
        cell: (t) => <span className={t.reversed_at ? "line-through text-muted-foreground" : ""}>{formatBRL(t.amount_cents)}</span>,
        sortValue: (t) => t.amount_cents,
      },
      {
        key: "actions",
        header: "",
        align: "right",
        cell: (t) =>
          t.reversed_at ? (
            <Badge tone="muted">Estornada</Badge>
          ) : canEdit ? (
            <Button variant="ghost" size="sm" onClick={() => setReversing(t.id)}>
              Estornar
            </Button>
          ) : null,
      },
    ];
    return (
      <Card>
        <DataTable
          rows={transfers}
          columns={columns}
          rowKey={(t) => t.id}
          initialSort={{ key: "date", dir: "desc" }}
          toolbar={
            canEdit && (
              <Button onClick={() => setTransferring(true)}>
                <ArrowRightLeft /> Nova transferência
              </Button>
            )
          }
        />
        <TransferDialog open={transferring} onClose={() => setTransferring(false)} accounts={accounts} today={today} />
        <ConfirmDialog
          open={!!reversing}
          onClose={() => setReversing(null)}
          title="Estornar transferência"
          description="A transferência ficará registrada como estornada e os saldos das contas serão recompostos."
          reason="required"
          destructive
          loading={pending}
          onConfirm={(reason) => exec(() => reverseTransfer({ id: reversing!, reason }), () => setReversing(null))}
        />
      </Card>
    );
  }

  const rows = recon.filter((r) => (!reconAccount || r.account_id === reconAccount) && (!onlyPending || !r.reconciled));
  const columns: Column<ReconRow>[] = [
    {
      key: "check",
      header: "Conciliado",
      align: "center",
      cell: (r) => (
        <Checkbox
          aria-label="Conciliado"
          checked={r.reconciled}
          disabled={!canEdit || pending}
          onChange={(e) => exec(() => setReconciled({ kind: r.kind, id: r.id, value: e.target.checked }))}
        />
      ),
    },
    { key: "date", header: "Data", cell: (r) => formatDateBR(r.date), sortValue: (r) => r.date },
    { key: "account", header: "Conta", cell: (r) => name(r.account_id) },
    { key: "desc", header: "Descrição", cell: (r) => r.description, searchValue: (r) => r.description },
    { key: "amount", header: "Valor", align: "right", cell: (r) => <span className={r.amount < 0 ? "text-danger" : "text-success"}>{formatBRL(r.amount, { signed: true })}</span>, sortValue: (r) => r.amount },
  ];
  const sum = rows.reduce((a, r) => a + r.amount, 0);
  return (
    <Card>
      <p className="px-5 pt-4 text-sm text-muted-foreground">
        Confira cada movimentação com o extrato bancário e marque-a como conciliada. Movimentações não encontradas no extrato devem ser estornadas.
      </p>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => `${r.kind}-${r.id}-${r.account_id}`}
        initialSort={{ key: "date", dir: "desc" }}
        toolbar={
          <>
            <Select aria-label="Conta" className="w-52" value={reconAccount} onChange={(e) => setReconAccount(e.target.value)} placeholder="Todas as contas" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} /> Somente pendentes
            </label>
          </>
        }
        footer={
          rows.length ? (
            <tr className="border-t bg-muted/40 font-medium">
              <td className="px-4 py-2.5" colSpan={4}>
                Total exibido ({rows.length})
              </td>
              <td className="px-4 py-2.5 text-right tabular">{formatBRL(sum, { signed: true })}</td>
            </tr>
          ) : undefined
        }
      />
    </Card>
  );
}
