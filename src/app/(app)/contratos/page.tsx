import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { param, type SearchParams } from "@/lib/page";
import { contractActiveOn } from "@/lib/finance/metrics";
import { addDays } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PageHeader } from "@/components/ui/data";
import { Stat, StatGrid } from "@/components/app/stat";
import { ContractsView } from "./contracts-view";

export const metadata = { title: "Contratos" };

export default async function ContractsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("contracts.view");
  const sp = await searchParams;
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const clientName = new Map(fctx.clients.map((c) => [c.id, c.company_name]));
  const active = fctx.contracts.filter((c) => contractActiveOn(c, ctx.today));
  const in60 = addDays(ctx.today, 60);
  const ending = fctx.contracts.filter((c) => c.status === "active" && c.end_date && c.end_date >= ctx.today && c.end_date <= in60);
  const adjusting = fctx.contracts.filter((c) => c.status === "active" && c.next_adjustment_date && c.next_adjustment_date <= in60);
  const rows = fctx.contracts.map((c) => ({
    contract: c,
    clientName: clientName.get(c.client_id) ?? "—",
    endingSoon: !!(c.status === "active" && c.end_date && c.end_date <= in60 && c.end_date >= ctx.today),
    adjustmentDue: !!(c.status === "active" && c.next_adjustment_date && c.next_adjustment_date <= in60),
  }));
  const canFinance = ctx.perms.has("finance.view");

  return (
    <div>
      <PageHeader title="Contratos" description="Vigência, valores, reajustes, aditivos e renovações. Contratos vigentes geram as mensalidades automaticamente." />
      <StatGrid className="mb-6">
        <Stat label="Contratos recorrentes vigentes" value={active.length} />
        {canFinance && <Stat label="Receita recorrente" value={formatBRL(active.reduce((a, c) => a + c.amount_cents, 0))} hint="Soma das mensalidades vigentes" />}
        <Stat label="Vencendo em 60 dias" value={ending.length} tone={ending.length ? "warning" : undefined} hint="Avalie renovação" />
        <Stat label="Reajustes próximos" value={adjusting.length} tone={adjusting.length ? "warning" : undefined} hint="Próximos 60 dias" />
      </StatGrid>
      <ContractsView
        rows={rows}
        canEdit={ctx.perms.has("contracts.edit")}
        showValues={canFinance || ctx.perms.has("contracts.edit")}
        clients={fctx.clients.filter((c) => c.status !== "ended").map((c) => ({ id: c.id, name: c.company_name, due_day: c.due_day, payment_method: c.payment_method }))}
        categories={fctx.categories.filter((c) => c.kind === "in" && c.active && !c.is_pass_through).map((c) => ({ id: c.id, name: c.name }))}
        accounts={fctx.accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
        openNew={param(sp, "novo") === "1"}
        defaultClientId={param(sp, "cliente")}
        today={ctx.today}
      />
    </div>
  );
}
