import { addDays, formatDateBR, monthKey } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import type { FinanceContext } from "@/lib/finance/dataset";
import { projectCash } from "@/lib/finance/cashflow";
import { budgetStatus, goalProgress } from "@/lib/finance/planning";
import { nextRenewal } from "@/lib/finance/schedule";
import type { BillingMessage, EquipmentLoan, NotificationRow, NotificationSetting } from "@/lib/types";

export type NotificationDraft = Pick<
  NotificationRow,
  "org_id" | "type" | "severity" | "title" | "body" | "link" | "required_perm" | "dedupe_key"
>;

export interface NotificationInput {
  orgId: string;
  ctx: FinanceContext;
  settings: NotificationSetting[];
  loans: EquipmentLoan[];
  messages: Pick<BillingMessage, "id" | "status" | "client_id" | "step_name" | "error" | "updated_at" | "created_at">[];
}

const DEFAULT_LEAD: Record<string, number> = {
  overdue_receivables: 1,
  payables_due: 3,
  payroll_due: 3,
  subscription_renewal: 7,
  contract_ending: 30,
  contract_adjustment: 30,
  equipment_maintenance: 7,
  warranty_expiring: 30,
  loan_return: 2,
  low_balance: 30,
};

/** Alertas internos (idempotentes por dedupe_key). */
export function buildNotifications(input: NotificationInput): NotificationDraft[] {
  const { ctx, orgId } = input;
  const today = ctx.today;
  const cfg = new Map(input.settings.map((s) => [s.type, s]));
  const enabled = (type: string) => cfg.get(type)?.enabled ?? true;
  const lead = (type: string) => cfg.get(type)?.lead_days ?? DEFAULT_LEAD[type] ?? 0;
  const out: NotificationDraft[] = [];
  const push = (d: Omit<NotificationDraft, "org_id">) => out.push({ org_id: orgId, ...d });

  if (enabled("overdue_receivables")) {
    for (const e of ctx.ledger.values()) {
      if (e.tx.direction !== "in" || e.status !== "overdue" || e.daysOverdue < lead("overdue_receivables")) continue;
      const client = e.tx.client_id ? ctx.clientById.get(e.tx.client_id)?.company_name : null;
      push({
        type: "overdue_receivables",
        severity: e.daysOverdue >= 15 ? "danger" : "warning",
        title: `Pagamento em atraso${client ? ` — ${client}` : ""}`,
        body: `${e.tx.description}: ${formatBRL(e.open)} em aberto, vencido em ${formatDateBR(e.tx.due_date)}.`,
        link: `/financeiro?aba=receber&situacao=overdue`,
        required_perm: "finance.view",
        dedupe_key: `overdue:${e.tx.id}`,
      });
    }
  }

  for (const e of ctx.ledger.values()) {
    if (e.tx.direction !== "out" || e.open <= 0) continue;
    const isPayroll = e.tx.source === "payroll";
    const type = isPayroll ? "payroll_due" : "payables_due";
    if (!enabled(type)) continue;
    if (e.tx.due_date < today || e.tx.due_date > addDays(today, lead(type))) continue;
    push({
      type,
      severity: "info",
      title: isPayroll ? "Pagamento de colaborador próximo" : "Conta a pagar próxima do vencimento",
      body: `${e.tx.description}: ${formatBRL(e.open)} vence em ${formatDateBR(e.tx.due_date)}.`,
      link: `/financeiro?aba=pagar`,
      required_perm: "finance.view",
      dedupe_key: `${type}:${e.tx.id}:${e.tx.due_date}`,
    });
  }

  if (enabled("subscription_renewal")) {
    for (const s of ctx.subscriptions) {
      if (s.status !== "active" && s.status !== "trial") continue;
      const next = nextRenewal(s, today);
      if (next > addDays(today, lead("subscription_renewal"))) continue;
      push({
        type: "subscription_renewal",
        severity: "info",
        title: `Renovação: ${s.name}`,
        body: `A assinatura ${s.name}${s.plan ? ` (${s.plan})` : ""} renova em ${formatDateBR(next)}.`,
        link: "/ferramentas",
        required_perm: "subscriptions.view",
        dedupe_key: `subrenew:${s.id}:${next}`,
      });
    }
  }

  for (const c of ctx.contracts) {
    if (c.status !== "active") continue;
    const client = ctx.clientById.get(c.client_id)?.company_name ?? "cliente";
    if (enabled("contract_ending") && c.end_date && c.end_date >= today && c.end_date <= addDays(today, Math.max(lead("contract_ending"), c.renewal_notice_days))) {
      push({
        type: "contract_ending",
        severity: "warning",
        title: `Contrato próximo do vencimento — ${client}`,
        body: `"${c.title}" termina em ${formatDateBR(c.end_date)}${c.auto_renew ? " (renovação automática ativada)" : ". Avalie a renovação"}.`,
        link: `/contratos/${c.id}`,
        required_perm: "contracts.view",
        dedupe_key: `contract_end:${c.id}:${c.end_date}`,
      });
    }
    if (enabled("contract_adjustment") && c.next_adjustment_date && c.next_adjustment_date <= addDays(today, lead("contract_adjustment"))) {
      push({
        type: "contract_adjustment",
        severity: "info",
        title: `Reajuste contratual — ${client}`,
        body: `"${c.title}" tem reajuste previsto para ${formatDateBR(c.next_adjustment_date)}${c.adjustment_index ? ` (${c.adjustment_index})` : ""}.`,
        link: `/contratos/${c.id}`,
        required_perm: "contracts.view",
        dedupe_key: `contract_adj:${c.id}:${c.next_adjustment_date}`,
      });
    }
  }

  for (const eq of ctx.equipment) {
    if (["sold", "discarded", "lost"].includes(eq.status)) continue;
    if (enabled("equipment_maintenance") && eq.next_maintenance_at && eq.next_maintenance_at <= addDays(today, lead("equipment_maintenance"))) {
      push({
        type: "equipment_maintenance",
        severity: eq.next_maintenance_at < today ? "warning" : "info",
        title: `Manutenção preventiva — ${eq.name}`,
        body: `${eq.asset_code}: manutenção ${eq.next_maintenance_at < today ? "atrasada desde" : "prevista para"} ${formatDateBR(eq.next_maintenance_at)}.`,
        link: `/equipamentos/${eq.id}`,
        required_perm: "equipment.view",
        dedupe_key: `maint:${eq.id}:${eq.next_maintenance_at}`,
      });
    }
    if (enabled("warranty_expiring") && eq.warranty_until && eq.warranty_until >= today && eq.warranty_until <= addDays(today, lead("warranty_expiring"))) {
      push({
        type: "warranty_expiring",
        severity: "info",
        title: `Garantia vencendo — ${eq.name}`,
        body: `${eq.asset_code}: garantia até ${formatDateBR(eq.warranty_until)}.`,
        link: `/equipamentos/${eq.id}`,
        required_perm: "equipment.view",
        dedupe_key: `warranty:${eq.id}:${eq.warranty_until}`,
      });
    }
  }

  if (enabled("loan_return")) {
    const eqById = new Map(ctx.equipment.map((e) => [e.id, e]));
    for (const l of input.loans) {
      if (l.returned_at || !l.due_back_at || l.due_back_at > addDays(today, lead("loan_return"))) continue;
      const eq = eqById.get(l.equipment_id);
      push({
        type: "loan_return",
        severity: l.due_back_at < today ? "warning" : "info",
        title: `Devolução de equipamento — ${eq?.name ?? "equipamento"}`,
        body: `Devolução ${l.due_back_at < today ? "atrasada desde" : "prevista para"} ${formatDateBR(l.due_back_at)}${l.borrower_name ? ` (${l.borrower_name})` : ""}.`,
        link: `/equipamentos/${l.equipment_id}`,
        required_perm: "equipment.view",
        dedupe_key: `loan:${l.id}:${l.due_back_at}`,
      });
    }
  }

  if (enabled("low_balance") && ctx.accounts.length) {
    const p = projectCash(ctx, lead("low_balance"));
    if (p.firstNegativeDate) {
      push({
        type: "low_balance",
        severity: "danger",
        title: "Alerta de insuficiência de caixa",
        body: `A projeção indica saldo negativo em ${formatDateBR(p.firstNegativeDate)} (menor saldo: ${formatBRL(p.lowest.balance)} em ${formatDateBR(p.lowest.date)}).`,
        link: "/financeiro/fluxo-de-caixa",
        required_perm: "finance.view",
        dedupe_key: `lowbal:${p.firstNegativeDate}`,
      });
    }
  }

  if (enabled("budget_exceeded")) {
    for (const b of budgetStatus(ctx, today)) {
      if (!b.exceeded) continue;
      push({
        type: "budget_exceeded",
        severity: "warning",
        title: `Despesas acima do planejado — ${b.category}`,
        body: `Gasto de ${formatBRL(b.spent)} no mês, acima do teto de ${formatBRL(b.limit)}.`,
        link: "/financeiro/planejamento",
        required_perm: "finance.view",
        dedupe_key: `budget:${b.budget.category_id}:${monthKey(today)}`,
      });
    }
  }

  if (enabled("goal_reached")) {
    for (const g of ctx.goals) {
      const p = goalProgress(ctx, g);
      if (!p.achieved || g.type === "expense_reduction") continue;
      push({
        type: "goal_reached",
        severity: "success",
        title: `Meta atingida: ${g.name}`,
        body: p.unit === "money" ? `Atual: ${formatBRL(p.current)} · meta: ${formatBRL(p.target)}.` : `Atual: ${p.current} · meta: ${p.target}.`,
        link: "/financeiro/planejamento",
        required_perm: "finance.view",
        dedupe_key: `goal:${g.id}:${monthKey(today)}`,
      });
    }
  }

  for (const m of input.messages) {
    const client = ctx.clientById.get(m.client_id)?.company_name ?? "cliente";
    if (m.status === "failed" && enabled("automation_failure")) {
      push({
        type: "automation_failure",
        severity: "danger",
        title: `Falha no envio de lembrete — ${client}`,
        body: `${m.step_name ?? "Lembrete"}: ${m.error ?? "erro não informado"}.`,
        link: "/cobrancas?aba=falhas",
        required_perm: "billing.view",
        dedupe_key: `msgfail:${m.id}`,
      });
    }
    if (m.status === "handed_off" && enabled("billing_handoff")) {
      push({
        type: "billing_handoff",
        severity: "warning",
        title: `Atendimento humano recomendado — ${client}`,
        body: "A régua chegou à etapa de 15 dias. Recomenda-se contato pessoal e cordial da equipe financeira.",
        link: "/cobrancas?aba=atendimento",
        required_perm: "billing.view",
        dedupe_key: `handoff:${m.id}`,
      });
    }
  }

  return out;
}
