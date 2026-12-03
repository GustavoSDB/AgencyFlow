import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { validatePersonalized } from "@/lib/billing/guard";
import type { BillingTone } from "@/lib/types";
import { ASSISTANT_MODEL, isAIConfigured } from "./assistant";

/**
 * Personalização de mensagens de cobrança com IA, com salvaguardas:
 *  - os valores (R$) e datas da mensagem final devem existir na mensagem original;
 *  - expressões agressivas, ameaças, descontos ou compromissos são bloqueados;
 *  - se qualquer verificação falhar, a mensagem original (modelo) é mantida.
 */

export interface PersonalizeContext {
  baseMessage: string;
  clientName: string;
  relationshipMonths: number | null;
  latePaymentsLast12m: number;
  daysOverdue: number;
  communicationsSent: number;
  tone: BillingTone;
}

const TONE_GUIDE: Record<BillingTone, string> = {
  cordial: "cordial, leve e gentil",
  formal: "formal e respeitoso, sem gírias",
  consultivo: "consultivo, oferecendo ajuda para esclarecer dúvidas",
  humanizado: "humanizado e caloroso, valorizando a parceria",
  objetivo: "objetivo e claro, em poucas frases",
};

export async function personalizeMessage(ctx: PersonalizeContext): Promise<{ body: string; personalized: boolean; note?: string }> {
  if (!isAIConfigured()) return { body: ctx.baseMessage, personalized: false, note: "IA não configurada" };
  const client = new Anthropic();
  const facts = [
    `Cliente: ${ctx.clientName}`,
    ctx.relationshipMonths !== null ? `Tempo de relacionamento: ${ctx.relationshipMonths} meses` : null,
    `Atrasos nos últimos 12 meses: ${ctx.latePaymentsLast12m}`,
    `Dias em atraso deste título: ${ctx.daysOverdue}`,
    `Mensagens financeiras já enviadas sobre este título: ${ctx.communicationsSent}`,
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const response = await client.beta.messages.create({
      model: ASSISTANT_MODEL,
      max_tokens: 4000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: `Você reescreve lembretes financeiros de uma agência de marketing para WhatsApp, em português do Brasil.
Tom desejado: ${TONE_GUIDE[ctx.tone]}.
Regras obrigatórias:
- Preserve exatamente todos os valores em R$, datas, meses de referência e dados de pagamento da mensagem original. Não acrescente nenhum outro valor ou data.
- Não ofereça descontos, parcelamentos, prazos ou condições. Não assuma compromissos em nome da empresa.
- Nunca use linguagem agressiva, ameaçadora, constrangedora, insistente ou excessivamente informal. Não mencione multa, juros, protesto, negativação, suspensão de serviços ou medidas judiciais.
- Mantenha a mensagem curta (até 6 frases) e mantenha a frase sobre desconsiderar caso o pagamento já tenha sido feito, se existir.
- Responda somente com o texto final da mensagem, sem comentários.`,
      messages: [
        {
          role: "user",
          content: `Contexto do relacionamento (não cite números de atraso ao cliente; use apenas para calibrar o tom):\n${facts}\n\nMensagem original:\n${ctx.baseMessage}`,
        },
      ],
    });
    if (response.stop_reason === "refusal") return { body: ctx.baseMessage, personalized: false, note: "IA recusou a solicitação" };
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const problem = validatePersonalized(ctx.baseMessage, text);
    if (problem) return { body: ctx.baseMessage, personalized: false, note: `Personalização descartada: ${problem}` };
    return { body: text, personalized: true };
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      return { body: ctx.baseMessage, personalized: false, note: `IA indisponível (erro ${error.status})` };
    }
    throw error;
  }
}
