"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Eye, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardHeader, Checkbox, Dialog, Field, Input, Notice, Select, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, MoneyInput } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import {
  addTimeEntry,
  deleteAssignment,
  deleteTimeEntry,
  deleteTimeOff,
  recordPersonPayment,
  revealPaymentInfo,
  saveAssignment,
  saveCompensation,
  savePerson,
  saveTimeOff,
  terminatePerson,
} from "@/actions/people";
import { EMPLOYMENT_TYPES, PERSON_STATUS, TIME_OFF_TYPES } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import type { ClientAssignment, Compensation, Person, TimeEntry, TimeOff } from "@/lib/types";

type Opt = { id: string; name: string };

// ----------------------------------------------------------------------
// Cadastro
// ----------------------------------------------------------------------
export function PersonDialog({ open, onClose, editing, departments }: { open: boolean; onClose: () => void; editing: Person | null; departments: Opt[] }) {
  const router = useRouter();
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      full_name: editing?.full_name ?? "",
      role_title: editing?.role_title ?? "",
      department_id: editing?.department_id ?? "",
      phone: editing?.phone ?? "",
      email: editing?.email ?? "",
      hire_date: editing?.hire_date ?? "",
      employment_type: editing?.employment_type ?? ("clt" as Person["employment_type"]),
      skills: (editing?.skills ?? []).join(", "),
      status: editing?.status ?? ("active" as Person["status"]),
      weekly_capacity_hours: Number(editing?.weekly_capacity_hours ?? 40),
      notes: editing?.notes ?? "",
    }),
    [editing],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar cadastro" : "Nova pessoa"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              exec(
                () =>
                  savePerson({
                    id: editing?.id ?? null,
                    ...f,
                    department_id: f.department_id || null,
                    hire_date: f.hire_date || null,
                    skills: f.skills
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  }),
                (r) => {
                  onClose();
                  const id = (r.data as { id?: string } | undefined)?.id;
                  if (!editing && id) router.push(`/pessoas/${id}`);
                },
              )
            }
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome completo" required className="sm:col-span-2">
          <Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        </Field>
        <Field label="Cargo / função">
          <Input value={f.role_title} onChange={(e) => setF({ ...f, role_title: e.target.value })} />
        </Field>
        <Field label="Departamento">
          <Select value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value })} placeholder="—" options={departments.map((d) => ({ value: d.id, label: d.name }))} />
        </Field>
        <Field label="Vínculo">
          <Select value={f.employment_type} onChange={(e) => setF({ ...f, employment_type: e.target.value as Person["employment_type"] })} options={Object.entries(EMPLOYMENT_TYPES).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Data de admissão / início">
          <Input type="date" value={f.hire_date} onChange={(e) => setF({ ...f, hire_date: e.target.value })} />
        </Field>
        <Field label="Telefone">
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="E-mail">
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        {editing && (
          <Field label="Situação" hint="Para desligar, use a ação “Registrar desligamento”.">
            <Select
              value={f.status}
              onChange={(e) => setF({ ...f, status: e.target.value as Person["status"] })}
              options={Object.entries(PERSON_STATUS)
                .filter(([k]) => k !== "terminated" || editing.status === "terminated")
                .map(([value, s]) => ({ value, label: s.label }))}
            />
          </Field>
        )}
        <Field label="Capacidade semanal (horas)">
          <Input type="number" min={0} max={80} value={f.weekly_capacity_hours} onChange={(e) => setF({ ...f, weekly_capacity_hours: Number(e.target.value) || 0 })} />
        </Field>
        <Field label="Habilidades (separadas por vírgula)" className="sm:col-span-2">
          <Input value={f.skills} onChange={(e) => setF({ ...f, skills: e.target.value })} placeholder="Design, Copywriting, Meta Ads..." />
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}

export function NewPersonButton({ departments }: { departments: Opt[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> Nova pessoa
      </Button>
      <PersonDialog open={open} onClose={() => setOpen(false)} editing={null} departments={departments} />
    </>
  );
}

export function PersonActions({ person, departments, canPay, clients, accounts, today }: { person: Person; departments: Opt[]; canPay: boolean; clients: Opt[]; accounts: Opt[]; today: string }) {
  const { pending, exec } = useAction();
  const [edit, setEdit] = React.useState(false);
  const [terminate, setTerminate] = React.useState(false);
  const [pay, setPay] = React.useState(false);
  const [date, setDate] = React.useState(today);
  const [p, setP] = React.useState({ kind: "commission" as "commission" | "bonus" | "freelancer" | "other", description: "", amount: null as number | null, competence: today, due: today, client: "", account: accounts[0]?.id ?? "", paid: false });
  return (
    <>
      {canPay && (
        <Button
          variant="outline"
          onClick={() => {
            setP((s) => ({ ...s, kind: person.employment_type === "freelancer" ? "freelancer" : "commission", description: person.employment_type === "freelancer" ? "Serviço freelancer" : "Comissão" }));
            setPay(true);
          }}
        >
          Registrar pagamento
        </Button>
      )}
      <Button variant="outline" onClick={() => setEdit(true)}>
        Editar
      </Button>
      {person.status !== "terminated" && (
        <Button variant="ghost" className="text-danger" onClick={() => setTerminate(true)}>
          Registrar desligamento
        </Button>
      )}
      <PersonDialog open={edit} onClose={() => setEdit(false)} editing={person} departments={departments} />
      <ConfirmDialog
        open={terminate}
        onClose={() => setTerminate(false)}
        title={`Desligamento de ${person.full_name}`}
        description={
          <div className="space-y-3">
            <p>Pagamentos automáticos futuros serão cancelados (histórico preservado), as alocações em clientes removidas e o acesso ao sistema desativado.</p>
            <Field label="Data do desligamento">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
        }
        reason="required"
        destructive
        loading={pending}
        confirmLabel="Registrar desligamento"
        onConfirm={(reason) => exec(() => terminatePerson({ id: person.id, date, reason }), () => setTerminate(false))}
      />
      <Dialog
        open={pay}
        onClose={() => setPay(false)}
        title="Comissão, bônus ou pagamento avulso"
        description="Gera um único lançamento em contas a pagar, vinculado à pessoa — sem duplicar a folha."
        footer={
          <>
            <Button variant="outline" onClick={() => setPay(false)}>
              Cancelar
            </Button>
            <Button
              loading={pending}
              disabled={!p.amount || !p.description}
              onClick={() =>
                exec(
                  () =>
                    recordPersonPayment({
                      person_id: person.id,
                      kind: p.kind,
                      description: p.description,
                      amount_cents: p.amount!,
                      competence_date: p.competence,
                      due_date: p.due,
                      client_id: p.client || null,
                      account_id: p.account || null,
                      paid: p.paid,
                    }),
                  () => setPay(false),
                )
              }
            >
              Registrar
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo">
            <Select
              value={p.kind}
              onChange={(e) => setP({ ...p, kind: e.target.value as typeof p.kind })}
              options={[
                { value: "commission", label: "Comissão" },
                { value: "bonus", label: "Bonificação" },
                { value: "freelancer", label: "Serviço freelancer" },
                { value: "other", label: "Outro pagamento" },
              ]}
            />
          </Field>
          <Field label="Valor">
            <MoneyInput value={p.amount} onChange={(v) => setP({ ...p, amount: v })} />
          </Field>
          <Field label="Descrição" className="sm:col-span-2">
            <Input value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} />
          </Field>
          <Field label="Competência">
            <Input type="date" value={p.competence} onChange={(e) => setP({ ...p, competence: e.target.value })} />
          </Field>
          <Field label="Vencimento / data do pagamento">
            <Input type="date" value={p.due} onChange={(e) => setP({ ...p, due: e.target.value })} />
          </Field>
          <Field label="Cliente relacionado (rentabilidade)">
            <Select value={p.client} onChange={(e) => setP({ ...p, client: e.target.value })} placeholder="—" options={clients.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
          <Field label="Conta">
            <Select value={p.account} onChange={(e) => setP({ ...p, account: e.target.value })} placeholder="—" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={p.paid} onChange={(e) => setP({ ...p, paid: e.target.checked })} /> Já foi pago (registrar baixa)
          </label>
        </div>
      </Dialog>
    </>
  );
}

// ----------------------------------------------------------------------
// Remuneração (sensível)
// ----------------------------------------------------------------------
export function CompensationForm({ person, comp, today, encryptionReady }: { person: Person; comp: Compensation | null; today: string; encryptionReady: boolean }) {
  const { pending, exec } = useAction();
  const [revealed, setRevealed] = React.useState<string | null>(null);
  const init = React.useCallback(
    () => ({
      base: comp?.base_pay_cents ?? (null as number | null),
      pay_day: comp?.pay_day ?? 5,
      benefits: comp?.benefits_cents ?? (null as number | null),
      benefits_description: comp?.benefits_description ?? "",
      payment_info: "",
      generate_payroll: comp?.generate_payroll ?? person.employment_type !== "freelancer",
      payroll_start_date: comp?.payroll_start_date ?? "",
      effective_date: today,
      reason: "",
    }),
    [comp, person.employment_type, today],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => setF(init()), [init]);
  return (
    <Card>
      <CardHeader title="Remuneração e pagamentos" description="Visível apenas para quem tem permissão de remunerações. Dados bancários são criptografados." />
      <CardContent>
        {person.employment_type === "freelancer" && (
          <div className="mb-4">
            <Notice tone="info">Freelancers são pagos por serviço: use “Registrar pagamento”. A folha automática não se aplica.</Notice>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={person.employment_type === "partner" ? "Pró-labore mensal" : "Remuneração mensal"}>
            <MoneyInput value={f.base} onChange={(v) => setF({ ...f, base: v })} />
          </Field>
          <Field label="Benefícios mensais">
            <MoneyInput value={f.benefits} onChange={(v) => setF({ ...f, benefits: v })} />
          </Field>
          <Field label="Dia do pagamento" hint="Pago no mês seguinte à competência">
            <Input type="number" min={1} max={31} value={f.pay_day} onChange={(e) => setF({ ...f, pay_day: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })} />
          </Field>
          <Field label="Descrição dos benefícios" className="sm:col-span-3">
            <Input value={f.benefits_description} onChange={(e) => setF({ ...f, benefits_description: e.target.value })} placeholder="VR, VT, plano de saúde..." />
          </Field>
          <Field
            label="Dados para pagamento (banco/conta ou chave Pix)"
            className="sm:col-span-3"
            hint={comp?.payment_info_encrypted ? "Já cadastrado (criptografado). Preencha somente para substituir." : encryptionReady ? "Armazenado com criptografia AES-256." : "Configure APP_ENCRYPTION_KEY para habilitar."}
          >
            <div className="flex gap-2">
              <Input value={f.payment_info} disabled={!encryptionReady} onChange={(e) => setF({ ...f, payment_info: e.target.value })} placeholder={comp?.payment_info_encrypted ? "••••••••" : ""} autoComplete="off" />
              {comp?.payment_info_encrypted && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    const r = await revealPaymentInfo(person.id);
                    if (!r.ok) toast.error(r.error);
                    else setRevealed(r.data?.value ?? "");
                  }}
                >
                  <Eye /> Ver
                </Button>
              )}
            </div>
            {revealed !== null && <p className="mt-1 rounded bg-muted px-2 py-1 font-mono text-xs">{revealed || "—"} (acesso registrado na auditoria)</p>}
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={f.generate_payroll} disabled={person.employment_type === "freelancer"} onChange={(e) => setF({ ...f, generate_payroll: e.target.checked })} />
            Gerar pagamentos mensais automaticamente em contas a pagar
          </label>
          <Field label="Gerar a partir de">
            <Input type="date" value={f.payroll_start_date} onChange={(e) => setF({ ...f, payroll_start_date: e.target.value })} />
          </Field>
          {comp && (
            <>
              <Field label="Vigência da alteração">
                <Input type="date" value={f.effective_date} onChange={(e) => setF({ ...f, effective_date: e.target.value })} />
              </Field>
              <Field label="Motivo da alteração" className="sm:col-span-2">
                <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Ex.: Promoção, dissídio, reajuste" />
              </Field>
            </>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <Button
            loading={pending}
            onClick={() =>
              exec(() =>
                saveCompensation({
                  person_id: person.id,
                  base_pay_cents: f.base ?? 0,
                  pay_day: f.pay_day,
                  benefits_cents: f.benefits ?? 0,
                  benefits_description: f.benefits_description || null,
                  payment_info: f.payment_info || undefined,
                  generate_payroll: f.generate_payroll && person.employment_type !== "freelancer",
                  payroll_start_date: f.payroll_start_date || null,
                  effective_date: f.effective_date,
                  reason: f.reason || null,
                }),
              )
            }
          >
            Salvar remuneração
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Férias e ausências
// ----------------------------------------------------------------------
export function TimeOffPanel({ personId, items, canEdit, selfService }: { personId: string; items: TimeOff[]; canEdit: boolean; selfService?: boolean }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({ type: "vacation", start: "", end: "", notes: "" });
  return (
    <Card>
      <CardHeader title="Férias e ausências" description={selfService ? "Solicitações ficam pendentes até a aprovação do gestor." : undefined} />
      <CardContent>
        {(canEdit || selfService) && (
          <div className="mb-4 grid gap-2 sm:grid-cols-[10rem_9.5rem_9.5rem_1fr_auto] sm:items-end">
            <Field label="Tipo">
              <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={Object.entries(TIME_OFF_TYPES).map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Início">
              <Input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
            </Field>
            <Field label="Fim">
              <Input type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
            </Field>
            <Field label="Observação">
              <Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            </Field>
            <Button
              loading={pending}
              disabled={!f.start || !f.end}
              onClick={() =>
                exec(
                  () => saveTimeOff({ person_id: personId, type: f.type as TimeOff["type"], start_date: f.start, end_date: f.end, notes: f.notes || null, status: selfService ? "requested" : "approved" }),
                  () => setF({ type: "vacation", start: "", end: "", notes: "" }),
                )
              }
            >
              {selfService ? "Solicitar" : "Registrar"}
            </Button>
          </div>
        )}
        {items.length ? (
          <ul className="divide-y text-sm">
            {items.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span>
                  {TIME_OFF_TYPES[t.type]} · {formatDateBR(t.start_date)} a {formatDateBR(t.end_date)}
                  {t.notes && <span className="text-muted-foreground"> — {t.notes}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={t.status === "approved" ? "success" : t.status === "rejected" ? "danger" : "warning"}>
                    {t.status === "approved" ? "Aprovado" : t.status === "rejected" ? "Recusado" : "Solicitado"}
                  </Badge>
                  {canEdit && t.status === "requested" && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => exec(() => saveTimeOff({ ...t, status: "approved" }))}>
                        Aprovar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => exec(() => saveTimeOff({ ...t, status: "rejected" }))}>
                        Recusar
                      </Button>
                    </>
                  )}
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remover" onClick={() => exec(() => deleteTimeOff(t.id))}>
                      <Trash2 />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum registro.</p>
        )}
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Horas trabalhadas
// ----------------------------------------------------------------------
export function TimeEntriesPanel({ personId, entries, clients, canEdit, today }: { personId: string; entries: TimeEntry[]; clients: Opt[]; canEdit: boolean; today: string }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({ date: today, hours: "", client: "", description: "" });
  const clientName = (id: string | null) => clients.find((c) => c.id === id)?.name ?? "Interno";
  const month = today.slice(0, 7);
  const monthTotal = entries.filter((e) => e.date.startsWith(month)).reduce((a, e) => a + Number(e.hours), 0);
  return (
    <Card>
      <CardHeader title="Horas trabalhadas" description={`Total no mês atual: ${monthTotal.toLocaleString("pt-BR")} h`} />
      <CardContent>
        {canEdit && (
          <div className="mb-4 grid gap-2 sm:grid-cols-[9.5rem_6rem_12rem_1fr_auto] sm:items-end">
            <Field label="Data">
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
            </Field>
            <Field label="Horas">
              <Input inputMode="decimal" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} placeholder="2,5" />
            </Field>
            <Field label="Cliente">
              <Select value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} placeholder="Interno" options={clients.map((c) => ({ value: c.id, label: c.name }))} />
            </Field>
            <Field label="Atividade">
              <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            </Field>
            <Button
              loading={pending}
              disabled={!f.hours}
              onClick={() =>
                exec(
                  () => addTimeEntry({ person_id: personId, client_id: f.client || null, date: f.date, hours: Number(f.hours.replace(",", ".")), description: f.description || null }),
                  () => setF({ ...f, hours: "", description: "" }),
                )
              }
            >
              Lançar
            </Button>
          </div>
        )}
        {entries.length ? (
          <ul className="divide-y text-sm">
            {entries.slice(0, 50).map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  {formatDateBR(e.date)} · {clientName(e.client_id)}
                  {e.description && <span className="text-muted-foreground"> — {e.description}</span>}
                </span>
                <span className="flex items-center gap-2 tabular">
                  {Number(e.hours).toLocaleString("pt-BR")} h
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remover" onClick={() => exec(() => deleteTimeEntry(e.id))}>
                      <Trash2 />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma hora registrada.</p>
        )}
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Alocação em clientes
// ----------------------------------------------------------------------
export function AssignmentsPanel({ personId, items, clients, canEdit, monthlyCost }: { personId: string; items: ClientAssignment[]; clients: Opt[]; canEdit: boolean; monthlyCost: number | null }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({ client: "", role: "", hours: "" });
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "Cliente";
  const totalHours = items.reduce((a, i) => a + Number(i.monthly_hours || 0), 0);
  return (
    <Card>
      <CardHeader title="Clientes sob responsabilidade" description="As horas alocadas distribuem o custo da pessoa na rentabilidade de cada cliente." />
      <CardContent>
        {items.length ? (
          <ul className="mb-4 divide-y text-sm">
            {items.map((a) => {
              const share = totalHours > 0 ? Number(a.monthly_hours || 0) / totalHours : 1 / items.length;
              return (
                <li key={a.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {clientName(a.client_id)}
                      {a.role && <span className="font-normal text-muted-foreground"> · {a.role}</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.monthly_hours ? `${a.monthly_hours} h/mês` : "Horas não informadas"}
                      {monthlyCost !== null && <span className="tabular"> · {formatBRL(Math.round(monthlyCost * share))}/mês</span>}
                    </p>
                  </div>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remover alocação" onClick={() => exec(() => deleteAssignment(a.id))}>
                      <Trash2 />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mb-4 text-sm text-muted-foreground">Nenhum cliente associado.</p>
        )}
        {canEdit && (
          <div className="grid grid-cols-2 items-end gap-2">
            <Field label="Cliente" className="col-span-2">
              <Select value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} placeholder="Selecione" options={clients.map((c) => ({ value: c.id, label: c.name }))} />
            </Field>
            <Field label="Papel">
              <Input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="Social media" />
            </Field>
            <Field label="Horas/mês">
              <Input inputMode="decimal" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} />
            </Field>
            <Button
              className="col-span-2"
              loading={pending}
              disabled={!f.client}
              onClick={() =>
                exec(
                  () => saveAssignment({ person_id: personId, client_id: f.client, role: f.role || null, monthly_hours: Number(f.hours.replace(",", ".")) || 0 }),
                  () => setF({ client: "", role: "", hours: "" }),
                )
              }
            >
              Associar
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
