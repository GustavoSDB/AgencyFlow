import { requireContext } from "@/lib/auth/context";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { AppShell } from "@/components/app/shell";
import { NAV } from "@/components/app/nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const nav = NAV.filter((item) => !item.perm || ctx.perms.has(item.perm));
  if (!ctx.perms.has("people.view")) {
    nav.splice(nav.length - 1, 0, { href: "/minha-area", label: "Minha área", icon: "UserRound" });
  }

  const [{ data: recent }, { data: reads }] = await Promise.all([
    ctx.supabase.from("notifications").select("id").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(200),
    ctx.supabase.from("notification_reads").select("notification_id").eq("user_id", ctx.user.id),
  ]);
  const readSet = new Set((reads ?? []).map((r) => r.notification_id));
  const unread = (recent ?? []).filter((n) => !readSet.has(n.id)).length;
  const brand = /^#[0-9a-f]{6}$/i.test(ctx.org.primary_color) ? ctx.org.primary_color : "#059669";

  return (
    <>
      {brand.toLowerCase() !== "#059669" && <style>{`:root{--brand:${brand}} .dark{--brand:${brand}}`}</style>}
      <AppShell
        nav={nav}
        appName={ctx.org.app_name || "AgencyFlow"}
        logoUrl={ctx.org.logo_url}
        orgId={ctx.org.id}
        organizations={ctx.organizations}
        isDemo={ctx.org.is_demo}
        userName={ctx.profile.full_name ?? ctx.user.email ?? "Usuário"}
        userEmail={ctx.user.email}
        roleLabel={`${ROLE_LABELS[ctx.membership.role]} · ${ctx.org.name}`}
        unread={unread}
      >
        {children}
      </AppShell>
    </>
  );
}
