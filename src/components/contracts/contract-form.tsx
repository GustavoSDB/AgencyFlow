"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Dialog, Field, Input, Notice, Select, Textarea } from "@/components/ui/primitives";
import { MoneyInput } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { saveContract } from "@/actions/contracts";
import { PAYMENT_METHODS, SERVICES } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import { monthStart } from "@/lib/dates";
import type { Contract } from "@/lib/types";

export function ContractDialog({
  open,
  onClose,
  editing,
  clients,
  categories,
  accounts,
  defaultClientId,
  today,
}: {
  open: boolean;
  onClose: () => void;
  editing: Contract | null;
  clients: Array<{ id: string; name: string; due_day: number | null; payment_method: string | null }>;
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
  defaultClientId?: string;
  today: string;
}) {
  const router = useRouter();
  const { pending, exec } = useAction();
  const init = React.useCallback(() => {
    const cl = clients.find((c) => c.id === (editing?.client_id ?? defaultClientId));
    return {
      client_id: editing?.client_id ?? defaultClientId ?? "",
      title: editing?.title ?? "",
      type: editing?.type ?? ("recurring" as Contract["type"]),
      services: editing?.services ?? ([] as string[]),
      category_id: editing?.category_id ?? "",
      amount: editing?.amount_cents ?? (null as number | null),
      installments: editing?.installments ?? 1,
      start_date: editing?.start_date ?? today,
      end_date: editing?.end_date ?? "",
      billing_start_date: editing?.billing_start_date ?? "",
      due_day: editing?.due_day ?? cl?.due_day ?? 10,
      payment_method: editing?.payment_method ?? cl?.payment_method ?? "",
      account_id: editing?.account_id ?? "",
      adjustment_index: editing?.adjustment_index ?? "",
      next_adjustment_date: editing?.next_adjustment_date ?? "",
      auto_renew: editing?.auto_renew ?? false,
      renewal_notice_days: editing?.renewal_notice_days ?? 30,
      status: (editing?.status === "draft" ? "draft" : "active") as "draft" | "active",
      notes: editing?.notes ?? "",
      customService: "",
    };
  }, [editing, defaultClientId, clients, today]);
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));
  const locked = !!editing && editing.status !== "draft";
  const pastStart = !editing && f.type === "recurring" && f.start_date < monthStart(today);
  const toggleService = (s: string) => set("services", f.services.includes(s) ? f.services.filter((x) => x !== s) : [...f.services, s]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar contrato" : "Novo contrato"}
      description={locked ? "Valor, tipo e vigência são alterados pelas ações do contrato (reajuste, aditivo, renovação), que mantêm o histórico." : undefined}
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
                  saveContract({
                    id: editing?.id ?? null,
                    client_id: f.client_id,
                    title: f.title,
                    type: f.type,
                    services: f.services,
                    category_id: f.category_id || null,
                    amount_cents: f.amount ?? 0,
                    installments: f.type === "one_time" ? f.installments : 1,
                    start_date: f.start_date,
                    end_date: f.end_date || null,
                    billing_start_date: f.billing_start_date || (pastStart ? monthStart(today) : null),
                    due_day: f.due_day,
                    payment_method: f.payment_method || null,
                    account_id: f.account_id || null,
                    adjustment_index: f.adjustment_index || null,
                    next_adjustment_date: f.next_adjustment_date || null,
                    auto_renew: f.auto_renew,
                    renewal_notice_days: f.renewal_notice_days,
                    status: f.status,
                    notes: f.notes || null,
                  }),
                (r) => {
                  onClose();
                  const id = (r.data as { id?: string } | undefined)?.id;
                  if (!editing && id) router.push(`/contratos/${id}`);
                },
              )
            }
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cliente" required>
          <Select
            disabled={!!editing}
            value={f.client_id}
            onChange={(e) => {
              const cl = clients.find((c) => c.id === e.target.value);
              setF((s) => ({ ...s, client_id: e.target.value, due_day: cl?.due_day ?? s.due_day, payment_method: cl?.payment_method ?? s.payment_method }));
            }}
            placeholder="Selecione"
            options={clients.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Field>
        <Field label="Título" required>
          <Input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Ex.: Gestão de redes sociais + tráfego pago" />
        </Field>
        <Field label="Tipo">
          <Select
            disabled={locked}
            value={f.type}
            onChange={(e) => set("type", e.target.value as Contract["type"])}
            options={[
              { value: "recurring", label: "Recorrente (mensalidade)" },
              { value: "one_time", label: "Pontual (projeto)" },
            ]}
          />
        </Field>
        <Field label={f.type === "recurring" ? "Valor mensal" : "Valor total"} required hint={f.type === "one_time" && f.installments > 1 && f.amount ? `${f.installments}x de aprox. ${formatBRL(Math.round(f.amount / f.installments))}` : undefined}>
          <MoneyInput value={f.amount} onChange={(v) => set("amount", v)} disabled={locked} />
        </Field>
        {f.type === "one_time" && (
          <Field label="Parcelas">
            <Input type="number" min={1} max={60} disabled={locked} value={f.installments} onChange={(e) => set("installments", Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
          </Field>
        )}
        <Field label="Dia de vencimento">
          <Input type="number" min={1} max={31} value={f.due_day} onChange={(e) => set("due_day", Math.max(1, Math.min(31, Number(e.target.value) || 1)))} />
        </Field>
        <Field label="Início da vigência">
          <Input type="date" disabled={locked} value={f.start_date} onChange={(e) => set("start_date", e.target.value)} />
        </Field>
        <Field label="Término (vazio = indeterminado)">
          <Input type="date" disabled={locked} value={f.end_date} onChange={(e) => set("end_date", e.target.value)} />
        </Field>
        <Field label="Gerar cobranças a partir de" hint="Evita gerar mensalidades antigas de contratos já em andamento">
          <Input type="date" value={f.billing_start_date || (pastStart ? monthStart(today) : "")} onChange={(e) => set("billing_start_date", e.target.value)} />
        </Field>
        <Field label="Categoria de receita">
          <Select value={f.category_id} onChange={(e) => set("category_id", e.target.value)} placeholder="Padrão (mensalidades/serviços)" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={f.payment_method} onChange={(e) => set("payment_method", e.target.value)} placeholder="—" options={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Conta de recebimento">
          <Select value={f.account_id} onChange={(e) => set("account_id", e.target.value)} placeholder="—" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
        <Field label="Índice de reajuste">
          <Input list="indexes" value={f.adjustment_index} onChange={(e) => set("adjustment_index", e.target.value)} placeholder="IPCA, IGP-M, fixo..." />
          <datalist id="indexes">
            {["IPCA", "IGP-M", "INPC", "Percentual fixo", "Sem reajuste"].map((i) => (
              <option key={i} value={i} />
            ))}
          </datalist>
        </Field>
        <Field label="Próximo reajuste">
          <Input type="date" value={f.next_adjustment_date} onChange={(e) => set("next_adjustment_date", e.target.value)} />
        </Field>
        <Field label="Aviso de renovação (dias antes)">
          <Input type="number" min={0} max={365} value={f.renewal_notice_days} onChange={(e) => set("renewal_notice_days", Number(e.target.value) || 0)} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <Checkbox checked={f.auto_renew} onChange={(e) => set("auto_renew", e.target.checked)} /> Renovação automática (12 meses)
        </label>
        <Field label="Serviços contratados" className="sm:col-span-2">
          <div className="flex flex-wrap gap-1.5">
            {[...new Set([...SERVICES, ...f.services])].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => toggleService(s)}
                className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors ${f.services.includes(s) ? "border-brand bg-brand/10 text-brand" : "text-muted-foreground hover:bg-muted"}`}
              >
                {s}
              </button>
            ))}
            <Input
              className="h-7 w-44 text-xs"
              placeholder="Outro serviço + Enter"
              value={f.customService}
              onChange={(e) => set("customService", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && f.customService.trim()) {
                  e.preventDefault();
                  setF((s) => ({ ...s, services: [...s.services, s.customService.trim()], customService: "" }));
                }
              }}
            />
          </div>
        </Field>
        {!editing && (
          <Field label="Situação inicial">
            <Select
              value={f.status}
              onChange={(e) => set("status", e.target.value as "draft" | "active")}
              options={[
                { value: "active", label: "Vigente — gerar cobranças" },
                { value: "draft", label: "Rascunho — sem cobranças" },
              ]}
            />
          </Field>
        )}
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
      </div>
      {pastStart && (
        <div className="mt-4">
          <Notice tone="info">O contrato começou antes deste mês: as cobranças serão geradas a partir do mês atual. Ajuste a data acima se quiser registrar meses anteriores.</Notice>
        </div>
      )}
    </Dialog>
  );
}
