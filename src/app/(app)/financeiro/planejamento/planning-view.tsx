"use client";

import * as React from "react";
import { CheckCircle2, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, Dialog, EmptyState, Field, Input, Notice, Progress, Select, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, MoneyInput } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { deleteGoal, saveAllocationRules, saveBudget, saveGoal } from "@/actions/finance";
import { GOAL_LABELS, type GoalProgress } from "@/lib/finance/planning";
import { formatBRL, formatNumber, formatPct } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import type { AllocationRule, Goal, GoalType } from "@/lib/types";

const COUNT_GOALS: GoalType[] = ["growth_clients"];

function GoalDialog({ open, onClose, editing, accounts }: { open: boolean; onClose: () => void; editing: Goal | null; accounts: Array<{ id: string; name: string }> }) {
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      type: (editing?.type ?? "revenue_monthly") as GoalType,
      name: editing?.name ?? "",
      target: editing?.target_cents ?? (null as number | null),
      start_date: editing?.start_date ?? "",
      end_date: editing?.end_date ?? "",
      account_id: editing?.account_id ?? "",
      notes: editing?.notes ?? "",
    }),
    [editing],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const isCount = COUNT_GOALS.includes(f.type);
  const usesAccount = ["emergency_reserve", "working_capital", "equipment_investment"].includes(f.type);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Editar meta" : "Nova meta"}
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
                  saveGoal({
                    id: editing?.id ?? null,
                    type: f.type,
                    name: f.name || GOAL_LABELS[f.type],
                    target_cents: f.target ?? 0,
                    start_date: f.start_date || null,
                    end_date: f.end_date || null,
                    account_id: usesAccount ? f.account_id || null : null,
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
        <Field label="Tipo de meta" className="sm:col-span-2">
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as GoalType })} options={Object.entries(GOAL_LABELS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Nome">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={GOAL_LABELS[f.type]} />
        </Field>
        <Field label={isCount ? "Quantidade alvo" : f.type === "expense_reduction" ? "Teto mensal" : "Valor alvo"}>
          {isCount ? (
            <Input type="number" min={0} value={f.target ?? ""} onChange={(e) => setF({ ...f, target: Number(e.target.value) || 0 })} />
          ) : (
            <MoneyInput value={f.target} onChange={(v) => setF({ ...f, target: v })} />
          )}
        </Field>
        {usesAccount && (
          <Field label="Conta vinculada (opcional)" hint="Acompanha o saldo desta conta" className="sm:col-span-2">
            <Select value={f.account_id} onChange={(e) => setF({ ...f, account_id: e.target.value })} placeholder="Saldo próprio total" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
          </Field>
        )}
        <Field label="Início">
          <Input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
        </Field>
        <Field label="Prazo">
          <Input type="date" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} />
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}

export function PlanningView(props: {
  canEdit: boolean;
  goals: GoalProgress[];
  needed: { mrr: number; clients: number; avgTicket: number; gap: number; needed: number | null } | null;
  rules: AllocationRule[];
  distributionBase: number;
  distribution: Array<{ name: string; percent: number; amount: number }>;
  budgets: Array<{ category_id: string; category: string; spent: number; limit: number; pct: number | null; exceeded: boolean }>;
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
  toolsMonthly: number;
}) {
  const { pending, exec } = useAction();
  const [goalOpen, setGoalOpen] = React.useState(false);
  const [editingGoal, setEditingGoal] = React.useState<Goal | null>(null);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [rules, setRules] = React.useState(props.rules.map((r) => ({ name: r.name, percent: Number(r.percent), account_id: r.account_id ?? "" })));
  const [budgetCat, setBudgetCat] = React.useState("");
  const [budgetValue, setBudgetValue] = React.useState<number | null>(null);
  React.useEffect(() => setRules(props.rules.map((r) => ({ name: r.name, percent: Number(r.percent), account_id: r.account_id ?? "" }))), [props.rules]);
  const total = rules.reduce((a, r) => a + (Number(r.percent) || 0), 0);
  const fmtGoal = (g: GoalProgress, v: number) => (g.unit === "count" ? formatNumber(v) : formatBRL(v));

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader
          title="Metas financeiras"
          description="Progresso calculado automaticamente com os dados do sistema."
          action={
            props.canEdit && (
              <Button size="sm" onClick={() => (setEditingGoal(null), setGoalOpen(true))}>
                <Plus /> Nova meta
              </Button>
            )
          }
        />
        <CardContent>
          {!props.goals.length ? (
            <EmptyState icon={<Target />} title="Nenhuma meta cadastrada" description="Defina metas de faturamento, lucro, reserva de emergência, capital de giro, crescimento ou redução de despesas." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {props.goals.map((g) => (
                <div key={g.goal.id} className="rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{g.goal.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {GOAL_LABELS[g.goal.type]}
                        {g.goal.end_date && ` · prazo ${formatDateBR(g.goal.end_date)}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {g.achieved && (
                        <Badge tone="success">
                          <CheckCircle2 className="size-3" /> Atingida
                        </Badge>
                      )}
                      {props.canEdit && (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label="Editar meta" onClick={() => (setEditingGoal(g.goal), setGoalOpen(true))}>
                            <Pencil />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Remover meta" onClick={() => setRemoving(g.goal.id)}>
                            <Trash2 />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex items-baseline justify-between text-sm">
                    <span className="tabular font-semibold">{fmtGoal(g, g.current)}</span>
                    <span className="tabular text-muted-foreground">
                      {g.goal.type === "expense_reduction" ? "teto" : "meta"} {fmtGoal(g, g.target)}
                    </span>
                  </div>
                  <div className="mt-2">
                    <Progress value={g.pct} tone={g.achieved ? "brand" : g.pct < 0.5 ? "warning" : "brand"} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">{g.criteria}</p>
                </div>
              ))}
            </div>
          )}
          {props.needed && props.needed.gap > 0 && (
            <div className="mt-4">
              <Notice tone="info" title="Quanto falta para a meta de receita">
                Receita recorrente atual: {formatBRL(props.needed.mrr)} ({props.needed.clients} clientes, ticket médio {formatBRL(props.needed.avgTicket)}). Faltam{" "}
                {formatBRL(props.needed.gap)} por mês
                {props.needed.needed !== null && <> — aproximadamente {props.needed.needed} novo(s) cliente(s) com o ticket médio atual</>}.
              </Notice>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Regras de distribuição do resultado" description="Como o lucro do mês deve ser distribuído (reserva, reinvestimento, retirada...)." />
          <CardContent>
            <div className="space-y-2">
              {rules.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_6rem_1fr_2rem] items-center gap-2">
                  <Input aria-label="Nome" value={r.name} disabled={!props.canEdit} onChange={(e) => setRules((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <div className="relative">
                    <Input
                      aria-label="Percentual"
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      className="pr-6 text-right"
                      value={r.percent}
                      disabled={!props.canEdit}
                      onChange={(e) => setRules((l) => l.map((x, j) => (j === i ? { ...x, percent: Number(e.target.value) } : x)))}
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                  </div>
                  <Select
                    aria-label="Conta destino"
                    value={r.account_id}
                    disabled={!props.canEdit}
                    onChange={(e) => setRules((l) => l.map((x, j) => (j === i ? { ...x, account_id: e.target.value } : x)))}
                    placeholder="Conta destino"
                    options={props.accounts.map((a) => ({ value: a.id, label: a.name }))}
                  />
                  {props.canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remover regra" onClick={() => setRules((l) => l.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between">
              <span className={`text-sm ${Math.abs(total - 100) > 0.001 ? "text-warning" : "text-muted-foreground"}`}>Total: {formatPct(total / 100)}</span>
              {props.canEdit && (
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setRules((l) => [...l, { name: "", percent: 0, account_id: "" }])}>
                    <Plus /> Regra
                  </Button>
                  <Button
                    size="sm"
                    loading={pending}
                    disabled={total > 100}
                    onClick={() => exec(() => saveAllocationRules(rules.map((r) => ({ name: r.name, percent: r.percent, account_id: r.account_id || null }))))}
                  >
                    Salvar regras
                  </Button>
                </div>
              )}
            </div>
            <div className="mt-5 rounded-lg bg-muted/60 p-3 text-sm">
              <p className="mb-2 font-medium">Simulação com o lucro do mês atual ({formatBRL(props.distributionBase)})</p>
              {props.distribution.length ? (
                <ul className="space-y-1">
                  {props.distribution.map((d) => (
                    <li key={d.name} className="flex justify-between">
                      <span>
                        {d.name} <span className="text-muted-foreground">({formatPct(d.percent / 100, 0)})</span>
                      </span>
                      <span className="tabular">{formatBRL(d.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Cadastre regras para simular.</p>
              )}
              <p className="mt-2 text-xs text-muted-foreground">A distribuição é uma orientação: os valores só se movimentam quando você registra as transferências.</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Orçamento mensal por categoria" description={`Limites de despesa do mês atual. Ferramentas e assinaturas custam hoje ${formatBRL(props.toolsMonthly)}/mês.`} />
          <CardContent>
            {props.budgets.length ? (
              <ul className="space-y-3">
                {props.budgets.map((b) => (
                  <li key={b.category_id}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span>
                        {b.category} {b.exceeded && <Badge tone="danger">Estourado</Badge>}
                      </span>
                      <span className="tabular text-muted-foreground">
                        {formatBRL(b.spent)} de {formatBRL(b.limit)}
                        {props.canEdit && (
                          <button type="button" className="ml-2 cursor-pointer text-xs text-danger hover:underline" onClick={() => exec(() => saveBudget({ category_id: b.category_id, monthly_limit_cents: null }))}>
                            remover
                          </button>
                        )}
                      </span>
                    </div>
                    <Progress value={b.pct ?? 0} tone={b.exceeded ? "danger" : (b.pct ?? 0) > 0.85 ? "warning" : "brand"} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum orçamento definido.</p>
            )}
            {props.canEdit && (
              <div className="mt-5 grid grid-cols-[1fr_9rem_auto] items-end gap-2">
                <Field label="Categoria">
                  <Select value={budgetCat} onChange={(e) => setBudgetCat(e.target.value)} placeholder="Selecione" options={props.categories.map((c) => ({ value: c.id, label: c.name }))} />
                </Field>
                <Field label="Limite mensal">
                  <MoneyInput value={budgetValue} onChange={setBudgetValue} />
                </Field>
                <Button
                  loading={pending}
                  disabled={!budgetCat || budgetValue === null}
                  onClick={() => exec(() => saveBudget({ category_id: budgetCat, monthly_limit_cents: budgetValue }), () => (setBudgetCat(""), setBudgetValue(null)))}
                >
                  Definir
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <GoalDialog open={goalOpen} onClose={() => setGoalOpen(false)} editing={editingGoal} accounts={props.accounts} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remover meta"
        description="A meta será removida do planejamento. Os lançamentos financeiros não são afetados."
        destructive
        loading={pending}
        onConfirm={() => exec(() => deleteGoal(removing!), () => setRemoving(null))}
      />
    </div>
  );
}
