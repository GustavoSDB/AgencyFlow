import "server-only";
import type { AppContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { listOrg } from "@/lib/data/fetch";
import type { Period } from "@/lib/dates";
import type { Department } from "@/lib/types";
import { buildReport, REPORTS } from "./build";
import type { ReportTable } from "./format";

/** Monta um relatório respeitando a permissão do usuário (e o RLS do banco). */
export async function loadReport(ctx: AppContext, kind: string, period: Period): Promise<ReportTable | null> {
  const def = REPORTS.find((r) => r.kind === kind);
  if (!def || !ctx.perms.has("reports.view") || !ctx.perms.has(def.perm)) return null;
  const [fctx, departments] = await Promise.all([
    loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today),
    def.kind === "equipe" ? listOrg<Department>(ctx.supabase, "departments", ctx.org.id, "name") : Promise.resolve([] as Department[]),
  ]);
  return buildReport({
    kind,
    ctx: fctx,
    departments,
    period,
    orgName: ctx.org.name,
    generatedAt: new Date().toISOString(),
  });
}
