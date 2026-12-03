import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { resolvePermissions, type Permission } from "@/lib/auth/permissions";
import { todayISO } from "@/lib/dates";
import type { Membership, Organization } from "@/lib/types";

export const ORG_COOKIE = "af_org";

export interface AppContext {
  supabase: ServerSupabase;
  user: { id: string; email: string | null };
  profile: { full_name: string | null; avatar_url: string | null };
  org: Organization;
  membership: Membership;
  organizations: Array<{ id: string; name: string; is_demo: boolean; role: Membership["role"] }>;
  perms: Set<Permission>;
  today: string;
  /** Erro ao ler os vínculos (ex.: tabelas sem permissão na API). Só é preenchido sem organização. */
  loadError?: string;
}

type MembershipWithOrg = Membership & { organizations: Organization };

async function loadContext(): Promise<AppContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error: membershipsError } = await supabase
    .from("memberships")
    .select("*, organizations(*)")
    .eq("user_id", user.id)
    .eq("active", true)
    .order("created_at");
  const memberships = (data ?? []) as MembershipWithOrg[];
  if (!memberships.length) {
    return {
      supabase,
      user: { id: user.id, email: user.email ?? null },
      profile: { full_name: null, avatar_url: null },
      org: null as unknown as Organization,
      membership: null as unknown as Membership,
      organizations: [],
      perms: new Set(),
      today: todayISO(),
      loadError: membershipsError?.message,
    };
  }

  const cookieOrg = (await cookies()).get(ORG_COOKIE)?.value;
  const current =
    memberships.find((m) => m.org_id === cookieOrg) ??
    memberships.find((m) => !m.organizations.is_demo) ??
    memberships[0];

  const { data: profile } = await supabase.from("profiles").select("full_name, avatar_url").eq("id", user.id).maybeSingle();

  return {
    supabase,
    user: { id: user.id, email: user.email ?? null },
    profile: profile ?? { full_name: null, avatar_url: null },
    org: current.organizations,
    membership: current,
    organizations: memberships.map((m) => ({
      id: m.org_id,
      name: m.organizations.name,
      is_demo: m.organizations.is_demo,
      role: m.role,
    })),
    perms: resolvePermissions(current.role, current.permissions),
    today: todayISO(new Date(), current.organizations.timezone),
  };
}

/** Contexto memoizado por requisição. */
export const getContext = cache(loadContext);

/** Para páginas: redireciona para login/onboarding quando necessário. */
export async function requireContext(perm?: Permission): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/auth/sair");
  if (!ctx.org) redirect("/onboarding");
  if (perm && !ctx.perms.has(perm)) redirect(`/sem-acesso?perm=${encodeURIComponent(perm)}`);
  return ctx;
}

export class ActionError extends Error {}

/** Para server actions: lança ActionError em vez de redirecionar. */
export async function actionContext(perm?: Permission | Permission[]): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) throw new ActionError("Sessão expirada. Entre novamente.");
  if (!ctx.org) throw new ActionError("Nenhuma organização selecionada.");
  const needed = perm ? (Array.isArray(perm) ? perm : [perm]) : [];
  for (const p of needed) {
    if (!ctx.perms.has(p)) throw new ActionError("Você não tem permissão para esta operação.");
  }
  return ctx;
}

export function can(ctx: Pick<AppContext, "perms">, perm: Permission) {
  return ctx.perms.has(perm);
}
