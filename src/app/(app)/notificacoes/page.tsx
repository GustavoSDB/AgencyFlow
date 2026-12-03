import { requireContext } from "@/lib/auth/context";
import { param, type SearchParams } from "@/lib/page";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import type { NotificationRow } from "@/lib/types";
import { NotificationsList, NotificationsToolbar } from "./notifications-view";

export const metadata = { title: "Notificações" };

export default async function NotificationsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const [{ data }, { data: reads }] = await Promise.all([
    ctx.supabase.from("notifications").select("*").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(500),
    ctx.supabase.from("notification_reads").select("notification_id").eq("user_id", ctx.user.id),
  ]);
  const readSet = new Set((reads ?? []).map((r: { notification_id: string }) => r.notification_id));
  const all = ((data ?? []) as NotificationRow[]).map((n) => ({ ...n, read: readSet.has(n.id) }));
  const unread = all.filter((n) => !n.read);
  const critical = all.filter((n) => n.severity === "danger" && !n.read);
  const tab = ["nao-lidas", "criticas", "todas"].includes(param(sp, "aba") ?? "") ? param(sp, "aba")! : "nao-lidas";
  const rows = tab === "todas" ? all : tab === "criticas" ? critical : unread;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Notificações"
        description="Alertas de vencimentos, inadimplência, renovações, manutenções, saldo e cobranças. Você vê apenas o que sua função permite."
        actions={<NotificationsToolbar hasUnread={unread.length > 0} canConfigure={ctx.perms.has("settings.manage")} />}
      />
      <LinkTabs
        current={tab}
        tabs={[
          { value: "nao-lidas", label: "Não lidas", count: unread.length },
          { value: "criticas", label: "Críticas", count: critical.length },
          { value: "todas", label: "Todas", count: all.length },
        ]}
      />
      <NotificationsList rows={rows} />
    </div>
  );
}
