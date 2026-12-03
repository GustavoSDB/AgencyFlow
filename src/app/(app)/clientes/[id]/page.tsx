import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { financeLookups, txRows } from "@/lib/data/lookups";
import { param, type SearchParams } from "@/lib/page";
import { clientProfitability, contractActiveOn, revenueByClient } from "@/lib/finance/metrics";
import { addMonths, formatDateBR, monthEnd, monthStart } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import { CLIENT_STATUS, CONTRACT_STATUS, MESSAGE_STATUS, PAYMENT_METHODS } from "@/lib/labels";
import { formatDocument, formatPhone } from "@/lib/utils";
import { LinkTabs, PageHeader } from "@/components/ui/data";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import { DocumentsPanel } from "@/components/app/documents";
import { TransactionsTable } from "@/components/finance/transactions-table";
import type { BillingMessage, ClientInteraction, DocumentRow } from "@/lib/types";
import { BillingControls, ClientHeaderActions, InteractionsPanel } from "./client-detail";

export const metadata = { title: "Cliente" };

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const ctx = await requireContext("clients.view");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const client = fctx.clients.find((c) => c.id === id);
  if (!client) notFound();

  const canFinance = ctx.perms.has("finance.view");
  const canBilling = ctx.perms.has("billing.view");
  const [{ data: interactions }, { data: documents }, { data: messages }] = await Promise.all([
    ctx.supabase.from("client_interactions").select("*").eq("client_id", id).order("occurred_at", { ascending: false }).limit(200),
    ctx.supabase.from("documents").select("*").eq("entity_type", "client").eq("entity_id", id).order("created_at", { ascending: false }),
    canBilling
      ? ctx.supabase.from("billing_messages").select("*").eq("client_id", id).order("scheduled_for", { ascending: false }).limit(100)
      : Promise.resolve({ data: [] as BillingMessage[] }),
  ]);

  const tabs = [
    { value: "resumo", label: "Resumo" },
    ...(canFinance ? [{ value: "financeiro", label: "Financeiro" }] : []),
    { value: "contratos", label: "Contratos" },
    { value: "historico", label: "Histórico" },
    { value: "documentos", label: "Documentos" },
    ...(canBilling ? [{ value: "cobranca", label: "Cobrança" }] : []),
  ];
  const tab = tabs.find((t) => t.value === param(sp, "aba"))?.value ?? "resumo";

  const contracts = fctx.contracts.filter((c) => c.client_id === id);
  const activeContracts = contracts.filter((c) => contractActiveOn(c, ctx.today));
  const rows = txRows(fctx, (t) => t.client_id === id);
  const from12 = monthStart(addMonths(ctx.today, -11, 1));
  const to12 = monthEnd(ctx.today);
  const profit = clientProfitability(fctx, from12, to12).find((p) => p.clientId === id);
  const share = revenueByClient(fctx, from12, to12).find((r) => r.clientId === id)?.share ?? 0;
  const received = rows.reduce((a, r) => a + (r.tx.direction === "in" ? r.paid : 0), 0);
  const open = rows.reduce((a, r) => a + (r.tx.direction === "in" ? r.open : 0), 0);
  const overdue = rows.filter((r) => r.status === "overdue" && r.tx.direction === "in").reduce((a, r) => a + r.open, 0);
  const team = fctx.assignments
    .filter((a) => a.client_id === id)
    .map((a) => ({ ...a, name: fctx.people.find((p) => p.id === a.person_id)?.full_name ?? "—" }));
  const manager = fctx.people.find((p) => p.id === client.account_manager_id);
  const st = CLIENT_STATUS[client.status];
  const peopleOptions = fctx.people.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }));
  const segments = [...new Set(fctx.clients.map((c) => c.segment).filter(Boolean) as string[])];

  return (
    <div>
      <PageHeader
        title={client.company_name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st.tone}>{st.label}</Badge>
            {client.billing_paused && <Badge tone="warning">Cobrança suspensa</Badge>}
            {client.negotiation_status === "negotiating" && <Badge tone="info">Em negociação</Badge>}
            {client.negotiation_status === "disputed" && <Badge tone="danger">Contestação</Badge>}
            {client.contact_opt_out && <Badge tone="muted">Sem mensagens (LGPD)</Badge>}
            <Link href="/clientes" className="text-xs text-muted-foreground hover:underline">
              ← Clientes
            </Link>
          </span>
        }
        actions={ctx.perms.has("clients.edit") && <ClientHeaderActions client={client} people={peopleOptions} segments={segments} />}
      />
      <LinkTabs current={tab} tabs={tabs} />

      {tab === "resumo" && (
        <div className="grid gap-6">
          {canFinance && (
            <StatGrid>
              <Stat label="Mensalidade atual" value={formatBRL(activeContracts.reduce((a, c) => a + c.amount_cents, 0))} hint={`${activeContracts.length} contrato(s) recorrente(s) ativo(s)`} />
              <Stat label="% do faturamento (12 meses)" value={formatPct(share)} tone={share > 0.3 ? "warning" : undefined} hint={share > 0.3 ? "Alta concentração de receita" : undefined} />
              <Stat label="Total recebido" value={formatBRL(received)} />
              <Stat label="Em aberto / vencido" value={formatBRL(open)} hint={`Vencido: ${formatBRL(overdue)}`} tone={overdue ? "danger" : undefined} />
              {profit && (
                <>
                  <Stat label="Receita (12 meses)" value={formatBRL(profit.revenue)} />
                  <Stat label="Custos diretos + equipe" value={formatBRL(profit.directCosts + profit.teamCost)} hint={`Equipe alocada: ${formatBRL(profit.teamCost)}`} />
                  <Stat label="Rentabilidade estimada" value={formatBRL(profit.profit)} tone={profit.profit < 0 ? "danger" : "success"} hint={profit.margin === null ? undefined : `Margem ${formatPct(profit.margin)}`} />
                </>
              )}
            </StatGrid>
          )}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Dados cadastrais" />
              <CardContent>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                  {[
                    ["Responsável", client.contact_name],
                    ["CPF/CNPJ", client.document ? formatDocument(client.document) : null],
                    ["WhatsApp", client.whatsapp ? formatPhone(client.whatsapp) : null],
                    ["Telefone", client.phone],
                    ["E-mail", client.email],
                    ["Segmento", client.segment],
                    ["Início", client.start_date ? formatDateBR(client.start_date) : null],
                    ["Encerramento", client.end_date ? formatDateBR(client.end_date) : null],
                    ["Vencimento padrão", client.due_day ? `Dia ${client.due_day}` : null],
                    ["Forma de pagamento", client.payment_method ? PAYMENT_METHODS[client.payment_method] ?? client.payment_method : null],
                    ["Responsável interno", manager?.full_name ?? null],
                    ["Canal preferido", { whatsapp: "WhatsApp", email: "E-mail", phone: "Telefone" }[client.preferred_channel]],
                  ].map(([label, value]) => (
                    <div key={label as string}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="wrap-anywhere">{value || "—"}</dd>
                    </div>
                  ))}
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Endereço</dt>
                    <dd>{client.address || "—"}</dd>
                  </div>
                </dl>
                {client.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{client.notes}</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Equipe e serviços" />
              <CardContent>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Serviços contratados</p>
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {[...new Set(activeContracts.flatMap((c) => c.services))].map((s) => (
                    <Badge key={s} tone="neutral">
                      {s}
                    </Badge>
                  ))}
                  {!activeContracts.length && <span className="text-sm text-muted-foreground">Nenhum contrato ativo.</span>}
                </div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Colaboradores alocados</p>
                {team.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {team.map((t) => (
                      <li key={t.id} className="flex justify-between">
                        <Link href={`/pessoas/${t.person_id}`} className="hover:underline">
                          {t.name}
                          {t.role && <span className="text-muted-foreground"> · {t.role}</span>}
                        </Link>
                        <span className="text-muted-foreground">{t.monthly_hours ? `${t.monthly_hours} h/mês` : ""}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhum colaborador alocado. Associe pela tela de Pessoas.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {tab === "financeiro" && canFinance && (
        <TransactionsTable rows={rows} lookups={financeLookups(fctx)} canEdit={ctx.perms.has("finance.edit")} showDirection defaults={{ direction: "in", client_id: id }} newLabel="Nova receita" />
      )}

      {tab === "contratos" && (
        <Card>
          <CardHeader title="Contratos" action={ctx.perms.has("contracts.edit") && <Link className="text-sm text-brand hover:underline" href={`/contratos?novo=1&cliente=${id}`}>+ Novo contrato</Link>} />
          {contracts.length ? (
            <ul className="divide-y px-5 pb-3">
              {contracts.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <Link href={`/contratos/${c.id}`} className="min-w-0 hover:underline">
                    <p className="font-medium">{c.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.type === "recurring" ? "Recorrente" : "Pontual"} · {formatDateBR(c.start_date)} a {c.end_date ? formatDateBR(c.end_date) : "indeterminado"}
                    </p>
                  </Link>
                  <div className="flex items-center gap-2">
                    <Badge tone={CONTRACT_STATUS[c.status].tone}>{CONTRACT_STATUS[c.status].label}</Badge>
                    {canFinance && <span className="w-28 text-right tabular">{formatBRL(c.amount_cents)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-6 text-sm text-muted-foreground">Nenhum contrato cadastrado.</p>
          )}
        </Card>
      )}

      {tab === "historico" && (
        <InteractionsPanel clientId={id} interactions={(interactions ?? []) as ClientInteraction[]} canEdit={ctx.perms.has("clients.edit") || ctx.perms.has("billing.manage")} canDelete={ctx.perms.has("clients.edit")} today={ctx.today} />
      )}

      {tab === "documentos" && <DocumentsPanel entityType="client" entityId={id} documents={(documents ?? []) as DocumentRow[]} canEdit={ctx.perms.has("clients.edit")} />}

      {tab === "cobranca" && canBilling && (
        <div className="grid gap-6">
          <BillingControls client={client} canEdit={ctx.perms.has("clients.edit") || ctx.perms.has("billing.manage")} />
          <Card>
            <CardHeader title="Mensagens de cobrança" description="Histórico de lembretes programados, enviados e cancelados." />
            {(messages ?? []).length ? (
              <ul className="divide-y px-5 pb-3">
                {((messages ?? []) as BillingMessage[]).map((m) => (
                  <li key={m.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{m.step_name ?? "Mensagem"}</span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {formatDateBR(m.scheduled_for.slice(0, 10))}
                        <Badge tone={MESSAGE_STATUS[m.status].tone}>{MESSAGE_STATUS[m.status].label}</Badge>
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-muted-foreground">{m.body}</p>
                    {(m.error || m.cancel_reason) && <p className="mt-1 text-xs text-danger">{m.error ?? m.cancel_reason}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-6 text-sm text-muted-foreground">Nenhuma mensagem registrada.</p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
