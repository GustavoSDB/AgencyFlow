import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { formatDateBR } from "@/lib/dates";
import {
  cashProjection,
  equipmentAlerts,
  expenseVariation,
  financialSummary,
  goalGap,
  listTransactions,
  overdueClients,
  periodFrom,
  profitability,
  subscriptionsInfo,
  teamCostInfo,
  type AssistantData,
  type PeriodPreset,
} from "./queries";

export const ASSISTANT_MODEL = "claude-opus-5-5";

export function isAIConfigured() {
  return !!process.env.ANTHROPIC_API_KEY;
}

const periodSchema = {
  periodo: z
    .enum(["mes_atual", "mes_anterior", "trimestre_atual", "semestre_atual", "ano_atual", "personalizado"])
    .describe("Período de análise. Use 'personalizado' com inicio/fim (AAAA-MM-DD) para datas específicas."),
  inicio: z.string().optional().describe("Data inicial AAAA-MM-DD (apenas para 'personalizado')"),
  fim: z.string().optional().describe("Data final AAAA-MM-DD (apenas para 'personalizado')"),
};

function json(value: unknown) {
  return JSON.stringify(value);
}

function buildTools(data: AssistantData) {
  const today = data.ctx.today;
  const p = (a: { periodo: PeriodPreset; inicio?: string; fim?: string }) => periodFrom(today, a.periodo, a.inicio, a.fim);
  return [
    betaZodTool({
      name: "resumo_financeiro",
      description: "Indicadores financeiros do período: faturamento, recebimentos, despesas (fixas, variáveis, pessoal, ferramentas), lucro, margem, saldos, contas a pagar/receber, atrasos e inadimplência.",
      inputSchema: z.object(periodSchema),
      run: (a) => json(financialSummary(data, p(a))),
    }),
    betaZodTool({
      name: "clientes_inadimplentes",
      description: "Clientes com mensalidades/títulos vencidos e não pagos, com valores e dias de atraso.",
      inputSchema: z.object({}),
      run: () => json(overdueClients(data)),
    }),
    betaZodTool({
      name: "rentabilidade_clientes",
      description: "Ranking de lucro e margem por cliente no período (receita − custos diretos − custo da equipe alocada).",
      inputSchema: z.object(periodSchema),
      run: (a) => json(profitability(data, p(a))),
    }),
    betaZodTool({
      name: "projecao_caixa",
      description: "Saldo projetado para os próximos N dias com entradas e saídas previstas.",
      inputSchema: z.object({ dias: z.number().int().min(1).max(365).describe("Horizonte em dias, ex.: 30, 60, 90") }),
      run: (a) => json(cashProjection(data, a.dias)),
    }),
    betaZodTool({
      name: "variacao_despesas",
      description: "Compara despesas por categoria entre o período informado e o período anterior de mesma duração (quais aumentaram/diminuíram).",
      inputSchema: z.object(periodSchema),
      run: (a) => json(expenseVariation(data, p(a))),
    }),
    betaZodTool({
      name: "meta_novos_clientes",
      description: "Quantos novos clientes são necessários para atingir uma meta de faturamento mensal, usando o ticket médio atual. Sem valor, usa a meta cadastrada.",
      inputSchema: z.object({ meta_mensal_reais: z.number().positive().optional().describe("Meta mensal em reais, se o usuário informou") }),
      run: (a) => json(goalGap(data, a.meta_mensal_reais ? Math.round(a.meta_mensal_reais * 100) : undefined)),
    }),
    betaZodTool({
      name: "ferramentas_assinaturas",
      description: "Custo mensal/anual de ferramentas e assinaturas, próximas renovações, baixa utilização, licenças livres e redundâncias.",
      inputSchema: z.object({ dias: z.number().int().min(1).max(365).default(30).describe("Janela de renovações em dias") }),
      run: (a) => json(subscriptionsInfo(data, a.dias)),
    }),
    betaZodTool({
      name: "equipamentos_alertas",
      description: "Equipamentos com manutenção prevista/atrasada, garantias vencendo e devoluções pendentes.",
      inputSchema: z.object({ dias: z.number().int().min(1).max(365).default(30) }),
      run: (a) => json(equipmentAlerts(data, a.dias)),
    }),
    betaZodTool({
      name: "custos_equipe",
      description: "Custo mensal total com a equipe e por departamento.",
      inputSchema: z.object({}),
      run: () => json(teamCostInfo(data)),
    }),
    betaZodTool({
      name: "listar_lancamentos",
      description: "Lista lançamentos (receitas/despesas) filtrando por tipo, situação, período de vencimento e nome do cliente.",
      inputSchema: z.object({
        ...periodSchema,
        tipo: z.enum(["receita", "despesa"]).optional(),
        situacao: z.enum(["em_aberto", "vencido", "pago"]).optional(),
        cliente: z.string().optional().describe("Parte do nome do cliente"),
      }),
      run: (a) => json(listTransactions(data, { tipo: a.tipo, situacao: a.situacao, cliente: a.cliente, periodo: p(a) })),
    }),
  ];
}

function systemPrompt(orgName: string, today: string, restrictions: string[]) {
  return `Você é o assistente administrativo do sistema AgencyFlow da empresa "${orgName}", uma agência de marketing digital.
Hoje é ${formatDateBR(today)} (fuso de Brasília). Responda sempre em português do Brasil, de forma objetiva e cordial.

Regras:
- Use EXCLUSIVAMENTE os dados retornados pelas ferramentas. Nunca estime, arredonde de forma enganosa ou invente valores, nomes ou datas.
- Sempre informe o período analisado e explique brevemente o critério de cálculo usado (os retornos trazem os critérios).
- Valores em R$ no formato brasileiro, datas em DD/MM/AAAA.
- Se os dados não permitirem responder, diga isso claramente e sugira onde cadastrar a informação no sistema.
- Você tem acesso somente leitura. Você não altera dados, não registra pagamentos e não envia mensagens. Se o usuário pedir uma operação que altere dados ou envie mensagens, explique que ela deve ser feita na tela correspondente, por um usuário com a permissão adequada.
- Não ofereça descontos, condições ou compromissos em nome da empresa.
- Respostas curtas: use listas quando houver vários itens.${
    restrictions.length
      ? `
- O usuário NÃO tem permissão para ver: ${restrictions.join(", ")}. Valores zerados nessas áreas significam falta de acesso, não ausência de dados: nesses casos, diga que a informação não está disponível para o perfil dele.`
      : ""
  }`;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export async function askAssistant(data: AssistantData, orgName: string, history: ChatTurn[], question: string, restrictions: string[] = []): Promise<string> {
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.slice(-10).map((t) => ({ role: t.role, content: t.content })),
    { role: "user", content: question },
  ];
  try {
    const final = await client.beta.messages.toolRunner({
      model: ASSISTANT_MODEL,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // conversa enviada integralmente a cada turno (sem retenção de thread no servidor da API)
      thread: false,
      max_iterations: 8,
      system: systemPrompt(orgName, data.ctx.today, restrictions),
      tools: buildTools(data),
      messages,
    });
    if (final.stop_reason === "refusal") {
      return "Não consegui responder a essa pergunta. Tente reformulá-la com foco nos dados da empresa.";
    }
    const text = final.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    return text || "Não encontrei uma resposta com os dados disponíveis.";
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return "A chave da API de IA é inválida. Verifique ANTHROPIC_API_KEY.";
    if (error instanceof Anthropic.RateLimitError) return "Limite de uso da IA atingido no momento. Tente novamente em instantes.";
    if (error instanceof Anthropic.APIError) return `Serviço de IA indisponível (erro ${error.status}). Tente novamente.`;
    throw error;
  }
}
