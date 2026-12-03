import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { listOrg } from "@/lib/data/fetch";
import { allocate, budgetStatus, clientsNeededForGoal, goalProgress } from "@/lib/finance/planning";
import { buildDre } from "@/lib/finance/dre";
import { subscriptionsSummary } from "@/lib/resources";
import { monthEnd, monthStart } from "@/lib/dates";
import { PageHeader } from "@/components/ui/data";
import type { AllocationRule } from "@/lib/types";
import { PlanningView } from "./planning-view";

export const metadata = { title: "Planejamento financeiro" };

export default async function PlanningPage() {
  const ctx = await requireContext("finance.view");
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const rules = await listOrg<AllocationRule>(ctx.supabase, "allocation_rules", ctx.org.id, "position");
  const goals = fctx.goals.map((g) => goalProgress(fctx, g));
  const revenueGoal = fctx.goals.find((g) => g.type === "revenue_monthly" || g.type === "growth_mrr");
  const needed = revenueGoal ? clientsNeededForGoal(fctx, revenueGoal.target_cents) : null;
  const dre = buildDre(fctx, monthStart(ctx.today), monthEnd(ctx.today));
  const base = Math.max(dre.netResult, 0);
  const distribution = allocate(base, rules);
  const budgets = budgetStatus(fctx, ctx.today);
  const tools = subscriptionsSummary(fctx.subscriptions, ctx.today);

  return (
    <div>
      <PageHeader title="Planejamento financeiro" description="Metas, orçamento por categoria e regras de distribuição do resultado." />
      <PlanningView
        canEdit={ctx.perms.has("finance.edit")}
        goals={goals}
        needed={needed}
        rules={rules}
        distributionBase={base}
        distribution={distribution.items.map((i) => ({ name: i.rule.name, percent: Number(i.rule.percent), amount: i.amount }))}
        budgets={budgets.map((b) => ({ category_id: b.budget.category_id, category: b.category, spent: b.spent, limit: b.limit, pct: b.pct, exceeded: b.exceeded }))}
        categories={fctx.categories.filter((c) => c.kind === "out" && c.active && c.dre_group !== "investment").map((c) => ({ id: c.id, name: c.name }))}
        accounts={fctx.accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
        toolsMonthly={tools.monthly}
      />
    </div>
  );
}
