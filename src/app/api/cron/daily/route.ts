import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { runDaily } from "@/lib/jobs";
import type { Organization } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Rotina diária (agende 1x por dia, ex.: 08:00 de Brasília = 11:00 UTC):
 * renovações automáticas, lançamentos previstos, régua de cobrança e alertas.
 * Idempotente: pode ser executada mais de uma vez sem duplicar nada.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req.headers.get("authorization"))) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  if (!hasServiceRole()) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY não configurada" }, { status: 500 });
  const sb = createAdminClient();
  const { data: orgs, error } = await sb.from("organizations").select("*");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const results: Array<{ org: string; ok: boolean; result?: unknown; error?: string }> = [];
  for (const org of (orgs ?? []) as Organization[]) {
    try {
      results.push({ org: org.id, ok: true, result: await runDaily(sb, org) });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Falha";
      results.push({ org: org.id, ok: false, error: message });
      await sb.from("notifications").upsert(
        {
          org_id: org.id,
          type: "automation_failure",
          severity: "danger",
          title: "Falha na rotina automática diária",
          body: message.slice(0, 500),
          link: "/notificacoes",
          required_perm: "settings.manage",
          dedupe_key: `cron-failure:${new Date().toISOString().slice(0, 10)}`,
        },
        { onConflict: "org_id,dedupe_key", ignoreDuplicates: true },
      );
    }
  }
  return NextResponse.json({ ran_at: new Date().toISOString(), organizations: results.length, failures: results.filter((r) => !r.ok).length, results });
}
