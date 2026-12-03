import { requireContext } from "@/lib/auth/context";
import { formatDateBR } from "@/lib/dates";
import { EQUIPMENT_STATUS } from "@/lib/labels";
import { PageHeader } from "@/components/ui/data";
import { Badge, Card, CardContent, CardHeader, EmptyState } from "@/components/ui/primitives";
import type { ClientAssignment, Equipment, EquipmentLoan, Person, TimeEntry, TimeOff } from "@/lib/types";
import { TimeEntriesPanel, TimeOffPanel } from "../pessoas/people-components";

export const metadata = { title: "Minha área" };

/** Área do colaborador: somente as próprias informações, responsabilidades e equipamentos (RLS garante). */
export default async function MyAreaPage() {
  const ctx = await requireContext();
  const personId = ctx.membership.person_id;
  if (!personId) {
    return (
      <div>
        <PageHeader title="Minha área" />
        <Card>
          <EmptyState title="Seu usuário ainda não está vinculado a um cadastro de pessoa" description="Peça ao administrador para vincular seu acesso ao seu cadastro em Configurações → Usuários." />
        </Card>
      </div>
    );
  }
  const [{ data: person }, { data: timeOff }, { data: entries }, { data: equipment }, { data: loans }, { data: assignments }, { data: clients }] = await Promise.all([
    ctx.supabase.from("people").select("*").eq("id", personId).maybeSingle(),
    ctx.supabase.from("time_off").select("*").eq("person_id", personId).order("start_date", { ascending: false }),
    ctx.supabase.from("time_entries").select("*").eq("person_id", personId).order("date", { ascending: false }).limit(100),
    ctx.supabase.from("equipment").select("*").eq("responsible_person_id", personId),
    ctx.supabase.from("equipment_loans").select("*, equipment(name, asset_code)").eq("person_id", personId).is("returned_at", null),
    ctx.supabase.from("client_assignments").select("*").eq("person_id", personId),
    ctx.supabase.from("clients").select("id, company_name"),
  ]);
  const p = person as Person | null;
  const clientOpts = ((clients ?? []) as Array<{ id: string; company_name: string }>).map((c) => ({ id: c.id, name: c.company_name }));
  const clientName = new Map(clientOpts.map((c) => [c.id, c.name]));

  return (
    <div>
      <PageHeader title={`Olá, ${p?.full_name.split(" ")[0] ?? "colaborador"}`} description="Suas responsabilidades, equipamentos, horas e solicitações de férias." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Clientes sob sua responsabilidade" />
          <CardContent>
            {(assignments ?? []).length ? (
              <ul className="divide-y text-sm">
                {((assignments ?? []) as ClientAssignment[]).map((a) => (
                  <li key={a.id} className="flex justify-between py-2">
                    <span>
                      {clientName.get(a.client_id) ?? "Cliente"}
                      {a.role && <span className="text-muted-foreground"> · {a.role}</span>}
                    </span>
                    <span className="text-muted-foreground">{a.monthly_hours ? `${a.monthly_hours} h/mês` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum cliente associado.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Equipamentos com você" />
          <CardContent>
            {(equipment ?? []).length || (loans ?? []).length ? (
              <ul className="divide-y text-sm">
                {((equipment ?? []) as Equipment[]).map((e) => (
                  <li key={e.id} className="flex justify-between py-2">
                    <span>
                      {e.asset_code} · {e.name}
                    </span>
                    <Badge tone={EQUIPMENT_STATUS[e.status].tone}>{EQUIPMENT_STATUS[e.status].label}</Badge>
                  </li>
                ))}
                {((loans ?? []) as Array<EquipmentLoan & { equipment: { name: string; asset_code: string } | null }>).map((l) => (
                  <li key={l.id} className="flex justify-between py-2">
                    <span>
                      {l.equipment?.asset_code} · {l.equipment?.name} (empréstimo)
                    </span>
                    <span className="text-xs text-muted-foreground">{l.due_back_at ? `Devolver até ${formatDateBR(l.due_back_at)}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum equipamento.</p>
            )}
          </CardContent>
        </Card>
        <TimeOffPanel personId={personId} items={(timeOff ?? []) as TimeOff[]} canEdit={false} selfService />
        <TimeEntriesPanel personId={personId} entries={(entries ?? []) as TimeEntry[]} clients={clientOpts} canEdit today={ctx.today} />
      </div>
    </div>
  );
}
