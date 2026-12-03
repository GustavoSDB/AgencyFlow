"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Dialog, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { useAction } from "@/components/finance/transaction-dialogs";
import { saveClient } from "@/actions/clients";
import { CLIENT_STATUS, PAYMENT_METHODS } from "@/lib/labels";
import { formatDocument, formatPhone } from "@/lib/utils";
import type { Client } from "@/lib/types";

export function ClientDialog({
  open,
  onClose,
  editing,
  people,
  segments,
}: {
  open: boolean;
  onClose: () => void;
  editing: Client | null;
  people: Array<{ id: string; name: string }>;
  segments: string[];
}) {
  const router = useRouter();
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      company_name: editing?.company_name ?? "",
      contact_name: editing?.contact_name ?? "",
      document: editing?.document ? formatDocument(editing.document) : "",
      phone: editing?.phone ?? "",
      whatsapp: editing?.whatsapp ? formatPhone(editing.whatsapp) : "",
      email: editing?.email ?? "",
      address: editing?.address ?? "",
      segment: editing?.segment ?? "",
      status: editing?.status ?? "active",
      start_date: editing?.start_date ?? "",
      end_date: editing?.end_date ?? "",
      due_day: editing?.due_day ?? null,
      payment_method: editing?.payment_method ?? "",
      account_manager_id: editing?.account_manager_id ?? "",
      notes: editing?.notes ?? "",
      preferred_channel: editing?.preferred_channel ?? "whatsapp",
      contact_opt_out: editing?.contact_opt_out ?? false,
    }),
    [editing],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar cliente" : "Novo cliente"}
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
                  saveClient({
                    id: editing?.id ?? null,
                    ...f,
                    status: f.status as Client["status"],
                    preferred_channel: f.preferred_channel as Client["preferred_channel"],
                    account_manager_id: f.account_manager_id || null,
                    start_date: f.start_date || null,
                    end_date: f.end_date || null,
                  }),
                (r) => {
                  onClose();
                  if (!editing && r.data?.id) router.push(`/clientes/${r.data.id}`);
                },
              )
            }
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome da empresa" required className="sm:col-span-2">
          <Input value={f.company_name} onChange={(e) => set("company_name", e.target.value)} />
        </Field>
        <Field label="Responsável (contato)">
          <Input value={f.contact_name} onChange={(e) => set("contact_name", e.target.value)} />
        </Field>
        <Field label="CPF ou CNPJ">
          <Input value={f.document} onChange={(e) => set("document", e.target.value)} onBlur={() => set("document", formatDocument(f.document))} inputMode="numeric" />
        </Field>
        <Field label="WhatsApp" hint="DDD + número; usado nos lembretes de pagamento">
          <Input value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} onBlur={() => set("whatsapp", formatPhone(f.whatsapp))} inputMode="tel" placeholder="(11) 99999-8888" />
        </Field>
        <Field label="Telefone">
          <Input value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" />
        </Field>
        <Field label="E-mail">
          <Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field label="Segmento">
          <Input list="segments" value={f.segment} onChange={(e) => set("segment", e.target.value)} placeholder="Ex.: Saúde, Varejo, Educação" />
          <datalist id="segments">
            {segments.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label="Endereço" className="sm:col-span-2">
          <Input value={f.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label="Situação">
          <Select value={f.status} onChange={(e) => set("status", e.target.value as Client["status"])} options={Object.entries(CLIENT_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
        </Field>
        <Field label="Responsável interno">
          <Select value={f.account_manager_id} onChange={(e) => set("account_manager_id", e.target.value)} placeholder="—" options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field label="Início do relacionamento">
          <Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} />
        </Field>
        <Field label="Encerramento">
          <Input type="date" value={f.end_date} onChange={(e) => set("end_date", e.target.value)} />
        </Field>
        <Field label="Dia de vencimento padrão">
          <Input type="number" min={1} max={31} value={f.due_day ?? ""} onChange={(e) => set("due_day", e.target.value ? Math.max(1, Math.min(31, Number(e.target.value))) : null)} />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={f.payment_method} onChange={(e) => set("payment_method", e.target.value)} placeholder="—" options={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Canal preferido de contato">
          <Select
            value={f.preferred_channel}
            onChange={(e) => set("preferred_channel", e.target.value as Client["preferred_channel"])}
            options={[
              { value: "whatsapp", label: "WhatsApp" },
              { value: "email", label: "E-mail" },
              { value: "phone", label: "Telefone" },
            ]}
          />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <Checkbox checked={f.contact_opt_out} onChange={(e) => set("contact_opt_out", e.target.checked)} />
          Não deseja receber mensagens automáticas (LGPD)
        </label>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={3} />
        </Field>
      </div>
    </Dialog>
  );
}
