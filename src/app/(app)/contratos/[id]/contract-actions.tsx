"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Button, Checkbox, Dialog, Field, Input, Notice, Select, Textarea } from "@/components/ui/primitives";
import { MoneyInput } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { ContractDialog } from "@/components/contracts/contract-form";
import { addAmendment, changeContractStatus, changeContractValue, renewContract } from "@/actions/contracts";
import { addMonths, monthStart } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import type { Contract } from "@/lib/types";

type Mode = null | "edit" | "adjust" | "value" | "amend" | "renew" | "suspend" | "reactivate" | "cancel" | "end";

export function ContractActions({
  contract: c,
  today,
  clients,
  categories,
  accounts,
}: {
  contract: Contract;
  today: string;
  clients: Array<{ id: string; name: string; due_day: number | null; payment_method: string | null }>;
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
}) {
  const { pending, exec } = useAction();
  const [mode, setMode] = React.useState<Mode>(null);
  const [amount, setAmount] = React.useState<number | null>(c.amount_cents);
  const [pct, setPct] = React.useState("");
  const [date, setDate] = React.useState(today);
  const [text, setText] = React.useState("");
  const [nextAdj, setNextAdj] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [includeCurrent, setIncludeCurrent] = React.useState(false);
  const close = () => setMode(null);
  const open = (m: Mode) => {
    setAmount(c.amount_cents);
    setPct("");
    setDate(m === "adjust" || m === "value" ? (c.next_adjustment_date && c.next_adjustment_date > today ? c.next_adjustment_date : monthStart(addMonths(today, 1, 1))) : today);
    setText("");
    setNextAdj(c.next_adjustment_date ? addMonths(c.next_adjustment_date, 12) : "");
    setEndDate(c.end_date ? addMonths(c.end_date, 12) : addMonths(today, 12));
    setIncludeCurrent(false);
    setMode(m);
  };
  const live = c.status === "active" || c.status === "suspended";
  const items: Array<{ m: Mode; label: string; show: boolean; danger?: boolean }> = [
    { m: "edit", label: "Editar dados", show: c.status !== "canceled" && c.status !== "ended" },
    { m: "adjust", label: "Reajustar (índice/percentual)", show: live },
    { m: "value", label: "Alterar valor", show: live },
    { m: "amend", label: "Registrar aditivo", show: live },
    { m: "renew", label: "Renovar", show: c.status === "active" || c.status === "ended" },
    { m: "suspend", label: "Suspender", show: c.status === "active" },
    { m: "reactivate", label: "Reativar", show: c.status === "suspended" },
    { m: "end", label: "Encerrar", show: live },
    { m: "cancel", label: "Cancelar contrato", show: live, danger: true },
  ];

  const pctNum = Number(pct.replace(",", "."));
  const adjusted = pct && !Number.isNaN(pctNum) ? Math.round(c.amount_cents * (1 + pctNum / 100)) : amount;

  const statusTitles: Partial<Record<Mode & string, string>> = {
    suspend: "Suspender contrato",
    reactivate: "Reativar contrato",
    cancel: "Cancelar contrato",
    end: "Encerrar contrato",
  };

  return (
    <>
      <details className="relative">
        <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted [&::-webkit-details-marker]:hidden">
          Ações <ChevronDown className="size-4" />
        </summary>
        <div className="absolute right-0 z-20 mt-2 w-60 rounded-xl border bg-card p-1.5 shadow-lg">
          {items
            .filter((i) => i.show)
            .map((i) => (
              <button
                key={i.m}
                type="button"
                onClick={(e) => {
                  (e.currentTarget.closest("details") as HTMLDetailsElement).open = false;
                  open(i.m);
                }}
                className={`block w-full cursor-pointer rounded-md px-3 py-2 text-left text-sm hover:bg-muted ${i.danger ? "text-danger" : ""}`}
              >
                {i.label}
              </button>
            ))}
        </div>
      </details>

      <ContractDialog open={mode === "edit"} onClose={close} editing={c} clients={clients} categories={categories} accounts={accounts} today={today} />

      <Dialog
        open={mode === "adjust" || mode === "value"}
        onClose={close}
        title={mode === "adjust" ? "Reajustar contrato" : "Alterar valor"}
        description={`Valor atual: ${formatBRL(c.amount_cents)}. As mensalidades a partir da data de vigência ainda sem pagamento passam a usar o novo valor; valores já pagos não mudam.`}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              loading={pending}
              disabled={!adjusted || !text.trim()}
              onClick={() =>
                exec(
                  () =>
                    changeContractValue({
                      id: c.id,
                      kind: mode === "adjust" ? "adjustment" : "value_change",
                      new_amount_cents: adjusted!,
                      effective_date: date,
                      description: text,
                      next_adjustment_date: mode === "adjust" ? nextAdj || null : null,
                    }),
                  close,
                )
              }
            >
              Aplicar
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {mode === "adjust" && (
            <Field label="Percentual de reajuste" hint={c.adjustment_index ? `Índice do contrato: ${c.adjustment_index}` : undefined}>
              <Input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="Ex.: 4,62" />
            </Field>
          )}
          <Field label="Novo valor" hint={adjusted && adjusted !== c.amount_cents ? `${adjusted > c.amount_cents ? "+" : ""}${formatPct((adjusted - c.amount_cents) / c.amount_cents)}` : undefined}>
            <MoneyInput value={adjusted ?? null} onChange={(v) => (setPct(""), setAmount(v))} />
          </Field>
          <Field label="Vigência do novo valor (vencimentos a partir de)">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {mode === "adjust" && (
            <Field label="Próximo reajuste">
              <Input type="date" value={nextAdj} onChange={(e) => setNextAdj(e.target.value)} />
            </Field>
          )}
          <Field label="Descrição / justificativa" className="sm:col-span-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={mode === "adjust" ? "Ex.: Reajuste anual pelo IPCA acumulado de 4,62%" : "Ex.: Inclusão de gestão de LinkedIn"} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={mode === "amend"}
        onClose={close}
        title="Registrar aditivo"
        description="Para aditivos que mudam o valor, use “Alterar valor”. Anexe o documento assinado na seção de anexos."
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button loading={pending} disabled={!text.trim()} onClick={() => exec(() => addAmendment({ id: c.id, description: text, effective_date: date }), close)}>
              Registrar
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label="Vigência">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Descrição do aditivo">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={mode === "renew"}
        onClose={close}
        title="Renovar contrato"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button loading={pending} disabled={!endDate} onClick={() => exec(() => renewContract({ id: c.id, new_end_date: endDate, description: text || undefined }), close)}>
              Renovar
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Novo término">
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          <Field label="Observação" className="sm:col-span-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={!!mode && !!statusTitles[mode]}
        onClose={close}
        title={mode ? statusTitles[mode] ?? "" : ""}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Voltar
            </Button>
            <Button
              variant={mode === "cancel" ? "destructive" : "default"}
              loading={pending}
              disabled={text.trim().length < 3}
              onClick={() =>
                exec(
                  () => changeContractStatus({ id: c.id, action: mode as "suspend", date, reason: text, include_current_month: includeCurrent }),
                  close,
                )
              }
            >
              Confirmar
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          {mode !== "reactivate" ? (
            <Notice tone={mode === "cancel" ? "danger" : "warning"}>
              Mensalidades futuras ainda sem pagamento serão canceladas (com histórico preservado). Valores vencidos em aberto continuam cobráveis.
            </Notice>
          ) : (
            <Notice tone="info">As cobranças voltam a ser geradas a partir da data informada; os meses de suspensão não são cobrados.</Notice>
          )}
          <Field label={mode === "reactivate" ? "Cobrar a partir de" : "Data"}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {(mode === "cancel" || mode === "suspend" || mode === "end") && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={includeCurrent} onChange={(e) => setIncludeCurrent(e.target.checked)} />
              Cancelar também a mensalidade do mês da data informada
            </label>
          )}
          <Field label="Motivo (obrigatório, fica registrado)">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
