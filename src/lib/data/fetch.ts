import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";

type Result<T> = { data: T[] | null; error: { message: string } | null };

const PAGE = 1000;

/** Busca todas as linhas, paginando (o PostgREST limita a 1.000 linhas por requisição). */
export async function selectAll<T>(build: (from: number, to: number) => PromiseLike<Result<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** Lista todas as linhas de uma tabela da organização. */
export function listOrg<T>(supabase: ServerSupabase, table: string, orgId: string, order = "created_at", ascending = true) {
  return selectAll<T>((from, to) =>
    supabase.from(table).select("*").eq("org_id", orgId).order(order, { ascending }).range(from, to) as unknown as PromiseLike<Result<T>>,
  );
}
