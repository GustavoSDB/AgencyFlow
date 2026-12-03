"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, DataTable, MoneyInput, type Column } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { cancelSubscription, saveSubscription } from "@/actions/subscriptions";
import { BILLING_CYCLES, PAYMENT_METHODS, SUBSCRIPTION_CATEGORIES, SUBSCRIPTION_STATUS, USAGE_LEVELS } from "@/lib/labels";
import { formatBRL, formatCurrency } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import { nextRenewal, subscriptionMonthlyBRL } from "@/lib/finance/schedule";
import type { Subscription } from "@/lib/types";

type Opt = { id: string; name: string };

function SubscriptionDialog({ open, onClose, editing, people, accounts, categories, today }: { open: boolean; onClose: () => void; editing: Subscription | null; people: Opt[]; accounts: Opt[]; categories: Opt[]; today: string }) {
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      name: editing?.name ?? "",
      category: editing?.category ?? SUBSCRIPTION_CATEGORIES[0],
      vendor: editing?.vendor ?? "",
      plan: editing?.plan ?? "",
      amount: editing?.amount_cents ?? (null as number | null),
      currency: editing?.currency ?? ("BRL" as Subscription["currency"]),
      fx_rate: String(editing?.fx_rate ?? "1").replace(".", ","),
      billing_cycle: editing?.billing_cycle ?? ("monthly" as Subscription["billing_cycle"]),
      next_renewal_at: editing ? nextRenewal(editing, today) : today,
      seats: editing?.seats ?? 1,
      seats_used: editing?.seats_used ?? 1,
      users: editing?.user_person_ids ?? ([] as string[]),
      payment_method: editing?.payment_method ?? "card",
      account_id: editing?.account_id ?? "",
      category_id: editing?.category_id ?? "",
      responsible_person_id: editing?.responsible_person_id ?? "",
      status: editing?.status ?? ("active" as Subscription["status"]),
      usage_level: editing?.usage_level ?? ("medium" as Subscription["usage_level"]),
      generate_expenses: editing?.generate_expenses ?? true,
      notes: editing?.notes ?? "",
    }),
    [editing, today],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));
  const fx = Number(f.fx_rate.replace(",", ".")) || 1;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar assinatura" : "Nova ferramenta / assinatura"}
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
                  saveSubscription({
                    id: editing?.id ?? null,
                    name: f.name,
                    category: f.category,
                    vendor: f.vendor || null,
                    plan: f.plan || null,
                    amount_cents: f.amount ?? 0,
                    currency: f.currency,
                    fx_rate: fx,
                    billing_cycle: f.billing_cycle,
                    next_renewal_at: f.next_renewal_at,
                    seats: f.seats,
                    seats_used: f.seats_used,
                    user_person_ids: f.users,
                    payment_method: f.payment_method || null,
                    account_id: f.account_id || null,
                    category_id: f.category_id || null,
                    responsible_person_id: f.responsible_person_id || null,
                    status: f.status,
                    usage_level: f.usage_level,
                    generate_expenses: f.generate_expenses,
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
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Ferramenta" required>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Ex.: Adobe Creative Cloud" />
        </Field>
        <Field label="Categoria">
          <Input list="sub-categories" value={f.category} onChange={(e) => set("category", e.target.value)} />
          <datalist id="sub-categories">
            {SUBSCRIPTION_CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Plano">
          <Input value={f.plan} onChange={(e) => set("plan", e.target.value)} />
        </Field>
        <Field label="Fornecedor">
          <Input value={f.vendor} onChange={(e) => set("vendor", e.target.value)} />
        </Field>
        <Field label="Valor por ciclo">
          <MoneyInput value={f.amount} onChange={(v) => set("amount", v)} prefix={f.currency === "BRL" ? "R$" : f.currency === "USD" ? "US$" : "€"} />
        </Field>
        <Field label="Moeda">
          <Select
            value={f.currency}
            onChange={(e) => set("currency", e.target.value as Subscription["currency"])}
            options={[
              { value: "BRL", label: "Real (R$)" },
              { value: "USD", label: "Dólar (US$)" },
              { value: "EUR", label: "Euro (€)" },
            ]}
          />
        </Field>
        {f.currency !== "BRL" && (
          <Field label="Cotação (R$)" hint={f.amount ? `≈ ${formatBRL(Math.round(f.amount * fx))} por ciclo` : "Atualize quando a fatura chegar"}>
            <Input inputMode="decimal" value={f.fx_rate} onChange={(e) => set("fx_rate", e.target.value)} />
          </Field>
        )}
        <Field label="Ciclo de cobrança">
          <Select value={f.billing_cycle} onChange={(e) => set("billing_cycle", e.target.value as Subscription["billing_cycle"])} options={Object.entries(BILLING_CYCLES).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Próxima renovação">
          <Input type="date" value={f.next_renewal_at} onChange={(e) => set("next_renewal_at", e.target.value)} />
        </Field>
        <Field label="Licenças contratadas">
          <Input type="number" min={0} value={f.seats} onChange={(e) => set("seats", Math.max(0, Number(e.target.value) || 0))} />
        </Field>
        <Field label="Licenças em uso">
          <Input type="number" min={0} value={f.seats_used} onChange={(e) => set("seats_used", Math.max(0, Number(e.target.value) || 0))} />
        </Field>
        <Field label="Nível de utilização">
          <Select value={f.usage_level} onChange={(e) => set("usage_level", e.target.value as Subscription["usage_level"])} options={Object.entries(USAGE_LEVELS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Responsável">
          <Select value={f.responsible_person_id} onChange={(e) => set("responsible_person_id", e.target.value)} placeholder="—" options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={f.payment_method} onChange={(e) => set("payment_method", e.target.value)} placeholder="—" options={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Conta / cartão">
          <Select value={f.account_id} onChange={(e) => set("account_id", e.target.value)} placeholder="—" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
        <Field label="Categoria financeira">
          <Select value={f.category_id} onChange={(e) => set("category_id", e.target.value)} placeholder="Padrão (assinaturas)" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Situação">
          <Select value={f.status} onChange={(e) => set("status", e.target.value as Subscription["status"])} options={Object.entries(SUBSCRIPTION_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
        </Field>
        <Field label="Usuários" className="sm:col-span-3">
          <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {people.map((p) => {
              const on = f.users.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => set("users", on ? f.users.filter((x) => x !== p.id) : [...f.users, p.id])}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${on ? "border-brand bg-brand/10 text-brand" : "text-muted-foreground hover:bg-muted"}`}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <Checkbox checked={f.generate_expenses} onChange={(e) => set("generate_expenses", e.target.checked)} /> Gerar despesas previstas automaticamente em contas a pagar
        </label>
        <Field label="Observações (nunca registre senhas)" className="sm:col-span-3">
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} placeholder="Ex.: credencial no cofre “Marketing” do gerenciador de senhas" />
        </Field>
      </div>
    </Dialog>
  );
}

export function SubscriptionsView({ subs, canEdit, people, accounts, categories, today }: { subs: Subscription[]; canEdit: boolean; people: Opt[]; accounts: Opt[]; categories: Opt[]; today: string }) {
  const { pending, exec } = useAction();
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Subscription | null>(null);
  const [canceling, setCanceling] = React.useState<Subscription | null>(null);
  const [status, setStatus] = React.useState("current");
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const visible = subs.filter((s) => (status === "current" ? s.status !== "canceled" : !status || s.status === status));
  const columns: Column<Subscription>[] = [
    {
      key: "name",
      header: "Ferramenta",
      cell: (s) => (
        <div>
          <p className="font-medium">{s.name}</p>
          <p className="text-xs text-muted-foreground">{[s.category, s.plan, s.vendor].filter(Boolean).join(" · ")}</p>
        </div>
      ),
      sortValue: (s) => s.name.toLowerCase(),
      searchValue: (s) => `${s.name} ${s.category} ${s.plan ?? ""} ${s.vendor ?? ""}`,
    },
    {
      key: "status",
      header: "Situação",
      cell: (s) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={SUBSCRIPTION_STATUS[s.status].tone}>{SUBSCRIPTION_STATUS[s.status].label}</Badge>
          {s.usage_level === "low" && <Badge tone="warning">Uso baixo</Badge>}
        </div>
      ),
    },
    { key: "cycle", header: "Ciclo", cell: (s) => `${BILLING_CYCLES[s.billing_cycle]} · ${formatCurrency(s.amount_cents, s.currency)}` },
    { key: "renewal", header: "Renovação", cell: (s) => (s.status === "canceled" ? "—" : formatDateBR(nextRenewal(s, today))), sortValue: (s) => nextRenewal(s, today) },
    { key: "seats", header: "Licenças", align: "right", cell: (s) => `${s.seats_used}/${s.seats}`, sortValue: (s) => (s.seats ? s.seats_used / s.seats : 1) },
    { key: "resp", header: "Responsável", cell: (s) => (s.responsible_person_id ? nameOf.get(s.responsible_person_id) ?? "—" : "—") },
    { key: "monthly", header: "Custo mensal", align: "right", cell: (s) => formatBRL(subscriptionMonthlyBRL(s)), sortValue: (s) => subscriptionMonthlyBRL(s) },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (s) =>
        canEdit && s.status !== "canceled" ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              setCanceling(s);
            }}
          >
            Cancelar
          </Button>
        ) : null,
    },
  ];
  return (
    <Card>
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(s) => s.id}
        onRowClick={canEdit ? (s) => (setEditing(s), setOpen(true)) : undefined}
        initialSort={{ key: "monthly", dir: "desc" }}
        toolbar={
          <>
            <Select
              aria-label="Situação"
              className="w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[{ value: "current", label: "Vigentes" }, { value: "", label: "Todas" }, ...Object.entries(SUBSCRIPTION_STATUS).map(([value, s]) => ({ value, label: s.label }))]}
            />
            {canEdit && (
              <Button onClick={() => (setEditing(null), setOpen(true))}>
                <Plus /> Nova assinatura
              </Button>
            )}
          </>
        }
      />
      <SubscriptionDialog open={open} onClose={() => setOpen(false)} editing={editing} people={people} accounts={accounts} categories={categories} today={today} />
      <ConfirmDialog
        open={!!canceling}
        onClose={() => setCanceling(null)}
        title={`Cancelar ${canceling?.name ?? "assinatura"}`}
        description="As cobranças futuras previstas serão canceladas (histórico preservado). Lembre-se de cancelar também junto ao fornecedor."
        reason="required"
        destructive
        loading={pending}
        confirmLabel="Cancelar assinatura"
        onConfirm={(reason) => exec(() => cancelSubscription({ id: canceling!.id, reason, date: today }), () => setCanceling(null))}
      />
    </Card>
  );
}
