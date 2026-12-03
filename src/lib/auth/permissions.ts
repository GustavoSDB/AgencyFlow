import type { Role } from "@/lib/types";

/** Espelho de public.role_default_permissions() — o banco é a fonte de verdade (RLS). */
export const PERMISSIONS = [
  { key: "dashboard.view", label: "Ver painel financeiro", group: "Visão geral" },
  { key: "finance.view", label: "Ver financeiro", group: "Financeiro" },
  { key: "finance.edit", label: "Lançar e baixar receitas/despesas", group: "Financeiro" },
  { key: "clients.view", label: "Ver clientes", group: "Clientes" },
  { key: "clients.edit", label: "Editar clientes", group: "Clientes" },
  { key: "contracts.view", label: "Ver contratos", group: "Contratos" },
  { key: "contracts.edit", label: "Editar contratos", group: "Contratos" },
  { key: "people.view", label: "Ver pessoas", group: "Pessoas" },
  { key: "people.edit", label: "Editar pessoas", group: "Pessoas" },
  { key: "people.compensation", label: "Ver/editar remunerações", group: "Pessoas" },
  { key: "equipment.view", label: "Ver equipamentos", group: "Equipamentos" },
  { key: "equipment.edit", label: "Editar equipamentos", group: "Equipamentos" },
  { key: "subscriptions.view", label: "Ver ferramentas", group: "Ferramentas" },
  { key: "subscriptions.edit", label: "Editar ferramentas", group: "Ferramentas" },
  { key: "billing.view", label: "Ver cobranças", group: "Cobranças" },
  { key: "billing.manage", label: "Configurar régua e mensagens", group: "Cobranças" },
  { key: "billing.approve", label: "Aprovar envios", group: "Cobranças" },
  { key: "reports.view", label: "Gerar relatórios", group: "Relatórios" },
  { key: "ai.use", label: "Usar assistente IA", group: "Assistente" },
  { key: "settings.manage", label: "Configurações da empresa", group: "Configurações" },
  { key: "users.manage", label: "Gerenciar usuários e permissões", group: "Configurações" },
  { key: "audit.view", label: "Ver auditoria", group: "Configurações" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];

const ALL = PERMISSIONS.map((p) => p.key) as Permission[];

export const ROLE_DEFAULTS: Record<Role, Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== "users.manage"),
  finance: [
    "dashboard.view", "finance.view", "finance.edit", "clients.view", "contracts.view", "people.view",
    "people.compensation", "subscriptions.view", "subscriptions.edit", "billing.view", "billing.manage",
    "billing.approve", "reports.view", "ai.use",
  ],
  manager: [
    "clients.view", "clients.edit", "contracts.view", "people.view", "people.edit", "equipment.view",
    "equipment.edit", "subscriptions.view",
  ],
  collaborator: [],
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  finance: "Financeiro",
  manager: "Gestor",
  collaborator: "Colaborador",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Acesso completo, inclusive usuários e permissões.",
  admin: "Gestão administrativa conforme as permissões concedidas.",
  finance: "Receitas, despesas, pagamentos e cobranças.",
  manager: "Colaboradores, clientes e equipamentos autorizados.",
  collaborator: "Somente as próprias informações, responsabilidades e equipamentos.",
};

export function resolvePermissions(role: Role, overrides: Record<string, boolean> | null | undefined): Set<Permission> {
  if (role === "owner") return new Set(ALL);
  const set = new Set<Permission>(ROLE_DEFAULTS[role]);
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (!ALL.includes(key as Permission)) continue;
    if (value) set.add(key as Permission);
    else set.delete(key as Permission);
  }
  return set;
}
