"use server";

import { z } from "zod";
import { actionContext } from "@/lib/auth/context";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { runNotifications } from "@/lib/jobs";
import { must, run } from "./_run";
import { zId } from "@/lib/validation";

export async function markNotificationsRead(ids: string[]) {
  return run(async () => {
    const ctx = await actionContext();
    const list = z.array(zId).min(1).max(500).parse(ids);
    must(
      await ctx.supabase
        .from("notification_reads")
        .upsert(list.map((notification_id) => ({ notification_id, user_id: ctx.user.id })), { onConflict: "notification_id,user_id", ignoreDuplicates: true }),
    );
  });
}

export async function markAllNotificationsRead() {
  return run(async () => {
    const ctx = await actionContext();
    // RLS devolve apenas as notificações que esta pessoa pode ver
    const { data } = await ctx.supabase.from("notifications").select("id").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(1000);
    const ids = (data ?? []).map((n: { id: string }) => n.id);
    if (ids.length) {
      must(
        await ctx.supabase
          .from("notification_reads")
          .upsert(ids.map((notification_id) => ({ notification_id, user_id: ctx.user.id })), { onConflict: "notification_id,user_id", ignoreDuplicates: true }),
      );
    }
  }, "Todas as notificações foram marcadas como lidas.");
}

/**
 * Recalcula os alertas agora. Os alertas dependem de todos os dados da organização,
 * por isso usam o cliente de serviço (servidor) quando disponível; sem ele, apenas
 * quem enxerga todo o financeiro pode recalcular (evita alertas incompletos).
 */
export async function refreshNotifications() {
  return run(async () => {
    const ctx = await actionContext();
    if (hasServiceRole()) return runNotifications(createAdminClient(), ctx.org.id, ctx.today);
    const full = ["finance.view", "people.view", "contracts.view", "equipment.view", "subscriptions.view", "billing.view"] as const;
    if (!full.every((p) => ctx.perms.has(p))) return { evaluated: 0, created: 0 };
    return runNotifications(ctx.supabase as never, ctx.org.id, ctx.today);
  }, (r) => (r.created ? `${r.created} novo(s) alerta(s).` : "Nenhum alerta novo."));
}
