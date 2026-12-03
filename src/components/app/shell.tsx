"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  AppWindow,
  Bell,
  Building2,
  Camera,
  ChevronsLeft,
  ChevronsRight,
  FileBarChart,
  FileSignature,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Monitor,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserRound,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { Button, Input, Select } from "@/components/ui/primitives";
import { refreshSchedules, signOut, switchOrganization } from "@/actions/auth";
import type { NavItem } from "./nav";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Wallet,
  Building2,
  FileSignature,
  Users,
  Camera,
  AppWindow,
  MessageCircle,
  FileBarChart,
  Sparkles,
  Settings,
  UserRound,
};

export interface ShellProps {
  nav: NavItem[];
  appName: string;
  logoUrl: string | null;
  orgId: string;
  organizations: Array<{ id: string; name: string; is_demo: boolean }>;
  isDemo: boolean;
  userName: string;
  userEmail: string | null;
  roleLabel: string;
  unread: number;
  children: React.ReactNode;
}

function NavLinks({ nav, collapsed, onNavigate }: { nav: NavItem[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-0.5 px-2">
      {nav.map((item) => {
        const Icon = ICONS[item.icon] ?? LayoutDashboard;
        const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <div key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              title={collapsed ? item.label : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                active ? "bg-brand/10 font-medium text-brand" : "text-sidebar-foreground hover:bg-muted",
                collapsed && "justify-center px-2",
              )}
            >
              <Icon className="size-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
            {!collapsed && active && item.children && (
              <div className="ml-7 mt-0.5 mb-1 flex flex-col border-l pl-2">
                {item.children.map((c) => (
                  <Link
                    key={c.href}
                    href={c.href}
                    onClick={onNavigate}
                    className={cn(
                      "rounded-md px-2 py-1.5 text-xs transition-colors",
                      pathname === c.href ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {c.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function Brand({ appName, logoUrl, collapsed }: { appName: string; logoUrl: string | null; collapsed: boolean }) {
  return (
    <Link href="/" className={cn("flex h-14 items-center gap-2.5 px-4", collapsed && "justify-center px-2")}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="size-8 rounded-lg object-contain" />
      ) : (
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand text-white">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 17l5-5 4 4 7-8" />
          </svg>
        </div>
      )}
      {!collapsed && <span className="truncate text-sm font-semibold">{appName}</span>}
    </Link>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
  const Icon = !mounted ? Monitor : theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label = !mounted ? "Tema" : theme === "light" ? "Tema claro" : theme === "dark" ? "Tema escuro" : "Tema do sistema";
  return (
    <Button variant="ghost" size="icon" onClick={() => setTheme(next)} aria-label={label} title={label}>
      <Icon />
    </Button>
  );
}

export function AppShell(props: ShellProps) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const router = useRouter();
  const [, start] = React.useTransition();

  React.useEffect(() => {
    setCollapsed(localStorage.getItem("af_sidebar") === "collapsed");
    // gera lançamentos recorrentes previstos uma vez por sessão (idempotente)
    const key = `af_sched_${props.orgId}_${new Date().toDateString()}`;
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      refreshSchedules().then((r) => {
        if (r.ok && r.data?.created) toast.info(`${r.data.created} lançamento(s) previsto(s) gerado(s) automaticamente.`);
      });
    }
  }, [props.orgId]);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("af_sidebar", c ? "expanded" : "collapsed");
      return !c;
    });
  };

  return (
    <div className="flex min-h-screen">
      {/* Sidebar desktop */}
      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-sidebar transition-[width] lg:flex", collapsed ? "w-16" : "w-64")}>
        <Brand appName={props.appName} logoUrl={props.logoUrl} collapsed={collapsed} />
        <div className="flex-1 overflow-y-auto py-2">
          <NavLinks nav={props.nav} collapsed={collapsed} />
        </div>
        <div className="border-t p-2">
          <Button variant="ghost" size="sm" className={cn("w-full", collapsed ? "justify-center" : "justify-start")} onClick={toggle} aria-label={collapsed ? "Expandir menu" : "Recolher menu"}>
            {collapsed ? <ChevronsRight /> : <ChevronsLeft />}
            {!collapsed && "Recolher menu"}
          </Button>
        </div>
      </aside>

      {/* Drawer mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-sidebar shadow-xl">
            <div className="flex items-center justify-between pr-2">
              <Brand appName={props.appName} logoUrl={props.logoUrl} collapsed={false} />
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Fechar menu">
                <X />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto py-2">
              <NavLinks nav={props.nav} collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {props.isDemo && (
          <div className="no-print flex items-center justify-center gap-2 bg-warning/15 px-4 py-1.5 text-xs font-medium text-warning">
            <FlaskConical className="size-3.5" />
            Ambiente de demonstração — dados fictícios, separados dos dados reais da empresa.
          </div>
        )}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu />
          </Button>
          <form
            className="relative max-w-md flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim()) router.push(`/busca?q=${encodeURIComponent(query.trim())}`);
            }}
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar clientes, contratos, pessoas, lançamentos..." className="pl-8" aria-label="Busca global" />
          </form>
          <div className="ml-auto flex items-center gap-1">
            {props.organizations.length > 1 && (
              <Select
                aria-label="Empresa / ambiente"
                className="hidden h-8 w-48 text-xs md:block"
                value={props.orgId}
                onChange={(e) =>
                  start(async () => {
                    const r = await switchOrganization(e.target.value);
                    if (!r.ok) toast.error(r.error);
                    else router.refresh();
                  })
                }
                options={props.organizations.map((o) => ({ value: o.id, label: o.is_demo ? `${o.name} (demonstração)` : o.name }))}
              />
            )}
            <ThemeToggle />
            <Link href="/notificacoes" className="relative inline-flex size-9 items-center justify-center rounded-lg hover:bg-muted" aria-label={`Notificações (${props.unread} não lidas)`}>
              <Bell className="size-4" />
              {props.unread > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
                  {props.unread > 99 ? "99+" : props.unread}
                </span>
              )}
            </Link>
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-muted [&::-webkit-details-marker]:hidden">
                <span className="flex size-7 items-center justify-center rounded-full bg-brand/15 text-xs font-semibold text-brand">{initials(props.userName)}</span>
              </summary>
              <div className="absolute right-0 mt-2 w-60 rounded-xl border bg-card p-2 shadow-lg">
                <div className="px-2 py-1.5">
                  <p className="truncate text-sm font-medium">{props.userName}</p>
                  <p className="truncate text-xs text-muted-foreground">{props.userEmail}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{props.roleLabel}</p>
                </div>
                <div className="my-1 h-px bg-border" />
                <Link href="/configuracoes?aba=conta" className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                  <UserRound className="size-4" /> Minha conta
                </Link>
                <button type="button" onClick={() => start(() => signOut())} className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-danger hover:bg-muted">
                  <LogOut className="size-4" /> Sair
                </button>
              </div>
            </details>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{props.children}</main>
      </div>
    </div>
  );
}
