"use client";

import * as React from "react";
import { Download, ImageUp, Plus, Trash2, Upload } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, Checkbox, Dialog, Field, Input, Notice, Select, Switch, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, DataTable, type Column } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import {
  createDemoOrganization,
  deleteDemoOrganization,
  deleteDepartment,
  deleteHoliday,
  inviteUser,
  removeLogo,
  restoreBackup,
  saveDepartment,
  saveHoliday,
  saveNotificationSettings,
  saveOrganization,
  updateMembership,
  uploadLogo,
} from "@/actions/settings";
import { saveCategory } from "@/actions/finance";
import { updatePassword, updateProfile } from "@/actions/auth";
import { PERMISSIONS, ROLE_DEFAULTS, ROLE_DESCRIPTIONS, ROLE_LABELS, resolvePermissions, type Permission } from "@/lib/auth/permissions";
import { DRE_GROUPS, NOTIFICATION_TYPES } from "@/lib/labels";
import { formatDateBR, formatDateTimeBR } from "@/lib/dates";
import type { Category, Department, Holiday, Membership, NotificationSetting, Organization, Role } from "@/lib/types";

type Opt = { id: string; name: string };
const roleOptions = (Object.keys(ROLE_LABELS) as Role[]).map((value) => ({ value, label: ROLE_LABELS[value] }));

// ----------------------------------------------------------------------
// Empresa
// ----------------------------------------------------------------------
export function OrgForm({ org }: { org: Organization }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({
    name: org.name,
    app_name: org.app_name,
    primary_color: org.primary_color,
    document: org.document ?? "",
    payment_instructions: org.payment_instructions ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Card>
      <CardHeader title="Empresa e identidade visual" description="O nome do aplicativo e a cor principal aparecem para toda a equipe." />
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome da empresa" required>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field label="CNPJ / CPF">
          <Input value={f.document} onChange={(e) => set("document", e.target.value)} inputMode="numeric" />
        </Field>
        <Field label="Nome do aplicativo" required hint="Ex.: AgencyFlow, Painel da Agência">
          <Input value={f.app_name} onChange={(e) => set("app_name", e.target.value)} maxLength={40} />
        </Field>
        <Field label="Cor principal">
          <div className="flex items-center gap-2">
            <input type="color" aria-label="Escolher cor" value={f.primary_color} onChange={(e) => set("primary_color", e.target.value)} className="h-9 w-12 cursor-pointer rounded border bg-transparent" />
            <Input value={f.primary_color} onChange={(e) => set("primary_color", e.target.value)} className="w-32" />
          </div>
        </Field>
        <Field label="Dados de pagamento" className="sm:col-span-2" hint="Usados na variável [dados de pagamento] das mensagens de cobrança (PIX, banco, link de pagamento).">
          <Textarea rows={4} value={f.payment_instructions} onChange={(e) => set("payment_instructions", e.target.value)} />
        </Field>
        <div className="flex justify-end sm:col-span-2">
          <Button
            loading={pending}
            onClick={() => exec(() => saveOrganization({ ...f, document: f.document || null, payment_instructions: f.payment_instructions || null }))}
          >
            Salvar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function LogoCard({ logoUrl }: { logoUrl: string | null }) {
  const { pending, exec } = useAction();
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <Card>
      <CardHeader title="Logotipo" description="PNG, JPG ou WEBP de até 2 MB. Aparece no menu e nos relatórios." />
      <CardContent className="flex flex-wrap items-center gap-4">
        <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logoUrl ? <img src={logoUrl} alt="Logotipo atual" className="size-full object-contain" /> : <ImageUp className="size-6 text-muted-foreground" />}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const fd = new FormData();
            fd.set("file", file);
            exec(() => uploadLogo(fd));
            e.target.value = "";
          }}
        />
        <div className="flex gap-2">
          <Button variant="outline" loading={pending} onClick={() => inputRef.current?.click()}>
            <Upload className="size-4" /> Enviar imagem
          </Button>
          {logoUrl && (
            <Button variant="ghost" loading={pending} onClick={() => exec(() => removeLogo())}>
              Remover
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Usuários e permissões
// ----------------------------------------------------------------------
export interface MemberRow {
  membership: Membership;
  name: string;
  email: string | null;
}

export function UsersPanel({ members, people, selfId, actorIsOwner }: { members: MemberRow[]; people: Opt[]; selfId: string; actorIsOwner: boolean }) {
  const [inviting, setInviting] = React.useState(false);
  const [editing, setEditing] = React.useState<MemberRow | null>(null);
  const personName = new Map(people.map((p) => [p.id, p.name]));
  const columns: Column<MemberRow>[] = [
    {
      key: "name",
      header: "Usuário",
      cell: (r) => (
        <span>
          <span className="font-medium">{r.name}</span>
          {r.membership.user_id === selfId && <span className="text-muted-foreground"> (você)</span>}
          {r.email && <span className="block text-xs text-muted-foreground">{r.email}</span>}
        </span>
      ),
      sortValue: (r) => r.name,
      searchValue: (r) => `${r.name} ${r.email ?? ""}`,
    },
    { key: "role", header: "Papel", cell: (r) => ROLE_LABELS[r.membership.role], sortValue: (r) => r.membership.role },
    {
      key: "custom",
      header: "Permissões",
      cell: (r) => (Object.keys(r.membership.permissions ?? {}).length ? <Badge tone="info">Personalizadas</Badge> : <span className="text-muted-foreground">Padrão do papel</span>),
    },
    { key: "person", header: "Cadastro vinculado", cell: (r) => (r.membership.person_id ? personName.get(r.membership.person_id) ?? "—" : "—") },
    { key: "status", header: "Situação", cell: (r) => (r.membership.active ? <Badge tone="success">Ativo</Badge> : <Badge tone="muted">Desativado</Badge>), sortValue: (r) => (r.membership.active ? 0 : 1) },
  ];
  return (
    <Card>
      <CardHeader
        title="Usuários e permissões"
        description="Cada papel tem permissões padrão; ajuste individualmente quando necessário. Usuários desativados perdem o acesso imediatamente, e o histórico é preservado."
        action={
          <Button size="sm" onClick={() => setInviting(true)}>
            <Plus className="size-4" /> Convidar usuário
          </Button>
        }
      />
      <CardContent>
        <DataTable rows={members} columns={columns} rowKey={(r) => r.membership.id} onRowClick={(r) => r.membership.user_id !== selfId && setEditing(r)} searchPlaceholder="Buscar usuário..." />
      </CardContent>
      {inviting && <InviteDialog people={people} actorIsOwner={actorIsOwner} onClose={() => setInviting(false)} />}
      {editing && <MemberDialog row={editing} people={people} actorIsOwner={actorIsOwner} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function InviteDialog({ people, actorIsOwner, onClose }: { people: Opt[]; actorIsOwner: boolean; onClose: () => void }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({ email: "", full_name: "", role: "collaborator" as Role, person_id: "" });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Convidar usuário"
      description="A pessoa recebe um e-mail para definir a própria senha. Você nunca vê nem define a senha de outra pessoa."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={pending} onClick={() => exec(() => inviteUser({ ...f, person_id: f.person_id || null }), onClose)}>
            Enviar convite
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Nome" required>
          <Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
        </Field>
        <Field label="E-mail" required>
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Papel" hint={ROLE_DESCRIPTIONS[f.role]}>
          <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })} options={roleOptions.filter((o) => actorIsOwner || o.value !== "owner")} />
        </Field>
        <Field label="Cadastro de pessoa vinculado" hint="Permite que o colaborador veja as próprias informações em “Minha área”.">
          <Select value={f.person_id} onChange={(e) => setF({ ...f, person_id: e.target.value })} placeholder="Nenhum" options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
      </div>
    </Dialog>
  );
}

function MemberDialog({ row, people, actorIsOwner, onClose }: { row: MemberRow; people: Opt[]; actorIsOwner: boolean; onClose: () => void }) {
  const { pending, exec } = useAction();
  const m = row.membership;
  const [role, setRole] = React.useState<Role>(m.role);
  const [perms, setPerms] = React.useState<Set<Permission>>(() => resolvePermissions(m.role, m.permissions));
  const [personId, setPersonId] = React.useState(m.person_id ?? "");
  const [active, setActive] = React.useState(m.active);
  const [confirmOff, setConfirmOff] = React.useState(false);
  const locked = (m.role === "owner" || role === "owner") && !actorIsOwner;
  const groups = [...new Set(PERMISSIONS.map((p) => p.group))];
  const changeRole = (r: Role) => {
    setRole(r);
    setPerms(new Set(r === "owner" ? PERMISSIONS.map((p) => p.key) : ROLE_DEFAULTS[r]));
  };
  const save = () =>
    exec(
      () =>
        updateMembership({
          id: m.id,
          role,
          permissions: Object.fromEntries(PERMISSIONS.map((p) => [p.key, perms.has(p.key)])),
          person_id: personId || null,
          active,
        }),
      onClose,
    );
  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={`Acesso de ${row.name}`}
      description={row.email ?? undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={pending} disabled={locked} onClick={() => (m.active && !active ? setConfirmOff(true) : save())}>
            Salvar acesso
          </Button>
        </>
      }
    >
      {locked && (
        <div className="mb-4">
          <Notice tone="warning">Somente um proprietário pode alterar o acesso de proprietários.</Notice>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Papel" hint={ROLE_DESCRIPTIONS[role]}>
          <Select value={role} disabled={locked} onChange={(e) => changeRole(e.target.value as Role)} options={roleOptions.filter((o) => actorIsOwner || o.value !== "owner")} />
        </Field>
        <Field label="Cadastro de pessoa vinculado">
          <Select value={personId} disabled={locked} onChange={(e) => setPersonId(e.target.value)} placeholder="Nenhum" options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field label="Acesso">
          <label className="flex h-9 items-center gap-2 text-sm">
            <Switch checked={active} disabled={locked} onCheckedChange={setActive} label="Acesso ativo" /> {active ? "Ativo" : "Desativado"}
          </label>
        </Field>
      </div>
      {role !== "owner" && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <fieldset key={g} className="rounded-lg border p-3">
              <legend className="px-1 text-xs font-medium text-muted-foreground">{g}</legend>
              {PERMISSIONS.filter((p) => p.group === g).map((p) => {
                const isDefault = ROLE_DEFAULTS[role].includes(p.key) === perms.has(p.key);
                return (
                  <label key={p.key} className="flex items-center gap-2 py-1 text-sm">
                    <Checkbox
                      checked={perms.has(p.key)}
                      disabled={locked}
                      onChange={(e) =>
                        setPerms((s) => {
                          const n = new Set(s);
                          if (e.target.checked) n.add(p.key);
                          else n.delete(p.key);
                          return n;
                        })
                      }
                    />
                    <span className={isDefault ? "" : "font-medium text-brand"}>{p.label}</span>
                  </label>
                );
              })}
            </fieldset>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Permissões em destaque diferem do padrão do papel. As regras são aplicadas também no banco de dados.</p>
      <ConfirmDialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        title={`Desativar o acesso de ${row.name}?`}
        description="A pessoa deixa de acessar esta organização imediatamente. Os registros feitos por ela continuam no histórico."
        destructive
        confirmLabel="Desativar"
        loading={pending}
        onConfirm={save}
      />
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Categorias
// ----------------------------------------------------------------------
export function CategoriesPanel({ categories, canEdit }: { categories: Category[]; canEdit: boolean }) {
  const [editing, setEditing] = React.useState<Category | "in" | "out" | null>(null);
  const columns: Column<Category>[] = [
    { key: "name", header: "Categoria", cell: (c) => <span className="font-medium">{c.name}</span>, sortValue: (c) => c.name, searchValue: (c) => c.name },
    { key: "kind", header: "Tipo", cell: (c) => (c.kind === "in" ? "Receita" : "Despesa"), sortValue: (c) => c.kind },
    { key: "dre", header: "Grupo da DRE", cell: (c) => DRE_GROUPS[c.dre_group], sortValue: (c) => c.dre_group },
    {
      key: "flags",
      header: "Classificação",
      cell: (c) => (
        <span className="flex flex-wrap gap-1">
          {c.is_fixed && <Badge tone="neutral">Fixa</Badge>}
          {c.is_personnel && <Badge tone="neutral">Pessoal</Badge>}
          {c.is_tools && <Badge tone="neutral">Ferramentas</Badge>}
          {c.is_pass_through && <Badge tone="warning">Repasse de terceiros</Badge>}
          {c.system_key && <Badge tone="info">Sistema</Badge>}
        </span>
      ),
    },
    { key: "active", header: "Situação", cell: (c) => (c.active ? "Ativa" : <span className="text-muted-foreground">Inativa</span>) },
  ];
  return (
    <Card>
      <CardHeader
        title="Categorias financeiras"
        description="Personalize as categorias de receitas e despesas. Categorias usadas não são excluídas: desative-as para preservar o histórico."
        action={
          canEdit && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing("in")}>
                <Plus className="size-4" /> Receita
              </Button>
              <Button size="sm" onClick={() => setEditing("out")}>
                <Plus className="size-4" /> Despesa
              </Button>
            </div>
          )
        }
      />
      <CardContent>
        <DataTable rows={categories} columns={columns} rowKey={(c) => c.id} onRowClick={canEdit ? (c) => setEditing(c) : undefined} pageSize={50} initialSort={{ key: "kind", dir: "asc" }} />
      </CardContent>
      {editing && <CategoryDialog editing={typeof editing === "string" ? null : editing} kind={typeof editing === "string" ? editing : editing.kind} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function CategoryDialog({ editing, kind, onClose }: { editing: Category | null; kind: "in" | "out"; onClose: () => void }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({
    name: editing?.name ?? "",
    dre_group: editing?.dre_group ?? (kind === "in" ? "revenue" : "operating"),
    is_fixed: editing?.is_fixed ?? false,
    is_personnel: editing?.is_personnel ?? false,
    is_tools: editing?.is_tools ?? false,
    is_pass_through: editing?.is_pass_through ?? false,
    active: editing?.active ?? true,
  });
  const groups = Object.entries(DRE_GROUPS).filter(([k]) => (kind === "in" ? ["revenue", "other_revenue"].includes(k) : !["revenue", "other_revenue"].includes(k)));
  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? "Editar categoria" : kind === "in" ? "Nova categoria de receita" : "Nova categoria de despesa"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={pending} onClick={() => exec(() => saveCategory({ id: editing?.id ?? null, kind, ...f }), onClose)}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Nome" required>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} disabled={!!editing?.system_key} />
        </Field>
        <Field label="Grupo da DRE">
          <Select value={f.dre_group} onChange={(e) => setF({ ...f, dre_group: e.target.value as Category["dre_group"] })} options={groups.map(([value, label]) => ({ value, label }))} />
        </Field>
        <div className="grid gap-2 text-sm">
          {kind === "out" &&
            (
              [
                ["is_fixed", "Despesa fixa"],
                ["is_personnel", "Despesa com pessoal"],
                ["is_tools", "Ferramentas e assinaturas"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <Checkbox checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /> {label}
              </label>
            ))}
          <label className="flex items-center gap-2">
            <Checkbox checked={f.is_pass_through} onChange={(e) => setF({ ...f, is_pass_through: e.target.checked })} /> Valor de terceiros (repasse, ex.: verba de mídia do cliente) — fica fora do faturamento e do lucro
          </label>
          <label className="flex items-center gap-2">
            <Checkbox checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativa
          </label>
        </div>
      </div>
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Departamentos e feriados
// ----------------------------------------------------------------------
export function DepartmentsPanel({ departments, counts, canEdit }: { departments: Department[]; counts: Record<string, number>; canEdit: boolean }) {
  const { pending, exec } = useAction();
  const [name, setName] = React.useState("");
  const [removing, setRemoving] = React.useState<Department | null>(null);
  return (
    <Card>
      <CardHeader title="Departamentos" description="Usados em Pessoas, custos da equipe e relatórios." />
      <CardContent>
        {canEdit && (
          <form
            className="mb-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              exec(() => saveDepartment({ name }), () => setName(""));
            }}
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Novo departamento" className="max-w-xs" />
            <Button type="submit" loading={pending} disabled={name.trim().length < 2}>
              Adicionar
            </Button>
          </form>
        )}
        <ul className="divide-y text-sm">
          {departments.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {d.name} <span className="text-muted-foreground">· {counts[d.id] ?? 0} pessoa(s)</span>
              </span>
              {canEdit && (
                <Button size="sm" variant="ghost" aria-label={`Excluir ${d.name}`} onClick={() => setRemoving(d)}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Excluir o departamento “${removing?.name}”?`}
        destructive
        confirmLabel="Excluir"
        loading={pending}
        onConfirm={() => removing && exec(() => deleteDepartment(removing.id), () => setRemoving(null))}
      />
    </Card>
  );
}

export function HolidaysPanel({ holidays, canEdit, today }: { holidays: Holiday[]; canEdit: boolean; today: string }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({ date: "", name: "" });
  const upcoming = holidays.filter((h) => h.date >= today.slice(0, 4) + "-01-01").sort((a, b) => a.date.localeCompare(b.date));
  return (
    <Card>
      <CardHeader title="Feriados" description="A régua de cobrança não envia mensagens em feriados. Os nacionais já vêm cadastrados; inclua os municipais e estaduais." />
      <CardContent>
        {canEdit && (
          <form
            className="mb-4 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              exec(() => saveHoliday(f), () => setF({ date: "", name: "" }));
            }}
          >
            <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className="w-40" aria-label="Data" />
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome do feriado" className="max-w-xs" />
            <Button type="submit" loading={pending} disabled={!f.date || f.name.trim().length < 2}>
              Adicionar
            </Button>
          </form>
        )}
        <ul className="grid gap-x-6 divide-y text-sm sm:grid-cols-2 sm:divide-y-0">
          {upcoming.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>
                <span className="tabular text-muted-foreground">{formatDateBR(h.date)}</span> · {h.name}
                {h.org_id ? <Badge tone="info" className="ml-2">Local</Badge> : null}
              </span>
              {canEdit && h.org_id && (
                <Button size="sm" variant="ghost" aria-label={`Remover ${h.name}`} loading={pending} onClick={() => exec(() => deleteHoliday(h.id))}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Alertas
// ----------------------------------------------------------------------
export function NotificationPrefs({ settings }: { settings: NotificationSetting[] }) {
  const { pending, exec } = useAction();
  const [rows, setRows] = React.useState(() =>
    Object.entries(NOTIFICATION_TYPES).map(([type, meta]) => {
      const s = settings.find((x) => x.type === type);
      return { type, label: meta.label, leadLabel: meta.leadLabel, enabled: s?.enabled ?? true, lead_days: s?.lead_days ?? 0 };
    }),
  );
  const update = (type: string, patch: Partial<(typeof rows)[number]>) => setRows((list) => list.map((r) => (r.type === type ? { ...r, ...patch } : r)));
  return (
    <Card>
      <CardHeader title="Alertas e notificações" description="Escolha quais alertas a equipe recebe e com quanta antecedência. Cada pessoa só vê alertas das áreas que pode acessar." />
      <CardContent>
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.type} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
              <label className="flex items-center gap-2">
                <Switch checked={r.enabled} onCheckedChange={(v) => update(r.type, { enabled: v })} label={r.label} />
                {r.label}
              </label>
              {r.leadLabel && (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Input type="number" min={0} max={120} value={r.lead_days} disabled={!r.enabled} onChange={(e) => update(r.type, { lead_days: Number(e.target.value) })} className="w-20" aria-label={`${r.label}: ${r.leadLabel}`} />
                  {r.leadLabel}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end">
          <Button loading={pending} onClick={() => exec(() => saveNotificationSettings(rows.map(({ type, enabled, lead_days }) => ({ type, enabled, lead_days }))))}>
            Salvar preferências
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Dados: backup, restauração e demonstração
// ----------------------------------------------------------------------
export function DataPanel({ canBackup, demo, isDemo }: { canBackup: boolean; demo: { id: string; isOwner: boolean } | null; isDemo: boolean }) {
  const { pending, exec } = useAction();
  const [restoreName, setRestoreName] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Backup" description="Exporta todos os dados da organização em um arquivo JSON. Documentos anexados e o logotipo ficam no armazenamento e não entram no arquivo." />
        <CardContent className="space-y-3">
          {canBackup ? (
            <a href="/api/backup" className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:opacity-90">
              <Download className="size-4" /> Baixar backup completo
            </a>
          ) : (
            <Notice tone="neutral">O backup completo exige acesso a todos os módulos (proprietário ou administrador).</Notice>
          )}
          <p className="text-xs text-muted-foreground">O arquivo contém dados financeiros e de remuneração: guarde-o em local seguro. A exportação fica registrada na auditoria.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Restaurar backup" description="A restauração cria uma organização NOVA com os dados do arquivo. Nenhum dado existente é alterado ou sobrescrito." />
        <CardContent className="grid gap-3">
          <Field label="Nome da nova organização" required>
            <Input value={restoreName} onChange={(e) => setRestoreName(e.target.value)} placeholder="Ex.: Minha Agência (restaurada)" />
          </Field>
          <Field label="Arquivo de backup (.json)">
            <Input type="file" accept="application/json,.json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <div>
            <Button
              variant="outline"
              loading={pending}
              disabled={!file || restoreName.trim().length < 2}
              onClick={() => {
                const fd = new FormData();
                fd.set("file", file!);
                fd.set("name", restoreName);
                exec(() => restoreBackup(fd));
              }}
            >
              <Upload className="size-4" /> Restaurar em nova organização
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader
          title="Ambiente de demonstração"
          description="Uma organização separada, com dados fictícios, para conhecer o sistema ou treinar a equipe. Os dados reais nunca são misturados com os de demonstração."
        />
        <CardContent className="flex flex-wrap items-center gap-3">
          {demo ? (
            <>
              <Badge tone="warning">Ambiente de demonstração criado</Badge>
              {!isDemo && (
                <Button variant="outline" loading={pending} onClick={() => exec(() => createDemoOrganization())}>
                  Abrir demonstração
                </Button>
              )}
              {demo.isOwner && (
                <Button variant="outline" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-4" /> Excluir demonstração
                </Button>
              )}
            </>
          ) : (
            <Button loading={pending} onClick={() => exec(() => createDemoOrganization())}>
              Criar ambiente de demonstração
            </Button>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir o ambiente de demonstração?"
        description="Todos os dados fictícios da demonstração serão apagados definitivamente. Os dados reais não são afetados."
        destructive
        confirmLabel="Excluir demonstração"
        loading={pending}
        onConfirm={() => demo && exec(() => deleteDemoOrganization(demo.id), () => setConfirmDelete(false))}
      />
    </div>
  );
}

// ----------------------------------------------------------------------
// Auditoria
// ----------------------------------------------------------------------
export interface AuditRow {
  id: number;
  at: string;
  user: string;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
}

const ACTIONS: Record<string, { label: string; tone: "success" | "info" | "danger" | "warning" | "neutral" }> = {
  insert: { label: "Criação", tone: "success" },
  update: { label: "Alteração", tone: "info" },
  delete: { label: "Exclusão", tone: "danger" },
  reveal_payment_info: { label: "Visualização sensível", tone: "warning" },
  backup_export: { label: "Backup exportado", tone: "warning" },
};

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  const columns: Column<AuditRow>[] = [
    { key: "at", header: "Data e hora", cell: (r) => <span className="tabular whitespace-nowrap">{formatDateTimeBR(r.at)}</span>, sortValue: (r) => r.at },
    { key: "user", header: "Usuário", cell: (r) => r.user, sortValue: (r) => r.user, searchValue: (r) => `${r.user} ${r.entity} ${r.summary}` },
    { key: "action", header: "Ação", cell: (r) => <Badge tone={ACTIONS[r.action]?.tone ?? "neutral"}>{ACTIONS[r.action]?.label ?? r.action}</Badge>, sortValue: (r) => r.action },
    { key: "entity", header: "Registro", cell: (r) => r.entity, sortValue: (r) => r.entity },
    { key: "summary", header: "Detalhes", cell: (r) => <span className="line-clamp-2 text-xs text-muted-foreground">{r.summary}</span> },
  ];
  return (
    <Card>
      <CardHeader title="Auditoria" description="Registro automático de criações, alterações, exclusões, visualizações de dados sensíveis e exportações. Somente leitura." />
      <CardContent>
        <DataTable rows={rows} columns={columns} rowKey={(r) => String(r.id)} initialSort={{ key: "at", dir: "desc" }} pageSize={50} searchPlaceholder="Buscar usuário, registro ou campo..." />
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Minha conta
// ----------------------------------------------------------------------
export function AccountPanel({ name, email }: { name: string; email: string | null }) {
  const { pending, exec } = useAction();
  const [fullName, setFullName] = React.useState(name);
  const [pwd, setPwd] = React.useState({ a: "", b: "" });
  const mismatch = pwd.b.length > 0 && pwd.a !== pwd.b;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Perfil" description={email ?? undefined} />
        <CardContent className="grid gap-4">
          <Field label="Nome">
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <div>
            <Button loading={pending} disabled={fullName.trim().length < 2} onClick={() => exec(() => updateProfile({ full_name: fullName }))}>
              Salvar
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Alterar senha" description="Use ao menos 8 caracteres. A senha é gerenciada pelo serviço de autenticação e nunca fica visível para a empresa." />
        <CardContent className="grid gap-4">
          <Field label="Nova senha">
            <Input type="password" autoComplete="new-password" value={pwd.a} onChange={(e) => setPwd({ ...pwd, a: e.target.value })} />
          </Field>
          <Field label="Confirme a nova senha" error={mismatch ? "As senhas não conferem." : undefined}>
            <Input type="password" autoComplete="new-password" value={pwd.b} onChange={(e) => setPwd({ ...pwd, b: e.target.value })} />
          </Field>
          <div>
            <Button loading={pending} disabled={pwd.a.length < 8 || pwd.a !== pwd.b} onClick={() => exec(() => updatePassword(pwd.a), () => setPwd({ a: "", b: "" }))}>
              Atualizar senha
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
