/**
 * Endereço e chave pública do Supabase, normalizados.
 * Aceita URLs coladas com espaços, barra final ou caminho de API
 * (ex.: "https://x.supabase.co/rest/v1/"), que fariam o Supabase responder
 * "Invalid path specified in request URL".
 */
export function supabaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  return raw.replace(/\/(rest|auth|storage)\/v1\/?.*$/i, "").replace(/\/+$/, "");
}

export function supabaseAnonKey(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
}
