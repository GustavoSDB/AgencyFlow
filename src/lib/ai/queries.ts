import { addDays, formatDateBR, monthEnd, monthStart, previousPeriod, resolvePeriod, type Period } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import type { FinanceContext } from "@/lib/finance/dataset";
import { clientProfitability, computeKpis, expenseChanges } from "@/lib/finance/metrics";
import { projectCash } from "@/lib/finance/cashflow";
import { clientsNeededForGoal } from "@/lib/finance/planning";
import { subscriptionsSummary, teamCosts } from "@/lib/resources";
import { nextRenewal, subscriptionMonthlyBRL } from "@/lib/finance/schedule";
import type { Department, EquipmentLoan, EquipmentMaintenance } from "@/lib/types";

/**
 * Consultas somente-leitura usadas pelo Assistente IA (via ferramentas) e pelo modo
 * sem IA. Cada resposta informa o período analisado e o critério de cálculo.
 */

export interface AssistantData {
  ctx: FinanceContext;
  departments: Department[];
  maintenance: EquipmentMaintenance[];
  loans: EquipmentLoan[];
}

export type PeriodPreset = "mes_atual" | "mes_anterior" | "trimestre_atual" | "semestre_atual" | "ano_atual" | "personalizado";

export function periodFrom(today: string, preset: PeriodPreset = "mes_atual", inicio?: string, fim?: string): Period {
  switch (preset) {
    case "mes_anterior":
      return resolvePeriod("month", addDays(monthStart(today), -1));
    case "trimestre_atual":
      return resolvePeriod("quarter", today);
    case "semestre_atual":
      return resolvePeriod("semester", today);
    case "ano_atual":
      return resolvePeriod("year", today);
    case "personalizado":
      return resolvePeriod("custom", today, inicio, fim);
    default:
      return resolvePeriod("month", today);
  }
}

const money = (c: number) => formatBRL(c);

export function financialSummary(data: AssistantData, period: Period) {
  const k = computeKpis(data.ctx, period.from, period.to);
  return {
    periodo: `${period.label} (${formatDateBR(period.from)} a ${formatDateBR(period.to)})`,
    faturamento_competencia: money(k.billing),
    receitas_recebidas_caixa: money(k.received),
    receitas_previstas_em_aberto_no_periodo: money(k.expected),
    despesas_total: money(k.expensesTotal),
    despesas_fixas: money(k.expensesFixed),
    despesas_variaveis: money(k.expensesVariable),
    despesas_com_pessoal: money(k.expensesPersonnel),
    despesas_com_ferramentas: money(k.expensesTools),
    investimentos_em_bens: money(k.investments),
    lucro_liquido_gerencial: money(k.netProfit),
    margem: formatPct(k.margin),
    mrr: money(k.mrr),
    saldo_atual_contas: money(k.balance),
    saldo_proprio_sem_verbas_de_clientes: money(k.ownBalance),
    contas_a_receber_em_aberto_total: money(k.receivablesOpen),
    contas_a_pagar_em_aberto_total: money(k.payablesOpen),
    valores_em_atraso_a_receber: money(k.overdueReceivables),
    taxa_inadimplencia: formatPct(k.delinquencyRate),
    clientes_ativos: k.activeClients,
    colaboradores_ativos: k.peopleCount,
    criterios: [
      "Faturamento, despesas e lucro: regime de competência (data de competência), sem verbas de mídia de clientes.",
      "Lucro líquido gerencial = resultado da DRE gerencial (inclui depreciação; exclui compras de bens).",
      "Receitas recebidas: baixas efetivas (regime de caixa) no período.",
      "Inadimplência: valor vencido em aberto ÷ valor com vencimento no período até hoje.",
      "Despesas com pessoal e ferramentas: categorias marcadas como pessoal/ferramentas.",
    ],
  };
}

export function overdueClients(data: AssistantData) {
  const byClient = new Map<string, { cliente: string; valor: number; titulos: number; maior_atraso_dias: number }>();
  for (const e of data.ctx.ledger.values()) {
    if (e.tx.direction !== "in" || e.status !== "overdue") continue;
    const id = e.tx.client_id ?? "sem-cliente";
    const row = byClient.get(id) ?? {
      cliente: e.tx.client_id ? data.ctx.clientById.get(e.tx.client_id)?.company_name ?? "Cliente" : "Sem cliente vinculado",
      valor: 0,
      titulos: 0,
      maior_atraso_dias: 0,
    };
    row.valor += e.open;
    row.titulos += 1;
    row.maior_atraso_dias = Math.max(row.maior_atraso_dias, e.daysOverdue);
    byClient.set(id, row);
  }
  const list = [...byClient.values()].sort((a, b) => b.valor - a.valor);
  return {
    data_referencia: formatDateBR(data.ctx.today),
    total_em_atraso: money(list.reduce((a, r) => a + r.valor, 0)),
    clientes: list.map((r) => ({ ...r, valor: money(r.valor) })),
    criterio: "Títulos a receber com vencimento anterior a hoje e saldo em aberto (parciais consideram apenas o saldo).",
  };
}

export function profitability(data: AssistantData, period: Period) {
  const rows = clientProfitability(data.ctx, period.from, period.to);
  return {
    periodo: period.label,
    ranking: rows.map((r) => ({
      cliente: r.name,
      receita: money(r.revenue),
      custos_diretos: money(r.directCosts),
      custo_equipe_alocada: money(r.teamCost),
      lucro: money(r.profit),
      margem: formatPct(r.margin),
      participacao_no_faturamento: formatPct(r.share),
    })),
    criterio:
      "Lucro = receita por competência − custos lançados para o cliente − custo da equipe alocada (custo mensal × meses × proporção de horas alocadas). Remunerações só entram se você tiver permissão para vê-las.",
  };
}

export function cashProjection(data: AssistantData, days: number) {
  const p = projectCash(data.ctx, days);
  return {
    horizonte: `${days} dias (até ${formatDateBR(p.until)})`,
    saldo_atual: money(p.balanceNow),
    entradas_previstas: money(p.inflows),
    saidas_previstas: money(p.outflows),
    contas_a_pagar_vencidas_incluidas: money(p.overduePayables),
    recebiveis_vencidos_nao_considerados: money(p.overdueReceivablesExcluded),
    saldo_projetado: money(p.projected),
    menor_saldo: `${money(p.lowest.balance)} em ${formatDateBR(p.lowest.date)}`,
    alerta_saldo_negativo: p.firstNegativeDate ? `Saldo fica negativo em ${formatDateBR(p.firstNegativeDate)}` : "Sem saldo negativo projetado",
    criterio:
      "Saldo atual das contas + títulos a receber a vencer − títulos a pagar (inclusive vencidos). Recebíveis vencidos não são tratados como dinheiro disponível.",
  };
}

export function expenseVariation(data: AssistantData, period: Period) {
  const prev = previousPeriod(period);
  const rows = expenseChanges(data.ctx, period, prev);
  return {
    periodo_atual: period.label,
    periodo_comparado: prev.label,
    aumentos: rows.filter((r) => r.diff > 0).map((r) => ({ categoria: r.name, atual: money(r.current), anterior: money(r.previous), variacao: money(r.diff), percentual: formatPct(r.pct) })),
    reducoes: rows.filter((r) => r.diff < 0).map((r) => ({ categoria: r.name, atual: money(r.current), anterior: money(r.previous), variacao: money(r.diff) })),
    criterio: "Despesas por categoria, regime de competência, comparadas ao período imediatamente anterior de mesma duração.",
  };
}

export function goalGap(data: AssistantData, goalMonthlyCents?: number) {
  let target = goalMonthlyCents;
  let source = "valor informado na pergunta";
  if (!target) {
    const g = data.ctx.goals.find((x) => x.type === "revenue_monthly" || x.type === "growth_mrr");
    if (g) {
      target = g.target_cents;
      source = `meta cadastrada "${g.name}"`;
    }
  }
  if (!target) return { erro: "Nenhuma meta de faturamento mensal cadastrada. Informe o valor desejado ou cadastre em Financeiro > Planejamento." };
  const r = clientsNeededForGoal(data.ctx, target);
  return {
    meta_mensal: money(target),
    origem_da_meta: source,
    mrr_atual: money(r.mrr),
    clientes_com_contrato_ativo: r.clients,
    ticket_medio: money(r.avgTicket),
    diferenca: money(r.gap),
    novos_clientes_necessarios: r.needed,
    criterio: "Novos clientes = (meta − MRR atual) ÷ ticket médio dos contratos recorrentes ativos, arredondado para cima.",
  };
}

export function subscriptionsInfo(data: AssistantData, days: number) {
  const s = subscriptionsSummary(data.ctx.subscriptions, data.ctx.today, days);
  return {
    custo_mensal_total: money(s.monthly),
    custo_anual_projetado: money(s.annual),
    assinaturas_ativas: s.activeCount,
    proximas_renovacoes: s.upcoming.map((u) => ({ ferramenta: u.sub.name, data: formatDateBR(u.next), valor_mensal_equivalente: money(subscriptionMonthlyBRL(u.sub)) })),
    baixa_utilizacao: s.lowUsage.map((x) => `${x.name} (${x.seats_used}/${x.seats} licenças)`),
    licencas_disponiveis: s.freeSeats,
    possiveis_redundancias: s.redundant.map((list) => list.map((x) => x.name).join(" + ")),
    criterio: `Assinaturas ativas ou em teste; valores convertidos para R$ pela cotação cadastrada; renovações nos próximos ${days} dias.`,
  };
}

export function equipmentAlerts(data: AssistantData, days: number) {
  const today = data.ctx.today;
  const until = addDays(today, days);
  const eqById = new Map(data.ctx.equipment.map((e) => [e.id, e]));
  return {
    manutencao_preventiva: data.ctx.equipment
      .filter((e) => e.next_maintenance_at && e.next_maintenance_at <= until && !["sold", "discarded", "lost"].includes(e.status))
      .map((e) => ({ equipamento: `${e.asset_code} — ${e.name}`, data: formatDateBR(e.next_maintenance_at), atrasada: e.next_maintenance_at! < today })),
    em_manutencao_agora: data.ctx.equipment.filter((e) => e.status === "maintenance").map((e) => `${e.asset_code} — ${e.name}`),
    garantias_vencendo: data.ctx.equipment
      .filter((e) => e.warranty_until && e.warranty_until >= today && e.warranty_until <= until)
      .map((e) => ({ equipamento: `${e.asset_code} — ${e.name}`, garantia_ate: formatDateBR(e.warranty_until) })),
    devolucoes_pendentes: data.loans
      .filter((l) => !l.returned_at && l.due_back_at && l.due_back_at <= until)
      .map((l) => ({ equipamento: eqById.get(l.equipment_id)?.name ?? "Equipamento", prevista: formatDateBR(l.due_back_at), atrasada: l.due_back_at! < today })),
    ultimas_manutencoes: data.maintenance.slice(-5).map((m) => ({ equipamento: eqById.get(m.equipment_id)?.name ?? "", data: formatDateBR(m.date), descricao: m.description })),
    criterio: `Próxima manutenção, garantia ou devolução prevista em até ${days} dias (ou já vencidas).`,
  };
}

export function teamCostInfo(data: AssistantData) {
  const t = teamCosts(data.ctx.people, data.ctx.compensation, data.departments);
  if (!data.ctx.compensation.length) {
    return { erro: "Sem acesso às remunerações (permissão 'Ver/editar remunerações') ou nenhuma remuneração cadastrada." };
  }
  return {
    custo_mensal_total: money(t.total),
    colaboradores_ativos: t.headcount,
    por_departamento: t.byDepartment.map((d) => ({ departamento: d.name, custo: money(d.cost), pessoas: d.headcount })),
    criterio: "Remuneração base + benefícios cadastrados de colaboradores não desligados (valores mensais).",
  };
}

export function listTransactions(
  data: AssistantData,
  filters: { tipo?: "receita" | "despesa"; situacao?: "em_aberto" | "vencido" | "pago"; periodo: Period; cliente?: string },
) {
  const clientFilter = filters.cliente?.toLowerCase();
  const rows = [...data.ctx.ledger.values()]
    .filter((e) => (filters.tipo === "receita" ? e.tx.direction === "in" : filters.tipo === "despesa" ? e.tx.direction === "out" : true))
    .filter((e) => e.tx.due_date >= filters.periodo.from && e.tx.due_date <= filters.periodo.to)
    .filter((e) =>
      filters.situacao === "pago" ? e.status === "paid" : filters.situacao === "vencido" ? e.status === "overdue" : filters.situacao === "em_aberto" ? e.open > 0 : true,
    )
    .filter((e) => !clientFilter || (e.tx.client_id && data.ctx.clientById.get(e.tx.client_id)?.company_name.toLowerCase().includes(clientFilter)))
    .slice(0, 60);
  return {
    periodo: filters.periodo.label,
    quantidade: rows.length,
    lancamentos: rows.map((e) => ({
      descricao: e.tx.description,
      tipo: e.tx.direction === "in" ? "receita" : "despesa",
      cliente: e.tx.client_id ? data.ctx.clientById.get(e.tx.client_id)?.company_name : undefined,
      valor: money(e.tx.amount_cents),
      em_aberto: money(e.open),
      vencimento: formatDateBR(e.tx.due_date),
      situacao: e.status,
    })),
    criterio: "Filtrado pela data de vencimento; no máximo 60 lançamentos.",
  };
}

export function currentMonthPeriod(today: string): Period {
  return { kind: "month", from: monthStart(today), to: monthEnd(today), label: "mês atual" };
}

export function nextRenewalLabel(data: AssistantData, id: string) {
  const s = data.ctx.subscriptions.find((x) => x.id === id);
  return s ? formatDateBR(nextRenewal(s, data.ctx.today)) : "";
}
