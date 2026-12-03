"use server";

import { z } from "zod";
import { actionContext, ActionError } from "@/lib/auth/context";
import { isValidDocument, onlyDigits } from "@/lib/utils";
import { normalizePhone } from "@/lib/billing/engine";
import { must, run } from "./_run";
import { zDate, zId, zOptDate, zOptId, zOptText, zText } from "@/lib/validation";

const clientSchema = z.object({
  id: zOptId,
  company_name: zText("o nome da empresa", 2, 160),
  contact_name: zOptText(120),
  document: zOptText(20),
  phone: zOptText(30),
  whatsapp: zOptText(30),
  email: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || z.email().safeParse(v).success, "E-mail inválido"),
  address: zOptText(300),
  segment: zOptText(80),
  status: z.enum(["active", "negotiating", "inactive", "suspended", "ended"]),
  start_date: zOptDate,
  end_date: zOptDate,
  due_day: z.number().int().min(1).max(31).nullable().optional().transform((v) => v ?? null),
  payment_method: zOptText(40),
  account_manager_id: zOptId,
  notes: zOptText(4000),
  preferred_channel: z.enum(["whatsapp", "email", "phone"]).default("whatsapp"),
  contact_opt_out: z.boolean().default(false),
});

export type ClientInput = z.input<typeof clientSchema>;

export async function saveClient(input: ClientInput) {
  return run(async () => {
    const ctx = await actionContext("clients.edit");
    const d = clientSchema.parse(input);
    const document = d.document ? onlyDigits(d.document) : null;
    if (document && !isValidDocument(document)) throw new ActionError("CPF/CNPJ inválido.");
    const whatsapp = d.whatsapp ? normalizePhone(d.whatsapp) : null;
    if (d.whatsapp && !whatsapp) throw new ActionError("WhatsApp inválido. Informe DDD + número.");
    const { id, ...row } = { ...d, document, whatsapp };
    if (id) {
      must(await ctx.supabase.from("clients").update(row).eq("id", id).eq("org_id", ctx.org.id));
      return { id };
    }
    const created = must(await ctx.supabase.from("clients").insert({ ...row, org_id: ctx.org.id }).select("id").single()) as { id: string };
    return { id: created.id };
  }, "Cliente salvo.");
}

const billingControlSchema = z.object({
  id: zId,
  billing_paused: z.boolean(),
  billing_pause_reason: zOptText(300),
  negotiation_status: z.enum(["none", "negotiating", "disputed"]),
  contact_opt_out: z.boolean(),
});

/** Controles de cobrança do cliente (suspensão individual, negociação, contestação, LGPD). */
export async function updateClientBilling(input: z.input<typeof billingControlSchema>) {
  return run(async () => {
    const ctx = await actionContext(["clients.view"]);
    if (!ctx.perms.has("clients.edit") && !ctx.perms.has("billing.manage")) throw new ActionError("Você não tem permissão para esta operação.");
    const d = billingControlSchema.parse(input);
    const { id, ...row } = d;
    if (d.billing_paused && !d.billing_pause_reason) throw new ActionError("Informe o motivo da suspensão.");
    // gestores de cobrança sem clients.edit atualizam via função restrita a estes campos
    if (ctx.perms.has("clients.edit")) {
      must(await ctx.supabase.from("clients").update(row).eq("id", id).eq("org_id", ctx.org.id));
    } else {
      must(await ctx.supabase.rpc("update_client_billing_controls", { _client: id, _paused: row.billing_paused, _reason: row.billing_pause_reason, _negotiation: row.negotiation_status, _opt_out: row.contact_opt_out }));
    }
    const blocked = d.billing_paused || d.negotiation_status !== "none" || d.contact_opt_out;
    if (blocked) {
      // mensagens ainda não enviadas deixam de valer imediatamente
      await ctx.supabase
        .from("billing_messages")
        .update({ status: "canceled", cancel_reason: "Cobrança suspensa / em negociação / opt-out" })
        .eq("org_id", ctx.org.id)
        .eq("client_id", id)
        .in("status", ["scheduled", "awaiting_approval", "approved"]);
    }
    await ctx.supabase.from("client_interactions").insert({
      org_id: ctx.org.id,
      client_id: id,
      type: "system",
      content: blocked
        ? `Cobrança automática bloqueada: ${[d.billing_paused && `suspensa (${d.billing_pause_reason})`, d.negotiation_status === "negotiating" && "em negociação", d.negotiation_status === "disputed" && "contestação", d.contact_opt_out && "opt-out de mensagens"].filter(Boolean).join(", ")}`
        : "Cobrança automática liberada.",
    });
  }, "Preferências de cobrança atualizadas.");
}

const interactionSchema = z.object({
  client_id: zId,
  type: z.enum(["note", "call", "meeting", "email", "whatsapp", "billing"]),
  content: zText("o registro", 2, 4000),
  occurred_at: zDate,
});

export async function addInteraction(input: z.input<typeof interactionSchema>) {
  return run(async () => {
    const ctx = await actionContext();
    if (!ctx.perms.has("clients.edit") && !ctx.perms.has("billing.manage")) throw new ActionError("Você não tem permissão para esta operação.");
    const d = interactionSchema.parse(input);
    must(await ctx.supabase.from("client_interactions").insert({ ...d, occurred_at: `${d.occurred_at}T12:00:00-03:00`, org_id: ctx.org.id }));
  }, "Registro adicionado ao histórico.");
}

export async function deleteInteraction(id: string) {
  return run(async () => {
    const ctx = await actionContext("clients.edit");
    must(await ctx.supabase.from("client_interactions").delete().eq("id", zId.parse(id)).eq("org_id", ctx.org.id).neq("type", "system"));
  }, "Registro removido.");
}
