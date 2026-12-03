import { requireContext } from "@/lib/auth/context";
import { listOrg } from "@/lib/data/fetch";
import { param, type SearchParams } from "@/lib/page";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import type { AuditLog, Category, Department, Holiday, Membership, NotificationSetting, Person } from "@/lib/types";
import {
  AccountPanel,
  AuditTable,
  CategoriesPanel,
  DataPanel,
  DepartmentsPanel,
  HolidaysPanel,
  LogoCard,
  NotificationPrefs,
  OrgForm,
  UsersPanel,
  type AuditRow,
  type MemberRow,
} from "./settings-view";

export const metadata = { title: "Configurações" };

const IGNORED_FIELDS = new Set(["updated_at", "created_at", "org_id", "id"]);
const SENSITIVE_FIELDS = new Set(["payment_info_encrypted"]);

function summarize(log: AuditLog): string {
  const label = (log.after?.name ?? log.after?.description ?? log.after?.company_name ?? log.after?.full_name ?? log.after?.title ??
    log.before?.name ?? log.before?.description ?? log.before?.company_name ?? log.before?.full_name ?? log.before?.title) as string | undefined;
  if (log.action === "update" && log.before && log.after) {
    const changed = Object.keys(log.after).filter((k) => !IGNORED_FIELDS.has(k) && JSON.stringify(log.before![k]) !== JSON.stringify(log.after![k]));
    const parts = changed.slice(0, 6).map((k) => (SENSITIVE_FIELDS.has(k) ? `${k}: (protegido)` : `${k}: ${short(log.before![k])} → ${short(log.after![k])}`));
    return `${label ? `${label} · ` : ""}${parts.join("; ")}${changed.length > 6 ? ` (+${changed.length - 6})` : ""}`;
  }
  return [label, log.entity_id ? `#${log.entity_id.slice(0, 8)}` : null].filter(Boolean).join(" · ");
}

function short(v: unknown): string {
  if (v === null || v === undefined) return "—";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
}

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const can = (p: Parameters<typeof ctx.perms.has>[0]) => ctx.perms.has(p);

  const tabs = [
    can("settings.manage") && { value: "empresa", label: "Empresa" },
    can("users.manage") && { value: "usuarios", label: "Usuários e permissões" },
    can("finance.view") && { value: "categorias", label: "Categorias" },
    can("people.view") && { value: "departamentos", label: "Departamentos" },
    { value: "feriados", label: "Feriados" },
    can("settings.manage") && { value: "notificacoes", label: "Alertas" },
    { value: "dados", label: "Backup e demonstração" },
    can("audit.view") && { value: "auditoria", label: "Auditoria" },
    { value: "conta", label: "Minha conta" },
  ].filter(Boolean) as Array<{ value: string; label: string }>;
  const tab = tabs.find((t) => t.value === param(sp, "aba"))?.value ?? tabs[0].value;

  let content: React.ReactNode = null;
  switch (tab) {
    case "empresa":
      content = (
        <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
          <OrgForm org={ctx.org} />
          <LogoCard logoUrl={ctx.org.logo_url} />
        </div>
      );
      break;
    case "usuarios": {
      const [{ data: members }, people] = await Promise.all([
        ctx.supabase.from("memberships").select("*").eq("org_id", ctx.org.id).order("created_at"),
        listOrg<Person>(ctx.supabase, "people", ctx.org.id, "full_name"),
      ]);
      const list = (members ?? []) as Membership[];
      const { data: profiles } = list.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", list.map((m) => m.user_id)) : { data: [] };
      const byId = new Map(((profiles ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>).map((p) => [p.id, p]));
      const rows: MemberRow[] = list.map((m) => ({ membership: m, name: byId.get(m.user_id)?.full_name ?? "Usuário convidado", email: byId.get(m.user_id)?.email ?? null }));
      content = (
        <UsersPanel
          members={rows}
          people={people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }))}
          selfId={ctx.user.id}
          actorIsOwner={ctx.membership.role === "owner"}
        />
      );
      break;
    }
    case "categorias": {
      const categories = await listOrg<Category>(ctx.supabase, "categories", ctx.org.id, "name");
      content = <CategoriesPanel categories={categories} canEdit={can("finance.edit") && can("settings.manage")} />;
      break;
    }
    case "departamentos": {
      const [departments, people] = await Promise.all([
        listOrg<Department>(ctx.supabase, "departments", ctx.org.id, "name"),
        listOrg<Person>(ctx.supabase, "people", ctx.org.id, "full_name"),
      ]);
      const counts: Record<string, number> = {};
      for (const p of people) if (p.department_id && p.status !== "terminated") counts[p.department_id] = (counts[p.department_id] ?? 0) + 1;
      content = <DepartmentsPanel departments={departments} counts={counts} canEdit={can("people.edit")} />;
      break;
    }
    case "feriados": {
      const { data } = await ctx.supabase.from("holidays").select("*").or(`org_id.is.null,org_id.eq.${ctx.org.id}`).order("date");
      content = <HolidaysPanel holidays={(data ?? []) as Holiday[]} canEdit={can("settings.manage")} today={ctx.today} />;
      break;
    }
    case "notificacoes": {
      const settings = await listOrg<NotificationSetting>(ctx.supabase, "notification_settings", ctx.org.id, "type");
      content = <NotificationPrefs settings={settings} />;
      break;
    }
    case "dados": {
      const demo = ctx.organizations.find((o) => o.is_demo);
      const canBackup = (["settings.manage", "finance.view", "people.compensation", "clients.view", "contracts.view", "billing.view"] as const).every((p) => can(p));
      content = <DataPanel canBackup={canBackup && !ctx.org.is_demo} demo={demo ? { id: demo.id, isOwner: demo.role === "owner" } : null} isDemo={ctx.org.is_demo} />;
      break;
    }
    case "auditoria": {
      const entity = param(sp, "entidade");
      let q = ctx.supabase.from("audit_logs").select("*").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(500);
      if (entity) q = q.eq("entity", entity);
      const { data } = await q;
      const logs = (data ?? []) as AuditLog[];
      const userIds = [...new Set(logs.map((l) => l.user_id).filter(Boolean))] as string[];
      const { data: profiles } = userIds.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", userIds) : { data: [] };
      const names = new Map(((profiles ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>).map((p) => [p.id, p.full_name ?? p.email ?? "Usuário"]));
      const rows: AuditRow[] = logs.map((l) => ({
        id: l.id,
        at: l.created_at,
        user: l.user_id ? names.get(l.user_id) ?? "Usuário" : "Sistema (rotina automática)",
        action: l.action,
        entity: l.entity,
        entityId: l.entity_id,
        summary: summarize(l),
      }));
      content = <AuditTable rows={rows} />;
      break;
    }
    default:
      content = <AccountPanel name={ctx.profile.full_name ?? ""} email={ctx.user.email} />;
  }

  return (
    <div>
      <PageHeader title="Configurações" description={`${ctx.org.name}${ctx.org.is_demo ? " · ambiente de demonstração" : ""}`} />
      <LinkTabs tabs={tabs} current={tab} />
      {content}
    </div>
  );
}
