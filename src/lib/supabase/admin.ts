import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Cliente com a chave service_role — IGNORA o RLS.
 * Uso restrito ao servidor: rotinas agendadas, webhooks e convites de usuários.
 * Toda chamada deve filtrar explicitamente por org_id.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function hasServiceRole() {
  return !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}
