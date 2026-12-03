/**
 * Backup/restauração (funções puras, testadas em tests/backup.test.ts).
 *
 * O backup é um JSON com todas as tabelas da organização. Na restauração, TODOS os
 * identificadores são gerados novamente (inclusive dentro de chaves de recorrência e de
 * idempotência), os dados vão para uma organização nova e vínculos com usuários de
 * acesso são removidos — o backup nunca sobrescreve dados existentes.
 */

export const BACKUP_FORMAT = "agencyflow-backup";
export const BACKUP_VERSION = 1;

/** Tabelas exportadas, na ordem de restauração (dependências primeiro). */
export const BACKUP_TABLES = [
  "financial_accounts",
  "categories",
  "departments",
  "clients",
  "people",
  "people_compensation",
  "compensation_history",
  "client_assignments",
  "time_off",
  "time_entries",
  "contracts",
  "contract_events",
  "client_interactions",
  "subscriptions",
  "recurring_rules",
  "equipment",
  "transactions",
  "settlements",
  "transfers",
  "equipment_maintenance",
  "equipment_loans",
  "budgets",
  "goals",
  "allocation_rules",
  "billing_settings",
  "billing_steps",
  "billing_messages",
  "notification_settings",
  "holidays",
] as const;

export type BackupTable = (typeof BACKUP_TABLES)[number];
type Row = Record<string, unknown>;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exported_at: string;
  organization: Record<string, unknown>;
  tables: Partial<Record<BackupTable, Row[]>>;
}

export interface RestorePayload {
  format: typeof BACKUP_FORMAT;
  organization: Record<string, unknown>;
  tables: Partial<Record<BackupTable, Row[]>>;
  equipment_links: Array<{ id: string; transaction_id: string }>;
  final_status: Array<{ id: string; status: string; canceled_at: unknown; cancel_reason: unknown }>;
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const IS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_REF_KEYS = new Set(["user_id", "created_by", "approved_by", "uploaded_by"]);

export function validateBackup(data: unknown): BackupFile {
  const d = data as Partial<BackupFile> | null;
  if (!d || typeof d !== "object" || d.format !== BACKUP_FORMAT) throw new Error("Arquivo não é um backup do AgencyFlow.");
  if (typeof d.version !== "number" || d.version > BACKUP_VERSION) throw new Error("Versão de backup não suportada por esta instalação.");
  if (!d.tables || typeof d.tables !== "object") throw new Error("Backup sem dados.");
  for (const [k, v] of Object.entries(d.tables)) {
    if (!(BACKUP_TABLES as readonly string[]).includes(k)) throw new Error(`Tabela desconhecida no backup: ${k}`);
    if (!Array.isArray(v)) throw new Error(`Formato inválido na tabela ${k}.`);
  }
  return d as BackupFile;
}

/** Gera o payload para public.restore_organization com novos identificadores. */
export function prepareRestore(file: BackupFile, newId: () => string = () => crypto.randomUUID()): RestorePayload {
  const ids = new Map<string, string>();
  for (const table of BACKUP_TABLES) {
    for (const row of file.tables[table] ?? []) {
      if (typeof row.id === "string" && IS_UUID.test(row.id)) ids.set(row.id.toLowerCase(), newId());
    }
  }
  const remapString = (s: string) => s.replace(UUID_RE, (m) => ids.get(m.toLowerCase()) ?? m);
  const remap = (value: unknown): unknown => {
    if (typeof value === "string") return remapString(value);
    if (Array.isArray(value)) return value.map(remap);
    return value;
  };

  const tables: RestorePayload["tables"] = {};
  const equipmentLinks: RestorePayload["equipment_links"] = [];
  const finalStatus: RestorePayload["final_status"] = [];

  for (const table of BACKUP_TABLES) {
    const source = file.tables[table] ?? [];
    let rows: Row[] = source.map((row) => {
      const out: Row = {};
      for (const [k, v] of Object.entries(row)) {
        if (k === "org_id") continue;
        out[k] = USER_REF_KEYS.has(k) ? null : remap(v);
      }
      return out;
    });

    if (table === "holidays") rows = rows.filter((r, i) => source[i].org_id); // feriados nacionais já existem
    if (table === "equipment") {
      rows = rows.map((r) => {
        if (r.purchase_transaction_id) equipmentLinks.push({ id: String(r.id), transaction_id: String(r.purchase_transaction_id) });
        return { ...r, purchase_transaction_id: null };
      });
    }
    if (table === "transactions") {
      // títulos cancelados/renegociados entram em aberto e recebem a situação final após as baixas
      rows = rows.map((r) => {
        if (r.status === "canceled" || r.status === "renegotiated") {
          finalStatus.push({ id: String(r.id), status: String(r.status), canceled_at: r.canceled_at ?? null, cancel_reason: r.cancel_reason ?? null });
          return { ...r, status: "pending" };
        }
        return r;
      });
    }
    if (table === "settlements") {
      // estornadas primeiro, para não ultrapassar o saldo do título durante a carga
      rows = [...rows].sort((a, b) => Number(!a.reversed_at) - Number(!b.reversed_at));
    }
    if (rows.length) tables[table] = rows;
  }

  const org = file.organization ?? {};
  return {
    format: BACKUP_FORMAT,
    organization: {
      app_name: org.app_name ?? null,
      primary_color: org.primary_color ?? null,
      document: org.document ?? null,
      payment_instructions: org.payment_instructions ?? null,
      settings: org.settings ?? {},
    },
    tables,
    equipment_links: equipmentLinks,
    final_status: finalStatus,
  };
}
