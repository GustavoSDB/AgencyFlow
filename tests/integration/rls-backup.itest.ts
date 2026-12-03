import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { seedDemoData } from "@/lib/demo/seed";
import { planBilling, runSchedule } from "@/lib/jobs";
import { buildLedger } from "@/lib/finance/ledger";
import { BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION, prepareRestore, validateBackup, type BackupFile } from "@/lib/backup/remap";
import { todayISO } from "@/lib/dates";
import type { Organization, Settlement, Transaction } from "@/lib/types";

/**
 * Integração com o banco real (Supabase local): RLS por papel, travas financeiras,
 * dados de demonstração, régua idempotente e backup → restauração.
 */
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const today = todayISO();
const run = randomBytes(4).toString("hex");

async function userClient(label: string) {
  const email = `it-${label}-${run}@agencyflow.test`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `Teste ${label}` } });
  if (error) throw error;
  const sb = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error: e2 } = await sb.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { sb, id: data.user.id };
}

async function all<T>(sb: SupabaseClient, table: string, orgId: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select("*").eq("org_id", orgId).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

let owner: Awaited<ReturnType<typeof userClient>>;
let finance: Awaited<ReturnType<typeof userClient>>;
let collab: Awaited<ReturnType<typeof userClient>>;
let realOrg: string;
let demoOrg: string;
let restoredOrg: string;

beforeAll(async () => {
  [owner, finance, collab] = await Promise.all([userClient("owner"), userClient("finance"), userClient("collab")]);
  const r1 = await owner.sb.rpc("create_organization", { _name: `Agência real ${run}`, _is_demo: false });
  const r2 = await owner.sb.rpc("create_organization", { _name: `Demonstração ${run}`, _is_demo: true });
  if (r1.error || r2.error) throw r1.error ?? r2.error;
  realOrg = r1.data as string;
  demoOrg = r2.data as string;
});

afterAll(async () => {
  for (const id of [realOrg, demoOrg, restoredOrg].filter(Boolean)) await admin.from("organizations").delete().eq("id", id);
  for (const u of [owner, finance, collab].filter(Boolean)) await admin.auth.admin.deleteUser(u.id);
});

describe("ambiente de demonstração", () => {
  it("recusa gerar dados fictícios em uma organização real", async () => {
    await expect(seedDemoData(owner.sb, realOrg, today)).rejects.toThrow(/demonstração/);
  });

  it("gera histórico com recebimentos, atrasos e lançamentos futuros", async () => {
    await seedDemoData(owner.sb, demoOrg, today);
    const txs = await all<Transaction>(owner.sb, "transactions", demoOrg);
    const setts = await all<Settlement>(owner.sb, "settlements", demoOrg);
    const ledger = buildLedger(txs, setts, today);
    const statuses = [...ledger.values()].map((e) => e.status);
    expect(txs.length).toBeGreaterThan(50);
    expect(statuses).toContain("paid");
    expect(statuses).toContain("overdue");
    expect(txs.some((t) => t.due_date > today)).toBe(true);
  });

  it("geração de lançamentos é idempotente (rodar de novo não duplica)", async () => {
    const again = await runSchedule(owner.sb, demoOrg, today);
    expect(again.created).toBe(0);
  });

  it("régua de cobrança planeja uma única mensagem por título e etapa", async () => {
    const { data: org } = await owner.sb.from("organizations").select("*").eq("id", demoOrg).single();
    await planBilling(owner.sb, org as Organization, new Date());
    const second = await planBilling(owner.sb, org as Organization, new Date());
    expect(second.planned).toBe(0);
    const { data: msgs } = await owner.sb.from("billing_messages").select("idempotency_key").eq("org_id", demoOrg);
    const keys = (msgs ?? []).map((m) => m.idempotency_key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("permissões (RLS no banco)", () => {
  beforeAll(async () => {
    const { error } = await owner.sb.from("memberships").insert([
      { org_id: demoOrg, user_id: finance.id, role: "finance" },
      { org_id: demoOrg, user_id: collab.id, role: "collaborator" },
    ]);
    if (error) throw error;
  });

  it("financeiro vê lançamentos; colaborador não vê dados financeiros nem remunerações", async () => {
    const f = await finance.sb.from("transactions").select("id").eq("org_id", demoOrg).limit(5);
    const c = await collab.sb.from("transactions").select("id").eq("org_id", demoOrg).limit(5);
    const comp = await collab.sb.from("people_compensation").select("person_id").eq("org_id", demoOrg);
    expect(f.data?.length).toBeGreaterThan(0);
    expect(c.data).toEqual([]);
    expect(comp.data).toEqual([]);
  });

  it("nenhum dado de outra organização é visível", async () => {
    const { data } = await finance.sb.from("clients").select("id").eq("org_id", realOrg);
    expect(data).toEqual([]);
  });

  it("financeiro não gerencia usuários nem se promove", async () => {
    const ins = await finance.sb.from("memberships").insert({ org_id: demoOrg, user_id: collab.id, role: "admin" });
    expect(ins.error).not.toBeNull();
    const upd = await finance.sb.from("memberships").update({ role: "owner" }).eq("org_id", demoOrg).eq("user_id", finance.id).select("id");
    expect(upd.data ?? []).toEqual([]);
  });

  it("lançamentos financeiros não podem ser excluídos (somente cancelados/estornados)", async () => {
    const before = (await all<Transaction>(owner.sb, "transactions", demoOrg)).length;
    await owner.sb.from("transactions").delete().eq("org_id", demoOrg);
    await finance.sb.from("settlements").delete().eq("org_id", demoOrg);
    expect((await all<Transaction>(owner.sb, "transactions", demoOrg)).length).toBe(before);
  });

  it("baixas são imutáveis e não ultrapassam o saldo do título", async () => {
    const [s] = await all<Settlement>(finance.sb, "settlements", demoOrg);
    const upd = await finance.sb.from("settlements").update({ amount_cents: s.amount_cents + 1 }).eq("id", s.id);
    expect(upd.error?.message).toMatch(/não podem ser alteradas/);
    const over = await finance.sb.from("settlements").insert({ org_id: demoOrg, transaction_id: s.transaction_id, account_id: s.account_id, amount_cents: 1, paid_at: today });
    expect(over.error?.message).toMatch(/excede o saldo/);
  });

  it("somente quem tem billing.approve aprova envios", async () => {
    const { data: pending } = await owner.sb.from("billing_messages").select("id").eq("org_id", demoOrg).eq("status", "awaiting_approval").limit(1);
    if (!pending?.length) return;
    const c = await collab.sb.from("billing_messages").update({ status: "approved" }).eq("id", pending[0].id).select("id");
    expect(c.data ?? []).toEqual([]);
  });

  it("só o ambiente de demonstração pode ser excluído", async () => {
    const del = await owner.sb.from("organizations").delete().eq("id", realOrg).select("id");
    expect(del.data ?? []).toEqual([]);
  });
});

describe("backup e restauração", () => {
  it("restaura tudo em uma organização nova, com os mesmos totais e sem duplicar lançamentos futuros", async () => {
    const tables: BackupFile["tables"] = {};
    for (const t of BACKUP_TABLES) tables[t] = await all<Record<string, unknown>>(owner.sb, t, demoOrg);
    const file: BackupFile = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exported_at: new Date().toISOString(), organization: { app_name: "Demo" }, tables };
    const payload = prepareRestore(validateBackup(JSON.parse(JSON.stringify(file))));
    const { data, error } = await owner.sb.rpc("restore_organization", { _name: `Restaurada ${run}`, _data: payload });
    expect(error).toBeNull();
    restoredOrg = data as string;

    const sum = async (org: string) => {
      const txs = await all<Transaction>(owner.sb, "transactions", org);
      const setts = await all<Settlement>(owner.sb, "settlements", org);
      const ledger = [...buildLedger(txs, setts, today).values()];
      return {
        count: txs.length,
        amount: txs.reduce((a, t) => a + t.amount_cents, 0),
        paid: ledger.reduce((a, e) => a + e.paid, 0),
        open: ledger.reduce((a, e) => a + e.open, 0),
        statuses: ledger.map((e) => e.status).sort().join(","),
      };
    };
    expect(await sum(restoredOrg)).toEqual(await sum(demoOrg));
    expect((await runSchedule(owner.sb, restoredOrg, today)).created).toBe(0);

    const { data: org } = await owner.sb.from("organizations").select("is_demo").eq("id", restoredOrg).single();
    expect(org?.is_demo).toBe(false);
  });
});
