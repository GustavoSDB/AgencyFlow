"use server";

import { z } from "zod";
import { actionContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { listOrg } from "@/lib/data/fetch";
import { askAssistant, isAIConfigured } from "@/lib/ai/assistant";
import { answerWithoutAI } from "@/lib/ai/fallback";
import type { AssistantData } from "@/lib/ai/queries";
import type { Permission } from "@/lib/auth/permissions";
import type { Department, EquipmentLoan, EquipmentMaintenance } from "@/lib/types";
import { run } from "./_run";

const turn = z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) });
const schema = z.object({
  question: z.string().trim().min(2, { error: "Digite uma pergunta." }).max(1000, { error: "Pergunta longa demais (máx. 1000 caracteres)." }),
  history: z.array(turn).max(20).default([]),
});

const AREAS: Array<[Permission, string]> = [
  ["finance.view", "financeiro (receitas, despesas, saldos e projeções)"],
  ["people.compensation", "remuneração e custos da equipe"],
  ["clients.view", "clientes"],
  ["subscriptions.view", "ferramentas e assinaturas"],
  ["equipment.view", "equipamentos"],
];

/**
 * Assistente somente leitura. Os dados são carregados com o cliente do usuário
 * (RLS aplicado): a IA nunca enxerga mais do que a pessoa pode ver no sistema.
 */
export async function askAssistantAction(input: z.input<typeof schema>) {
  return run(async () => {
    const ctx = await actionContext("ai.use");
    const { question, history } = schema.parse(input);
    const [fctx, departments, maintenance, loans] = await Promise.all([
      loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today),
      listOrg<Department>(ctx.supabase, "departments", ctx.org.id, "name"),
      listOrg<EquipmentMaintenance>(ctx.supabase, "equipment_maintenance", ctx.org.id, "date"),
      listOrg<EquipmentLoan>(ctx.supabase, "equipment_loans", ctx.org.id, "loaned_at"),
    ]);
    const data: AssistantData = { ctx: fctx, departments, maintenance, loans };
    const restrictions = AREAS.filter(([perm]) => !ctx.perms.has(perm)).map(([, label]) => label);
    if (!isAIConfigured()) {
      const note = restrictions.length ? `\n\n_Seu perfil não tem acesso a: ${restrictions.join(", ")}. Valores dessas áreas podem aparecer zerados._` : "";
      return { answer: answerWithoutAI(data, question) + note, mode: "local" as const };
    }
    const answer = await askAssistant(data, ctx.org.name, history, question, restrictions);
    return { answer, mode: "ai" as const };
  });
}
