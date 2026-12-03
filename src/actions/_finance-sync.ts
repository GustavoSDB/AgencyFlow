import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppContext } from "@/lib/auth/context";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { runSchedule } from "@/lib/jobs";

/**
 * Cliente para efeitos financeiros AUTOMÁTICOS de uma operação já autorizada em outro módulo
 * (ex.: gestor altera o valor de um contrato → mensalidades futuras precisam acompanhar).
 * Usa o cliente do usuário quando ele tem finance.edit; caso contrário, o cliente de serviço
 * (somente servidor, sempre filtrado por org_id). Sem chave de serviço, a sincronização
 * fica para a rotina diária.
 */
export function financeWriter(ctx: AppContext): SupabaseClient | null {
  if (ctx.perms.has("finance.edit")) return ctx.supabase as unknown as SupabaseClient;
  if (hasServiceRole()) return createAdminClient();
  return null;
}

/** Gera imediatamente os lançamentos previstos (idempotente). */
export async function scheduleNow(ctx: AppContext) {
  const sb = financeWriter(ctx);
  if (!sb) return { created: 0, deferred: true };
  const r = await runSchedule(sb, ctx.org.id, ctx.today);
  return { created: r.created, deferred: false };
}

/**
 * Cancela títulos futuros ainda sem baixa (histórico preservado) e libera a chave de recorrência,
 * para que possam ser gerados de novo caso o vínculo seja reativado.
 */
export async function cancelOpenGenerated(
  sb: SupabaseClient,
  orgId: string,
  filter: { column: "contract_id" | "recurring_rule_id" | "subscription_id" | "person_id"; value: string; fromCompetence?: string; fromDue?: string; source?: string },
  reason: string,
) {
  let q = sb.from("transactions").select("id, recurrence_key").eq("org_id", orgId).eq(filter.column, filter.value).in("status", ["planned", "pending"]);
  if (filter.fromCompetence) q = q.gt("competence_date", filter.fromCompetence);
  if (filter.fromDue) q = q.gte("due_date", filter.fromDue);
  if (filter.source) q = q.eq("source", filter.source);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const stamp = Date.now().toString(36);
  let count = 0;
  for (const t of data ?? []) {
    const { error: e } = await sb
      .from("transactions")
      .update({
        status: "canceled",
        cancel_reason: reason,
        recurrence_key: t.recurrence_key ? `${t.recurrence_key}:cancelado:${stamp}` : null,
      })
      .eq("id", t.id)
      .eq("org_id", orgId);
    if (!e) count++;
  }
  await sb
    .from("billing_messages")
    .update({ status: "canceled", cancel_reason: reason })
    .in("transaction_id", (data ?? []).map((t) => t.id))
    .in("status", ["scheduled", "awaiting_approval", "approved"]);
  return count;
}

/** Atualiza o valor dos títulos futuros ainda sem baixa (os pagos permanecem como estão). */
export async function updateOpenAmounts(
  sb: SupabaseClient,
  orgId: string,
  filter: { column: "contract_id" | "subscription_id" | "person_id"; value: string; fromDue: string; source?: string },
  amountCents: number,
) {
  let q = sb
    .from("transactions")
    .update({ amount_cents: amountCents })
    .eq("org_id", orgId)
    .eq(filter.column, filter.value)
    .in("status", ["planned", "pending"])
    .gte("due_date", filter.fromDue);
  if (filter.source) q = q.eq("source", filter.source);
  const { data, error } = await q.select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}
