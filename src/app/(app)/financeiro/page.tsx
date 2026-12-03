import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { financeLookups, txRows } from "@/lib/data/lookups";
import { param, periodFromParams, type SearchParams } from "@/lib/page";
import { inRange } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { LinkTabs, PageHeader, PeriodFilter } from "@/components/ui/data";
import { TransactionsTable } from "@/components/finance/transactions-table";
import { Stat, StatGrid } from "@/components/app/stat";

export const metadata = { title: "Financeiro" };

export default async function FinancePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("finance.view");
  const sp = await searchParams;
  const tab = (["receber", "pagar", "todos"] as const).find((t) => t === param(sp, "aba")) ?? "receber";
  const period = periodFromParams(sp, ctx.today);
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const lookups = financeLookups(fctx);

  // No período: títulos com vencimento no intervalo + qualquer título vencido ainda em aberto
  const inPeriod = (dueDate: string, id: string) => {
    if (inRange(dueDate, period.from, period.to)) return true;
    const e = fctx.ledger.get(id);
    return !!e && e.status === "overdue";
  };
  const rows = txRows(fctx, (tx) => (tab === "todos" || tx.direction === (tab === "receber" ? "in" : "out")) && inPeriod(tx.due_date, tx.id));

  const open = (dir: "in" | "out") => rows.filter((r) => r.tx.direction === dir).reduce((a, r) => a + r.open, 0);
  const overdue = (dir: "in" | "out") => rows.filter((r) => r.tx.direction === dir && r.status === "overdue").reduce((a, r) => a + r.open, 0);
  const settled = (dir: "in" | "out") =>
    fctx.settlements
      .filter((s) => !s.reversed_at && inRange(s.paid_at, period.from, period.to) && fctx.ledger.get(s.transaction_id)?.tx.direction === dir)
      .reduce((a, s) => a + s.amount_cents, 0);

  const canEdit = ctx.perms.has("finance.edit");
  const status = param(sp, "status") ?? "";

  return (
    <div>
      <PageHeader
        title="Financeiro"
        description={`Contas a receber e a pagar · vencimentos em ${period.label} (títulos vencidos em aberto aparecem sempre).`}
        actions={<PeriodFilter kind={period.kind} reference={param(sp, "ref") ?? ctx.today} from={period.from} to={period.to} />}
      />
      <StatGrid className="mb-6">
        {tab !== "pagar" && <Stat label="A receber (em aberto)" value={formatBRL(open("in"))} hint={`Vencido: ${formatBRL(overdue("in"))}`} tone={overdue("in") ? "warning" : undefined} />}
        {tab !== "pagar" && <Stat label="Recebido no período" value={formatBRL(settled("in"))} />}
        {tab !== "receber" && <Stat label="A pagar (em aberto)" value={formatBRL(open("out"))} hint={`Vencido: ${formatBRL(overdue("out"))}`} tone={overdue("out") ? "danger" : undefined} />}
        {tab !== "receber" && <Stat label="Pago no período" value={formatBRL(settled("out"))} />}
      </StatGrid>
      <LinkTabs
        current={tab}
        tabs={[
          { value: "receber", label: "Contas a receber" },
          { value: "pagar", label: "Contas a pagar" },
          { value: "todos", label: "Todos os lançamentos" },
        ]}
      />
      <TransactionsTable
        key={tab}
        rows={rows}
        lookups={lookups}
        canEdit={canEdit}
        initialStatus={status}
        showDirection={tab === "todos"}
        defaults={tab === "todos" ? undefined : { direction: tab === "receber" ? "in" : "out" }}
        newLabel={tab === "receber" ? "Nova receita" : tab === "pagar" ? "Nova despesa" : "Novo lançamento"}
      />
    </div>
  );
}
