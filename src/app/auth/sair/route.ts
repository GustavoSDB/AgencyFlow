import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { ORG_COOKIE } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

/**
 * Encerra uma sessão inválida e volta ao login.
 * O proxy valida apenas a assinatura do token (getClaims); as páginas confirmam o usuário
 * no Supabase (getUser). Se o usuário foi removido ou a sessão revogada, os dois discordam e
 * o navegador ficaria preso entre "/" e "/login". Esta rota apaga os cookies e quebra o ciclo.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // sessão já inválida: os cookies são apagados abaixo de qualquer forma
  }
  const store = await cookies();
  for (const c of store.getAll()) {
    if (c.name.startsWith("sb-") || c.name === ORG_COOKIE) store.delete(c.name);
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "?sessao=expirada";
  return NextResponse.redirect(url);
}
