import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { param, type SearchParams } from "@/lib/page";
import { passThroughHeld } from "@/lib/finance/ledger";
import { formatBRL } from "@/lib/money";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import { Stat, StatGrid } from "@/components/app/stat";
import { AccountsView, type ReconRow } from "./accounts-view";

export const metadata = { title: "Contas e transferências" };

export default async function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("finance.view");
  const sp = await searchParams;
  const tab = (["contas", "transferencias", "conciliacao"] as const).find((t) => t === param(sp, "aba")) ?? "contas";
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);

  const accounts = fctx.accounts.map((a) => ({ ...a, balance: fctx.balances.get(a.id) ?? 0 }));
  const total = accounts.filter((a) => a.include_in_balance && a.active).reduce((s, a) => s + a.balance, 0);
  const cards = accounts.filter((a) => a.type === "credit_card" && a.active).reduce((s, a) => s + a.balance, 0);
  const held = passThroughHeld(fctx.transactions, fctx.settlements, fctx.categoryById);

  const recon: ReconRow[] = [
    ...fctx.settlements
      .filter((s) => !s.reversed_at)
      .map((s) => {
        const tx = fctx.ledger.get(s.transaction_id)?.tx;
        return {
          kind: "settlement" as const,
          id: s.id,
          date: s.paid_at,
          account_id: s.account_id,
          description: tx?.description ?? "Baixa",
          amount: tx?.direction === "in" ? s.amount_cents : -s.amount_cents,
          reconciled: s.reconciled,
        };
      }),
    ...fctx.transfers
      .filter((t) => !t.reversed_at)
      .flatMap((t) => [
        { kind: "transfer" as const, id: t.id, date: t.date, account_id: t.from_account_id, description: `Transferência enviada${t.description ? ` — ${t.description}` : ""}`, amount: -t.amount_cents, reconciled: t.reconciled },
        { kind: "transfer" as const, id: t.id, date: t.date, account_id: t.to_account_id, description: `Transferência recebida${t.description ? ` — ${t.description}` : ""}`, amount: t.amount_cents, reconciled: t.reconciled },
      ]),
  ].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div>
      <PageHeader title="Contas e transferências" description="Saldos calculados a partir do saldo inicial, das baixas e das transferências. Transferências não contam como receita nem despesa." />
      <StatGrid className="mb-6">
        <Stat label="Saldo consolidado" value={formatBRL(total)} hint="Contas marcadas para compor o caixa" tone={total < 0 ? "danger" : undefined} />
        <Stat label="Verbas de terceiros retidas" value={formatBRL(held)} hint="Recebidas de clientes e ainda não repassadas" />
        <Stat label="Saldo próprio" value={formatBRL(total - held)} tone={total - held < 0 ? "danger" : undefined} />
        <Stat label="Faturas de cartão (saldo)" value={formatBRL(cards)} hint="Negativo = valor devido" />
      </StatGrid>
      <LinkTabs
        current={tab}
        tabs={[
          { value: "contas", label: "Contas" },
          { value: "transferencias", label: "Transferências", count: fctx.transfers.length },
          { value: "conciliacao", label: "Conciliação", count: recon.filter((r) => !r.reconciled).length },
        ]}
      />
      <AccountsView tab={tab} accounts={accounts} transfers={fctx.transfers} recon={recon} canEdit={ctx.perms.has("finance.edit")} today={ctx.today} />
    </div>
  );
}
