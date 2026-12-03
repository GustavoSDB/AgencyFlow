"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { actionContext, ActionError, ORG_COOKIE } from "@/lib/auth/context";
import { PERMISSIONS, ROLE_DEFAULTS, type Permission } from "@/lib/auth/permissions";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { prepareRestore, validateBackup } from "@/lib/backup/remap";
import { seedDemoData } from "@/lib/demo/seed";
import { must, run } from "./_run";
import { zId, zOptId, zText } from "@/lib/validation";
import type { Membership, Role } from "@/lib/types";

// ======================================================================
// Empresa e identidade visual
// ======================================================================
const orgSchema = z.object({
  name: zText("o nome da empresa", 2, 120),
  app_name: zText("o nome do aplicativo", 2, 40),
  primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, { error: "Cor inválida (use o formato #RRGGBB)." }),
  document: z.string().trim().max(20).nullable(),
  payment_instructions: z.string().trim().max(1000).nullable(),
});

export async function saveOrganization(input: z.input<typeof orgSchema>) {
  return run(async () => {
    const ctx = await actionContext("settings.manage");
    const d = orgSchema.parse(input);
    must(
      await ctx.supabase
        .from("organizations")
        .update({ ...d, document: d.document?.replace(/\D/g, "") || null, payment_instructions: d.payment_instructions || null })
        .eq("id", ctx.org.id),
    );
  }, "Dados da empresa salvos.");
}

const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export async function uploadLogo(form: FormData) {
  return run(async () => {
    const ctx = await actionContext("settings.manage");
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new ActionError("Selecione uma imagem.");
    const ext = LOGO_TYPES[file.type];
    if (!ext) throw new ActionError("Use uma imagem PNG, JPG ou WEBP.");
    if (file.size > 2 * 1024 * 1024) throw new ActionError("A imagem deve ter no máximo 2 MB.");
    const path = `${ctx.org.id}/logo-${Date.now()}.${ext}`;
    const { error } = await ctx.supabase.storage.from("branding").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new ActionError(`Falha no envio: ${error.message}`);
    const { data } = ctx.supabase.storage.from("branding").getPublicUrl(path);
    const previous = ctx.org.logo_url;
    must(await ctx.supabase.from("organizations").update({ logo_url: data.publicUrl }).eq("id", ctx.org.id));
    if (previous) {
      const old = previous.split("/branding/")[1];
      if (old?.startsWith(`${ctx.org.id}/`)) await ctx.supabase.storage.from("branding").remove([old]);
    }
  }, "Logotipo atualizado.");
}

export async function removeLogo() {
  return run(async () => {
    const ctx = await actionContext("settings.manage");
    const old = ctx.org.logo_url?.split("/branding/")[1];
    must(await ctx.supabase.from("organizations").update({ logo_url: null }).eq("id", ctx.org.id));
    if (old?.startsWith(`${ctx.org.id}/`)) await ctx.supabase.storage.from("branding").remove([old]);
  }, "Logotipo removido.");
}

// ======================================================================
// Usuários e permissões
// ======================================================================
const ROLES = ["owner", "admin", "finance", "manager", "collaborator"] as const;
const PERM_KEYS = PERMISSIONS.map((p) => p.key) as [Permission, ...Permission[]];

/** Mantém apenas as permissões que diferem do padrão do papel. */
function overridesFor(role: Role, wanted: Partial<Record<Permission, boolean>>) {
  const defaults = new Set(ROLE_DEFAULTS[role]);
  const out: Partial<Record<Permission, boolean>> = {};
  for (const key of PERM_KEYS) {
    if (wanted[key] === undefined) continue;
    if (wanted[key] !== defaults.has(key)) out[key] = wanted[key];
  }
  return out;
}

const inviteSchema = z.object({
  email: z.email({ error: "E-mail inválido." }),
  full_name: zText("o nome", 2, 120),
  role: z.enum(ROLES),
  person_id: zOptId,
});

export async function inviteUser(input: z.input<typeof inviteSchema>) {
  return run(async () => {
    const ctx = await actionContext("users.manage");
    const d = inviteSchema.parse(input);
    if (d.role === "owner" && ctx.membership.role !== "owner") throw new ActionError("Somente um proprietário pode adicionar outro proprietário.");
    if (!hasServiceRole()) {
      throw new ActionError("Convites exigem a chave de serviço do Supabase (SUPABASE_SERVICE_ROLE_KEY) configurada no servidor.");
    }
    const admin = createAdminClient();
    const email = d.email.toLowerCase();
    const { data: existing } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
    let userId = (existing as { id: string } | null)?.id;
    let invited = false;
    if (!userId) {
      const origin = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "";
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: d.full_name },
        redirectTo: `${origin}/auth/callback?next=/conta`,
      });
      if (error || !data.user) throw new ActionError(`Não foi possível enviar o convite: ${error?.message ?? "erro desconhecido"}`);
      userId = data.user.id;
      invited = true;
    }
    // vínculo gravado com a sessão do usuário: o RLS confere users.manage e a regra do proprietário
    const { data: prior } = await ctx.supabase.from("memberships").select("id, active").eq("org_id", ctx.org.id).eq("user_id", userId).maybeSingle();
    if (prior) {
      if ((prior as { active: boolean }).active) throw new ActionError("Esta pessoa já tem acesso a esta organização.");
      must(await ctx.supabase.from("memberships").update({ active: true, role: d.role, person_id: d.person_id, permissions: {} }).eq("id", (prior as { id: string }).id));
    } else {
      must(await ctx.supabase.from("memberships").insert({ org_id: ctx.org.id, user_id: userId, role: d.role, person_id: d.person_id }));
    }
    return { invited };
  }, (r) => (r.invited ? "Convite enviado por e-mail. O acesso fica ativo assim que a pessoa definir a senha." : "Acesso concedido a um usuário já cadastrado."));
}

const memberSchema = z.object({
  id: zId,
  role: z.enum(ROLES),
  permissions: z.partialRecord(z.enum(PERM_KEYS), z.boolean()),
  person_id: zOptId,
  active: z.boolean(),
});

export async function updateMembership(input: z.input<typeof memberSchema>) {
  return run(async () => {
    const ctx = await actionContext("users.manage");
    const d = memberSchema.parse(input);
    const target = must(await ctx.supabase.from("memberships").select("*").eq("id", d.id).eq("org_id", ctx.org.id).single()) as Membership;
    if (target.user_id === ctx.user.id) throw new ActionError("Você não pode alterar o próprio acesso. Peça a outro proprietário.");
    if ((target.role === "owner" || d.role === "owner") && ctx.membership.role !== "owner") {
      throw new ActionError("Somente um proprietário pode alterar o acesso de proprietários.");
    }
    must(
      await ctx.supabase
        .from("memberships")
        .update({ role: d.role, permissions: d.role === "owner" ? {} : overridesFor(d.role, d.permissions), person_id: d.person_id, active: d.active })
        .eq("id", d.id),
    );
  }, "Acesso atualizado.");
}

// ======================================================================
// Cadastros auxiliares
// ======================================================================
export async function saveDepartment(input: { id?: string | null; name: string }) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    const d = z.object({ id: zOptId, name: zText("o nome", 2, 60) }).parse(input);
    if (d.id) must(await ctx.supabase.from("departments").update({ name: d.name }).eq("id", d.id).eq("org_id", ctx.org.id));
    else must(await ctx.supabase.from("departments").insert({ org_id: ctx.org.id, name: d.name }));
  }, "Departamento salvo.");
}

export async function deleteDepartment(id: string) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    zId.parse(id);
    const { count } = await ctx.supabase.from("people").select("id", { count: "exact", head: true }).eq("department_id", id);
    if (count) throw new ActionError(`Há ${count} pessoa(s) neste departamento. Mova-as antes de excluir.`);
    must(await ctx.supabase.from("departments").delete().eq("id", id).eq("org_id", ctx.org.id));
  }, "Departamento excluído.");
}

export async function saveHoliday(input: { date: string; name: string }) {
  return run(async () => {
    const ctx = await actionContext("settings.manage");
    const d = z.object({ date: z.iso.date({ error: "Data inválida." }), name: zText("o nome", 2, 80) }).parse(input);
    must(await ctx.supabase.from("holidays").insert({ org_id: ctx.org.id, ...d }));
  }, "Feriado cadastrado.");
}

export async function deleteHoliday(id: string) {
  return run(async () => {
    const ctx = await actionContext("settings.manage");
    zId.parse(id);
    must(await ctx.supabase.from("holidays").delete().eq("id", id).eq("org_id", ctx.org.id));
  }, "Feriado removido.");
}

export async function saveNotificationSettings(input: Array<{ type: string; enabled: boolean; lead_days: number }>) {
  return run(async () => {
    const ctx = await actionContext("settings.manage");
    const rows = z
      .array(z.object({ type: z.string().min(2).max(60), enabled: z.boolean(), lead_days: z.number().int().min(0).max(120) }))
      .max(50)
      .parse(input);
    must(await ctx.supabase.from("notification_settings").upsert(rows.map((r) => ({ ...r, org_id: ctx.org.id })), { onConflict: "org_id,type" }));
  }, "Preferências de alertas salvas.");
}

// ======================================================================
// Ambiente de demonstração (separado dos dados reais)
// ======================================================================
async function useOrg(orgId: string) {
  (await cookies()).set(ORG_COOKIE, orgId, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
}

export async function createDemoOrganization() {
  return run(async () => {
    const ctx = await actionContext();
    const existing = ctx.organizations.find((o) => o.is_demo && o.role === "owner");
    if (existing) {
      await useOrg(existing.id);
      return { created: false };
    }
    const { data: orgId, error } = await ctx.supabase.rpc("create_organization", { _name: "Agência Demonstração", _is_demo: true });
    if (error || !orgId) throw new ActionError(error?.message ?? "Não foi possível criar o ambiente de demonstração.");
    await seedDemoData(ctx.supabase as never, orgId as string, ctx.today);
    await useOrg(orgId as string);
    return { created: true };
  }, (r) => (r.created ? "Ambiente de demonstração criado com dados fictícios. Seus dados reais não foram alterados." : "Você está no ambiente de demonstração."));
}

export async function deleteDemoOrganization(orgId: string) {
  return run(async () => {
    const ctx = await actionContext();
    zId.parse(orgId);
    const demo = ctx.organizations.find((o) => o.id === orgId);
    if (!demo?.is_demo) throw new ActionError("Somente o ambiente de demonstração pode ser excluído por aqui.");
    if (demo.role !== "owner") throw new ActionError("Somente o proprietário pode excluir o ambiente de demonstração.");
    // a política do banco só permite excluir organizações marcadas como demonstração
    must(await ctx.supabase.from("organizations").delete().eq("id", orgId).eq("is_demo", true));
    const real = ctx.organizations.find((o) => !o.is_demo);
    if (real) await useOrg(real.id);
    else (await cookies()).delete(ORG_COOKIE);
  }, "Ambiente de demonstração excluído.");
}

// ======================================================================
// Restauração de backup (sempre em uma organização NOVA)
// ======================================================================
export async function restoreBackup(form: FormData) {
  return run(async () => {
    const ctx = await actionContext();
    const file = form.get("file");
    const name = z.string().trim().min(2).max(120).parse(form.get("name") ?? "");
    if (!(file instanceof File) || !file.size) throw new ActionError("Selecione o arquivo de backup (.json).");
    if (file.size > 11 * 1024 * 1024) throw new ActionError("Arquivo grande demais para restauração pela interface (máx. 11 MB).");
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new ActionError("O arquivo não é um JSON válido.");
    }
    let payload;
    try {
      payload = prepareRestore(validateBackup(parsed));
    } catch (e) {
      throw new ActionError(e instanceof Error ? e.message : "Backup inválido.");
    }
    const { data: orgId, error } = await ctx.supabase.rpc("restore_organization", { _name: name, _data: payload });
    if (error || !orgId) throw new ActionError(`Restauração cancelada, nada foi gravado: ${error?.message ?? "erro desconhecido"}`);
    await useOrg(orgId as string);
    return { orgId: orgId as string };
  }, "Backup restaurado em uma nova organização. Os dados atuais não foram alterados.");
}
