import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { listOrg } from "@/lib/data/fetch";
import { financeLookups, txRows } from "@/lib/data/lookups";
import { param, type SearchParams } from "@/lib/page";
import { isEncryptionConfigured } from "@/lib/crypto";
import { personCost } from "@/lib/resources";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { EMPLOYMENT_TYPES, EQUIPMENT_STATUS, PERSON_STATUS } from "@/lib/labels";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/primitives";
import { DocumentsPanel } from "@/components/app/documents";
import { TransactionsTable } from "@/components/finance/transactions-table";
import type { Compensation, CompensationHistory, Department, DocumentRow, Equipment, TimeEntry, TimeOff } from "@/lib/types";
import { AssignmentsPanel, CompensationForm, PersonActions, TimeEntriesPanel, TimeOffPanel } from "../people-components";

export const metadata = { title: "Pessoa" };

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const ctx = await requireContext("people.view");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const person = fctx.people.find((p) => p.id === id);
  if (!person) notFound();
  const canComp = ctx.perms.has("people.compensation");
  const canEdit = ctx.perms.has("people.edit");
  const canFinance = ctx.perms.has("finance.view");

  const [departments, { data: timeOff }, { data: entries }, { data: documents }, { data: equipment }, { data: history }] = await Promise.all([
    listOrg<Department>(ctx.supabase, "departments", ctx.org.id, "name"),
    ctx.supabase.from("time_off").select("*").eq("person_id", id).order("start_date", { ascending: false }),
    ctx.supabase.from("time_entries").select("*").eq("person_id", id).order("date", { ascending: false }).limit(200),
    ctx.supabase.from("documents").select("*").eq("entity_type", "person").eq("entity_id", id).order("created_at", { ascending: false }),
    ctx.supabase.from("equipment").select("*").eq("responsible_person_id", id).order("name"),
    canComp ? ctx.supabase.from("compensation_history").select("*").eq("person_id", id).order("effective_date", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const comp = (fctx.compensation.find((c) => c.person_id === id) ?? null) as Compensation | null;
  const assignments = fctx.assignments.filter((a) => a.person_id === id);
  const clients = fctx.clients.filter((c) => c.status !== "ended").map((c) => ({ id: c.id, name: c.company_name }));
  const subs = fctx.subscriptions.filter((s) => s.user_person_ids.includes(id) && (s.status === "active" || s.status === "trial"));

  const tabs = [
    { value: "resumo", label: "Resumo" },
    ...(canComp ? [{ value: "remuneracao", label: "Remuneração" }] : []),
    ...(canFinance ? [{ value: "pagamentos", label: "Pagamentos" }] : []),
    { value: "ausencias", label: "Férias e ausências" },
    { value: "horas", label: "Horas" },
    { value: "documentos", label: "Documentos" },
  ];
  const tab = tabs.find((t) => t.value === param(sp, "aba"))?.value ?? "resumo";
  const st = PERSON_STATUS[person.status];
  const dep = departments.find((d) => d.id === person.department_id);

  return (
    <div>
      <PageHeader
        title={person.full_name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st.tone}>{st.label}</Badge>
            <span>
              {[person.role_title, dep?.name, EMPLOYMENT_TYPES[person.employment_type]].filter(Boolean).join(" · ")}
            </span>
            <Link href="/pessoas" className="text-xs text-muted-foreground hover:underline">
              ← Pessoas
            </Link>
          </span>
        }
        actions={
          canEdit && (
            <PersonActions
              person={person}
              departments={departments.map((d) => ({ id: d.id, name: d.name }))}
              canPay={ctx.perms.has("finance.edit")}
              clients={clients}
              accounts={fctx.accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
              today={ctx.today}
            />
          )
        }
      />
      <LinkTabs current={tab} tabs={tabs} />

      {tab === "resumo" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Dados" />
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                {[
                  ["E-mail", person.email],
                  ["Telefone", person.phone],
                  ["Admissão / início", person.hire_date ? formatDateBR(person.hire_date) : null],
                  ["Desligamento", person.termination_date ? formatDateBR(person.termination_date) : null],
                  ["Capacidade", `${Number(person.weekly_capacity_hours)} h/semana`],
                  ["Custo mensal", canComp && comp ? formatBRL(personCost(comp)) : canComp ? "Não informado" : "Restrito"],
                ].map(([k, v]) => (
                  <div key={k as string} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="wrap-anywhere">{v || "—"}</dd>
                  </div>
                ))}
              </dl>
              {person.skills.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {person.skills.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                </div>
              )}
              {person.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{person.notes}</p>}
            </CardContent>
          </Card>
          <AssignmentsPanel personId={id} items={assignments} clients={clients} canEdit={canEdit} monthlyCost={canComp && comp ? personCost(comp) : null} />
          <Card>
            <CardHeader title="Equipamentos sob responsabilidade" />
            <CardContent>
              {(equipment ?? []).length ? (
                <ul className="divide-y text-sm">
                  {((equipment ?? []) as Equipment[]).map((e) => (
                    <li key={e.id} className="flex justify-between py-2">
                      <Link href={`/equipamentos/${e.id}`} className="hover:underline">
                        {e.asset_code} · {e.name}
                      </Link>
                      <Badge tone={EQUIPMENT_STATUS[e.status].tone}>{EQUIPMENT_STATUS[e.status].label}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhum equipamento.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Ferramentas e licenças em uso" />
            <CardContent>
              {subs.length ? (
                <ul className="divide-y text-sm">
                  {subs.map((s) => (
                    <li key={s.id} className="py-2">
                      {s.name} <span className="text-muted-foreground">· {s.category}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma licença atribuída.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "remuneracao" && canComp && (
        <div className="grid gap-6">
          <CompensationForm person={person} comp={comp} today={ctx.today} encryptionReady={isEncryptionConfigured()} />
          <Card>
            <CardHeader title="Histórico de remuneração" />
            <CardContent>
              {(history ?? []).length ? (
                <ul className="divide-y text-sm">
                  {((history ?? []) as CompensationHistory[]).map((h) => (
                    <li key={h.id} className="flex justify-between gap-2 py-2">
                      <span>
                        {formatDateBR(h.effective_date)} · {h.reason ?? "—"}
                      </span>
                      <span className="tabular">
                        {formatBRL(h.base_pay_cents)} + {formatBRL(h.benefits_cents)} benefícios
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Sem histórico.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "pagamentos" && canFinance && (
        <TransactionsTable
          title="Pagamentos vinculados (folha, comissões, bônus, freelas)"
          rows={txRows(fctx, (t) => t.person_id === id && t.direction === "out")}
          lookups={financeLookups(fctx)}
          canEdit={ctx.perms.has("finance.edit")}
          defaults={{ direction: "out", person_id: id }}
          newLabel="Novo pagamento"
        />
      )}

      {tab === "ausencias" && <TimeOffPanel personId={id} items={(timeOff ?? []) as TimeOff[]} canEdit={canEdit} />}
      {tab === "horas" && <TimeEntriesPanel personId={id} entries={(entries ?? []) as TimeEntry[]} clients={clients} canEdit={canEdit} today={ctx.today} />}
      {tab === "documentos" && <DocumentsPanel entityType="person" entityId={id} documents={(documents ?? []) as DocumentRow[]} canEdit={canEdit} />}
    </div>
  );
}
