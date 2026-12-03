import { describe, expect, it } from "vitest";
import { BACKUP_FORMAT, prepareRestore, validateBackup, type BackupFile } from "@/lib/backup/remap";
import { csvCell, formatCell, toCSV, type ReportTable } from "@/lib/reports/format";
import { isOptOut, parseInboundMessages, parseStatusUpdates } from "@/lib/billing/whatsapp";
import { validatePersonalized } from "@/lib/billing/guard";

const A = "11111111-1111-4111-8111-111111111111"; // conta
const C = "22222222-2222-4222-8222-222222222222"; // cliente
const K = "33333333-3333-4333-8333-333333333333"; // contrato
const T1 = "44444444-4444-4444-8444-444444444444"; // título renegociado
const T2 = "55555555-5555-4555-8555-555555555555"; // título novo
const E = "66666666-6666-4666-8666-666666666666"; // equipamento
const ORG = "99999999-9999-4999-8999-999999999999";
const USER = "77777777-7777-4777-8777-777777777777";

function backup(): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: 1,
    exported_at: "2026-12-01T00:00:00Z",
    organization: { name: "Agência", app_name: "Painel", primary_color: "#123456", payment_instructions: "PIX" },
    tables: {
      financial_accounts: [{ id: A, org_id: ORG, name: "Banco" }],
      clients: [{ id: C, org_id: ORG, company_name: "Cliente" }],
      people: [{ id: "88888888-8888-4888-8888-888888888888", org_id: ORG, full_name: "Ana", user_id: USER }],
      contracts: [{ id: K, org_id: ORG, client_id: C, created_by: USER }],
      equipment: [{ id: E, org_id: ORG, purchase_transaction_id: T2 }],
      transactions: [
        { id: T1, org_id: ORG, client_id: C, contract_id: K, status: "renegotiated", recurrence_key: `contract:${K}:2026-11`, canceled_at: null, cancel_reason: null },
        { id: T2, org_id: ORG, client_id: C, status: "pending", renegotiated_from: T1, recurrence_key: null },
      ],
      settlements: [
        { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", org_id: ORG, transaction_id: T1, account_id: A, reversed_at: null },
        { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", org_id: ORG, transaction_id: T1, account_id: A, reversed_at: "2026-11-10T00:00:00Z" },
      ],
      billing_messages: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", org_id: ORG, transaction_id: T1, client_id: C, idempotency_key: `${T1}:3` }],
      holidays: [
        { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", org_id: ORG, date: "2026-12-08", name: "Feriado municipal" },
        { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", org_id: null, date: "2026-12-25", name: "Natal" },
      ],
    },
  };
}

describe("backup: restauração com novos identificadores", () => {
  let n = 0;
  const payload = prepareRestore(validateBackup(backup()), () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
  const all = JSON.stringify(payload);

  it("não mantém nenhum identificador antigo nem o org_id original", () => {
    for (const id of [A, C, K, T1, T2, E, ORG]) expect(all).not.toContain(id);
  });

  it("preserva os vínculos entre registros (FKs e chaves de recorrência/idempotência)", () => {
    const [t1, t2] = payload.tables.transactions!;
    expect(t2.renegotiated_from).toBe(t1.id);
    expect(t1.client_id).toBe(payload.tables.clients![0].id);
    expect(t1.recurrence_key).toBe(`contract:${payload.tables.contracts![0].id}:2026-11`);
    expect(payload.tables.billing_messages![0].idempotency_key).toBe(`${t1.id}:3`);
  });

  it("remove vínculos com usuários de acesso", () => {
    expect(payload.tables.people![0].user_id).toBeNull();
    expect(payload.tables.contracts![0].created_by).toBeNull();
    expect(all).not.toContain(USER);
  });

  it("carrega títulos renegociados em aberto e aplica a situação final depois das baixas", () => {
    expect(payload.tables.transactions![0].status).toBe("pending");
    expect(payload.final_status).toEqual([{ id: payload.tables.transactions![0].id, status: "renegotiated", canceled_at: null, cancel_reason: null }]);
  });

  it("insere baixas estornadas antes das ativas (não estoura o saldo do título)", () => {
    expect(payload.tables.settlements!.map((s) => !!s.reversed_at)).toEqual([true, false]);
  });

  it("quebra o ciclo equipamento ↔ título de compra", () => {
    expect(payload.tables.equipment![0].purchase_transaction_id).toBeNull();
    expect(payload.equipment_links).toEqual([{ id: payload.tables.equipment![0].id, transaction_id: payload.tables.transactions![1].id }]);
  });

  it("restaura só feriados da organização (os nacionais já existem)", () => {
    expect(payload.tables.holidays!.map((h) => h.name)).toEqual(["Feriado municipal"]);
  });

  it("recusa arquivos que não são backup ou com tabelas desconhecidas", () => {
    expect(() => validateBackup({ format: "outro" })).toThrow();
    expect(() => validateBackup({ ...backup(), tables: { usuarios: [] } })).toThrow(/desconhecida/);
    expect(() => validateBackup({ ...backup(), version: 99 })).toThrow(/Versão/);
  });
});

describe("relatórios: formatação e exportação CSV", () => {
  const report: ReportTable = {
    kind: "receber",
    title: "Contas a receber",
    subtitle: "01/12/2026 a 31/12/2026",
    orgName: "Agência",
    generatedAt: "2026-12-03T12:00:00Z",
    columns: [
      { key: "d", label: "Descrição", type: "text" },
      { key: "v", label: "Valor", type: "money" },
      { key: "dt", label: "Vencimento", type: "date" },
      { key: "p", label: "Margem", type: "percent" },
    ],
    rows: [
      { d: "Mensalidade; dezembro", v: 150050, dt: "2026-12-10", p: 0.25 },
      { d: "=HYPERLINK(\"x\")", v: -1000, dt: null, p: null },
    ],
    totals: { d: "Total", v: 149050 },
  };

  it("formata valores para leitura em pt-BR", () => {
    expect(formatCell(150050, "money")).toMatch(/R\$\s?1\.500,50/);
    expect(formatCell("2026-12-10", "date")).toBe("10/12/2026");
    expect(formatCell(null, "money")).toBe("—");
  });

  it("gera CSV com ponto e vírgula, decimal com vírgula e BOM", () => {
    const csv = toCSV(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("Descrição;Valor;Vencimento;Margem");
    expect(lines[1]).toBe('"Mensalidade; dezembro";1500,50;10/12/2026;25,00');
    expect(lines[3]).toBe("Total;1490,50;;");
  });

  it("neutraliza fórmulas em células de texto (injeção em planilhas)", () => {
    expect(csvCell('=HYPERLINK("x")', "text")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-1000, "money")).toBe("-10,00");
  });
});

describe("WhatsApp: webhook", () => {
  const payload = {
    entry: [
      {
        changes: [
          {
            value: {
              statuses: [
                { id: "wamid.1", status: "delivered", timestamp: "1764763200" },
                { id: "wamid.2", status: "failed", timestamp: "1764763200", errors: [{ title: "Número inválido" }] },
                { id: "wamid.3", status: "desconhecido" },
              ],
              messages: [{ id: "wamid.in", from: "+55 11 99999-8888", timestamp: "1764763200", type: "text", text: { body: "PARAR" } }],
            },
          },
        ],
      },
    ],
  };

  it("extrai atualizações de status válidas", () => {
    expect(parseStatusUpdates(payload)).toEqual([
      { id: "wamid.1", status: "delivered", timestamp: "1764763200", error: undefined },
      { id: "wamid.2", status: "failed", timestamp: "1764763200", error: "Número inválido" },
    ]);
  });

  it("extrai respostas de clientes com o número normalizado", () => {
    expect(parseInboundMessages(payload)).toEqual([{ id: "wamid.in", from: "5511999998888", text: "PARAR", timestamp: "1764763200" }]);
  });

  it("reconhece pedidos de descadastro", () => {
    for (const t of ["PARAR", "pare", "Sair", "não quero mais receber", "STOP"]) expect(isOptOut(t)).toBe(true);
    for (const t of ["Vou pagar amanhã", "Pode parar de enviar boleto por e-mail?"]) expect(isOptOut(t)).toBe(false);
  });
});

describe("edição manual de mensagens de cobrança", () => {
  const original = "Olá, Ana! A mensalidade de R$ 1.500,00 vence em 10/12/2026.";
  it("aceita mudança de texto mantendo valores e datas", () => {
    expect(validatePersonalized(original, "Oi, Ana! Lembrando: a mensalidade de R$ 1.500,00 vence em 10/12/2026. Obrigado!")).toBeNull();
  });
  it("bloqueia valores, datas novas e linguagem de ameaça", () => {
    expect(validatePersonalized(original, "Ana, pague R$ 1.400,00 até 10/12/2026.")).toMatch(/Valor/);
    expect(validatePersonalized(original, "Ana, a mensalidade de R$ 1.500,00 vence em 15/12/2026.")).toMatch(/Data/);
    expect(validatePersonalized(original, "Ana, evite multa: R$ 1.500,00 vence em 10/12/2026.")).toMatch(/não permitida/);
  });
});
