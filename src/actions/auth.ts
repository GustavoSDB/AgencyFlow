"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ORG_COOKIE, getContext } from "@/lib/auth/context";
import { runNotifications, runSchedule } from "@/lib/jobs";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { todayISO } from "@/lib/dates";
import type { ActionResult } from "@/lib/types";

const credentials = z.object({
  email: z.email("E-mail inválido"),
  password: z.string().min(8, "A senha precisa ter ao menos 8 caracteres"),
});

function translateAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(message)) return "Confirme seu e-mail antes de entrar.";
  if (/already registered/i.test(message)) return "Este e-mail já está cadastrado.";
  if (/rate limit/i.test(message)) return "Muitas tentativas. Aguarde alguns minutos.";
  return message;
}

export async function signIn(input: { email: string; password: string; next?: string }): Promise<ActionResult> {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { ok: false, error: translateAuthError(error.message) };
  redirect(input.next?.startsWith("/") && !input.next.startsWith("//") ? input.next : "/");
}

export async function signUp(input: { name: string; email: string; password: string }): Promise<ActionResult> {
  const parsed = credentials.extend({ name: z.string().trim().min(2, "Informe seu nome") }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "";
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { full_name: parsed.data.name }, emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) return { ok: false, error: translateAuthError(error.message) };
  if (!data.session) return { ok: true, message: "Cadastro realizado. Verifique seu e-mail para confirmar a conta." };
  redirect("/onboarding");
}

export async function requestPasswordReset(email: string): Promise<ActionResult> {
  const parsed = z.email().safeParse(email);
  if (!parsed.success) return { ok: false, error: "E-mail inválido" };
  const supabase = await createClient();
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: `${origin}/auth/callback?next=/conta` });
  return { ok: true, message: "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha." };
}

export async function updatePassword(password: string): Promise<ActionResult> {
  if (password.length < 8) return { ok: false, error: "A senha precisa ter ao menos 8 caracteres" };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: translateAuthError(error.message) };
  return { ok: true, message: "Senha atualizada." };
}

export async function updateProfile(input: { full_name: string }): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx) return { ok: false, error: "Sessão expirada" };
  const { error } = await ctx.supabase.from("profiles").update({ full_name: input.full_name.trim() }).eq("id", ctx.user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Perfil atualizado." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).delete(ORG_COOKIE);
  redirect("/login");
}

export async function createOrganization(input: { name: string }): Promise<ActionResult> {
  const name = input.name?.trim();
  if (!name || name.length < 2) return { ok: false, error: "Informe o nome da empresa" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_organization", { _name: name, _is_demo: false });
  if (error) return { ok: false, error: error.message };
  (await cookies()).set(ORG_COOKIE, data as string, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  redirect("/");
}

export async function switchOrganization(orgId: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx?.organizations.some((o) => o.id === orgId)) return { ok: false, error: "Organização inválida" };
  (await cookies()).set(ORG_COOKIE, orgId, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Rotina leve ao abrir o sistema (1x por dia por sessão): gera lançamentos previstos e
 * recalcula alertas. Ambas são idempotentes; a rotina diária (/api/cron/daily) faz o mesmo.
 */
export async function refreshSchedules(): Promise<ActionResult<{ created: number }>> {
  const ctx = await getContext();
  if (!ctx?.org) return { ok: true, data: { created: 0 } };
  const today = todayISO(new Date(), ctx.org.timezone);
  let created = 0;
  try {
    if (ctx.perms.has("finance.edit")) created = (await runSchedule(ctx.supabase, ctx.org.id, today)).created;
    if (hasServiceRole()) await runNotifications(createAdminClient(), ctx.org.id, today);
    if (created) revalidatePath("/", "layout");
    return { ok: true, data: { created } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Falha na geração" };
  }
}
