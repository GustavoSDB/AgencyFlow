"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BellOff, CheckCheck, CircleAlert, Info, RefreshCw, Settings2, CircleCheck } from "lucide-react";
import { Button, Card, EmptyState } from "@/components/ui/primitives";
import { useAction } from "@/components/finance/transaction-dialogs";
import { markAllNotificationsRead, markNotificationsRead, refreshNotifications } from "@/actions/notifications";
import { formatDateTimeBR } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { NotificationRow } from "@/lib/types";

const ICONS = { info: Info, success: CircleCheck, warning: AlertTriangle, danger: CircleAlert } as const;
const COLORS = { info: "text-info", success: "text-success", warning: "text-warning", danger: "text-danger" } as const;

export function NotificationsToolbar({ hasUnread, canConfigure }: { hasUnread: boolean; canConfigure: boolean }) {
  const { pending, exec } = useAction();
  return (
    <>
      <Button variant="outline" loading={pending} onClick={() => exec(() => refreshNotifications())}>
        <RefreshCw className="size-4" /> Verificar agora
      </Button>
      {hasUnread && (
        <Button variant="outline" loading={pending} onClick={() => exec(() => markAllNotificationsRead())}>
          <CheckCheck className="size-4" /> Marcar todas como lidas
        </Button>
      )}
      {canConfigure && (
        <Link href="/configuracoes?aba=notificacoes" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          <Settings2 className="size-4" /> Preferências
        </Link>
      )}
    </>
  );
}

export function NotificationsList({ rows }: { rows: Array<NotificationRow & { read: boolean }> }) {
  const router = useRouter();
  const { exec } = useAction();
  if (!rows.length) {
    return (
      <Card>
        <EmptyState icon={<BellOff className="size-6" />} title="Nenhuma notificação aqui" description="Quando houver vencimentos, atrasos ou renovações próximas, os alertas aparecem nesta lista." />
      </Card>
    );
  }
  return (
    <Card className="divide-y overflow-hidden">
      {rows.map((n) => {
        const Icon = ICONS[n.severity];
        const open = () => {
          if (!n.read) exec(() => markNotificationsRead([n.id]));
          if (n.link) router.push(n.link);
        };
        return (
          <div key={n.id} className={cn("flex gap-3 px-4 py-3", !n.read && "bg-brand/5")}>
            <Icon className={cn("mt-0.5 size-5 shrink-0", COLORS[n.severity])} aria-hidden />
            <button type="button" onClick={open} className="min-w-0 flex-1 cursor-pointer text-left">
              <p className={cn("text-sm", !n.read && "font-semibold")}>{n.title}</p>
              {n.body && <p className="mt-0.5 text-sm text-muted-foreground">{n.body}</p>}
              <p className="mt-1 text-xs text-muted-foreground">{formatDateTimeBR(n.created_at)}</p>
            </button>
            {!n.read && (
              <Button size="sm" variant="ghost" className="shrink-0" onClick={() => exec(() => markNotificationsRead([n.id]))} aria-label="Marcar como lida">
                <CheckCheck className="size-4" />
              </Button>
            )}
          </div>
        );
      })}
    </Card>
  );
}
