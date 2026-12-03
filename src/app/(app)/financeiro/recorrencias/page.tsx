import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { listOrg } from "@/lib/data/fetch";
import { financeLookups } from "@/lib/data/lookups";
import { PageHeader } from "@/components/ui/data";
import { Notice } from "@/components/ui/primitives";
import type { RecurringRule } from "@/lib/types";
import { RulesView } from "./rules-view";

export const metadata = { title: "Recorrências" };

export default async function RecurringPage() {
  const ctx = await requireContext("finance.view");
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const rules = await listOrg<RecurringRule>(ctx.supabase, "recurring_rules", ctx.org.id, "description");
  const nextByRule: Record<string, { date: string; status: string } | null> = {};
  const countByRule: Record<string, number> = {};
  for (const e of fctx.ledger.values()) {
    const id = e.tx.recurring_rule_id;
    if (!id) continue;
    countByRule[id] = (countByRule[id] ?? 0) + 1;
    if (e.open > 0 && e.tx.due_date >= ctx.today && (!nextByRule[id] || e.tx.due_date < nextByRule[id]!.date)) nextByRule[id] = { date: e.tx.due_date, status: e.status };
  }
  return (
    <div>
      <PageHeader
        title="Receitas e despesas recorrentes"
        description="Aluguel, internet, contabilidade, softwares, impostos... Os lançamentos previstos dos próximos 3 meses são gerados automaticamente, sem duplicidade."
      />
      <div className="mb-4">
        <Notice tone="info">
          Mensalidades de contratos, assinaturas de ferramentas e folha de pagamento já geram lançamentos pelos próprios módulos — não as cadastre aqui para evitar duplicidade.
        </Notice>
      </div>
      <RulesView rules={rules} lookups={financeLookups(fctx)} canEdit={ctx.perms.has("finance.edit")} nextByRule={nextByRule} countByRule={countByRule} today={ctx.today} />
    </div>
  );
}
