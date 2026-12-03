import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { listOrg } from "@/lib/data/fetch";
import { monthlyDepreciation, valuateAsset } from "@/lib/assets/depreciation";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { CONDITIONS, EQUIPMENT_STATUS } from "@/lib/labels";
import { PageHeader } from "@/components/ui/data";
import { Badge, Card, CardContent, CardHeader, Progress } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import { DocumentsPanel } from "@/components/app/documents";
import type { DocumentRow, Equipment, EquipmentLoan, EquipmentMaintenance, FinancialAccount, Person } from "@/lib/types";
import { EquipmentActions } from "../equipment-components";

export const metadata = { title: "Equipamento" };

export default async function EquipmentDetail({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext("equipment.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data } = await ctx.supabase.from("equipment").select("*").eq("id", id).eq("org_id", ctx.org.id).maybeSingle();
  const eq = data as Equipment | null;
  if (!eq) notFound();
  const canFinance = ctx.perms.has("finance.edit");
  const [{ data: maint }, { data: loans }, { data: documents }, people, accounts] = await Promise.all([
    ctx.supabase.from("equipment_maintenance").select("*").eq("equipment_id", id).order("date", { ascending: false }),
    ctx.supabase.from("equipment_loans").select("*").eq("equipment_id", id).order("loaned_at", { ascending: false }),
    ctx.supabase.from("documents").select("*").eq("entity_type", "equipment").eq("entity_id", id).order("created_at", { ascending: false }),
    listOrg<Person>(ctx.supabase, "people", ctx.org.id, "full_name"),
    canFinance ? listOrg<FinancialAccount>(ctx.supabase, "financial_accounts", ctx.org.id, "name") : Promise.resolve([] as FinancialAccount[]),
  ]);
  const v = valuateAsset(eq, ctx.today);
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
  const openLoan = ((loans ?? []) as EquipmentLoan[]).find((l) => !l.returned_at) ?? null;
  const maintenanceTotal = ((maint ?? []) as EquipmentMaintenance[]).reduce((a, m) => a + m.cost_cents, 0);

  return (
    <div>
      <PageHeader
        title={`${eq.asset_code} · ${eq.name}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={EQUIPMENT_STATUS[eq.status].tone}>{EQUIPMENT_STATUS[eq.status].label}</Badge>
            <span>{[eq.category, eq.brand, eq.model].filter(Boolean).join(" · ")}</span>
            <Link href="/equipamentos" className="text-xs text-muted-foreground hover:underline">
              ← Equipamentos
            </Link>
          </span>
        }
        actions={
          ctx.perms.has("equipment.edit") && (
            <EquipmentActions
              eq={eq}
              openLoan={openLoan}
              people={people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }))}
              accounts={accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
              canFinance={canFinance}
              today={ctx.today}
            />
          )
        }
      />
      <StatGrid className="mb-6">
        <Stat label="Valor de aquisição" value={formatBRL(v.cost)} hint={eq.acquired_at ? `Em ${formatDateBR(eq.acquired_at)}` : undefined} />
        <Stat label="Valor atual estimado" value={formatBRL(v.bookValue)} hint={`Depreciação: ${formatBRL(monthlyDepreciation(eq))}/mês`} />
        <Stat label="Vida útil restante" value={`${Math.max(v.lifeRemainingMonths, 0)} meses`} hint={v.fullyDepreciated ? "Totalmente depreciado" : `${v.monthsUsed} de ${eq.useful_life_months} meses`} />
        <Stat label="Gasto com manutenção" value={formatBRL(maintenanceTotal)} hint={`${(maint ?? []).length} registro(s)`} />
      </StatGrid>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Dados" />
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              {[
                ["Número de série", eq.serial_number],
                ["Conservação", CONDITIONS[eq.condition]],
                ["Responsável", eq.responsible_person_id ? nameOf.get(eq.responsible_person_id) : null],
                ["Localização", eq.location],
                ["Garantia até", eq.warranty_until ? formatDateBR(eq.warranty_until) : null],
                ["Próxima manutenção", eq.next_maintenance_at ? formatDateBR(eq.next_maintenance_at) : null],
                ["Intervalo preventivo", eq.maintenance_interval_days ? `${eq.maintenance_interval_days} dias` : null],
                ["Valor residual", `${Number(eq.residual_percent)}%`],
              ].map(([k, val]) => (
                <div key={k as string}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="wrap-anywhere">{val || "—"}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4">
              <p className="mb-1 text-xs text-muted-foreground">Depreciação acumulada ({formatBRL(v.accumulated)})</p>
              <Progress value={eq.useful_life_months ? v.monthsUsed / eq.useful_life_months : 0} />
            </div>
            {eq.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{eq.notes}</p>}
            {eq.purchase_transaction_id && ctx.perms.has("finance.view") && (
              <p className="mt-3 text-xs text-muted-foreground">Compra integrada ao financeiro (contas a pagar, categoria Equipamentos).</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Empréstimos" />
          <CardContent>
            {(loans ?? []).length ? (
              <ul className="divide-y text-sm">
                {((loans ?? []) as EquipmentLoan[]).map((l) => (
                  <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {l.person_id ? nameOf.get(l.person_id) : l.borrower_name} · desde {formatDateBR(l.loaned_at)}
                    </span>
                    {l.returned_at ? (
                      <span className="text-muted-foreground">Devolvido em {formatDateBR(l.returned_at)}</span>
                    ) : (
                      <Badge tone={l.due_back_at && l.due_back_at < ctx.today ? "danger" : "warning"}>{l.due_back_at ? `Devolver até ${formatDateBR(l.due_back_at)}` : "Em aberto"}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum empréstimo.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Manutenções" />
          <CardContent>
            {(maint ?? []).length ? (
              <ul className="divide-y text-sm">
                {((maint ?? []) as EquipmentMaintenance[]).map((m) => (
                  <li key={m.id} className="py-2">
                    <div className="flex justify-between gap-2">
                      <span>
                        {formatDateBR(m.date)} · {m.type === "preventive" ? "Preventiva" : "Corretiva"}
                        {m.provider && <span className="text-muted-foreground"> · {m.provider}</span>}
                      </span>
                      <span className="tabular">{formatBRL(m.cost_cents)}</span>
                    </div>
                    <p className="text-muted-foreground">{m.description}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma manutenção registrada.</p>
            )}
          </CardContent>
        </Card>
        <DocumentsPanel entityType="equipment" entityId={id} documents={(documents ?? []) as DocumentRow[]} canEdit={ctx.perms.has("equipment.edit")} title="Fotos, notas fiscais e documentos" defaultKind="photo" />
      </div>
    </div>
  );
}
