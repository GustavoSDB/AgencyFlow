import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { contractActiveOn, revenueByClient } from "@/lib/finance/metrics";
import { addMonths, monthEnd, monthStart } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PageHeader } from "@/components/ui/data";
import { Stat, StatGrid } from "@/components/app/stat";
import { ClientsView, type ClientListRow } from "./clients-view";

export const metadata = { title: "Clientes" };

export default async function ClientsPage() {
  const ctx = await requireContext("clients.view");
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const canFinance = ctx.perms.has("finance.view");
  const yearFrom = monthStart(addMonths(ctx.today, -11, 1));
  const revenue = new Map(revenueByClient(fctx, yearFrom, monthEnd(ctx.today)).map((r) => [r.clientId, r]));

  const rows: ClientListRow[] = fctx.clients.map((c) => {
    const active = fctx.contracts.filter((k) => k.client_id === c.id && contractActiveOn(k, ctx.today));
    let open = 0;
    let overdue = 0;
    for (const e of fctx.ledger.values()) {
      if (e.tx.client_id !== c.id || e.tx.direction !== "in") continue;
      open += e.open;
      if (e.status === "overdue") overdue += e.open;
    }
    return {
      client: c,
      mrr: active.reduce((a, k) => a + k.amount_cents, 0),
      contracts: fctx.contracts.filter((k) => k.client_id === c.id && k.status === "active").length,
      open,
      overdue,
      revenue12m: revenue.get(c.id)?.value ?? 0,
      share: revenue.get(c.id)?.share ?? 0,
      manager: fctx.people.find((p) => p.id === c.account_manager_id)?.full_name ?? null,
    };
  });

  const active = rows.filter((r) => r.client.status === "active");
  const mrr = rows.reduce((a, r) => a + r.mrr, 0);
  const overdue = rows.reduce((a, r) => a + r.overdue, 0);
  const top = [...rows].sort((a, b) => b.share - a.share)[0];

  return (
    <div>
      <PageHeader title="Clientes" description="Cadastro, situação, contratos e saúde financeira de cada cliente." />
      {canFinance && (
        <StatGrid className="mb-6">
          <Stat label="Clientes ativos" value={active.length} hint={`${rows.length} cadastrados`} />
          <Stat label="Receita recorrente (MRR)" value={formatBRL(mrr)} hint={active.length ? `Ticket médio ${formatBRL(Math.round(mrr / Math.max(active.length, 1)))}` : undefined} />
          <Stat label="Em atraso" value={formatBRL(overdue)} tone={overdue ? "danger" : undefined} hint={`${rows.filter((r) => r.overdue > 0).length} cliente(s)`} />
          <Stat
            label="Maior concentração (12 meses)"
            value={top && top.share ? `${Math.round(top.share * 100)}%` : "—"}
            hint={top && top.share ? top.client.company_name : "Sem faturamento"}
            tone={top && top.share > 0.3 ? "warning" : undefined}
          />
        </StatGrid>
      )}
      <ClientsView
        rows={rows}
        canEdit={ctx.perms.has("clients.edit")}
        showFinance={canFinance}
        people={fctx.people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }))}
      />
    </div>
  );
}
