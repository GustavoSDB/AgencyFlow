"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Badge, Button, Checkbox, Dialog, Field, Input, Notice, Select, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, MoneyInput } from "@/components/ui/data";
import { cancelTransaction, renegotiateTransaction, reverseSettlement, saveTransaction, setReconciled, settleTransaction } from "@/actions/finance";
import { formatBRL } from "@/lib/money";
import { addMonths, formatDateBR, todayISO } from "@/lib/dates";
import { PAYMENT_METHODS, TX_STATUS } from "@/lib/labels";
import type { ActionResult, Transaction } from "@/lib/types";
import type { FinanceLookups, TxRow } from "./types";

export function useAction() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const exec = React.useCallback(
    <T,>(fn: () => Promise<ActionResult<T>>, onOk?: (r: ActionResult<T> & { ok: true }) => void) => {
      start(async () => {
        const r = await fn();
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        if (r.message) toast.success(r.message);
        onOk?.(r);
        router.refresh();
      });
    },
    [router],
  );
  return { pending, exec };
}

const methodOptions = Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }));

// ----------------------------------------------------------------------
// Novo / editar lançamento
// ----------------------------------------------------------------------
export interface TxDefaults {
  direction: "in" | "out";
  client_id?: string | null;
  contract_id?: string | null;
  person_id?: string | null;
  subscription_id?: string | null;
  equipment_id?: string | null;
  category_id?: string | null;
  description?: string;
}

export function TransactionDialog({
  open,
  onClose,
  lookups,
  editing,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  lookups: FinanceLookups;
  editing?: Transaction | null;
  defaults?: TxDefaults;
}) {
  const today = todayISO();
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      direction: editing?.direction ?? defaults?.direction ?? "in",
      description: editing?.description ?? defaults?.description ?? "",
      category_id: editing?.category_id ?? defaults?.category_id ?? "",
      client_id: editing?.client_id ?? defaults?.client_id ?? "",
      person_id: editing?.person_id ?? defaults?.person_id ?? "",
      supplier: editing?.supplier ?? "",
      amount_cents: editing?.amount_cents ?? (null as number | null),
      competence_date: editing?.competence_date ?? today,
      due_date: editing?.due_date ?? today,
      status: (editing?.status === "planned" ? "planned" : "pending") as "planned" | "pending",
      payment_method: editing?.payment_method ?? "",
      account_id: editing?.account_id ?? "",
      is_pass_through: editing?.is_pass_through ?? false,
      notes: editing?.notes ?? "",
      installments: 1,
      settleNow: false,
      settleAccount: lookups.accounts.find((a) => a.active)?.id ?? "",
      paid_at: today,
    }),
    [editing, defaults, today, lookups.accounts],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));

  const cats = lookups.categories.filter((c) => c.kind === f.direction && (c.active || c.id === f.category_id));
  const selectedCat = lookups.categories.find((c) => c.id === f.category_id);
  const isIn = f.direction === "in";

  const submit = () => {
    if (!f.amount_cents) return toast.error("Informe o valor.");
    exec(
      () =>
        saveTransaction({
          id: editing?.id ?? null,
          direction: f.direction,
          description: f.description,
          category_id: f.category_id || null,
          client_id: f.client_id || null,
          contract_id: editing?.contract_id ?? defaults?.contract_id ?? null,
          person_id: f.person_id || null,
          subscription_id: editing?.subscription_id ?? defaults?.subscription_id ?? null,
          equipment_id: editing?.equipment_id ?? defaults?.equipment_id ?? null,
          supplier: f.supplier || null,
          amount_cents: f.amount_cents!,
          competence_date: f.competence_date,
          due_date: f.due_date,
          status: f.status,
          payment_method: f.payment_method || null,
          account_id: f.account_id || null,
          responsible_person_id: null,
          is_pass_through: f.is_pass_through || !!selectedCat?.is_pass_through,
          notes: f.notes || null,
          installments: editing ? 1 : f.installments,
          settle: !editing && f.settleNow ? { account_id: f.settleAccount, paid_at: f.paid_at } : null,
        }),
      () => onClose(),
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar lançamento" : isIn ? "Nova receita" : "Nova despesa"}
      description={editing && editing.source !== "manual" ? "Lançamento gerado automaticamente — alterações valem apenas para este título." : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={pending}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!editing && !defaults && (
          <Field label="Tipo" className="sm:col-span-2">
            <div className="inline-flex rounded-lg bg-muted p-1">
              {(["in", "out"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setF((s) => ({ ...s, direction: d, category_id: "" }))}
                  className={`cursor-pointer rounded-md px-4 py-1.5 text-xs font-medium ${f.direction === d ? "bg-card shadow-sm" : "text-muted-foreground"}`}
                >
                  {d === "in" ? "Receita" : "Despesa"}
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label="Descrição" required className="sm:col-span-2">
          <Input value={f.description} onChange={(e) => set("description", e.target.value)} placeholder={isIn ? "Ex.: Mensalidade de gestão de tráfego" : "Ex.: Aluguel do escritório"} />
        </Field>
        <Field label="Categoria">
          <Select value={f.category_id} onChange={(e) => set("category_id", e.target.value)} placeholder="Sem categoria" options={cats.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Valor" required hint={!editing && f.installments > 1 && f.amount_cents ? `${f.installments} parcelas de aprox. ${formatBRL(Math.round(f.amount_cents / f.installments))}` : undefined}>
          <MoneyInput value={f.amount_cents} onChange={(v) => set("amount_cents", v)} />
        </Field>
        {isIn ? (
          <Field label="Cliente">
            <Select value={f.client_id} onChange={(e) => set("client_id", e.target.value)} placeholder="Sem cliente" options={lookups.clients.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
        ) : (
          <Field label="Fornecedor / favorecido">
            <Input value={f.supplier} onChange={(e) => set("supplier", e.target.value)} />
          </Field>
        )}
        {isIn ? (
          <Field label="Responsável / colaborador vinculado">
            <Select value={f.person_id} onChange={(e) => set("person_id", e.target.value)} placeholder="—" options={lookups.people.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
        ) : (
          <Field label="Cliente ou colaborador vinculado">
            <div className="grid grid-cols-2 gap-2">
              <Select value={f.client_id} onChange={(e) => set("client_id", e.target.value)} placeholder="Cliente" options={lookups.clients.map((c) => ({ value: c.id, label: c.name }))} />
              <Select value={f.person_id} onChange={(e) => set("person_id", e.target.value)} placeholder="Colaborador" options={lookups.people.map((p) => ({ value: p.id, label: p.name }))} />
            </div>
          </Field>
        )}
        <Field label="Competência" hint="Mês ao qual o valor pertence (DRE)">
          <Input type="date" value={f.competence_date} onChange={(e) => set("competence_date", e.target.value)} />
        </Field>
        <Field label="Vencimento">
          <Input type="date" value={f.due_date} onChange={(e) => set("due_date", e.target.value)} />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={f.payment_method} onChange={(e) => set("payment_method", e.target.value)} placeholder="—" options={methodOptions} />
        </Field>
        <Field label="Conta prevista">
          <Select value={f.account_id} onChange={(e) => set("account_id", e.target.value)} placeholder="—" options={lookups.accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
        <Field label="Situação">
          <Select
            value={f.status}
            onChange={(e) => set("status", e.target.value as "planned" | "pending")}
            options={[
              { value: "pending", label: "Confirmado (pendente)" },
              { value: "planned", label: "Previsto (estimativa)" },
            ]}
          />
        </Field>
        {!editing && (
          <Field label="Parcelas" hint="Divide o valor em parcelas mensais">
            <Input type="number" min={1} max={120} value={f.installments} onChange={(e) => set("installments", Math.max(1, Math.min(120, Number(e.target.value) || 1)))} />
          </Field>
        )}
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <Checkbox checked={f.is_pass_through || !!selectedCat?.is_pass_through} disabled={!!selectedCat?.is_pass_through} onChange={(e) => set("is_pass_through", e.target.checked)} />
          Verba de terceiros (ex.: verba de tráfego do cliente) — não conta como faturamento nem despesa da agência
        </label>
        {!editing && (
          <div className="rounded-lg border p-3 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Checkbox checked={f.settleNow} onChange={(e) => set("settleNow", e.target.checked)} />
              {isIn ? "Já foi recebido" : "Já foi pago"}
              {f.installments > 1 && <span className="font-normal text-muted-foreground">(somente a 1ª parcela)</span>}
            </label>
            {f.settleNow && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Conta">
                  <Select value={f.settleAccount} onChange={(e) => set("settleAccount", e.target.value)} options={lookups.accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }))} />
                </Field>
                <Field label="Data do pagamento">
                  <Input type="date" max={today} value={f.paid_at} onChange={(e) => set("paid_at", e.target.value)} />
                </Field>
              </div>
            )}
          </div>
        )}
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Baixa (total ou parcial)
// ----------------------------------------------------------------------
export function SettleDialog({ row, onClose, lookups }: { row: TxRow | null; onClose: () => void; lookups: FinanceLookups }) {
  const { pending, exec } = useAction();
  const today = todayISO();
  const [amount, setAmount] = React.useState<number | null>(null);
  const [account, setAccount] = React.useState("");
  const [date, setDate] = React.useState(today);
  const [method, setMethod] = React.useState("");
  const [notes, setNotes] = React.useState("");
  React.useEffect(() => {
    if (row) {
      setAmount(row.open);
      setAccount(row.tx.account_id ?? lookups.accounts.find((a) => a.active)?.id ?? "");
      setDate(today);
      setMethod(row.tx.payment_method ?? "");
      setNotes("");
    }
  }, [row, lookups.accounts, today]);
  if (!row) return null;
  const isIn = row.tx.direction === "in";
  const partial = amount !== null && amount < row.open;
  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      title={isIn ? "Registrar recebimento" : "Registrar pagamento"}
      description={`${row.tx.description} · em aberto: ${formatBRL(row.open)}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            disabled={!amount || !account}
            onClick={() =>
              exec(
                () =>
                  settleTransaction({
                    transaction_id: row.tx.id,
                    account_id: account,
                    amount_cents: amount!,
                    paid_at: date,
                    method: method || null,
                    notes: notes || null,
                  }),
                onClose,
              )
            }
          >
            {partial ? "Registrar baixa parcial" : "Confirmar baixa"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valor" hint={partial ? `Restarão ${formatBRL(row.open - (amount ?? 0))} em aberto.` : "Valor total em aberto"}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Data">
          <Input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Conta">
          <Select value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Selecione" options={lookups.accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
        <Field label="Forma">
          <Select value={method} onChange={(e) => setMethod(e.target.value)} placeholder="—" options={methodOptions} />
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      {amount !== null && amount > row.open && (
        <div className="mt-4">
          <Notice tone="danger">O valor excede o saldo em aberto. Para juros/multa, edite o valor do título antes da baixa.</Notice>
        </div>
      )}
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Renegociação
// ----------------------------------------------------------------------
export function RenegotiateDialog({ row, onClose }: { row: TxRow | null; onClose: () => void }) {
  const { pending, exec } = useAction();
  const [parts, setParts] = React.useState<Array<{ amount_cents: number | null; due_date: string }>>([]);
  const [reason, setReason] = React.useState("");
  React.useEffect(() => {
    if (row) {
      setParts([{ amount_cents: row.open, due_date: addMonths(todayISO(), 0) }]);
      setReason("");
    }
  }, [row]);
  if (!row) return null;
  const total = parts.reduce((a, p) => a + (p.amount_cents ?? 0), 0);
  const split = (n: number) => {
    const base = Math.floor(row.open / n);
    const rest = row.open - base * n;
    setParts(Array.from({ length: n }, (_, i) => ({ amount_cents: base + (i < rest ? 1 : 0), due_date: addMonths(todayISO(), i) })));
  };
  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      size="lg"
      title="Renegociar título"
      description={`${row.tx.description} · em aberto: ${formatBRL(row.open)}. O título original fica registrado como renegociado.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            disabled={!reason.trim() || parts.some((p) => !p.amount_cents || !p.due_date)}
            onClick={() =>
              exec(
                () => renegotiateTransaction({ id: row.tx.id, reason, installments: parts.map((p) => ({ amount_cents: p.amount_cents!, due_date: p.due_date })) }),
                onClose,
              )
            }
          >
            Confirmar renegociação
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        Dividir em:
        {[1, 2, 3, 4, 6].map((n) => (
          <Button key={n} size="sm" variant="outline" onClick={() => split(n)}>
            {n}x
          </Button>
        ))}
      </div>
      <div className="space-y-2">
        {parts.map((p, i) => (
          <div key={i} className="grid grid-cols-[2rem_1fr_1fr_2rem] items-center gap-2">
            <span className="text-xs text-muted-foreground">{i + 1}ª</span>
            <MoneyInput value={p.amount_cents} onChange={(v) => setParts((list) => list.map((x, j) => (j === i ? { ...x, amount_cents: v } : x)))} />
            <Input type="date" value={p.due_date} onChange={(e) => setParts((list) => list.map((x, j) => (j === i ? { ...x, due_date: e.target.value } : x)))} />
            <Button variant="ghost" size="icon-sm" disabled={parts.length === 1} onClick={() => setParts((list) => list.filter((_, j) => j !== i))} aria-label="Remover parcela">
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setParts((l) => [...l, { amount_cents: null, due_date: addMonths(l[l.length - 1]?.due_date ?? todayISO(), 1) }])}>
          <Plus /> Adicionar parcela
        </Button>
      </div>
      <p className="mt-3 text-sm">
        Total renegociado: <strong className="tabular">{formatBRL(total)}</strong>
        {total !== row.open && <span className="ml-2 text-muted-foreground">({total > row.open ? "+" : ""}{formatBRL(total - row.open)} em relação ao saldo — juros/desconto acordados)</span>}
      </p>
      <Field label="Motivo / condições acordadas (obrigatório)" className="mt-4">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
      </Field>
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Detalhe do título: baixas, estornos, conciliação, cancelamento
// ----------------------------------------------------------------------
export function TransactionDetail({
  row,
  onClose,
  lookups,
  canEdit,
  onEdit,
  onSettle,
  onRenegotiate,
}: {
  row: TxRow | null;
  onClose: () => void;
  lookups: FinanceLookups;
  canEdit: boolean;
  onEdit: (row: TxRow) => void;
  onSettle: (row: TxRow) => void;
  onRenegotiate: (row: TxRow) => void;
}) {
  const { pending, exec } = useAction();
  const [reverse, setReverse] = React.useState<string | null>(null);
  const [cancel, setCancel] = React.useState(false);
  if (!row) return null;
  const t = row.tx;
  const isIn = t.direction === "in";
  const closed = row.status === "canceled" || row.status === "renegotiated";
  const accountName = (id: string | null) => lookups.accounts.find((a) => a.id === id)?.name ?? "—";
  const st = TX_STATUS[row.status];
  return (
    <>
      <Dialog
        open={!!row}
        onClose={onClose}
        size="lg"
        title={t.description}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st.tone}>{isIn ? st.in : st.out}</Badge>
            {t.is_pass_through && <Badge tone="info">Verba de terceiros</Badge>}
            {t.source !== "manual" && <Badge tone="muted">Gerado automaticamente</Badge>}
          </span>
        }
        footer={
          canEdit && !closed ? (
            <>
              {row.paid === 0 && (
                <Button variant="ghost" className="mr-auto text-danger" onClick={() => setCancel(true)}>
                  Cancelar título
                </Button>
              )}
              {row.open > 0 && (
                <Button variant="outline" onClick={() => onRenegotiate(row)}>
                  Renegociar
                </Button>
              )}
              <Button variant="outline" onClick={() => onEdit(row)}>
                Editar
              </Button>
              {row.open > 0 && <Button onClick={() => onSettle(row)}>{isIn ? "Receber" : "Pagar"}</Button>}
            </>
          ) : undefined
        }
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Valor</dt>
            <dd className="tabular font-medium">{formatBRL(t.amount_cents)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isIn ? "Recebido" : "Pago"}</dt>
            <dd className="tabular">{formatBRL(row.paid)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Em aberto</dt>
            <dd className="tabular">{formatBRL(row.open)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Vencimento</dt>
            <dd>
              {formatDateBR(t.due_date)}
              {row.daysOverdue > 0 && row.open > 0 && <span className="ml-1 text-danger">({row.daysOverdue} dias)</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Competência</dt>
            <dd>{formatDateBR(t.competence_date)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Categoria</dt>
            <dd>{row.categoryName ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isIn ? "Cliente" : "Favorecido"}</dt>
            <dd>{row.counterpart ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Forma</dt>
            <dd>{t.payment_method ? PAYMENT_METHODS[t.payment_method] ?? t.payment_method : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Conta prevista</dt>
            <dd>{accountName(t.account_id)}</dd>
          </div>
        </dl>
        {t.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{t.notes}</p>}
        {t.cancel_reason && (
          <p className="mt-3 text-sm text-muted-foreground">
            Cancelado em {formatDateBR(t.canceled_at?.slice(0, 10))}: {t.cancel_reason}
          </p>
        )}

        <h4 className="mt-6 mb-2 text-sm font-semibold">Baixas</h4>
        {row.settlements.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5 font-medium">Data</th>
                <th className="py-1.5 font-medium">Conta</th>
                <th className="py-1.5 text-right font-medium">Valor</th>
                <th className="py-1.5 text-center font-medium">Conciliada</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {row.settlements.map((s) => (
                <tr key={s.id} className={`border-b last:border-0 ${s.reversed_at ? "text-muted-foreground line-through" : ""}`}>
                  <td className="py-2">{formatDateBR(s.paid_at)}</td>
                  <td className="py-2">{accountName(s.account_id)}</td>
                  <td className="py-2 text-right tabular">{formatBRL(s.amount_cents)}</td>
                  <td className="py-2 text-center">
                    {!s.reversed_at && (
                      <Checkbox
                        aria-label="Conciliada"
                        checked={s.reconciled}
                        disabled={!canEdit || pending}
                        onChange={(e) => exec(() => setReconciled({ kind: "settlement", id: s.id, value: e.target.checked }))}
                      />
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {s.reversed_at ? (
                      <span className="text-xs no-underline" title={s.reversal_reason ?? ""}>
                        Estornada
                      </span>
                    ) : (
                      canEdit && (
                        <Button variant="ghost" size="sm" onClick={() => setReverse(s.id)}>
                          Estornar
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma baixa registrada.</p>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!reverse}
        onClose={() => setReverse(null)}
        title="Estornar baixa"
        description="O estorno não apaga a baixa: ela fica registrada como estornada e o título volta a ficar em aberto."
        reason="required"
        destructive
        loading={pending}
        confirmLabel="Estornar"
        onConfirm={(reason) => exec(() => reverseSettlement({ id: reverse!, reason }), () => setReverse(null))}
      />
      <ConfirmDialog
        open={cancel}
        onClose={() => setCancel(false)}
        title="Cancelar título"
        description="O título não é excluído: fica como cancelado, com o motivo registrado na auditoria, e deixa de compor os saldos previstos."
        reason="required"
        destructive
        loading={pending}
        confirmLabel="Cancelar título"
        onConfirm={(reason) =>
          exec(
            () => cancelTransaction({ id: t.id, reason }),
            () => {
              setCancel(false);
              onClose();
            },
          )
        }
      />
    </>
  );
}
