import "server-only";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { ActionError } from "@/lib/auth/context";
import type { ActionResult } from "@/lib/types";

/** Traduz erros comuns do Postgres/PostgREST para mensagens claras. */
export function translateDbError(message: string): string {
  if (/duplicate key value.*recurrence_key/i.test(message)) return "Este lançamento já foi gerado anteriormente.";
  if (/duplicate key value/i.test(message)) return "Já existe um registro com estes dados.";
  if (/violates row-level security|permission denied/i.test(message)) return "Você não tem permissão para esta operação.";
  if (/violates foreign key/i.test(message)) return "Este registro está vinculado a outros dados e não pode ser removido.";
  if (/violates check constraint/i.test(message)) return "Dados inválidos. Verifique os campos informados.";
  return message;
}

/** Lança ActionError quando o Supabase retorna erro. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ActionError(translateDbError(res.error.message));
  return res.data;
}

/**
 * Executa uma server action com tratamento padronizado de erros e revalidação.
 * Mensagens de validação (zod) e de regra de negócio chegam ao usuário; erros inesperados são registrados no servidor.
 */
export async function run<T = undefined>(fn: () => Promise<T>, message?: string | ((data: T) => string)): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    revalidatePath("/", "layout");
    return { ok: true, data, message: typeof message === "function" ? message(data) : message };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Dados inválidos." };
    if (e instanceof ActionError) return { ok: false, error: e.message };
    // redirect()/notFound() do Next precisam ser relançados
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_")) throw e;
    console.error("[action]", e);
    return { ok: false, error: e instanceof Error ? translateDbError(e.message) : "Erro inesperado. Tente novamente." };
  }
}
