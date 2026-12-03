import { NextResponse } from "next/server";
import { getContext } from "@/lib/auth/context";
import { selectAll } from "@/lib/data/fetch";
import { BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION, type BackupFile } from "@/lib/backup/remap";

export const runtime = "nodejs";

const REQUIRED = ["settings.manage", "finance.view", "people.compensation", "clients.view", "contracts.view", "billing.view"] as const;

/**
 * Exporta todos os dados da organização em JSON (backup completo).
 * Restrito a quem enxerga todos os módulos; a exportação fica registrada na auditoria.
 * Arquivos anexados (documentos, logotipo) não fazem parte do JSON.
 */
export async function GET() {
  const ctx = await getContext();
  if (!ctx?.org) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!REQUIRED.every((p) => ctx.perms.has(p))) {
    return NextResponse.json({ error: "O backup completo exige acesso a todos os módulos (proprietário ou administrador)." }, { status: 403 });
  }
  const tables: BackupFile["tables"] = {};
  try {
    for (const table of BACKUP_TABLES) {
      // feriados: apenas os cadastrados pela organização (os nacionais já vêm com o sistema)
      const rows = await selectAll<Record<string, unknown>>((from, to) => ctx.supabase.from(table).select("*").eq("org_id", ctx.org.id).range(from, to));
      tables[table] = rows;
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Falha ao exportar" }, { status: 500 });
  }
  await ctx.supabase.rpc("log_sensitive_access", { _org: ctx.org.id, _entity: "organizations", _entity_id: ctx.org.id, _action: "backup_export" });

  const { id: _id, logo_url: _logo, created_at: _c, ...organization } = ctx.org;
  void _id;
  void _logo;
  void _c;
  const body: BackupFile = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exported_at: new Date().toISOString(), organization, tables };
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="agencyflow-backup-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
