import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  perm?: Permission;
  children?: Array<{ href: string; label: string }>;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Visão geral", icon: "LayoutDashboard" },
  {
    href: "/financeiro",
    label: "Financeiro",
    icon: "Wallet",
    perm: "finance.view",
    children: [
      { href: "/financeiro", label: "Lançamentos" },
      { href: "/financeiro/contas", label: "Contas e transferências" },
      { href: "/financeiro/fluxo-de-caixa", label: "Fluxo de caixa" },
      { href: "/financeiro/dre", label: "DRE gerencial" },
      { href: "/financeiro/planejamento", label: "Planejamento" },
      { href: "/financeiro/recorrencias", label: "Recorrências" },
    ],
  },
  { href: "/clientes", label: "Clientes", icon: "Building2", perm: "clients.view" },
  { href: "/contratos", label: "Contratos", icon: "FileSignature", perm: "contracts.view" },
  { href: "/pessoas", label: "Pessoas", icon: "Users", perm: "people.view" },
  { href: "/equipamentos", label: "Equipamentos", icon: "Camera", perm: "equipment.view" },
  { href: "/ferramentas", label: "Ferramentas e assinaturas", icon: "AppWindow", perm: "subscriptions.view" },
  { href: "/cobrancas", label: "Cobranças e automações", icon: "MessageCircle", perm: "billing.view" },
  { href: "/relatorios", label: "Relatórios", icon: "FileBarChart", perm: "reports.view" },
  { href: "/assistente", label: "Assistente IA", icon: "Sparkles", perm: "ai.use" },
  { href: "/configuracoes", label: "Configurações", icon: "Settings" },
];
