import { requireContext } from "@/lib/auth/context";
import { listOrg } from "@/lib/data/fetch";
import { patrimonySummary, valuateAsset } from "@/lib/assets/depreciation";
import { addDays, formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PageHeader } from "@/components/ui/data";
import { Notice } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import { RankedBars } from "@/components/charts/charts";
import type { Equipment, EquipmentLoan, FinancialAccount, Person } from "@/lib/types";
import { EquipmentList, type EquipmentRow } from "./equipment-components";

export const metadata = { title: "Equipamentos" };

export default async function EquipmentPage() {
  const ctx = await requireContext("equipment.view");
  const canFinance = ctx.perms.has("finance.edit");
  const [equipment, loans, people, accounts] = await Promise.all([
    listOrg<Equipment>(ctx.supabase, "equipment", ctx.org.id, "asset_code"),
    listOrg<EquipmentLoan>(ctx.supabase, "equipment_loans", ctx.org.id, "loaned_at"),
    listOrg<Person>(ctx.supabase, "people", ctx.org.id, "full_name"),
    canFinance ? listOrg<FinancialAccount>(ctx.supabase, "financial_accounts", ctx.org.id, "name") : Promise.resolve([] as FinancialAccount[]),
  ]);
  const today = ctx.today;
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
  const openLoans = loans.filter((l) => !l.returned_at);
  const overdueLoans = openLoans.filter((l) => l.due_back_at && l.due_back_at < today);
  const maintenanceDue = equipment.filter((e) => e.next_maintenance_at && e.next_maintenance_at <= addDays(today, 7) && !["sold", "discarded", "lost"].includes(e.status));
  const warranty = equipment.filter((e) => e.warranty_until && e.warranty_until >= today && e.warranty_until <= addDays(today, 30));
  const summary = patrimonySummary(equipment, today);

  const rows: EquipmentRow[] = equipment.map((e) => {
    const loan = openLoans.find((l) => l.equipment_id === e.id);
    let alert: string | null = null;
    if (loan?.due_back_at && loan.due_back_at < today) alert = "Devolução atrasada";
    else if (e.next_maintenance_at && e.next_maintenance_at <= addDays(today, 7) && !["sold", "discarded", "lost"].includes(e.status)) alert = e.next_maintenance_at < today ? "Manutenção atrasada" : "Manutenção próxima";
    else if (e.warranty_until && e.warranty_until >= today && e.warranty_until <= addDays(today, 30)) alert = "Garantia vencendo";
    return {
      eq: e,
      responsible: loan ? (loan.person_id ? nameOf.get(loan.person_id) ?? null : loan.borrower_name) : e.responsible_person_id ? nameOf.get(e.responsible_person_id) ?? null : null,
      bookValue: valuateAsset(e, today).bookValue,
      alert,
    };
  });
  const byCategory = new Map<string, number>();
  for (const r of rows) if (!["sold", "discarded", "lost"].includes(r.eq.status)) byCategory.set(r.eq.category, (byCategory.get(r.eq.category) ?? 0) + r.bookValue);
  const codes = equipment.map((e) => Number(e.asset_code.replace(/\D/g, ""))).filter((n) => !Number.isNaN(n));
  const nextCode = `PAT-${String((codes.length ? Math.max(...codes) : 0) + 1).padStart(4, "0")}`;

  return (
    <div>
      <PageHeader title="Equipamentos" description="Patrimônio da agência: responsáveis, manutenções, empréstimos, garantias e depreciação gerencial." />
      {(overdueLoans.length > 0 || maintenanceDue.length > 0 || warranty.length > 0) && (
        <div className="mb-4 grid gap-3 lg:grid-cols-3">
          {overdueLoans.length > 0 && (
            <Notice tone="danger" title="Devoluções atrasadas">
              {overdueLoans.map((l) => `${equipment.find((e) => e.id === l.equipment_id)?.name} (desde ${formatDateBR(l.due_back_at)})`).join("; ")}
            </Notice>
          )}
          {maintenanceDue.length > 0 && (
            <Notice tone="warning" title="Manutenções preventivas">
              {maintenanceDue.map((e) => `${e.name} — ${formatDateBR(e.next_maintenance_at)}`).join("; ")}
            </Notice>
          )}
          {warranty.length > 0 && (
            <Notice tone="info" title="Garantias vencendo em 30 dias">
              {warranty.map((e) => `${e.name} — ${formatDateBR(e.warranty_until)}`).join("; ")}
            </Notice>
          )}
        </div>
      )}
      <StatGrid className="mb-6">
        <Stat label="Itens no patrimônio" value={summary.count} hint={`${openLoans.length} emprestado(s)`} />
        <Stat label="Valor de aquisição" value={formatBRL(summary.cost)} />
        <Stat label="Valor atual estimado" value={formatBRL(summary.book)} hint="Depreciação linear gerencial" />
        <Stat label="Depreciação acumulada" value={formatBRL(summary.accumulated)} />
      </StatGrid>
      <div className="grid gap-6">
        <EquipmentList
          rows={rows}
          canEdit={ctx.perms.has("equipment.edit")}
          canFinance={canFinance}
          people={people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }))}
          accounts={accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
          nextCode={nextCode}
          today={today}
        />
        <RankedBars title="Valor atual por categoria" items={[...byCategory.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)} colorIndex={5} />
      </div>
    </div>
  );
}
