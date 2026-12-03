import {
  cashProjection,
  equipmentAlerts,
  expenseVariation,
  financialSummary,
  goalGap,
  overdueClients,
  periodFrom,
  profitability,
  subscriptionsInfo,
  teamCostInfo,
  type AssistantData,
  type PeriodPreset,
} from "./queries";

/**
 * Modo sem IA: identifica a intenção por palavras-chave e responde com as mesmas
 * consultas usadas pela IA. Funciona sem chave de API e sem enviar dados para fora.
 */

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function detectPeriod(q: string): PeriodPreset {
  if (/mes passado|mes anterior|ultimo mes/.test(q)) return "mes_anterior";
  if (/trimestre/.test(q)) return "trimestre_atual";
  if (/semestre/.test(q)) return "semestre_atual";
  if (/\bano\b|anual/.test(q)) return "ano_atual";
  return "mes_atual";
}

function detectDays(q: string, fallback: number) {
  const m = q.match(/(\d{1,3})\s*dias/);
  return m ? Number(m[1]) : fallback;
}

function detectMoney(q: string): number | undefined {
  const m = q.match(/r?\$?\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(mil|k)?/);
  if (!m) return undefined;
  let value = Number(m[1].replace(/\./g, "")) * 100 + (m[2] ? Number(m[2].padEnd(2, "0")) : 0);
  if (m[3]) value *= 1000;
  return value > 0 ? value : undefined;
}

function render(title: string, obj: Record<string, unknown>): string {
  const lines: string[] = [`**${title}**`];
  for (const [key, value] of Object.entries(obj)) {
    const label = key.replace(/_/g, " ");
    if (Array.isArray(value)) {
      if (!value.length) {
        lines.push(`- ${label}: nenhum`);
        continue;
      }
      lines.push(`- ${label}:`);
      for (const item of value) {
        lines.push(
          typeof item === "object" && item
            ? `  • ${Object.entries(item as Record<string, unknown>).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(" · ")}`
            : `  • ${item}`,
        );
      }
    } else {
      lines.push(`- ${label}: ${value as string}`);
    }
  }
  return lines.join("\n");
}

export const SUGGESTED_QUESTIONS = [
  "Quanto a empresa faturou neste mês?",
  "Qual foi o lucro líquido?",
  "Quanto estamos gastando com funcionários?",
  "Quanto gastamos mensalmente com ferramentas?",
  "Quais clientes ainda não pagaram?",
  "Qual cliente gera maior lucro?",
  "Qual cliente apresenta menor rentabilidade?",
  "Quanto dinheiro teremos disponível nos próximos 30 dias?",
  "Quais despesas aumentaram?",
  "Quantos novos clientes precisamos para atingir nossa meta?",
  "Quais assinaturas estão próximas do vencimento?",
  "Quais equipamentos precisam de manutenção?",
];

export function answerWithoutAI(data: AssistantData, question: string): string {
  const q = normalize(question);
  const period = periodFrom(data.ctx.today, detectPeriod(q));

  if (/nao pag|inadimpl|atras|devend|em aberto|deve/.test(q)) return render("Clientes com pagamentos em atraso", overdueClients(data));
  if (/menor rentab|menos rentav|menor lucro|pior cliente|prejuizo/.test(q)) {
    const r = profitability(data, period);
    return render(`Rentabilidade por cliente — menor para maior`, { ...r, ranking: [...r.ranking].reverse() });
  }
  if (/rentab|maior lucro|mais lucr|melhor cliente|lucro por cliente/.test(q)) return render("Rentabilidade por cliente", profitability(data, period));
  if (/proxim|disponivel|projec|teremos|caixa futuro|sobrar/.test(q) && /dia|caixa|dinheiro|saldo|disponivel/.test(q)) {
    return render("Projeção de caixa", cashProjection(data, detectDays(q, 30)));
  }
  if (/aument|subiram|cresceram|variac/.test(q) && /despes|gast|custo/.test(q)) return render("Variação das despesas", expenseVariation(data, period));
  if (/novos clientes|meta/.test(q)) return render("Meta de faturamento", goalGap(data, detectMoney(q)));
  if (/assinatur|ferrament|software|renova|licenc/.test(q)) return render("Ferramentas e assinaturas", subscriptionsInfo(data, detectDays(q, 30)));
  if (/equipament|manutenc|garantia|patrimon|devoluc/.test(q)) return render("Equipamentos", equipmentAlerts(data, detectDays(q, 30)));
  if (/funcionari|colaborador|equipe|folha|salario|pessoal/.test(q)) {
    const team = teamCostInfo(data);
    const summary = financialSummary(data, period);
    return render("Custos com pessoal", {
      ...team,
      despesas_com_pessoal_lancadas_no_periodo: summary.despesas_com_pessoal,
      periodo: summary.periodo,
    });
  }
  if (/fatur|receita|lucro|margem|despes|gast|saldo|resultado|resumo/.test(q)) return render("Resumo financeiro", financialSummary(data, period));

  return [
    "Não identifiquei a pergunta no modo sem IA. Tente uma destas:",
    ...SUGGESTED_QUESTIONS.map((s) => `- ${s}`),
    "",
    "Para perguntas livres, configure a chave da API de IA (ANTHROPIC_API_KEY).",
  ].join("\n");
}
