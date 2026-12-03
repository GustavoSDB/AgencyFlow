import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { loadFinanceContext } from "@/lib/data/dataset";
import { financeLookups, txRows } from "@/lib/data/lookups";
import { addDays, diffDays, formatDateBR, formatDateTimeBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { CONTRACT_STATUS, PAYMENT_METHODS } from "@/lib/labels";
import { PageHeader } from "@/components/ui/data";
import { Badge, Card, CardContent, CardHeader, Notice } from "@/components/ui/primitives";
import { Stat, StatGrid } from "@/components/app/stat";
import { DocumentsPanel } from "@/components/app/documents";
import { TransactionsTable } from "@/components/finance/transactions-table";
import type { ContractEvent, DocumentRow } from "@/lib/types";
import { ContractActions } from "./contract-actions";

export const metadata = { title: "Contrato" };

const EVENT_LABELS: Record<ContractEvent["type"], string> = {
  created: "Cadastro",
  amendment: "Aditivo",
  adjustment: "Reajuste",
  renewal: "Renovação",
  value_change: "Alteração de valor",
  status_change: "Situação",
  cancellation: "Cancelamento",
};

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext("contracts.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const fctx = await loadFinanceContext(ctx.supabase, ctx.org.id, ctx.today);
  const c = fctx.contracts.find((k) => k.id === id);
  if (!c) notFound();
  const client = fctx.clients.find((k) => k.id === c.client_id);
  const [{ data: events }, { data: documents }] = await Promise.all([
    ctx.supabase.from("contract_events").select("*").eq("contract_id", id).order("created_at", { ascending: false }),
    ctx.supabase.from("documents").select("*").eq("entity_type", "contract").eq("entity_id", id).order("created_at", { ascending: false }),
  ]);
  const canFinance = ctx.perms.has("finance.view");
  const canEdit = ctx.perms.has("contracts.edit");
  const rows = txRows(fctx, (t) => t.contract_id === id);
  const received = rows.reduce((a, r) => a + r.paid, 0);
  const open = rows.reduce((a, r) => a + r.open, 0);
  const overdue = rows.filter((r) => r.status === "overdue").reduce((a, r) => a + r.open, 0);
  const st = CONTRACT_STATUS[c.status];
  const daysToEnd = c.end_date ? diffDays(c.end_date, ctx.today) : null;
  const daysToAdjust = c.next_adjustment_date ? diffDays(c.next_adjustment_date, ctx.today) : null;
  const showValues = canFinance || canEdit;

  return (
    <div>
      <PageHeader
        title={c.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st.tone}>{st.label}</Badge>
            <Link href={`/clientes/${c.client_id}`} className="hover:underline">
              {client?.company_name ?? "Cliente"}
            </Link>
            <span>·</span>
            <span>{c.type === "recurring" ? "Recorrente" : `Pontual em ${c.installments} parcela(s)`}</span>
          </span>
        }
        actions={
          canEdit && (
            <ContractActions
              contract={c}
              today={ctx.today}
              clients={fctx.clients.map((k) => ({ id: k.id, name: k.company_name, due_day: k.due_day, payment_method: k.payment_method }))}
              categories={fctx.categories.filter((k) => k.kind === "in" && k.active && !k.is_pass_through).map((k) => ({ id: k.id, name: k.name }))}
              accounts={fctx.accounts.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
            />
          )
        }
      />

      <div className="mb-6 grid gap-3">
        {c.status === "active" && daysToEnd !== null && daysToEnd >= 0 && daysToEnd <= c.renewal_notice_days && (
          <Notice tone="warning" title={`O contrato termina em ${daysToEnd} dia(s) — ${formatDateBR(c.end_date)}`}>
            {c.auto_renew ? "Renovação automática ativada: será prorrogado por 12 meses." : "Avalie a renovação com o cliente."}
          </Notice>
        )}
        {c.status === "active" && daysToAdjust !== null && daysToAdjust <= 30 && (
          <Notice tone="info" title={daysToAdjust < 0 ? "Reajuste atrasado" : `Reajuste previsto em ${daysToAdjust} dia(s)`}>
            Índice: {c.adjustment_index ?? "não definido"} · data prevista {formatDateBR(c.next_adjustment_date)}. Use “Reajustar” para aplicar o novo valor às mensalidades futuras.
          </Notice>
        )}
      </div>

      {showValues && (
        <StatGrid className="mb-6">
          <Stat label={c.type === "recurring" ? "Valor mensal" : "Valor total"} value={formatBRL(c.amount_cents)} />
          {canFinance && <Stat label="Recebido" value={formatBRL(received)} />}
          {canFinance && <Stat label="Em aberto" value={formatBRL(open)} hint={overdue ? `Vencido: ${formatBRL(overdue)}` : undefined} tone={overdue ? "danger" : undefined} />}
          <Stat label="Vigência" value={c.end_date ? formatDateBR(c.end_date) : "Indeterminada"} hint={`Desde ${formatDateBR(c.start_date)}`} />
        </StatGrid>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid gap-6">
          {canFinance && (
            <TransactionsTable
              title="Cobranças do contrato"
              rows={rows}
              lookups={financeLookups(fctx)}
              canEdit={ctx.perms.has("finance.edit")}
              defaults={{ direction: "in", client_id: c.client_id, contract_id: c.id, description: c.title }}
              newLabel="Cobrança avulsa"
              compact
            />
          )}
          <DocumentsPanel entityType="contract" entityId={id} documents={(documents ?? []) as DocumentRow[]} canEdit={canEdit} title="Contrato assinado e anexos" defaultKind="contract" />
        </div>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader title="Condições" />
            <CardContent>
              <dl className="space-y-2.5 text-sm">
                {[
                  ["Vencimento", `Dia ${c.due_day}`],
                  ["Forma de pagamento", c.payment_method ? PAYMENT_METHODS[c.payment_method] ?? c.payment_method : "—"],
                  ["Cobranças a partir de", c.billing_start_date ? formatDateBR(c.billing_start_date) : formatDateBR(c.start_date)],
                  ["Índice de reajuste", c.adjustment_index ?? "—"],
                  ["Próximo reajuste", c.next_adjustment_date ? formatDateBR(c.next_adjustment_date) : "—"],
                  ["Renovação automática", c.auto_renew ? "Sim (12 meses)" : "Não"],
                  ["Aviso de renovação", `${c.renewal_notice_days} dias antes (${c.end_date ? formatDateBR(addDays(c.end_date, -c.renewal_notice_days)) : "—"})`],
                  ...(c.canceled_at ? [["Cancelado em", `${formatDateBR(c.canceled_at)} — ${c.cancel_reason ?? ""}`]] : []),
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right">{v}</dd>
                  </div>
                ))}
              </dl>
              {c.services.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {c.services.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                </div>
              )}
              {c.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{c.notes}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Histórico de alterações" />
            <CardContent>
              <ol className="relative space-y-4 border-l pl-5">
                {((events ?? []) as ContractEvent[]).map((e) => (
                  <li key={e.id} className="relative text-sm">
                    <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-background bg-brand" />
                    <p className="font-medium">{EVENT_LABELS[e.type]}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTimeBR(e.created_at)}
                      {e.effective_date && ` · vigência ${formatDateBR(e.effective_date)}`}
                    </p>
                    {e.description && <p className="mt-1">{e.description}</p>}
                    {showValues && e.old_amount_cents !== null && e.new_amount_cents !== null && (
                      <p className="text-xs text-muted-foreground">
                        {formatBRL(e.old_amount_cents)} → {formatBRL(e.new_amount_cents)}
                      </p>
                    )}
                    {e.new_end_date && (
                      <p className="text-xs text-muted-foreground">
                        Término: {e.old_end_date ? formatDateBR(e.old_end_date) : "—"} → {formatDateBR(e.new_end_date)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
