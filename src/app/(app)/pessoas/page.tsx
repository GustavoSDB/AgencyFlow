import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listOrg } from "@/lib/data/fetch";
import { param, type SearchParams } from "@/lib/page";
import { capacity, teamCosts } from "@/lib/resources";
import { addDays, formatDateBR } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import { EMPLOYMENT_TYPES, PERSON_STATUS, TIME_OFF_TYPES } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import { Badge, Card, CardHeader, Progress } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import { RankedBars } from "@/components/charts/charts";
import type { ClientAssignment, Compensation, Department, Person, TimeEntry, TimeOff } from "@/lib/types";
import { NewPersonButton } from "./people-components";
import { PeopleTable } from "./people-table";

export const metadata = { title: "Pessoas" };

export default async function PeoplePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("people.view");
  const sp = await searchParams;
  const canComp = ctx.perms.has("people.compensation");
  const [people, departments, assignments, timeOff, entries, compensation] = await Promise.all([
    listOrg<Person>(ctx.supabase, "people", ctx.org.id, "full_name"),
    listOrg<Department>(ctx.supabase, "departments", ctx.org.id, "name"),
    listOrg<ClientAssignment>(ctx.supabase, "client_assignments", ctx.org.id),
    listOrg<TimeOff>(ctx.supabase, "time_off", ctx.org.id, "start_date"),
    listOrg<TimeEntry>(ctx.supabase, "time_entries", ctx.org.id, "date"),
    canComp ? listOrg<Compensation>(ctx.supabase, "people_compensation", ctx.org.id, "person_id") : Promise.resolve([] as Compensation[]),
  ]);
  const tabs = [
    { value: "equipe", label: "Equipe" },
    { value: "capacidade", label: "Capacidade" },
    { value: "ausencias", label: "Férias e ausências", count: timeOff.filter((t) => t.status === "requested").length || undefined },
    ...(canComp ? [{ value: "custos", label: "Custos da equipe" }] : []),
  ];
  const tab = tabs.find((t) => t.value === param(sp, "aba"))?.value ?? "equipe";
  const active = people.filter((p) => p.status !== "terminated");
  const cap = capacity(people, assignments, entries, ctx.today.slice(0, 7));
  const costs = teamCosts(people, compensation, departments);
  const depName = new Map(departments.map((d) => [d.id, d.name]));
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
  const upcomingOff = timeOff.filter((t) => t.end_date >= ctx.today && t.status !== "rejected").sort((a, b) => a.start_date.localeCompare(b.start_date));
  const onLeaveNow = timeOff.filter((t) => t.status === "approved" && t.start_date <= ctx.today && t.end_date >= ctx.today);
  const byType = Object.entries(EMPLOYMENT_TYPES).map(([k, label]) => ({ label, n: active.filter((p) => p.employment_type === k).length })).filter((x) => x.n);
  const compBy = new Map(compensation.map((c) => [c.person_id, c]));

  return (
    <div>
      <PageHeader
        title="Pessoas"
        description="Colaboradores, prestadores, freelancers e sócios — responsabilidades, capacidade e custos."
        actions={ctx.perms.has("people.edit") && <NewPersonButton departments={departments.map((d) => ({ id: d.id, name: d.name }))} />}
      />
      <StatGrid className="mb-6">
        <Stat label="Pessoas ativas" value={active.length} hint={byType.map((b) => `${b.n} ${b.label}`).join(" · ") || undefined} />
        <Stat label="Ausentes hoje" value={onLeaveNow.length} hint={onLeaveNow.map((t) => nameOf.get(t.person_id)).join(", ") || "Ninguém"} />
        <Stat label="Sobrecarregados" value={cap.filter((c) => c.level === "overloaded").length} tone={cap.some((c) => c.level === "overloaded") ? "warning" : undefined} hint="Alocação acima da capacidade" />
        {canComp ? <Stat label="Custo mensal da equipe" value={formatBRL(costs.total)} hint="Remuneração + benefícios" /> : <Stat label="Capacidade ociosa" value={cap.filter((c) => c.level === "idle").length} hint="Abaixo de 60% alocado" />}
      </StatGrid>
      <LinkTabs current={tab} tabs={tabs} />

      {tab === "equipe" && (
        <PeopleTable
          rows={people.map((p) => ({
            person: p,
            department: p.department_id ? depName.get(p.department_id) ?? null : null,
            clients: assignments.filter((a) => a.person_id === p.id).length,
            cost: canComp ? (compBy.get(p.id) ? compBy.get(p.id)!.base_pay_cents + compBy.get(p.id)!.benefits_cents : 0) : null,
          }))}
        />
      )}

      {tab === "capacidade" && (
        <Card>
          <CardHeader title="Capacidade × alocação" description="Horas disponíveis no mês (capacidade semanal × 4,33) comparadas às horas alocadas em clientes e às horas registradas no mês." />
          <div className="overflow-x-auto pb-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-5 py-2 font-medium">Pessoa</th>
                  <th className="px-4 py-2 text-right font-medium">Clientes</th>
                  <th className="px-4 py-2 text-right font-medium">Disponível</th>
                  <th className="px-4 py-2 text-right font-medium">Alocado</th>
                  <th className="px-4 py-2 text-right font-medium">Registrado no mês</th>
                  <th className="w-56 px-4 py-2 font-medium">Carga</th>
                </tr>
              </thead>
              <tbody>
                {cap.map((c) => (
                  <tr key={c.person.id} className="border-b last:border-0">
                    <td className="px-5 py-2.5">
                      <Link href={`/pessoas/${c.person.id}`} className="hover:underline">
                        {c.person.full_name}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular">{c.clients}</td>
                    <td className="px-4 py-2.5 text-right tabular">{c.available} h</td>
                    <td className="px-4 py-2.5 text-right tabular">{c.allocated} h</td>
                    <td className="px-4 py-2.5 text-right tabular">{c.logged.toLocaleString("pt-BR")} h</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Progress value={c.load ?? 0} tone={c.level === "overloaded" ? "danger" : c.level === "idle" ? "warning" : "brand"} />
                        </div>
                        <span className={cn("w-24 text-right text-xs", c.level === "overloaded" && "text-danger")}>
                          {c.load === null ? "—" : formatPct(c.load, 0)} {c.level === "overloaded" ? "sobrecarga" : c.level === "idle" ? "ociosa" : ""}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "ausencias" && (
        <Card>
          <CardHeader title="Férias e ausências — atuais e próximas" />
          {upcomingOff.length ? (
            <ul className="divide-y px-5 pb-3 text-sm">
              {upcomingOff.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <Link href={`/pessoas/${t.person_id}?aba=ausencias`} className="hover:underline">
                    <span className="font-medium">{nameOf.get(t.person_id)}</span> · {TIME_OFF_TYPES[t.type]} · {formatDateBR(t.start_date)} a {formatDateBR(t.end_date)}
                  </Link>
                  <Badge tone={t.status === "approved" ? (t.start_date <= addDays(ctx.today, 0) ? "info" : "success") : "warning"}>
                    {t.status === "requested" ? "Aguardando aprovação" : t.start_date <= ctx.today ? "Em andamento" : "Aprovado"}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-6 text-sm text-muted-foreground">Nenhuma ausência programada.</p>
          )}
        </Card>
      )}

      {tab === "custos" && canComp && (
        <div className="grid gap-4 lg:grid-cols-2">
          <RankedBars title="Custo mensal por departamento" items={costs.byDepartment.map((d) => ({ name: `${d.name} (${d.headcount})`, value: d.cost }))} />
          <RankedBars
            title="Custo mensal por pessoa"
            items={active
              .map((p) => ({ name: p.full_name, value: compBy.get(p.id) ? compBy.get(p.id)!.base_pay_cents + compBy.get(p.id)!.benefits_cents : 0 }))
              .filter((x) => x.value > 0)
              .sort((a, b) => b.value - a.value)}
            max={12}
            colorIndex={3}
          />
          <p className="text-xs text-muted-foreground lg:col-span-2">
            Valores de remuneração + benefícios cadastrados. Encargos, comissões, bônus e freelancers aparecem no financeiro (categorias de pessoal) e na DRE.
          </p>
        </div>
      )}
      <p className="sr-only">{PERSON_STATUS.active.label}</p>
    </div>
  );
}
