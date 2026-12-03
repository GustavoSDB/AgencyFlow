import { describe, expect, it } from "vitest";
import { buildLedger, accountBalances, totalBalance } from "@/lib/finance/ledger";
import { computeKpis, mrrAt, clientProfitability, monthlySeries } from "@/lib/finance/metrics";
import { buildDre } from "@/lib/finance/dre";
import { buildCashflow, projectCash } from "@/lib/finance/cashflow";
import { allocate, clientsNeededForGoal } from "@/lib/finance/planning";
import { valuateAsset, depreciationInPeriod } from "@/lib/assets/depreciation";
import { account, category, client, contract, ctx, equipment, settlement, transfer, tx } from "./factories";

const TODAY = "2026-12-15";

describe("ledger — baixas e situação", () => {
  it("pagamento parcial atualiza saldo pendente e situação", () => {
    const acc = account();
    const t = tx({ amount_cents: 100_000, due_date: "2026-12-20" });
    const ledger = buildLedger([t], [settlement(t, acc, 40_000, "2026-12-10")], TODAY);
    expect(ledger.get(t.id)).toMatchObject({ paid: 40_000, open: 60_000, status: "partial" });
  });

  it("título vencido em aberto fica em atraso com dias de atraso", () => {
    const t = tx({ due_date: "2026-12-05" });
    const e = buildLedger([t], [], TODAY).get(t.id)!;
    expect(e.status).toBe("overdue");
    expect(e.daysOverdue).toBe(10);
  });

  it("estorno de baixa reabre o título e preserva o histórico", () => {
    const acc = account();
    const t = tx({ amount_cents: 50_000, due_date: "2026-12-30" });
    const s = settlement(t, acc, 50_000, "2026-12-10", { reversed_at: "2026-12-11T00:00:00Z" });
    const e = buildLedger([t], [s], TODAY).get(t.id)!;
    expect(e).toMatchObject({ paid: 0, open: 50_000, status: "pending" });
  });

  it("cancelado não gera saldo em aberto", () => {
    const t = tx({ status: "canceled" });
    expect(buildLedger([t], [], TODAY).get(t.id)!.open).toBe(0);
  });
});

describe("saldos e transferências", () => {
  it("transferência entre contas não altera o saldo total nem é receita", () => {
    const a = account({ opening_balance_cents: 100_000 });
    const b = account({ opening_balance_cents: 0 });
    const c = ctx(TODAY, { accounts: [a, b], transfers: [transfer(a, b, 30_000, "2026-12-01")] });
    expect(c.balances.get(a.id)).toBe(70_000);
    expect(c.balances.get(b.id)).toBe(30_000);
    expect(totalBalance(c.accounts, c.balances)).toBe(100_000);
    const k = computeKpis(c, "2026-12-01", "2026-12-31");
    expect(k.received).toBe(0);
    expect(k.expensesTotal).toBe(0);
  });

  it("mensalidade paga atualiza caixa e contas a receber", () => {
    const acc = account({ opening_balance_cents: 10_000 });
    const t = tx({ amount_cents: 200_000, due_date: "2026-12-10" });
    const before = ctx(TODAY, { accounts: [acc], transactions: [t] });
    expect(computeKpis(before, "2026-12-01", "2026-12-31").receivablesOpen).toBe(200_000);
    const after = ctx(TODAY, { accounts: [acc], transactions: [t], settlements: [settlement(t, acc, 200_000, "2026-12-09")] });
    const k = computeKpis(after, "2026-12-01", "2026-12-31");
    expect(k.receivablesOpen).toBe(0);
    expect(k.received).toBe(200_000);
    expect(k.balance).toBe(210_000);
  });

  it("saldo em data passada ignora movimentações futuras", () => {
    const acc = account({ opening_balance_cents: 1_000 });
    const t = tx({ direction: "out", amount_cents: 500 });
    const balances = accountBalances([acc], [t], [settlement(t, acc, 500, "2026-12-10")], [], "2026-12-09");
    expect(balances.get(acc.id)).toBe(1_000);
  });
});

describe("indicadores do painel", () => {
  const revenueCat = category({ kind: "in", name: "Mensalidades", dre_group: "revenue" });
  const salary = category({ name: "Salários", dre_group: "operating", is_fixed: true, is_personnel: true });
  const tools = category({ name: "Softwares", dre_group: "operating", is_fixed: true, is_tools: true });
  const freela = category({ name: "Freelancers", dre_group: "direct_cost", is_personnel: true });
  const mediaIn = category({ kind: "in", name: "Verba de mídia", dre_group: "revenue", is_pass_through: true });
  const taxes = category({ name: "Impostos", dre_group: "deduction" });
  const equip = category({ name: "Equipamentos", dre_group: "investment" });

  it("separa despesas fixas, variáveis, pessoal e ferramentas; lucro e margem pela DRE", () => {
    const acc = account();
    const transactions = [
      tx({ category_id: revenueCat.id, amount_cents: 1_000_000 }),
      tx({ direction: "out", category_id: salary.id, amount_cents: 300_000 }),
      tx({ direction: "out", category_id: tools.id, amount_cents: 50_000 }),
      tx({ direction: "out", category_id: freela.id, amount_cents: 100_000 }),
      tx({ direction: "out", category_id: taxes.id, amount_cents: 60_000 }),
      tx({ direction: "out", category_id: equip.id, amount_cents: 400_000 }),
      // verba de mídia do cliente: não é receita da agência
      tx({ category_id: mediaIn.id, amount_cents: 500_000 }),
    ];
    const c = ctx(TODAY, { accounts: [acc], categories: [revenueCat, salary, tools, freela, mediaIn, taxes, equip], transactions });
    const k = computeKpis(c, "2026-12-01", "2026-12-31");
    expect(k.billing).toBe(1_000_000);
    expect(k.expensesFixed).toBe(350_000);
    expect(k.expensesVariable).toBe(160_000);
    expect(k.expensesPersonnel).toBe(400_000);
    expect(k.expensesTools).toBe(50_000);
    expect(k.investments).toBe(400_000);
    // DRE: 1.000.000 − 60.000 (impostos) − 100.000 (custo direto) − 350.000 (operacionais) = 490.000
    expect(k.netProfit).toBe(490_000);
    expect(k.margin).toBeCloseTo(0.49);
  });

  it("verba de terceiros recebida não é tratada como dinheiro próprio", () => {
    const acc = account();
    const media = tx({ category_id: mediaIn.id, amount_cents: 500_000, due_date: "2026-12-01" });
    const c = ctx(TODAY, { accounts: [acc], categories: [mediaIn], transactions: [media], settlements: [settlement(media, acc, 500_000, "2026-12-02")] });
    const k = computeKpis(c, "2026-12-01", "2026-12-31");
    expect(k.balance).toBe(500_000);
    expect(k.passThroughHeld).toBe(500_000);
    expect(k.ownBalance).toBe(0);
    expect(k.received).toBe(0);
  });

  it("taxa de inadimplência considera apenas vencidos até hoje", () => {
    const acc = account();
    const a = tx({ amount_cents: 100_000, due_date: "2026-12-05" }); // vencido, aberto
    const b = tx({ amount_cents: 100_000, due_date: "2026-12-08" }); // vencido, pago
    const c2 = tx({ amount_cents: 100_000, due_date: "2026-12-28" }); // a vencer: fora do cálculo
    const c = ctx(TODAY, { accounts: [acc], transactions: [a, b, c2], settlements: [settlement(b, acc, 100_000, "2026-12-08")] });
    const k = computeKpis(c, "2026-12-01", "2026-12-31");
    expect(k.delinquencyRate).toBeCloseTo(0.5);
    expect(k.overdueReceivables).toBe(100_000);
  });

  it("receitas previstas não são somadas ao saldo atual", () => {
    const acc = account({ opening_balance_cents: 50_000 });
    const c = ctx(TODAY, { accounts: [acc], transactions: [tx({ amount_cents: 999_999, due_date: "2026-12-20" })] });
    const k = computeKpis(c, "2026-12-01", "2026-12-31");
    expect(k.balance).toBe(50_000);
    expect(k.expected).toBe(999_999);
  });

  it("MRR considera início, término e cancelamento", () => {
    const contracts = [
      contract({ amount_cents: 100_000, start_date: "2026-01-01" }),
      contract({ amount_cents: 200_000, start_date: "2026-01-01", canceled_at: "2026-11-30", status: "canceled" }),
      contract({ amount_cents: 300_000, start_date: "2027-01-01" }),
      contract({ amount_cents: 400_000, type: "one_time" }),
    ];
    expect(mrrAt(contracts, "2026-12-15")).toBe(100_000);
    expect(mrrAt(contracts, "2026-11-15")).toBe(300_000);
  });
});

describe("DRE gerencial (competência)", () => {
  it("renegociado conta apenas a parte baixada; o novo título conta o restante", () => {
    const acc = account();
    const original = tx({ amount_cents: 100_000, status: "renegotiated" });
    const novo = tx({ amount_cents: 60_000, renegotiated_from: original.id, due_date: "2027-01-10" });
    const c = ctx(TODAY, { accounts: [acc], transactions: [original, novo], settlements: [settlement(original, acc, 40_000, "2026-12-05")] });
    expect(buildDre(c, "2026-12-01", "2026-12-31").grossRevenue).toBe(100_000);
  });

  it("inclui depreciação gerencial e exclui compra de bens", () => {
    const equip = category({ name: "Equipamentos", dre_group: "investment" });
    const eq = equipment({ acquired_at: "2026-11-10", acquisition_cents: 600_000, residual_percent: 0, useful_life_months: 60 });
    const c = ctx(TODAY, {
      categories: [equip],
      equipment: [eq],
      transactions: [tx({ direction: "out", category_id: equip.id, amount_cents: 600_000, competence_date: "2026-11-10" })],
    });
    const dre = buildDre(c, "2026-12-01", "2026-12-31");
    expect(dre.depreciation).toBe(10_000);
    expect(dre.netResult).toBe(-10_000);
    expect(buildDre(c, "2026-11-01", "2026-11-30").depreciation).toBe(0);
  });
});

describe("fluxo de caixa", () => {
  it("diferencia realizado de projetado e acumula saldo", () => {
    const acc = account({ opening_balance_cents: 100_000 });
    const paid = tx({ amount_cents: 50_000, due_date: "2026-12-05" });
    const future = tx({ amount_cents: 80_000, due_date: "2026-12-20" });
    const bill = tx({ direction: "out", amount_cents: 30_000, due_date: "2026-12-18" });
    const c = ctx(TODAY, { accounts: [acc], transactions: [paid, future, bill], settlements: [settlement(paid, acc, 50_000, "2026-12-05")] });
    const months = buildCashflow(c, "2026-12-01", "2026-12-31", "month");
    expect(months).toHaveLength(1);
    expect(months[0]).toMatchObject({ realizedIn: 50_000, projectedIn: 80_000, projectedOut: 30_000, balance: 200_000 });
  });

  it("projeção exclui recebíveis vencidos e antecipa pagáveis vencidos; alerta saldo negativo", () => {
    const acc = account({ opening_balance_cents: 10_000 });
    const overdueIn = tx({ amount_cents: 500_000, due_date: "2026-12-01" });
    const overdueOut = tx({ direction: "out", amount_cents: 20_000, due_date: "2026-12-10" });
    const futureOut = tx({ direction: "out", amount_cents: 5_000, due_date: "2026-12-20" });
    const c = ctx(TODAY, { accounts: [acc], transactions: [overdueIn, overdueOut, futureOut] });
    const p = projectCash(c, 30);
    expect(p.overdueReceivablesExcluded).toBe(500_000);
    expect(p.overduePayables).toBe(20_000);
    expect(p.projected).toBe(10_000 - 25_000);
    expect(p.firstNegativeDate).toBe(TODAY);
  });
});

describe("rentabilidade por cliente", () => {
  it("desconta custos diretos e custo da equipe alocada proporcional às horas", () => {
    const cli = client();
    const c = ctx(TODAY, {
      clients: [cli],
      transactions: [
        tx({ client_id: cli.id, amount_cents: 500_000 }),
        tx({ direction: "out", client_id: cli.id, amount_cents: 50_000 }),
      ],
      compensation: [{ person_id: "p1", org_id: "org-1", base_pay_cents: 400_000, benefits_cents: 0, pay_day: 5, benefits_description: null, payment_info_encrypted: null, generate_payroll: true, payroll_start_date: null }],
      assignments: [
        { id: "a1", org_id: "org-1", person_id: "p1", client_id: cli.id, role: null, monthly_hours: 40 },
        { id: "a2", org_id: "org-1", person_id: "p1", client_id: "other", role: null, monthly_hours: 120 },
      ],
    });
    const row = clientProfitability(c, "2026-12-01", "2026-12-31").find((r) => r.clientId === cli.id)!;
    expect(row.teamCost).toBe(100_000);
    expect(row.profit).toBe(350_000);
    expect(row.share).toBe(1);
  });
});

describe("planejamento", () => {
  it("distribui recursos pelos percentuais sem perder centavos", () => {
    const rules = [15, 50, 15, 20].map((p, i) => ({ id: `r${i}`, org_id: "o", name: `R${i}`, percent: p, account_id: null, position: i }));
    const { items, totalPct } = allocate(100_001, rules);
    expect(totalPct).toBe(100);
    expect(items.reduce((a, r) => a + r.amount, 0)).toBe(100_001);
  });

  it("calcula novos clientes necessários para a meta", () => {
    const c = ctx(TODAY, { contracts: [contract({ client_id: "a", amount_cents: 200_000 }), contract({ client_id: "b", amount_cents: 300_000 })] });
    const r = clientsNeededForGoal(c, 1_000_000);
    expect(r.avgTicket).toBe(250_000);
    expect(r.needed).toBe(2);
  });

  it("série mensal calcula MRR e clientes ativos por mês", () => {
    const c = ctx(TODAY, { contracts: [contract({ client_id: "a", start_date: "2026-11-01" })] });
    const s = monthlySeries(c, "2026-10-01", "2026-12-31");
    expect(s.map((p) => p.activeClients)).toEqual([0, 1, 1]);
  });
});

describe("depreciação", () => {
  it("é linear, respeita o valor residual e zera bens baixados", () => {
    const eq = equipment({ acquired_at: "2026-01-15", acquisition_cents: 1_200_000, residual_percent: 10, useful_life_months: 60 });
    const v = valuateAsset(eq, "2026-12-15");
    expect(v.monthsUsed).toBe(11);
    expect(v.accumulated).toBe(198_000); // 1.080.000/60 = 18.000 × 11
    expect(v.bookValue).toBe(1_002_000);
    expect(valuateAsset({ ...eq, status: "sold" }, "2026-12-15").bookValue).toBe(0);
    expect(valuateAsset(eq, "2032-01-01").bookValue).toBe(120_000);
    expect(depreciationInPeriod([eq], "2026-01-01", "2026-12-31")).toBe(198_000);
  });
});
