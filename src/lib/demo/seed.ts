import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, addMonths, monthStart } from "@/lib/dates";
import { runSchedule } from "@/lib/jobs";
import type { Category, Transaction } from "@/lib/types";

/**
 * Dados FICTÍCIOS para o ambiente de demonstração. Só é chamado para organizações
 * criadas com is_demo = true; nomes, documentos e telefones são inventados.
 */

type Sb = SupabaseClient;

async function insert<T = { id: string }>(sb: Sb, table: string, rows: Record<string, unknown>[], select = "id"): Promise<T[]> {
  // defaultToNull: false → colunas omitidas usam o valor padrão do banco (lotes com chaves diferentes)
  const { data, error } = await sb.from(table).insert(rows, { defaultToNull: false }).select(select);
  if (error) throw new Error(`Demonstração (${table}): ${error.message}`);
  return (data ?? []) as T[];
}

export async function seedDemoData(sb: Sb, orgId: string, today: string) {
  const { data: org } = await sb.from("organizations").select("is_demo").eq("id", orgId).single();
  if (!org?.is_demo) throw new Error("Dados de demonstração só podem ser gerados no ambiente de demonstração.");

  const since = addMonths(monthStart(today), -5);
  const { data: catRows } = await sb.from("categories").select("*").eq("org_id", orgId);
  const cats = (catRows ?? []) as Category[];
  const cat = (key: string) => cats.find((c) => c.system_key === key || c.name === key)?.id ?? null;
  const { data: deps } = await sb.from("departments").select("id, name").eq("org_id", orgId);
  const dep = (name: string) => (deps ?? []).find((d: { name: string }) => d.name === name)?.id ?? null;

  await sb
    .from("organizations")
    .update({ payment_instructions: "PIX (CNPJ): 00.000.000/0001-00 — Agência Demonstração Ltda.\nBanco Exemplo, ag. 0001, c/c 12345-6" })
    .eq("id", orgId);

  // Contas
  const [bank, reserve] = await insert(sb, "financial_accounts", [
    { org_id: orgId, name: "Banco Principal", type: "bank", institution: "Banco Exemplo", opening_balance_cents: 1_850_000, opening_date: since, color: "#2563eb" },
    { org_id: orgId, name: "Reserva de emergência", type: "reserve", institution: "Banco Exemplo", opening_balance_cents: 2_500_000, opening_date: since, color: "#059669" },
    { org_id: orgId, name: "Cartão corporativo", type: "credit_card", institution: "Banco Exemplo", opening_balance_cents: 0, opening_date: since, include_in_balance: false },
  ]);

  // Clientes
  const clientSeed = [
    ["Padaria Pão Dourado", "Marina Costa", "Alimentação", 3_500_00, 10],
    ["Clínica Sorriso Pleno", "Dr. Ricardo Alves", "Saúde", 5_800_00, 5],
    ["Academia Movimento", "Juliana Prado", "Fitness", 4_200_00, 15],
    ["Imobiliária Horizonte", "Carlos Mendes", "Imobiliário", 7_500_00, 10],
    ["Loja Bella Moda", "Fernanda Rocha", "Varejo", 2_900_00, 20],
    ["Escritório Lima Advocacia", "Paulo Lima", "Jurídico", 3_200_00, 5],
    ["Restaurante Sabor da Serra", "Ana Beatriz", "Alimentação", 2_600_00, 10],
    ["TechNova Software", "Rafael Souza", "Tecnologia", 9_800_00, 5],
  ] as const;
  const clients = await insert<{ id: string; company_name: string }>(
    sb,
    "clients",
    clientSeed.map(([company_name, contact_name, segment, , due_day], i) => ({
      org_id: orgId,
      company_name,
      contact_name,
      segment,
      due_day,
      whatsapp: `55119${String(90000000 + i * 1111111).slice(0, 8)}`,
      email: `contato${i + 1}@exemplo.com.br`,
      start_date: since,
      payment_method: i % 2 ? "boleto" : "pix",
      negotiation_status: i === 6 ? "negotiating" : "none",
    })),
    "id, company_name",
  );

  // Contratos recorrentes (mensalidades geradas automaticamente desde o início da demonstração)
  await insert(
    sb,
    "contracts",
    clientSeed.map(([company, , , amount, due_day], i) => ({
      org_id: orgId,
      client_id: clients[i].id,
      title: `Gestão de marketing digital — ${company}`,
      type: "recurring",
      services: i % 3 === 0 ? ["Gestão de redes sociais", "Tráfego pago"] : ["Gestão de redes sociais"],
      category_id: cat("monthly_fee"),
      amount_cents: amount,
      start_date: since,
      billing_start_date: since,
      end_date: addMonths(since, 12),
      due_day,
      payment_method: i % 2 ? "boleto" : "pix",
      account_id: bank.id,
      adjustment_index: "IPCA",
      next_adjustment_date: addMonths(since, 12),
      auto_renew: i % 2 === 0,
      status: "active",
    })),
  );
  // Projeto pontual parcelado
  await insert(sb, "contracts", [
    {
      org_id: orgId,
      client_id: clients[7].id,
      title: "Novo site institucional",
      type: "one_time",
      services: ["Desenvolvimento de sites"],
      category_id: cat("Desenvolvimento de sites"),
      amount_cents: 18_000_00,
      installments: 3,
      start_date: addMonths(monthStart(today), -1),
      billing_start_date: addMonths(monthStart(today), -1),
      due_day: 20,
      account_id: bank.id,
      status: "active",
    },
  ]);

  // Pessoas e remunerações
  const peopleSeed = [
    ["Beatriz Nogueira", "Diretora de Atendimento", "Atendimento", "partner", 0, 0],
    ["Lucas Ferreira", "Social Media Sênior", "Social Media", "clt", 4_800_00, 900_00],
    ["Camila Duarte", "Designer", "Design", "clt", 4_200_00, 800_00],
    ["Thiago Martins", "Gestor de Tráfego", "Tráfego Pago", "pj", 6_500_00, 0],
    ["Larissa Gomes", "Editora de Vídeo", "Edição de Vídeo", "pj", 4_000_00, 0],
    ["Pedro Henrique", "Estagiário de Redação", "Redação e Copywriting", "intern", 1_600_00, 300_00],
  ] as const;
  const people = await insert<{ id: string; full_name: string }>(
    sb,
    "people",
    peopleSeed.map(([full_name, role_title, department, employment_type], i) => ({
      org_id: orgId,
      full_name,
      role_title,
      department_id: dep(department),
      employment_type,
      hire_date: addMonths(since, -12 + i),
      email: `${full_name.split(" ")[0].toLowerCase()}@agenciademo.com.br`,
      weekly_capacity_hours: employment_type === "intern" ? 30 : 40,
      skills: [department],
    })),
    "id, full_name",
  );
  await insert(
    sb,
    "people_compensation",
    peopleSeed
      .map(([, , , , base, benefits], i) => ({ base, benefits, i }))
      .filter((p) => p.base > 0)
      .map(({ base, benefits, i }) => ({
        person_id: people[i].id,
        org_id: orgId,
        base_pay_cents: base,
        benefits_cents: benefits,
        benefits_description: benefits ? "Vale-refeição e plano de saúde" : null,
        pay_day: 5,
        generate_payroll: true,
        payroll_start_date: since,
      })),
    "person_id",
  );
  await insert(
    sb,
    "client_assignments",
    clients.flatMap((c, i) => [
      { org_id: orgId, person_id: people[1 + (i % 2)].id, client_id: c.id, role: "Social media", monthly_hours: 16 },
      ...(i % 3 === 0 ? [{ org_id: orgId, person_id: people[3].id, client_id: c.id, role: "Tráfego pago", monthly_hours: 12 }] : []),
    ]),
  );

  // Despesas fixas recorrentes
  await insert(sb, "recurring_rules", [
    { org_id: orgId, direction: "out", description: "Aluguel do escritório", category_id: cat("Aluguel"), supplier: "Imóveis Exemplo", amount_cents: 4_500_00, frequency: "monthly", day_of_month: 10, start_date: since, account_id: bank.id },
    { org_id: orgId, direction: "out", description: "Internet fibra", category_id: cat("Internet"), supplier: "Provedor Exemplo", amount_cents: 249_90, frequency: "monthly", day_of_month: 15, start_date: since, account_id: bank.id },
    { org_id: orgId, direction: "out", description: "Honorários contábeis", category_id: cat("Contabilidade"), supplier: "Contabilidade Exemplo", amount_cents: 1_200_00, frequency: "monthly", day_of_month: 20, start_date: since, account_id: bank.id },
    { org_id: orgId, direction: "out", description: "Simples Nacional", category_id: cat("taxes"), supplier: "Receita Federal", amount_cents: 3_900_00, frequency: "monthly", day_of_month: 20, start_date: since, account_id: bank.id },
    { org_id: orgId, direction: "out", description: "Pró-labore", category_id: cat("prolabore"), supplier: "Sócios", amount_cents: 9_000_00, frequency: "monthly", day_of_month: 5, start_date: since, account_id: bank.id },
  ]);

  // Ferramentas e assinaturas
  const renew = (day: number) => {
    const d = `${today.slice(0, 8)}${String(day).padStart(2, "0")}`;
    return d <= today ? addMonths(d, 1) : d;
  };
  await insert(sb, "subscriptions", [
    { org_id: orgId, name: "Adobe Creative Cloud", category: "Design", vendor: "Adobe", plan: "Equipes", amount_cents: 1_150_00, billing_cycle: "monthly", next_renewal_at: renew(8), seats: 4, seats_used: 3, category_id: cat("software"), account_id: bank.id, usage_level: "high" },
    { org_id: orgId, name: "Canva Pro", category: "Design", vendor: "Canva", plan: "Equipes", amount_cents: 290_00, billing_cycle: "monthly", next_renewal_at: renew(12), seats: 5, seats_used: 2, category_id: cat("software"), account_id: bank.id, usage_level: "low" },
    { org_id: orgId, name: "Assistente de IA", category: "Inteligência artificial", vendor: "Fornecedor de IA", plan: "Team", amount_cents: 150_00, currency: "USD", fx_rate: 5.4, billing_cycle: "monthly", next_renewal_at: renew(3), seats: 5, seats_used: 5, category_id: cat("ai_tools"), account_id: bank.id, usage_level: "high" },
    { org_id: orgId, name: "Agendador de posts", category: "Gestão de redes sociais", vendor: "Exemplo Social", plan: "Business", amount_cents: 399_00, billing_cycle: "monthly", next_renewal_at: renew(18), seats: 3, seats_used: 3, category_id: cat("subscriptions"), account_id: bank.id, usage_level: "high" },
    { org_id: orgId, name: "Banco de imagens", category: "Banco de imagens", vendor: "Exemplo Stock", plan: "Anual", amount_cents: 2_400_00, billing_cycle: "yearly", next_renewal_at: addDays(today, 20), seats: 2, seats_used: 1, category_id: cat("subscriptions"), account_id: bank.id, usage_level: "medium" },
    { org_id: orgId, name: "Hospedagem de sites", category: "Hospedagem", vendor: "Exemplo Cloud", plan: "Revenda", amount_cents: 180_00, billing_cycle: "monthly", next_renewal_at: renew(25), seats: 1, seats_used: 1, category_id: cat("subscriptions"), account_id: bank.id, usage_level: "medium" },
    { org_id: orgId, name: "Editor de vídeo online", category: "Edição de vídeo", vendor: "Exemplo Video", plan: "Pro", amount_cents: 120_00, billing_cycle: "monthly", next_renewal_at: renew(14), seats: 2, seats_used: 0, category_id: cat("software"), account_id: bank.id, usage_level: "low" },
  ]);

  // Equipamentos
  await insert(sb, "equipment", [
    { org_id: orgId, asset_code: "PAT-0001", name: "Câmera mirrorless", category: "Câmeras", brand: "Exemplo", model: "X-200", serial_number: "CAM2024001", acquired_at: addMonths(today, -14), acquisition_cents: 12_500_00, warranty_until: addMonths(today, -2), useful_life_months: 48, status: "in_use", responsible_person_id: people[4].id, maintenance_interval_days: 180, next_maintenance_at: addDays(today, 5), condition: "good" },
    { org_id: orgId, asset_code: "PAT-0002", name: "Lente 24-70mm", category: "Lentes", brand: "Exemplo", acquired_at: addMonths(today, -14), acquisition_cents: 6_800_00, useful_life_months: 60, status: "loaned", condition: "good" },
    { org_id: orgId, asset_code: "PAT-0003", name: "Notebook de edição", category: "Computadores", brand: "Exemplo", model: "Pro 16", serial_number: "NB998877", acquired_at: addMonths(today, -8), acquisition_cents: 15_900_00, warranty_until: addDays(today, 25), useful_life_months: 36, status: "in_use", responsible_person_id: people[2].id, condition: "new" },
    { org_id: orgId, asset_code: "PAT-0004", name: "Kit de iluminação LED", category: "Iluminação", acquired_at: addMonths(today, -20), acquisition_cents: 2_300_00, useful_life_months: 48, status: "available", condition: "fair" },
    { org_id: orgId, asset_code: "PAT-0005", name: "Microfone de lapela sem fio", category: "Áudio", acquired_at: addMonths(today, -6), acquisition_cents: 1_450_00, useful_life_months: 36, status: "available", condition: "good" },
  ]);
  const { data: lens } = await sb.from("equipment").select("id").eq("org_id", orgId).eq("asset_code", "PAT-0002").single();
  if (lens) await insert(sb, "equipment_loans", [{ org_id: orgId, equipment_id: lens.id, person_id: people[4].id, loaned_at: addDays(today, -10), due_back_at: addDays(today, -1) }]);

  // Metas
  await insert(sb, "goals", [
    { org_id: orgId, type: "revenue_monthly", name: "Faturamento mensal", target_cents: 60_000_00 },
    { org_id: orgId, type: "emergency_reserve", name: "Reserva de emergência (6 meses)", target_cents: 150_000_00, account_id: reserve.id },
    { org_id: orgId, type: "growth_mrr", name: "Receita recorrente mensal", target_cents: 55_000_00 },
  ]);

  // Lançamentos previstos (mensalidades, folha, recorrências, assinaturas)
  await runSchedule(sb, orgId, today, 3);

  // Baixas do histórico: quase tudo pago; alguns atrasos para demonstrar a inadimplência e a régua
  const { data: past } = await sb.from("transactions").select("*").eq("org_id", orgId).lt("due_date", today).order("due_date");
  const txs = (past ?? []) as Transaction[];
  const lateClients = new Set([clients[4].id, clients[6].id]);
  const settlements = txs
    .filter((t) => {
      if (t.direction === "in" && t.client_id && lateClients.has(t.client_id) && t.due_date >= addDays(today, -40)) return false;
      if (t.direction === "in" && t.due_date >= addDays(today, -3) && t.client_id === clients[2].id) return false;
      return true;
    })
    .map((t, i) => ({
      org_id: orgId,
      transaction_id: t.id,
      account_id: bank.id,
      amount_cents: t.amount_cents,
      paid_at: t.direction === "in" && i % 4 === 0 ? addDays(t.due_date, 2) : t.due_date,
      method: t.payment_method ?? "pix",
      reconciled: t.due_date < addDays(today, -30),
    }));
  for (let i = 0; i < settlements.length; i += 300) {
    const { error } = await sb.from("settlements").insert(settlements.slice(i, i + 300), { defaultToNull: false });
    if (error) throw new Error(`Demonstração (baixas): ${error.message}`);
  }

  // Régua em modo simulação (nenhuma mensagem é enviada)
  await sb.from("billing_settings").update({ enabled: true, mode: "simulation", require_approval: true }).eq("org_id", orgId);
  return { clients: clients.length, people: people.length };
}
