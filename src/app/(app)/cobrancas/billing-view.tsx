"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCheck, ExternalLink, Play, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, Checkbox, Dialog, Field, Input, Notice, Select, Switch, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, DataTable, Money, type Column } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import {
  approveMessages,
  cancelMessages,
  closeHandoff,
  createManualMessage,
  deleteBillingStep,
  editMessageBody,
  markManualSent,
  prepareManualSend,
  retryMessage,
  runBillingNow,
  saveBillingSettings,
  saveBillingStep,
  suggestPersonalization,
} from "@/actions/billing";
import { MESSAGE_STATUS, TONES } from "@/lib/labels";
import { PLACEHOLDERS } from "@/lib/billing/templates";
import { formatDateBR, formatDateTimeBR } from "@/lib/dates";
import type { BillingMessage, BillingSettings, BillingStep } from "@/lib/types";

export interface MsgRow {
  msg: BillingMessage;
  client: string;
  dueDate: string | null;
  open: number | null;
}

export interface BillingPerms {
  manage: boolean;
  approve: boolean;
  ai: boolean;
}

const EDITABLE = ["scheduled", "awaiting_approval", "approved", "handed_off", "failed", "simulated"];

function offsetLabel(offset: number | null) {
  if (offset === null) return "—";
  if (offset === 0) return "No vencimento";
  return offset < 0 ? `${-offset} dia(s) antes` : `${offset} dia(s) após`;
}

// ----------------------------------------------------------------------
// Fila de mensagens
// ----------------------------------------------------------------------
type MessageDateField = "scheduled" | "sent" | "failed" | "created" | "updated";

function messageDate(m: BillingMessage, field: MessageDateField): string | null {
  switch (field) {
    case "sent":
      return m.sent_at ?? m.updated_at;
    case "failed":
      return m.failed_at ?? m.updated_at;
    case "created":
      return m.created_at;
    case "updated":
      return m.updated_at;
    default:
      return m.scheduled_for;
  }
}

export function MessagesTable({
  rows,
  perms,
  mode,
  selectable,
  emptyText,
  dateLabel = "Programada para",
  dateField = "scheduled",
}: {
  rows: MsgRow[];
  perms: BillingPerms;
  mode: BillingSettings["mode"];
  selectable?: boolean;
  emptyText: string;
  dateLabel?: string;
  /** Qual data exibir (string, pois a tabela é usada a partir de componentes de servidor). */
  dateField?: MessageDateField;
}) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const { pending, exec } = useAction();
  const current = rows.find((r) => r.msg.id === openId) ?? null;

  React.useEffect(() => {
    // remove seleções de mensagens que saíram da lista após atualização
    setSelected((s) => new Set([...s].filter((id) => rows.some((r) => r.msg.id === id))));
  }, [rows]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const columns: Column<MsgRow>[] = [
    ...(selectable
      ? [
          {
            key: "sel",
            header: "",
            className: "w-8",
            cell: (r: MsgRow) => (
              <span onClick={(e) => e.stopPropagation()}>
                <Checkbox aria-label="Selecionar" checked={selected.has(r.msg.id)} onChange={() => toggle(r.msg.id)} />
              </span>
            ),
          } satisfies Column<MsgRow>,
        ]
      : []),
    { key: "client", header: "Cliente", cell: (r) => <span className="font-medium">{r.client}</span>, sortValue: (r) => r.client, searchValue: (r) => `${r.client} ${r.msg.step_name ?? ""} ${r.msg.body}` },
    { key: "step", header: "Etapa", cell: (r) => <span>{r.msg.step_name ?? "—"}</span> },
    { key: "due", header: "Vencimento", cell: (r) => formatDateBR(r.dueDate), sortValue: (r) => r.dueDate ?? "" },
    { key: "open", header: "Em aberto", align: "right", cell: (r) => (r.open === null ? "—" : <Money cents={r.open} />), sortValue: (r) => r.open ?? 0 },
    { key: "when", header: dateLabel, cell: (r) => formatDateTimeBR(messageDate(r.msg, dateField)), sortValue: (r) => messageDate(r.msg, dateField) ?? "" },
    {
      key: "status",
      header: "Situação",
      cell: (r) => <Badge tone={MESSAGE_STATUS[r.msg.status].tone}>{MESSAGE_STATUS[r.msg.status].label}</Badge>,
      sortValue: (r) => r.msg.status,
    },
  ];

  const ids = [...selected];
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.msg.id}
        onRowClick={(r) => setOpenId(r.msg.id)}
        searchPlaceholder="Buscar cliente, etapa ou texto..."
        initialSort={{ key: "when", dir: selectable ? "asc" : "desc" }}
        empty={<p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>}
        toolbar={
          selectable && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.msg.id)))}
                disabled={!rows.length}
              >
                {selected.size === rows.length && rows.length ? "Limpar seleção" : "Selecionar todas"}
              </Button>
              {perms.approve && (
                <Button size="sm" disabled={!ids.length} loading={pending} onClick={() => exec(() => approveMessages(ids), () => setSelected(new Set()))}>
                  <CheckCheck className="size-4" /> Aprovar ({ids.length})
                </Button>
              )}
              {(perms.manage || perms.approve) && (
                <Button size="sm" variant="outline" disabled={!ids.length} onClick={() => setCancelOpen(true)}>
                  <X className="size-4" /> Cancelar ({ids.length})
                </Button>
              )}
            </div>
          )
        }
      />
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancelar ${ids.length} mensagem(ns)?`}
        description="As mensagens não serão enviadas. O histórico é preservado."
        reason="required"
        destructive
        loading={pending}
        onConfirm={(reason) =>
          exec(
            () => cancelMessages({ ids, reason }),
            () => {
              setCancelOpen(false);
              setSelected(new Set());
            },
          )
        }
      />
      {current && <MessageDialog key={current.msg.id + current.msg.updated_at} row={current} perms={perms} mode={mode} onClose={() => setOpenId(null)} />}
    </>
  );
}

function MessageDialog({ row, perms, mode, onClose }: { row: MsgRow; perms: BillingPerms; mode: BillingSettings["mode"]; onClose: () => void }) {
  const { msg } = row;
  const { pending, exec } = useAction();
  const [editing, setEditing] = React.useState(false);
  const [body, setBody] = React.useState(msg.body);
  const [suggestion, setSuggestion] = React.useState<{ body: string; personalized: boolean; note?: string } | null>(null);
  const [opened, setOpened] = React.useState(false);
  const [opening, startOpening] = React.useTransition();
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [handoffOpen, setHandoffOpen] = React.useState(false);
  const editable = EDITABLE.includes(msg.status);

  const openWhatsApp = () => {
    // abre a aba já no clique (evita bloqueio de pop-up) e só navega após revalidar o título
    const win = window.open("about:blank", "_blank");
    startOpening(async () => {
      const r = await prepareManualSend(msg.id);
      if (!r.ok || !r.data) {
        win?.close();
        toast.error(r.ok ? "Não foi possível preparar o envio." : r.error);
        return;
      }
      if (win) {
        win.opener = null;
        win.location.href = r.data.url;
      } else {
        window.open(r.data.url, "_blank", "noopener");
      }
      setOpened(true);
    });
  };

  const timeline: Array<[string, string | null]> = [
    ["Criada em", msg.created_at],
    ["Programada para", msg.scheduled_for],
    ["Aprovada em", msg.approved_at],
    ["Enviada em", msg.sent_at],
    ["Entregue em", msg.delivered_at],
    ["Lida em", msg.read_at],
    ["Falhou em", msg.failed_at],
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`${row.client} · ${msg.step_name ?? "Lembrete"}`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={MESSAGE_STATUS[msg.status].tone}>{MESSAGE_STATUS[msg.status].label}</Badge>
          <span>{offsetLabel(msg.offset_days)}</span>
          {row.dueDate && <span>· vencimento {formatDateBR(row.dueDate)}</span>}
          {row.open !== null && (
            <span>
              · em aberto <Money cents={row.open} />
            </span>
          )}
        </span>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {perms.manage && msg.status === "failed" && (
            <Button variant="outline" loading={pending} onClick={() => exec(() => retryMessage(msg.id), onClose)}>
              Recolocar na fila
            </Button>
          )}
          {perms.manage && msg.status === "handed_off" && (
            <Button variant="outline" onClick={() => setHandoffOpen(true)}>
              Concluir atendimento
            </Button>
          )}
          {(perms.manage || perms.approve) && editable && (
            <Button variant="outline" onClick={() => setCancelOpen(true)}>
              Cancelar envio
            </Button>
          )}
          {perms.approve && msg.status === "awaiting_approval" && !editing && (
            <Button loading={pending} onClick={() => exec(() => approveMessages([msg.id]), onClose)}>
              <CheckCheck className="size-4" /> Aprovar envio
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {msg.error && (
          <Notice tone="danger" title="Falha">
            {msg.error}
          </Notice>
        )}
        {msg.cancel_reason && (
          <Notice tone="neutral" title="Motivo do cancelamento">
            {msg.cancel_reason}
          </Notice>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Mensagem{msg.phone ? ` para +${msg.phone}` : " (cliente sem WhatsApp válido)"}</p>
            {perms.manage && editable && !editing && (
              <div className="flex gap-1">
                {perms.ai && (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={pending}
                    onClick={() => exec(() => suggestPersonalization(msg.id), (r) => r.data && setSuggestion(r.data))}
                  >
                    <Sparkles className="size-4" /> Sugerir com IA
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  Editar texto
                </Button>
              </div>
            )}
          </div>
          {editing ? (
            <div className="space-y-2">
              <Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
              <p className="text-xs text-muted-foreground">Valores e datas precisam ser os do título. Expressões como multa, juros, protesto ou desconto são bloqueadas.</p>
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditing(false);
                    setBody(msg.body);
                  }}
                >
                  Descartar
                </Button>
                <Button size="sm" loading={pending} onClick={() => exec(() => editMessageBody({ id: msg.id, body }), () => setEditing(false))}>
                  Salvar texto
                </Button>
              </div>
            </div>
          ) : (
            <p className="whitespace-pre-line rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">{msg.body}</p>
          )}
        </div>

        {suggestion && (
          <div className="rounded-lg border border-brand/40 p-3">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium">
              <Sparkles className="size-3.5" /> Sugestão da IA {suggestion.personalized ? "(validada: mesmos valores e datas)" : ""}
            </p>
            {suggestion.personalized ? (
              <>
                <p className="whitespace-pre-line text-sm">{suggestion.body}</p>
                <div className="mt-2 flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setSuggestion(null)}>
                    Ignorar
                  </Button>
                  <Button
                    size="sm"
                    loading={pending}
                    onClick={() => exec(() => editMessageBody({ id: msg.id, body: suggestion.body }), () => setSuggestion(null))}
                  >
                    Usar este texto
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{suggestion.note ?? "Não foi possível gerar uma sugestão segura."} A mensagem original foi mantida.</p>
            )}
          </div>
        )}

        {perms.approve && editable && msg.status !== "handed_off" && (
          <div className="rounded-lg border p-3">
            <p className="text-sm font-medium">Enviar manualmente pelo WhatsApp</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {mode === "simulation"
                ? "Modo simulação: o sistema não envia mensagens. "
                : "Use quando preferir enviar você mesmo. "}
              O botão abre a conversa com o texto preenchido; o envio é feito por você no WhatsApp. Antes de abrir, o sistema confere se o título continua em aberto e se as regras de horário e frequência são respeitadas.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" loading={opening} onClick={openWhatsApp} disabled={!msg.phone}>
                <ExternalLink className="size-4" /> Abrir conversa no WhatsApp
              </Button>
              {opened && (
                <Button size="sm" loading={pending} onClick={() => exec(() => markManualSent(msg.id), onClose)}>
                  Confirmo que enviei
                </Button>
              )}
            </div>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          {timeline
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd>{formatDateTimeBR(v)}</dd>
              </div>
            ))}
          {msg.attempts > 0 && (
            <div>
              <dt className="text-xs text-muted-foreground">Tentativas</dt>
              <dd>{msg.attempts}</dd>
            </div>
          )}
        </dl>
      </div>
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancelar este envio?"
        reason="required"
        destructive
        loading={pending}
        onConfirm={(reason) => exec(() => cancelMessages({ ids: [msg.id], reason }), onClose)}
      />
      <ConfirmDialog
        open={handoffOpen}
        onClose={() => setHandoffOpen(false)}
        title="Concluir atendimento humano"
        description="Descreva o que foi combinado com o cliente. O registro vai para o histórico do cliente."
        reason="required"
        confirmLabel="Registrar"
        loading={pending}
        onConfirm={(note) => exec(() => closeHandoff({ id: msg.id, note }), onClose)}
      />
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Ações do topo
// ----------------------------------------------------------------------
export function MasterSwitch({ settings, canManage }: { settings: BillingSettings; canManage: boolean }) {
  const { pending, exec } = useAction();
  const [confirm, setConfirm] = React.useState(false);
  const save = (enabled: boolean) => exec(() => saveBillingSettings({ ...settingsInput(settings), enabled }), () => setConfirm(false));
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5">
      <Switch checked={settings.enabled} disabled={!canManage || pending} onCheckedChange={(v) => (v ? setConfirm(true) : save(false))} label="Controle geral das automações" />
      <span className="text-sm">{settings.enabled ? "Automações ativas" : "Automações desativadas"}</span>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Ativar a régua de cobrança?"
        description={
          settings.mode === "simulation"
            ? "Modo simulação: as mensagens serão planejadas e registradas, mas nenhuma será enviada automaticamente. Você poderá enviá-las manualmente pelo WhatsApp."
            : settings.require_approval
              ? "Modo API: as mensagens serão planejadas e só serão enviadas depois da aprovação de alguém autorizado, sempre dentro do horário comercial."
              : "Modo API sem aprovação: as mensagens serão enviadas automaticamente pelo WhatsApp oficial, dentro do horário comercial e das regras de frequência."
        }
        confirmLabel="Ativar"
        loading={pending}
        onConfirm={() => save(true)}
      />
    </div>
  );
}

export function RunNowButton() {
  const { pending, exec } = useAction();
  return (
    <Button variant="outline" loading={pending} onClick={() => exec(() => runBillingNow())}>
      <Play className="size-4" /> Executar régua agora
    </Button>
  );
}

function settingsInput(s: BillingSettings) {
  return {
    enabled: s.enabled,
    mode: s.mode,
    require_approval: s.require_approval,
    business_hours_start: s.business_hours_start.slice(0, 5),
    business_hours_end: s.business_hours_end.slice(0, 5),
    skip_weekends: s.skip_weekends,
    skip_holidays: s.skip_holidays,
    max_messages_per_client_week: s.max_messages_per_client_week,
    min_hours_between_messages: s.min_hours_between_messages,
    tone: s.tone,
    use_ai_personalization: s.use_ai_personalization,
    sender_name: s.sender_name,
  };
}

// ----------------------------------------------------------------------
// Configurações da régua
// ----------------------------------------------------------------------
export function SettingsForm({ settings, canManage, whatsappConfigured, aiConfigured }: { settings: BillingSettings; canManage: boolean; whatsappConfigured: boolean; aiConfigured: boolean }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState(() => settingsInput(settings));
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const disabled = !canManage;
  return (
    <Card>
      <CardHeader title="Regras de envio" description="Valem para todas as mensagens, inclusive as aprovadas manualmente." />
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Modo de envio" hint={whatsappConfigured ? "API oficial do WhatsApp Business configurada no servidor." : "API do WhatsApp não configurada: disponível apenas o modo simulação."}>
            <Select
              disabled={disabled}
              value={f.mode}
              onChange={(e) => set("mode", e.target.value as typeof f.mode)}
              options={[
                { value: "simulation", label: "Simulação (sem envio automático)" },
                ...(whatsappConfigured || f.mode === "api" ? [{ value: "api", label: "API oficial do WhatsApp Business" }] : []),
              ]}
            />
          </Field>
          <Field label="Tom das mensagens">
            <Select disabled={disabled} value={f.tone} onChange={(e) => set("tone", e.target.value as typeof f.tone)} options={Object.entries(TONES).map(([value, label]) => ({ value, label }))} />
          </Field>
          <Field label="Início do horário comercial">
            <Input type="time" disabled={disabled} value={f.business_hours_start} onChange={(e) => set("business_hours_start", e.target.value)} />
          </Field>
          <Field label="Fim do horário comercial">
            <Input type="time" disabled={disabled} value={f.business_hours_end} onChange={(e) => set("business_hours_end", e.target.value)} />
          </Field>
          <Field label="Máximo de mensagens por cliente por semana">
            <Input type="number" min={1} max={14} disabled={disabled} value={f.max_messages_per_client_week} onChange={(e) => set("max_messages_per_client_week", Number(e.target.value))} />
          </Field>
          <Field label="Intervalo mínimo entre mensagens (horas)">
            <Input type="number" min={1} max={336} disabled={disabled} value={f.min_hours_between_messages} onChange={(e) => set("min_hours_between_messages", Number(e.target.value))} />
          </Field>
          <Field label="Nome do remetente (opcional)">
            <Input disabled={disabled} value={f.sender_name ?? ""} onChange={(e) => set("sender_name", e.target.value || null)} placeholder="Equipe financeira" />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["require_approval", "Exigir aprovação manual antes de cada envio"],
              ["skip_weekends", "Não enviar aos sábados e domingos"],
              ["skip_holidays", "Não enviar em feriados"],
              ["use_ai_personalization", aiConfigured ? "Personalizar mensagens com IA (valores e datas preservados)" : "Personalizar com IA (requer ANTHROPIC_API_KEY)"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <Switch checked={f[k]} disabled={disabled || (k === "use_ai_personalization" && !aiConfigured && !f[k])} onCheckedChange={(v) => set(k, v)} label={label} />
              {label}
            </label>
          ))}
        </div>
        {f.mode === "api" && !f.require_approval && (
          <Notice tone="warning" title="Envio automático sem aprovação">
            As mensagens serão enviadas sem revisão humana. Antes de cada envio o sistema confere pagamento, negociação, contestação e opt-out do cliente.
          </Notice>
        )}
        {canManage && (
          <div className="flex justify-end">
            <Button loading={pending} onClick={() => exec(() => saveBillingSettings(f))}>
              Salvar regras
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------
// Etapas da régua
// ----------------------------------------------------------------------
export function StepsEditor({ steps, canManage, mode }: { steps: BillingStep[]; canManage: boolean; mode: BillingSettings["mode"] }) {
  const [editing, setEditing] = React.useState<BillingStep | "new" | null>(null);
  const [removing, setRemoving] = React.useState<BillingStep | null>(null);
  const { pending, exec } = useAction();
  const sorted = [...steps].sort((a, b) => a.offset_days - b.offset_days);
  return (
    <Card>
      <CardHeader
        title="Etapas da régua"
        description="Cada etapa gera no máximo uma mensagem por título. Etapas de atendimento humano não enviam mensagem: avisam a equipe."
        action={
          canManage && (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus className="size-4" /> Nova etapa
            </Button>
          )
        }
      />
      <CardContent>
        <ol className="space-y-3">
          {sorted.map((s) => (
            <li key={s.id} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  <Badge tone="neutral">{offsetLabel(s.offset_days)}</Badge>
                  {s.handoff_to_human && <Badge tone="warning">Atendimento humano</Badge>}
                  {!s.active && <Badge tone="muted">Inativa</Badge>}
                  {mode === "api" && !s.handoff_to_human && !s.wa_template_name && <Badge tone="danger">Sem modelo aprovado na Meta</Badge>}
                </div>
                {canManage && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="ghost" aria-label="Remover etapa" onClick={() => setRemoving(s)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                )}
              </div>
              <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{s.template}</p>
            </li>
          ))}
          {!sorted.length && <p className="text-sm text-muted-foreground">Nenhuma etapa cadastrada.</p>}
        </ol>
      </CardContent>
      {editing && <StepDialog step={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remover a etapa “${removing?.name}”?`}
        description="Mensagens pendentes desta etapa serão canceladas. Mensagens já enviadas continuam no histórico."
        destructive
        confirmLabel="Remover"
        loading={pending}
        onConfirm={() => removing && exec(() => deleteBillingStep(removing.id), () => setRemoving(null))}
      />
    </Card>
  );
}

function StepDialog({ step, onClose }: { step: BillingStep | null; onClose: () => void }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({
    name: step?.name ?? "",
    when: step ? (step.offset_days < 0 ? "before" : step.offset_days === 0 ? "on" : "after") : "after",
    days: step ? Math.abs(step.offset_days) : 3,
    template: step?.template ?? "Olá, [nome]! Tudo bem? Passando para lembrar do pagamento referente a [mês], no valor de [valor], com vencimento em [data].\n\n[dados de pagamento]\n\nSe o pagamento já foi realizado, por favor desconsidere esta mensagem.",
    wa_template_name: step?.wa_template_name ?? "",
    wa_template_language: step?.wa_template_language ?? "pt_BR",
    handoff_to_human: step?.handoff_to_human ?? false,
    active: step?.active ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const offset = f.when === "on" ? 0 : f.when === "before" ? -f.days : f.days;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={step ? "Editar etapa" : "Nova etapa da régua"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              exec(
                () =>
                  saveBillingStep({
                    id: step?.id ?? null,
                    name: f.name,
                    offset_days: offset,
                    template: f.template,
                    wa_template_name: f.wa_template_name.trim() || null,
                    wa_template_language: f.wa_template_language,
                    handoff_to_human: f.handoff_to_human,
                    active: f.active,
                  }),
                onClose,
              )
            }
          >
            Salvar etapa
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Nome" required className="sm:col-span-3">
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Lembrete 3 dias após o vencimento" />
        </Field>
        <Field label="Quando">
          <Select
            value={f.when}
            onChange={(e) => set("when", e.target.value)}
            options={[
              { value: "before", label: "Antes do vencimento" },
              { value: "on", label: "No dia do vencimento" },
              { value: "after", label: "Após o vencimento" },
            ]}
          />
        </Field>
        {f.when !== "on" && (
          <Field label="Dias">
            <Input type="number" min={1} max={f.when === "before" ? 30 : 90} value={f.days} onChange={(e) => set("days", Number(e.target.value))} />
          </Field>
        )}
        <Field label="Mensagem" required className="sm:col-span-3" hint={`Variáveis: ${PLACEHOLDERS.map((p) => p.token).join(" ")}`}>
          <Textarea rows={7} value={f.template} onChange={(e) => set("template", e.target.value)} />
        </Field>
        <Field label="Modelo aprovado na Meta" className="sm:col-span-2" hint="Obrigatório no modo API. Parâmetros do corpo: {{1}} nome, {{2}} data, {{3}} valor, {{4}} mês.">
          <Input value={f.wa_template_name} onChange={(e) => set("wa_template_name", e.target.value)} placeholder="lembrete_vencimento" />
        </Field>
        <Field label="Idioma do modelo">
          <Input value={f.wa_template_language} onChange={(e) => set("wa_template_language", e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <Switch checked={f.handoff_to_human} onCheckedChange={(v) => set("handoff_to_human", v)} label="Encaminhar para atendimento humano" />
          Encaminhar para atendimento humano (não envia mensagem; avisa a equipe)
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <Switch checked={f.active} onCheckedChange={(v) => set("active", v)} label="Etapa ativa" />
          Etapa ativa
        </label>
      </div>
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Inadimplentes
// ----------------------------------------------------------------------
export interface OverdueRow {
  clientId: string;
  client: string;
  titles: Array<{ id: string; description: string; due: string; open: number; days: number }>;
  total: number;
  maxDays: number;
  lastContact: string | null;
  flags: string[];
}

export function OverdueTable({ rows, steps, canManage }: { rows: OverdueRow[]; steps: BillingStep[]; canManage: boolean }) {
  const [target, setTarget] = React.useState<OverdueRow | null>(null);
  const columns: Column<OverdueRow>[] = [
    {
      key: "client",
      header: "Cliente",
      cell: (r) => (
        <Link href={`/clientes/${r.clientId}?aba=cobranca`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
          {r.client}
        </Link>
      ),
      sortValue: (r) => r.client,
      searchValue: (r) => r.client,
    },
    { key: "titles", header: "Títulos", align: "right", cell: (r) => r.titles.length, sortValue: (r) => r.titles.length },
    { key: "total", header: "Em atraso", align: "right", cell: (r) => <Money cents={r.total} />, sortValue: (r) => r.total },
    { key: "days", header: "Maior atraso", align: "right", cell: (r) => `${r.maxDays} dia(s)`, sortValue: (r) => r.maxDays },
    { key: "last", header: "Último lembrete", cell: (r) => formatDateTimeBR(r.lastContact), sortValue: (r) => r.lastContact ?? "" },
    { key: "flags", header: "Situação", cell: (r) => (r.flags.length ? r.flags.map((f) => <Badge key={f} tone="warning" className="mr-1">{f}</Badge>) : <Badge tone="danger">Em atraso</Badge>) },
    ...(canManage
      ? [
          {
            key: "act",
            header: "",
            align: "right" as const,
            cell: (r: OverdueRow) =>
              r.flags.length ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTarget(r);
                  }}
                >
                  Criar lembrete
                </Button>
              ),
          },
        ]
      : []),
  ];
  return (
    <>
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.clientId} initialSort={{ key: "total", dir: "desc" }} empty={<p className="py-8 text-center text-sm text-muted-foreground">Nenhum cliente inadimplente. 🎉</p>} />
      {target && <ManualMessageDialog row={target} steps={steps} onClose={() => setTarget(null)} />}
    </>
  );
}

function ManualMessageDialog({ row, steps, onClose }: { row: OverdueRow; steps: BillingStep[]; onClose: () => void }) {
  const { pending, exec } = useAction();
  const usable = steps.filter((s) => !s.handoff_to_human).sort((a, b) => a.offset_days - b.offset_days);
  const [tx, setTx] = React.useState(row.titles[0]?.id ?? "");
  const [step, setStep] = React.useState(usable.find((s) => s.offset_days > 0)?.id ?? usable[0]?.id ?? "");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Lembrete avulso · ${row.client}`}
      description="A mensagem é gerada a partir do modelo da etapa, com os valores do título, e vai para a fila de aprovação."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={pending} disabled={!tx || !step} onClick={() => exec(() => createManualMessage({ transaction_id: tx, step_id: step }), onClose)}>
            Criar para aprovação
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Título">
          <Select value={tx} onChange={(e) => setTx(e.target.value)} options={row.titles.map((t) => ({ value: t.id, label: `${t.description} · venc. ${formatDateBR(t.due)} · ${t.days} dia(s) de atraso` }))} />
        </Field>
        <Field label="Modelo de mensagem">
          <Select value={step} onChange={(e) => setStep(e.target.value)} options={usable.map((s) => ({ value: s.id, label: s.name }))} />
        </Field>
      </div>
    </Dialog>
  );
}
