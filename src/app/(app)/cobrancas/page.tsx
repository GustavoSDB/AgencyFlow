import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listOrg, selectAll } from "@/lib/data/fetch";
import { buildLedger, type LedgerEntry } from "@/lib/finance/ledger";
import { clientBlockReason } from "@/lib/billing/engine";
import { isWhatsAppConfigured } from "@/lib/billing/whatsapp";
import { isAIConfigured } from "@/lib/ai/assistant";
import { addDays, formatDateBR, monthStart } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { param, type SearchParams } from "@/lib/page";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import { Badge, Card, CardContent, CardHeader, Notice } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import type { BillingMessage, BillingSettings, BillingStep, Client, Settlement, Transaction } from "@/lib/types";
import { MasterSwitch, MessagesTable, OverdueTable, RunNowButton, SettingsForm, StepsEditor, type MsgRow, type OverdueRow } from "./billing-view";

export const metadata = { title: "Cobranças" };

const SENT = ["sent", "delivered", "read", "manual_sent"];

export default async function BillingPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext("billing.view");
  const sp = await searchParams;
  const canFinance = ctx.perms.has("finance.view");
  const since = addDays(ctx.today, -365);

  const [settingsRes, steps, clients, messages, transactions] = await Promise.all([
    ctx.supabase.from("billing_settings").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    listOrg<BillingStep>(ctx.supabase, "billing_steps", ctx.org.id, "offset_days"),
    listOrg<Client>(ctx.supabase, "clients", ctx.org.id, "company_name"),
    selectAll<BillingMessage>((from, to) =>
      ctx.supabase.from("billing_messages").select("*").eq("org_id", ctx.org.id).gte("created_at", since).order("created_at", { ascending: false }).range(from, to),
    ),
    canFinance
      ? selectAll<Transaction>((from, to) =>
          ctx.supabase.from("transactions").select("*").eq("org_id", ctx.org.id).eq("direction", "in").not("client_id", "is", null).gte("due_date", addDays(since, -365)).range(from, to),
        )
      : Promise.resolve([] as Transaction[]),
  ]);
  const settlements = transactions.length
    ? await selectAll<Settlement>((from, to) =>
        ctx.supabase.from("settlements").select("*").eq("org_id", ctx.org.id).gte("paid_at", addDays(since, -365)).range(from, to),
      )
    : [];
  const settings = settingsRes.data as BillingSettings | null;
  if (!settings) {
    return (
      <div>
        <PageHeader title="Cobranças" />
        <Notice tone="warning">As configurações de cobrança desta organização ainda não foram criadas.</Notice>
      </div>
    );
  }

  const ledger = buildLedger(transactions, settlements, ctx.today);
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const perms = { manage: ctx.perms.has("billing.manage"), approve: ctx.perms.has("billing.approve"), ai: ctx.perms.has("ai.use") && isAIConfigured() };
  const toRow = (m: BillingMessage): MsgRow => {
    const e = ledger.get(m.transaction_id);
    return { msg: m, client: clientMap.get(m.client_id)?.company_name ?? "—", dueDate: e?.tx.due_date ?? null, open: e ? e.open : null };
  };
  const by = (...statuses: string[]) => messages.filter((m) => statuses.includes(m.status)).map(toRow);

  const awaiting = by("awaiting_approval");
  const scheduled = by("scheduled", "approved", "sending");
  const sent = by("sent", "delivered", "read", "manual_sent", "simulated");
  const failed = by("failed");
  const handoff = by("handed_off");

  // inadimplentes
  const lastContact = new Map<string, string>();
  for (const m of messages) if (SENT.includes(m.status) && m.sent_at && (!lastContact.get(m.client_id) || m.sent_at > lastContact.get(m.client_id)!)) lastContact.set(m.client_id, m.sent_at);
  const overdueByClient = new Map<string, LedgerEntry[]>();
  for (const e of ledger.values()) {
    if (e.status !== "overdue" || e.open <= 0 || !e.tx.client_id) continue;
    const list = overdueByClient.get(e.tx.client_id) ?? [];
    list.push(e);
    overdueByClient.set(e.tx.client_id, list);
  }
  const overdueRows: OverdueRow[] = [...overdueByClient.entries()].map(([clientId, list]) => {
    const c = clientMap.get(clientId);
    const flags: string[] = [];
    if (c?.negotiation_status === "negotiating") flags.push("Em negociação");
    if (c?.negotiation_status === "disputed") flags.push("Contestação");
    if (c?.billing_paused) flags.push("Cobrança suspensa");
    if (c?.contact_opt_out) flags.push("Opt-out");
    const sorted = list.sort((a, b) => a.tx.due_date.localeCompare(b.tx.due_date));
    return {
      clientId,
      client: c?.company_name ?? "—",
      titles: sorted.map((e) => ({ id: e.tx.id, description: e.tx.description, due: e.tx.due_date, open: e.open, days: e.daysOverdue })),
      total: list.reduce((a, e) => a + e.open, 0),
      maxDays: Math.max(...list.map((e) => e.daysOverdue)),
      lastContact: lastContact.get(clientId) ?? null,
      flags,
    };
  });
  const overdueTotal = overdueRows.reduce((a, r) => a + r.total, 0);

  // recuperados: títulos quitados depois de pelo menos um lembrete
  const firstReminder = new Map<string, string>();
  for (const m of messages) {
    if (!SENT.includes(m.status) || !m.sent_at) continue;
    const at = m.sent_at.slice(0, 10);
    if (!firstReminder.get(m.transaction_id) || at < firstReminder.get(m.transaction_id)!) firstReminder.set(m.transaction_id, at);
  }
  const recovered = [...firstReminder.entries()]
    .map(([txId, at]) => ({ e: ledger.get(txId), at }))
    .filter((x): x is { e: LedgerEntry; at: string } => !!x.e && x.e.status === "paid" && !!x.e.lastPaidAt && x.e.lastPaidAt >= x.at)
    .sort((a, b) => b.e.lastPaidAt!.localeCompare(a.e.lastPaidAt!));
  const monthFrom = monthStart(ctx.today);
  const recoveredMonth = recovered.filter((r) => r.e.lastPaidAt! >= monthFrom).reduce((a, r) => a + r.e.paid, 0);
  const remindedTitles = firstReminder.size;
  const recoveryRate = remindedTitles ? recovered.length / remindedTitles : 0;
  const sentMonth = messages.filter((m) => SENT.includes(m.status) && m.sent_at && m.sent_at.slice(0, 10) >= monthFrom).length;

  const negotiation = clients.filter((c) => c.negotiation_status !== "none" || c.billing_paused || c.contact_opt_out);

  const tabs = [
    { value: "visao", label: "Visão geral" },
    { value: "aprovacao", label: "Aguardando aprovação", count: awaiting.length },
    { value: "programadas", label: "Programadas", count: scheduled.length },
    { value: "enviadas", label: "Enviadas", count: sent.length },
    { value: "falhas", label: "Falhas", count: failed.length },
    { value: "atendimento", label: "Atendimento humano", count: handoff.length },
    { value: "inadimplentes", label: "Inadimplentes", count: overdueRows.length },
    { value: "negociacao", label: "Negociação", count: negotiation.length },
    { value: "recuperados", label: "Recuperados", count: recovered.length },
    { value: "historico", label: "Histórico" },
    { value: "regua", label: "Configurar régua" },
  ];
  const tab = tabs.find((t) => t.value === param(sp, "aba"))?.value ?? "visao";
  const whatsappConfigured = isWhatsAppConfigured();

  return (
    <div>
      <PageHeader
        title="Cobranças"
        description="Régua de lembretes pelo WhatsApp com aprovação, horário comercial, limite de frequência e verificação do pagamento antes de cada envio."
        actions={
          <>
            <MasterSwitch settings={settings} canManage={perms.manage} />
            {perms.manage && settings.enabled && <RunNowButton />}
          </>
        }
      />
      <div className="mb-4 grid gap-3">
        {settings.mode === "simulation" ? (
          <Notice tone="info" title="Modo simulação — nenhuma mensagem é enviada automaticamente">
            {whatsappConfigured
              ? "A API oficial está configurada, mas a régua está em simulação. "
              : "A API oficial do WhatsApp Business ainda não foi configurada. "}
            As mensagens são planejadas e registradas; para enviar, abra a mensagem e use “Abrir conversa no WhatsApp”: a conversa abre com o texto preenchido e o envio é feito por você.
          </Notice>
        ) : (
          <Notice tone={settings.require_approval ? "info" : "warning"} title="Modo API oficial do WhatsApp Business">
            {settings.require_approval
              ? "Mensagens só são enviadas depois de aprovadas por alguém autorizado."
              : "Mensagens são enviadas automaticamente, dentro do horário comercial e das regras de frequência."}{" "}
            Mensagens iniciadas pela empresa usam modelos aprovados pela Meta.
          </Notice>
        )}
        {!settings.enabled && (
          <Notice tone="warning" title="Automações desativadas">
            Nenhuma mensagem é planejada ou processada enquanto o controle geral estiver desligado. Mensagens pendentes ficam retidas.
          </Notice>
        )}
        {!canFinance && (
          <Notice tone="neutral">Valores em aberto e inadimplência dependem da permissão de visualizar o financeiro.</Notice>
        )}
      </div>

      <LinkTabs tabs={tabs} current={tab} />

      {tab === "visao" && (
        <div className="grid gap-6">
          <StatGrid>
            <Stat label="Inadimplência" value={formatBRL(overdueTotal)} tone={overdueTotal ? "danger" : undefined} hint={`${overdueRows.length} cliente(s) com títulos vencidos`} href="/cobrancas?aba=inadimplentes" />
            <Stat label="Aguardando aprovação" value={awaiting.length} tone={awaiting.length ? "warning" : undefined} href="/cobrancas?aba=aprovacao" />
            <Stat label="Lembretes enviados no mês" value={sentMonth} hint={failed.length ? `${failed.length} falha(s)` : undefined} />
            <Stat label="Recuperado no mês" value={formatBRL(recoveredMonth)} hint={remindedTitles ? `Taxa de recuperação: ${(recoveryRate * 100).toFixed(0)}% dos títulos lembrados` : undefined} tone="success" />
          </StatGrid>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Próximos envios" description="Mensagens programadas, aprovadas ou aguardando aprovação." />
              <CardContent>
                <ul className="divide-y text-sm">
                  {[...awaiting, ...scheduled]
                    .sort((a, b) => a.msg.scheduled_for.localeCompare(b.msg.scheduled_for))
                    .slice(0, 8)
                    .map((r) => (
                      <li key={r.msg.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="min-w-0 truncate">
                          <strong>{r.client}</strong> · {r.msg.step_name}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{formatDateBR(r.msg.scheduled_for.slice(0, 10))}</span>
                      </li>
                    ))}
                  {!awaiting.length && !scheduled.length && <li className="py-2 text-muted-foreground">Nada programado.</li>}
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Regras de segurança ativas" />
              <CardContent>
                <ul className="space-y-1.5 text-sm">
                  <li>• Envio apenas entre {settings.business_hours_start.slice(0, 5)} e {settings.business_hours_end.slice(0, 5)}{settings.skip_weekends ? ", em dias úteis" : ""}{settings.skip_holidays ? ", exceto feriados" : ""}.</li>
                  <li>• No máximo {settings.max_messages_per_client_week} mensagem(ns) por cliente por semana, com intervalo mínimo de {settings.min_hours_between_messages}h.</li>
                  <li>• Pagamento, negociação, contestação, suspensão ou opt-out cancelam o envio automaticamente.</li>
                  <li>• Uma única mensagem por título e etapa (sem duplicidade).</li>
                  <li>• {settings.require_approval ? "Cada envio exige aprovação manual." : "Envios sem aprovação manual."}</li>
                  <li>• IA {settings.use_ai_personalization ? "personaliza o texto sem alterar valores, datas ou condições." : "desativada para as mensagens."}</li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {tab === "aprovacao" && (
        <MessagesTable rows={awaiting} perms={perms} mode={settings.mode} selectable emptyText="Nenhuma mensagem aguardando aprovação." />
      )}
      {tab === "programadas" && (
        <MessagesTable rows={scheduled} perms={perms} mode={settings.mode} selectable={perms.manage || perms.approve} emptyText="Nenhuma mensagem programada." />
      )}
      {tab === "enviadas" && (
        <MessagesTable rows={sent} perms={perms} mode={settings.mode} dateLabel="Enviada em" dateField="sent" emptyText="Nenhuma mensagem enviada ainda." />
      )}
      {tab === "falhas" && (
        <MessagesTable rows={failed} perms={perms} mode={settings.mode} dateLabel="Falhou em" dateField="failed" emptyText="Nenhuma falha. Tudo certo!" />
      )}
      {tab === "atendimento" && (
        <MessagesTable rows={handoff} perms={perms} mode={settings.mode} dateLabel="Encaminhada em" dateField="created" emptyText="Nenhuma situação aguardando atendimento humano." />
      )}
      {tab === "inadimplentes" && <OverdueTable rows={overdueRows} steps={steps} canManage={perms.manage} />}
      {tab === "negociacao" && (
        <Card>
          <CardHeader title="Clientes fora da régua automática" description="Negociação, contestação, cobrança suspensa ou opt-out. Gerencie no cadastro do cliente." />
          <CardContent>
            <ul className="divide-y text-sm">
              {negotiation.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <Link href={`/clientes/${c.id}?aba=cobranca`} className="font-medium hover:underline">
                    {c.company_name}
                  </Link>
                  <span className="flex items-center gap-2">
                    <Badge tone="warning">{clientBlockReason(c) ?? "Restrição de contato"}</Badge>
                    {overdueByClient.get(c.id) && <span className="text-xs text-muted-foreground">{formatBRL(overdueRows.find((r) => r.clientId === c.id)?.total ?? 0)} vencido</span>}
                  </span>
                </li>
              ))}
              {!negotiation.length && <li className="py-2 text-muted-foreground">Nenhum cliente em negociação ou com cobrança suspensa.</li>}
            </ul>
          </CardContent>
        </Card>
      )}
      {tab === "recuperados" && (
        <Card>
          <CardHeader title="Valores recuperados" description="Títulos quitados depois de pelo menos um lembrete." />
          <CardContent>
            <ul className="divide-y text-sm">
              {recovered.slice(0, 200).map(({ e, at }) => (
                <li key={e.tx.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <strong>{clientMap.get(e.tx.client_id!)?.company_name}</strong> · {e.tx.description}
                    <span className="text-muted-foreground"> · lembrete em {formatDateBR(at)}, pago em {formatDateBR(e.lastPaidAt)}</span>
                  </span>
                  <span className="tabular font-medium">{formatBRL(e.paid)}</span>
                </li>
              ))}
              {!recovered.length && <li className="py-2 text-muted-foreground">Nenhum valor recuperado após lembretes ainda.</li>}
            </ul>
          </CardContent>
        </Card>
      )}
      {tab === "historico" && (
        <MessagesTable rows={messages.map(toRow)} perms={perms} mode={settings.mode} dateLabel="Atualizada em" dateField="updated" emptyText="Nenhuma mensagem nos últimos 12 meses." />
      )}
      {tab === "regua" && (
        <div className="grid gap-6 xl:grid-cols-2">
          <StepsEditor steps={steps} canManage={perms.manage} mode={settings.mode} />
          <div className="grid content-start gap-6">
            <SettingsForm settings={settings} canManage={perms.manage} whatsappConfigured={whatsappConfigured} aiConfigured={isAIConfigured()} />
            <Notice tone="info" title="Dados de pagamento">
              O texto de [dados de pagamento] (PIX, conta, link) é definido em{" "}
              <Link href="/configuracoes?aba=empresa" className="underline">
                Configurações › Empresa
              </Link>
              .
            </Notice>
          </div>
        </div>
      )}
    </div>
  );
}
