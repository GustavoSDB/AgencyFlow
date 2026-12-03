import type {
  AccountType,
  ClientStatus,
  ContractStatus,
  DreGroup,
  EffectiveStatus,
  EmploymentType,
  EquipmentStatus,
  MessageStatus,
} from "@/lib/types";

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "muted";

export const TX_STATUS: Record<EffectiveStatus, { in: string; out: string; tone: Tone }> = {
  planned: { in: "Previsto", out: "Previsto", tone: "muted" },
  pending: { in: "Pendente", out: "Pendente", tone: "info" },
  partial: { in: "Parcialmente recebido", out: "Parcialmente pago", tone: "warning" },
  paid: { in: "Recebido", out: "Pago", tone: "success" },
  overdue: { in: "Vencido", out: "Vencido", tone: "danger" },
  canceled: { in: "Cancelado", out: "Cancelado", tone: "muted" },
  renegotiated: { in: "Renegociado", out: "Renegociado", tone: "neutral" },
};

export const ACCOUNT_TYPES: Record<AccountType, string> = {
  bank: "Conta bancária",
  wallet: "Carteira digital",
  cash: "Caixa da empresa",
  reserve: "Reserva financeira",
  investment: "Conta de investimento",
  credit_card: "Cartão de crédito",
};

export const DRE_GROUPS: Record<DreGroup, string> = {
  revenue: "Receita operacional",
  other_revenue: "Outras receitas / financeiras",
  deduction: "Deduções e impostos",
  direct_cost: "Custos diretos",
  operating: "Despesas operacionais",
  administrative: "Despesas administrativas",
  financial: "Despesas financeiras",
  investment: "Investimentos (fora da DRE)",
};

export const CLIENT_STATUS: Record<ClientStatus, { label: string; tone: Tone }> = {
  active: { label: "Ativo", tone: "success" },
  negotiating: { label: "Em negociação", tone: "info" },
  inactive: { label: "Inativo", tone: "muted" },
  suspended: { label: "Suspenso", tone: "warning" },
  ended: { label: "Contrato encerrado", tone: "neutral" },
};

export const CONTRACT_STATUS: Record<ContractStatus, { label: string; tone: Tone }> = {
  draft: { label: "Rascunho", tone: "muted" },
  active: { label: "Vigente", tone: "success" },
  suspended: { label: "Suspenso", tone: "warning" },
  canceled: { label: "Cancelado", tone: "danger" },
  ended: { label: "Encerrado", tone: "neutral" },
};

export const EMPLOYMENT_TYPES: Record<EmploymentType, string> = {
  clt: "CLT",
  pj: "PJ / Prestador",
  freelancer: "Freelancer",
  intern: "Estágio",
  partner: "Sócio (pró-labore)",
};

export const PERSON_STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: "Ativo", tone: "success" },
  vacation: { label: "Em férias", tone: "info" },
  leave: { label: "Afastado", tone: "warning" },
  terminated: { label: "Desligado", tone: "muted" },
};

export const TIME_OFF_TYPES: Record<string, string> = {
  vacation: "Férias",
  absence: "Ausência",
  sick_leave: "Atestado / licença",
  day_off: "Folga",
  other: "Outro",
};

export const EQUIPMENT_STATUS: Record<EquipmentStatus, { label: string; tone: Tone }> = {
  available: { label: "Disponível", tone: "success" },
  in_use: { label: "Em utilização", tone: "info" },
  loaned: { label: "Emprestado", tone: "warning" },
  maintenance: { label: "Em manutenção", tone: "warning" },
  damaged: { label: "Danificado", tone: "danger" },
  lost: { label: "Extraviado", tone: "danger" },
  sold: { label: "Vendido", tone: "muted" },
  discarded: { label: "Descartado", tone: "muted" },
};

export const EQUIPMENT_CATEGORIES = [
  "Computadores", "Notebooks", "Monitores", "Câmeras", "Lentes", "Drones", "Microfones", "Iluminação",
  "Tripés", "Estabilizadores", "Celulares", "Tablets", "HDs e SSDs", "Mobiliário", "Outros equipamentos",
];

export const CONDITIONS: Record<string, string> = { new: "Novo", good: "Bom", fair: "Regular", poor: "Ruim" };

export const SUBSCRIPTION_STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: "Ativa", tone: "success" },
  trial: { label: "Período de teste", tone: "info" },
  paused: { label: "Pausada", tone: "warning" },
  canceled: { label: "Cancelada", tone: "muted" },
};

export const BILLING_CYCLES: Record<string, string> = { monthly: "Mensal", quarterly: "Trimestral", yearly: "Anual" };
export const USAGE_LEVELS: Record<string, string> = { high: "Alta", medium: "Média", low: "Baixa" };

export const SUBSCRIPTION_CATEGORIES = [
  "Design", "Edição de vídeo", "Inteligência artificial", "Produtividade", "Gestão de redes sociais",
  "Tráfego pago", "Hospedagem", "Domínios", "Armazenamento", "Comunicação", "Banco de imagens", "Outros",
];

export const PAYMENT_METHODS: Record<string, string> = {
  pix: "PIX",
  boleto: "Boleto",
  transfer: "Transferência",
  card: "Cartão de crédito",
  debit: "Cartão de débito",
  cash: "Dinheiro",
  other: "Outro",
};

export const MESSAGE_STATUS: Record<MessageStatus, { label: string; tone: Tone }> = {
  scheduled: { label: "Programada", tone: "info" },
  awaiting_approval: { label: "Aguardando aprovação", tone: "warning" },
  approved: { label: "Aprovada", tone: "info" },
  sending: { label: "Enviando", tone: "info" },
  sent: { label: "Enviada", tone: "success" },
  delivered: { label: "Entregue", tone: "success" },
  read: { label: "Lida", tone: "success" },
  failed: { label: "Falhou", tone: "danger" },
  canceled: { label: "Cancelada", tone: "muted" },
  simulated: { label: "Simulada", tone: "neutral" },
  handed_off: { label: "Atendimento humano", tone: "warning" },
  manual_sent: { label: "Enviada manualmente", tone: "success" },
};

export const TONES = {
  cordial: "Cordial",
  formal: "Formal",
  consultivo: "Consultivo",
  humanizado: "Humanizado",
  objetivo: "Objetivo",
} as const;

export const NOTIFICATION_TYPES: Record<string, { label: string; leadLabel?: string }> = {
  overdue_receivables: { label: "Clientes inadimplentes", leadLabel: "dias após o vencimento" },
  payables_due: { label: "Contas a pagar próximas do vencimento", leadLabel: "dias de antecedência" },
  payroll_due: { label: "Pagamentos de colaboradores", leadLabel: "dias de antecedência" },
  subscription_renewal: { label: "Renovações de assinaturas", leadLabel: "dias de antecedência" },
  contract_ending: { label: "Vencimento e renovação de contratos", leadLabel: "dias de antecedência" },
  contract_adjustment: { label: "Reajustes contratuais", leadLabel: "dias de antecedência" },
  equipment_maintenance: { label: "Manutenções de equipamentos", leadLabel: "dias de antecedência" },
  warranty_expiring: { label: "Garantias vencendo", leadLabel: "dias de antecedência" },
  loan_return: { label: "Devolução de equipamentos", leadLabel: "dias de antecedência" },
  low_balance: { label: "Saldo financeiro insuficiente", leadLabel: "dias de projeção" },
  budget_exceeded: { label: "Despesas acima do planejado" },
  goal_reached: { label: "Metas financeiras atingidas" },
  automation_failure: { label: "Falhas nas automações" },
  billing_handoff: { label: "Cobranças encaminhadas para atendimento humano" },
};

export const SERVICES = [
  "Gestão de redes sociais", "Gestão de tráfego pago", "Produção audiovisual", "Fotografia",
  "Criação de identidade visual", "Desenvolvimento de sites", "Consultoria", "Copywriting", "Outros serviços",
];
