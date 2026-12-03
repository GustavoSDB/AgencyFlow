import { requireContext } from "@/lib/auth/context";
import { listOrg } from "@/lib/data/fetch";
import { subscriptionsSummary } from "@/lib/resources";
import { nextRenewal, subscriptionMonthlyBRL } from "@/lib/finance/schedule";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PageHeader } from "@/components/ui/data";
import { Card, CardContent, CardHeader, Notice } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import { RankedBars } from "@/components/charts/charts";
import type { Category, FinancialAccount, Person, Subscription } from "@/lib/types";
import { SubscriptionsView } from "./subscriptions-view";

export const metadata = { title: "Ferramentas e assinaturas" };

export default async function ToolsPage() {
  const ctx = await requireContext("subscriptions.view");
  const [subs, people, accounts, categories] = await Promise.all([
    listOrg<Subscription>(ctx.supabase, "subscriptions", ctx.org.id, "name"),
    listOrg<Person>(ctx.supabase, "people", ctx.org.id, "full_name"),
    ctx.perms.has("finance.view") ? listOrg<FinancialAccount>(ctx.supabase, "financial_accounts", ctx.org.id, "name") : Promise.resolve([] as FinancialAccount[]),
    listOrg<Category>(ctx.supabase, "categories", ctx.org.id, "name"),
  ]);
  const s = subscriptionsSummary(subs, ctx.today);
  const byCategory = new Map<string, number>();
  for (const sub of subs.filter((x) => x.status === "active" || x.status === "trial")) byCategory.set(sub.category, (byCategory.get(sub.category) ?? 0) + subscriptionMonthlyBRL(sub));
  const lowUsageCost = s.lowUsage.reduce((a, x) => a + subscriptionMonthlyBRL(x), 0);

  return (
    <div>
      <PageHeader
        title="Ferramentas e assinaturas"
        description="Softwares, IA, hospedagem, bancos de imagem e licenças. Assinaturas ativas geram as despesas previstas automaticamente."
      />
      <div className="mb-4">
        <Notice tone="info" title="Senhas não são armazenadas aqui">
          Por segurança, credenciais de acesso não devem ser registradas no sistema. Use o gerenciador de senhas da empresa e anote apenas onde a credencial está guardada.
        </Notice>
      </div>
      <StatGrid className="mb-6">
        <Stat label="Custo mensal" value={formatBRL(s.monthly)} hint={`${s.activeCount} assinatura(s) ativa(s)`} />
        <Stat label="Custo anual projetado" value={formatBRL(s.annual)} />
        <Stat label="Renovações em 30 dias" value={s.upcoming.length} hint={s.upcoming.slice(0, 3).map((u) => `${u.sub.name} (${formatDateBR(u.next)})`).join(", ") || undefined} />
        <Stat label="Baixa utilização" value={s.lowUsage.length} tone={s.lowUsage.length ? "warning" : undefined} hint={s.lowUsage.length ? `${formatBRL(lowUsageCost)}/mês · ${s.freeSeats} licença(s) livre(s)` : `${s.freeSeats} licença(s) livre(s)`} />
      </StatGrid>
      {(s.redundant.length > 0 || s.lowUsage.length > 0) && (
        <Card className="mb-6">
          <CardHeader title="Oportunidades de economia" />
          <CardContent>
            <ul className="space-y-2 text-sm">
              {s.redundant.map((group) => (
                <li key={group[0].id}>
                  <strong>Possível redundância em “{group[0].category}”:</strong> {group.map((g) => `${g.name} (${formatBRL(subscriptionMonthlyBRL(g))}/mês)`).join(", ")}
                </li>
              ))}
              {s.lowUsage.map((x) => (
                <li key={x.id}>
                  <strong>{x.name}</strong>: {x.usage_level === "low" ? "uso baixo" : `${x.seats_used} de ${x.seats} licenças em uso`} — {formatBRL(subscriptionMonthlyBRL(x))}/mês. Renova em{" "}
                  {formatDateBR(nextRenewal(x, ctx.today))}.
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-6">
        <SubscriptionsView
          subs={subs}
          canEdit={ctx.perms.has("subscriptions.edit")}
          people={people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }))}
          accounts={accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
          categories={categories.filter((c) => c.kind === "out" && c.active && c.is_tools).map((c) => ({ id: c.id, name: c.name }))}
          today={ctx.today}
        />
        <RankedBars title="Custo mensal por categoria" items={[...byCategory.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)} colorIndex={4} />
      </div>
    </div>
  );
}
