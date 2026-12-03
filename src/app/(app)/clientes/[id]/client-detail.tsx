"use client";

import * as React from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { ClientDialog } from "@/components/clients/client-form";
import { useAction } from "@/components/finance/transaction-dialogs";
import { addInteraction, deleteInteraction, updateClientBilling } from "@/actions/clients";
import { formatDateTimeBR } from "@/lib/dates";
import type { Client, ClientInteraction } from "@/lib/types";

export function ClientHeaderActions({ client, people, segments }: { client: Client; people: Array<{ id: string; name: string }>; segments: string[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil /> Editar cadastro
      </Button>
      <ClientDialog open={open} onClose={() => setOpen(false)} editing={client} people={people} segments={segments} />
    </>
  );
}

const TYPES: Record<string, string> = {
  note: "Anotação",
  call: "Ligação",
  meeting: "Reunião",
  email: "E-mail",
  whatsapp: "WhatsApp",
  billing: "Cobrança",
  system: "Sistema",
};

export function InteractionsPanel({
  clientId,
  interactions,
  canEdit,
  canDelete,
  today,
}: {
  clientId: string;
  interactions: ClientInteraction[];
  canEdit: boolean;
  canDelete: boolean;
  today: string;
}) {
  const { pending, exec } = useAction();
  const [type, setType] = React.useState("note");
  const [content, setContent] = React.useState("");
  const [date, setDate] = React.useState(today);
  return (
    <Card>
      <CardHeader title="Histórico de relacionamento" description="Anotações, reuniões, ligações, negociações e eventos automáticos." />
      <CardContent>
        {canEdit && (
          <div className="mb-5 grid gap-3 rounded-lg border p-3 sm:grid-cols-[10rem_10rem_1fr_auto] sm:items-end">
            <Field label="Tipo">
              <Select value={type} onChange={(e) => setType(e.target.value)} options={Object.entries(TYPES).filter(([k]) => k !== "system").map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Data">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Registro">
              <Textarea rows={1} value={content} onChange={(e) => setContent(e.target.value)} placeholder="O que aconteceu?" />
            </Field>
            <Button
              loading={pending}
              disabled={content.trim().length < 2}
              onClick={() => exec(() => addInteraction({ client_id: clientId, type: type as "note", content, occurred_at: date }), () => setContent(""))}
            >
              Registrar
            </Button>
          </div>
        )}
        {interactions.length ? (
          <ol className="relative space-y-4 border-l pl-5">
            {interactions.map((i) => (
              <li key={i.id} className="relative">
                <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-background bg-brand" />
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Badge tone={i.type === "system" ? "muted" : i.type === "billing" ? "warning" : "neutral"}>{TYPES[i.type] ?? i.type}</Badge>
                    {formatDateTimeBR(i.occurred_at)}
                  </span>
                  {canDelete && i.type !== "system" && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remover registro" onClick={() => exec(() => deleteInteraction(i.id))}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-line text-sm">{i.content}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum registro ainda.</p>
        )}
      </CardContent>
    </Card>
  );
}

export function BillingControls({ client, canEdit }: { client: Client; canEdit: boolean }) {
  const { pending, exec } = useAction();
  const [f, setF] = React.useState({
    billing_paused: client.billing_paused,
    billing_pause_reason: client.billing_pause_reason ?? "",
    negotiation_status: client.negotiation_status,
    contact_opt_out: client.contact_opt_out,
  });
  React.useEffect(() => {
    setF({
      billing_paused: client.billing_paused,
      billing_pause_reason: client.billing_pause_reason ?? "",
      negotiation_status: client.negotiation_status,
      contact_opt_out: client.contact_opt_out,
    });
  }, [client]);
  return (
    <Card>
      <CardHeader
        title="Controles da cobrança automática"
        description="Clientes em negociação, contestação, com cobrança suspensa ou que pediram para não receber mensagens nunca recebem lembretes automáticos."
      />
      <CardContent>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox disabled={!canEdit} checked={f.billing_paused} onChange={(e) => setF({ ...f, billing_paused: e.target.checked })} />
            Suspender cobrança automática deste cliente
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox disabled={!canEdit} checked={f.contact_opt_out} onChange={(e) => setF({ ...f, contact_opt_out: e.target.checked })} />
            Cliente pediu para não receber mensagens (LGPD)
          </label>
          {f.billing_paused && (
            <Field label="Motivo da suspensão" className="sm:col-span-2">
              <Input disabled={!canEdit} value={f.billing_pause_reason} onChange={(e) => setF({ ...f, billing_pause_reason: e.target.value })} />
            </Field>
          )}
          <Field label="Negociação">
            <Select
              disabled={!canEdit}
              value={f.negotiation_status}
              onChange={(e) => setF({ ...f, negotiation_status: e.target.value as Client["negotiation_status"] })}
              options={[
                { value: "none", label: "Sem negociação" },
                { value: "negotiating", label: "Em negociação" },
                { value: "disputed", label: "Cobrança contestada" },
              ]}
            />
          </Field>
        </div>
        {canEdit && (
          <div className="mt-4 flex justify-end">
            <Button
              loading={pending}
              onClick={() =>
                exec(() =>
                  updateClientBilling({
                    id: client.id,
                    billing_paused: f.billing_paused,
                    billing_pause_reason: f.billing_pause_reason || null,
                    negotiation_status: f.negotiation_status,
                    contact_opt_out: f.contact_opt_out,
                  }),
                )
              }
            >
              Salvar preferências
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
