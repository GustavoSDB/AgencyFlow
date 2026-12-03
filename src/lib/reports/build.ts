import type { Permission } from "@/lib/auth/permissions";
import { formatDateBR, inRange, type Period } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import type { FinanceContext } from "@/lib/finance/dataset";
import { clientProfitability, computeKpis, expensesByCategory } from "@/lib/finance/metrics";
import { buildDre } from "@/lib/finance/dre";
import { buildCashflow } from "@/lib/finance/cashflow";
import { isPassThrough } from "@/lib/finance/ledger";
import { nextRenewal, subscriptionMonthlyBRL } from "@/lib/finance/schedule";
import { valuateAsset } from "@/lib/assets/depreciation";
import { personCost } from "@/lib/resources";
import {
  BILLING_CYCLES,
  CONTRACT_STATUS,
  EMPLOYMENT_TYPES,
  EQUIPMENT_STATUS,
  PERSON_STATUS,
  SUBSCRIPTION_STATUS,
  TX_STATUS,
  USAGE_LEVELS,
} from "@/lib/labels";
import type { Department } from "@/lib/types";
import type { Cell, ReportColumn, ReportTable } from "./format";

export interface ReportDef {
  kind: string;
  label: string;
  description: string;
  perm: Permission;
  /** relatório depende do período selecionado */
  periodic: boolean;
}

export const REPORTS: ReportDef[] = [
  { kind: "resumo", label: "Resumo financeiro", description: "Indicadores do período: faturamento, recebimentos, despesas, lucro e inadimplência.", perm: "finance.view", periodic: true },
  { kind: "receber", label: "Contas a receber", description: "Títulos com vencimento no período, valores pagos e em aberto.", perm: "finance.view", periodic: true },
  { kind: "pagar", label: "Contas a pagar", description: "Despesas com vencimento no período, valores pagos e em aberto.", perm: "finance.view", periodic: true },
  { kind: "fluxo", label: "Fluxo de caixa", description: "Entradas e saídas realizadas e previstas por mês, com saldo acumulado.", perm: "finance.view", periodic: true },
  { kind: "dre", label: "DRE gerencial", description: "Demonstrativo de resultado por competência.", perm: "finance.view", periodic: true },
  { kind: "despesas", label: "Despesas por categoria", description: "Distribuição das despesas por categoria (competência).", perm: "finance.view", periodic: true },
  { kind: "rentabilidade", label: "Rentabilidade por cliente", description: "Receita, custos diretos, custo da equipe alocada e margem de cada cliente.", perm: "finance.view", periodic: true },
  { kind: "inadimplencia", label: "Inadimplência", description: "Títulos vencidos e não pagos, por cliente, na data de hoje.", perm: "finance.view", periodic: false },
  { kind: "contratos", label: "Contratos", description: "Contratos com valores, vigência, reajuste e situação.", perm: "contracts.view", periodic: false },
  { kind: "equipe", label: "Equipe e custos", description: "Colaboradores, vínculo, departamento e custo mensal.", perm: "people.compensation", periodic: false },
  { kind: "ferramentas", label: "Ferramentas e assinaturas", description: "Custos mensais, renovações, licenças e utilização.", perm: "subscriptions.view", periodic: false },
  { kind: "patrimonio", label: "Patrimônio (equipamentos)", description: "Itens, valor de aquisição, depreciação acumulada e valor atual.", perm: "equipment.view", periodic: false },
];

export interface ReportInput {
  kind: string;
  ctx: FinanceContext;
  departments: Department[];
  period: Period;
  orgName: string;
  generatedAt: string;
}

const col = (key: string, label: string, type: ReportColumn["type"] = "text"): ReportColumn => ({ key, label, type });

export function buildReport(input: ReportInput): ReportTable | null {
  const def = REPORTS.find((r) => r.kind === input.kind);
  if (!def) return null;
  const { ctx, period } = input;
  const { from, to } = period;
  const base = {
    kind: def.kind,
    title: def.label,
    subtitle: def.periodic ? `${formatDateBR(from)} a ${formatDateBR(to)}` : `Posição em ${formatDateBR(ctx.today)}`,
    orgName: input.orgName,
    generatedAt: input.generatedAt,
  };
  const clientName = (id: string | null) => (id ? ctx.clientById.get(id)?.company_name ?? "—" : null);
  const catName = (id: string | null) => (id ? ctx.categoryById.get(id)?.name ?? "—" : "Sem categoria");

  switch (def.kind) {
    case "resumo": {
      const k = computeKpis(ctx, from, to);
      const rows: Array<[string, Cell, ReportColumn["type"]]> = [
        ["Faturamento (competência)", k.billing, "money"],
        ["Receita recorrente mensal (MRR)", k.mrr, "money"],
        ["Recebido no período", k.received, "money"],
        ["A receber no período", k.receivablesInPeriod, "money"],
        ["Despesas totais", k.expensesTotal, "money"],
        ["Despesas fixas", k.expensesFixed, "money"],
        ["Despesas variáveis", k.expensesVariable, "money"],
        ["Despesas com pessoal", k.expensesPersonnel, "money"],
        ["Ferramentas e assinaturas", k.expensesTools, "money"],
        ["Investimentos", k.investments, "money"],
        ["Lucro líquido", k.netProfit, "money"],
        ["Margem de lucro", k.margin, "percent"],
        ["Saldo atual em contas", k.balance, "money"],
        ["Valores de terceiros retidos (repasse)", k.passThroughHeld, "money"],
        ["Contas a pagar em aberto", k.payablesOpen, "money"],
        ["Contas a receber em aberto", k.receivablesOpen, "money"],
        ["Recebimentos em atraso", k.overdueReceivables, "money"],
        ["Clientes inadimplentes", k.overdueClients, "number"],
        ["Taxa de inadimplência", k.delinquencyRate, "percent"],
        ["Clientes ativos", k.activeClients, "number"],
        ["Saldo projetado em 30 dias", k.projection.d30.projected, "money"],
        ["Saldo projetado em 60 dias", k.projection.d60.projected, "money"],
        ["Saldo projetado em 90 dias", k.projection.d90.projected, "money"],
      ];
      const fmt = (v: Cell, t: ReportColumn["type"]) => (v === null ? "—" : t === "money" ? formatBRL(Number(v)) : t === "percent" ? formatPct(Number(v)) : String(v));
      return {
        ...base,
        columns: [col("indicador", "Indicador"), col("valor", "Valor")],
        rows: rows.map(([indicador, v, t]) => ({ indicador, valor: fmt(v, t) })),
        notes: ["Faturamento e despesas pelo regime de competência; recebimentos pelo regime de caixa. Valores de terceiros (repasses) não entram no faturamento."],
      };
    }

    case "receber":
    case "pagar": {
      const dir = def.kind === "receber" ? "in" : "out";
      const entries = [...ctx.ledger.values()]
        .filter((e) => e.tx.direction === dir && inRange(e.tx.due_date, from, to) && e.status !== "canceled")
        .sort((a, b) => a.tx.due_date.localeCompare(b.tx.due_date));
      const rows = entries.map((e) => ({
        descricao: e.tx.description,
        parte: dir === "in" ? clientName(e.tx.client_id) : e.tx.supplier ?? clientName(e.tx.client_id),
        categoria: catName(e.tx.category_id),
        competencia: e.tx.competence_date,
        vencimento: e.tx.due_date,
        valor: e.tx.amount_cents,
        pago: e.paid,
        aberto: e.open,
        situacao: TX_STATUS[e.status][dir],
      }));
      return {
        ...base,
        columns: [
          col("descricao", "Descrição"),
          col("parte", dir === "in" ? "Cliente" : "Fornecedor / favorecido"),
          col("categoria", "Categoria"),
          col("competencia", "Competência", "date"),
          col("vencimento", "Vencimento", "date"),
          col("valor", "Valor", "money"),
          col("pago", dir === "in" ? "Recebido" : "Pago", "money"),
          col("aberto", "Em aberto", "money"),
          col("situacao", "Situação"),
        ],
        rows,
        totals: { descricao: `Total (${rows.length})`, valor: sum(rows, "valor"), pago: sum(rows, "pago"), aberto: sum(rows, "aberto") },
      };
    }

    case "fluxo": {
      const buckets = buildCashflow(ctx, from, to, "month");
      return {
        ...base,
        columns: [
          col("periodo", "Mês"),
          col("ent_real", "Entradas realizadas", "money"),
          col("sai_real", "Saídas realizadas", "money"),
          col("ent_prev", "Entradas previstas", "money"),
          col("sai_prev", "Saídas previstas", "money"),
          col("resultado", "Resultado", "money"),
          col("saldo", "Saldo acumulado", "money"),
        ],
        rows: buckets.map((b) => ({
          periodo: b.label,
          ent_real: b.realizedIn,
          sai_real: b.realizedOut,
          ent_prev: b.projectedIn,
          sai_prev: b.projectedOut,
          resultado: b.net,
          saldo: b.balance,
        })),
        notes: ["Realizado: baixas efetivas. Previsto: títulos em aberto pela data de vencimento (atrasados entram na data de hoje). Transferências entre contas não entram."],
      };
    }

    case "dre": {
      const d = buildDre(ctx, from, to);
      const lines: Array<[string, number, boolean?]> = [
        ["Receita bruta", d.grossRevenue, true],
        ["(−) Deduções e impostos", -d.deductions],
        ["= Receita líquida", d.netRevenue, true],
        ["(−) Custos diretos dos serviços", -d.directCosts],
        ["= Lucro bruto", d.grossProfit, true],
        ["(−) Despesas operacionais", -d.operatingExpenses],
        ["(−) Despesas administrativas", -d.administrativeExpenses],
        ["(−) Depreciação gerencial", -d.depreciation],
        ["= Resultado operacional", d.operatingResult, true],
        ["(+) Outras receitas", d.otherRevenue],
        ["(−) Despesas financeiras", -d.financialExpenses],
        ["= Resultado líquido", d.netResult, true],
      ];
      return {
        ...base,
        columns: [col("linha", "Linha"), col("valor", "Valor", "money"), col("av", "% da receita bruta", "percent")],
        rows: [
          ...lines.map(([linha, valor]) => ({ linha, valor, av: d.grossRevenue ? valor / d.grossRevenue : null })),
          ...d.byCategory.filter((c) => c.amount).map((c) => ({ linha: `   ${c.name}`, valor: c.amount, av: d.grossRevenue ? c.amount / d.grossRevenue : null })),
        ],
        notes: [`Margem líquida: ${formatPct(d.margin)}. Regime de competência; valores de terceiros (repasses) e investimentos não entram no resultado. As linhas recuadas detalham por categoria.`],
      };
    }

    case "despesas": {
      const list = expensesByCategory(ctx, from, to);
      const total = list.reduce((a, r) => a + r.value, 0);
      return {
        ...base,
        columns: [col("categoria", "Categoria"), col("valor", "Valor", "money"), col("pct", "% do total", "percent")],
        rows: list.map((r) => ({ categoria: r.name, valor: r.value, pct: total ? r.value / total : null })),
        totals: { categoria: "Total", valor: total, pct: total ? 1 : null },
        notes: ["Competência; não inclui investimentos nem repasses a terceiros."],
      };
    }

    case "rentabilidade": {
      const list = clientProfitability(ctx, from, to);
      const hasComp = ctx.compensation.length > 0;
      return {
        ...base,
        columns: [
          col("cliente", "Cliente"),
          col("receita", "Receita", "money"),
          col("diretos", "Custos diretos", "money"),
          col("equipe", "Custo da equipe", "money"),
          col("lucro", "Lucro", "money"),
          col("margem", "Margem", "percent"),
          col("participacao", "Participação no faturamento", "percent"),
        ],
        rows: list.map((r) => ({ cliente: r.name, receita: r.revenue, diretos: r.directCosts, equipe: r.teamCost, lucro: r.profit, margem: r.margin, participacao: r.share })),
        totals: { cliente: "Total", receita: sum(list, "revenue"), diretos: sum(list, "directCosts"), equipe: sum(list, "teamCost"), lucro: sum(list, "profit") },
        notes: [
          "Lucro = receita (competência) − custos diretos vinculados ao cliente − custo proporcional da equipe alocada (por horas alocadas; sem horas, dividido igualmente).",
          ...(hasComp ? [] : ["Custo da equipe não considerado: seu perfil não tem acesso à remuneração ou não há remuneração cadastrada."]),
        ],
      };
    }

    case "inadimplencia": {
      const rows = [...ctx.ledger.values()]
        .filter((e) => e.tx.direction === "in" && e.status === "overdue" && e.open > 0 && !isPassThrough(e.tx, ctx.categoryById))
        .sort((a, b) => (clientName(a.tx.client_id) ?? "").localeCompare(clientName(b.tx.client_id) ?? "") || a.tx.due_date.localeCompare(b.tx.due_date))
        .map((e) => ({ cliente: clientName(e.tx.client_id) ?? "Sem cliente", titulo: e.tx.description, vencimento: e.tx.due_date, dias: e.daysOverdue, aberto: e.open }));
      return {
        ...base,
        columns: [col("cliente", "Cliente"), col("titulo", "Título"), col("vencimento", "Vencimento", "date"), col("dias", "Dias em atraso", "number"), col("aberto", "Em aberto", "money")],
        rows,
        totals: { cliente: `Total (${new Set(rows.map((r) => r.cliente)).size} cliente(s))`, aberto: sum(rows, "aberto") },
      };
    }

    case "contratos": {
      const rows = [...ctx.contracts]
        .sort((a, b) => (clientName(a.client_id) ?? "").localeCompare(clientName(b.client_id) ?? ""))
        .map((c) => ({
          contrato: c.title,
          cliente: clientName(c.client_id),
          tipo: c.type === "recurring" ? "Recorrente" : `Pontual (${c.installments}x)`,
          valor: c.amount_cents,
          inicio: c.start_date,
          termino: c.end_date,
          reajuste: c.next_adjustment_date,
          renovacao: c.auto_renew ? "Automática" : "Manual",
          situacao: CONTRACT_STATUS[c.status].label,
        }));
      const active = ctx.contracts.filter((c) => c.status === "active" && c.type === "recurring");
      return {
        ...base,
        columns: [
          col("contrato", "Contrato"),
          col("cliente", "Cliente"),
          col("tipo", "Tipo"),
          col("valor", "Valor (mensal/total)", "money"),
          col("inicio", "Início", "date"),
          col("termino", "Término", "date"),
          col("reajuste", "Próximo reajuste", "date"),
          col("renovacao", "Renovação"),
          col("situacao", "Situação"),
        ],
        rows,
        notes: [`Receita recorrente dos contratos ativos: ${formatBRL(active.reduce((a, c) => a + c.amount_cents, 0))}/mês.`],
      };
    }

    case "equipe": {
      const comp = new Map(ctx.compensation.map((c) => [c.person_id, c]));
      const dep = new Map(input.departments.map((d) => [d.id, d.name]));
      const rows = ctx.people
        .filter((p) => p.status !== "terminated")
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
        .map((p) => {
          const c = comp.get(p.id);
          return {
            pessoa: p.full_name,
            cargo: p.role_title,
            departamento: p.department_id ? dep.get(p.department_id) ?? "—" : "—",
            vinculo: EMPLOYMENT_TYPES[p.employment_type],
            situacao: PERSON_STATUS[p.status]?.label ?? p.status,
            remuneracao: c?.base_pay_cents ?? 0,
            beneficios: c?.benefits_cents ?? 0,
            custo: personCost(c),
          };
        });
      return {
        ...base,
        columns: [
          col("pessoa", "Pessoa"),
          col("cargo", "Cargo"),
          col("departamento", "Departamento"),
          col("vinculo", "Vínculo"),
          col("situacao", "Situação"),
          col("remuneracao", "Remuneração", "money"),
          col("beneficios", "Benefícios", "money"),
          col("custo", "Custo mensal", "money"),
        ],
        rows,
        totals: { pessoa: `Total (${rows.length})`, remuneracao: sum(rows, "remuneracao"), beneficios: sum(rows, "beneficios"), custo: sum(rows, "custo") },
        notes: ["Relatório com dados sensíveis de remuneração: compartilhe apenas com pessoas autorizadas."],
      };
    }

    case "ferramentas": {
      const rows = [...ctx.subscriptions]
        .sort((a, b) => subscriptionMonthlyBRL(b) - subscriptionMonthlyBRL(a))
        .map((s) => ({
          nome: s.name,
          categoria: s.category,
          fornecedor: s.vendor,
          ciclo: BILLING_CYCLES[s.billing_cycle],
          mensal: ["active", "trial"].includes(s.status) ? subscriptionMonthlyBRL(s) : 0,
          renovacao: ["active", "trial"].includes(s.status) ? nextRenewal(s, ctx.today) : null,
          licencas: s.seats ? `${s.seats_used}/${s.seats}` : "—",
          uso: USAGE_LEVELS[s.usage_level],
          situacao: SUBSCRIPTION_STATUS[s.status]?.label ?? s.status,
        }));
      const monthly = sum(rows, "mensal");
      return {
        ...base,
        columns: [
          col("nome", "Ferramenta"),
          col("categoria", "Categoria"),
          col("fornecedor", "Fornecedor"),
          col("ciclo", "Ciclo"),
          col("mensal", "Custo mensal (R$)", "money"),
          col("renovacao", "Próxima renovação", "date"),
          col("licencas", "Licenças em uso"),
          col("uso", "Utilização"),
          col("situacao", "Situação"),
        ],
        rows,
        totals: { nome: "Total", mensal: monthly },
        notes: [`Custo anual projetado: ${formatBRL(monthly * 12)}. Assinaturas em moeda estrangeira convertidas pela cotação cadastrada.`],
      };
    }

    case "patrimonio": {
      const rows = [...ctx.equipment]
        .sort((a, b) => a.asset_code.localeCompare(b.asset_code))
        .map((e) => {
          const v = valuateAsset(e, ctx.today);
          return {
            codigo: e.asset_code,
            item: e.name,
            categoria: e.category,
            situacao: EQUIPMENT_STATUS[e.status].label,
            aquisicao: e.acquired_at,
            custo: v.cost,
            depreciacao: v.accumulated,
            atual: ["sold", "discarded", "lost"].includes(e.status) ? 0 : v.bookValue,
          };
        });
      return {
        ...base,
        columns: [
          col("codigo", "Código"),
          col("item", "Item"),
          col("categoria", "Categoria"),
          col("situacao", "Situação"),
          col("aquisicao", "Aquisição", "date"),
          col("custo", "Valor de aquisição", "money"),
          col("depreciacao", "Depreciação acumulada", "money"),
          col("atual", "Valor atual estimado", "money"),
        ],
        rows,
        totals: { codigo: `Total (${rows.length})`, custo: sum(rows, "custo"), depreciacao: sum(rows, "depreciacao"), atual: sum(rows, "atual") },
        notes: ["Depreciação linear gerencial até o valor residual. Não substitui a depreciação contábil/fiscal."],
      };
    }
  }
  return null;
}

function sum<T>(rows: T[], key: keyof T): number {
  return rows.reduce((a, r) => a + (Number(r[key]) || 0), 0);
}


