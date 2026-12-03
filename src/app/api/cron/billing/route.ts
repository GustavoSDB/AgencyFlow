import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { dispatchBilling, planBilling } from "@/lib/jobs";
import type { Organization } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Processamento da régua de cobrança (opcional, recomendado a cada 30–60 min em horário comercial).
 * Cada mensagem é reavaliada imediatamente antes do envio (pagamento, negociação, horário, frequência).
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req.headers.get("authorization"))) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  if (!hasServiceRole()) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY não configurada" }, { status: 500 });
  const sb = createAdminClient();
  const { data: settings } = await sb.from("billing_settings").select("org_id").eq("enabled", true);
  const ids = (settings ?? []).map((s: { org_id: string }) => s.org_id);
  if (!ids.length) return NextResponse.json({ organizations: 0 });
  const { data: orgs } = await sb.from("organizations").select("*").in("id", ids);
  const now = new Date();
  const results = [];
  for (const org of (orgs ?? []) as Organization[]) {
    try {
      const plan = await planBilling(sb, org, now);
      const send = await dispatchBilling(sb, org, now);
      results.push({ org: org.id, ok: true, plan, send });
    } catch (e) {
      results.push({ org: org.id, ok: false, error: e instanceof Error ? e.message : "Falha" });
    }
  }
  return NextResponse.json({ ran_at: now.toISOString(), results });
}
