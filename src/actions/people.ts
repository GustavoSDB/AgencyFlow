"use server";

import { z } from "zod";
import { actionContext, ActionError } from "@/lib/auth/context";
import { encrypt, isEncryptionConfigured } from "@/lib/crypto";
import { must, run } from "./_run";
import { cancelOpenGenerated, financeWriter, scheduleNow } from "./_finance-sync";
import { zCents, zCentsZero, zDate, zId, zOptDate, zOptId, zOptText, zReason, zText } from "@/lib/validation";
import type { Compensation, Person } from "@/lib/types";

const personSchema = z.object({
  id: zOptId,
  full_name: zText("o nome", 2, 160),
  role_title: zOptText(120),
  department_id: zOptId,
  phone: zOptText(30),
  email: zOptText(160),
  hire_date: zOptDate,
  employment_type: z.enum(["clt", "pj", "freelancer", "intern", "partner"]),
  skills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  status: z.enum(["active", "vacation", "leave", "terminated"]).default("active"),
  weekly_capacity_hours: z.number().min(0).max(80).default(40),
  notes: zOptText(4000),
});

export async function savePerson(input: z.input<typeof personSchema>) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    const d = personSchema.parse(input);
    const { id, ...row } = d;
    if (id) {
      const current = must(await ctx.supabase.from("people").select("status").eq("id", id).eq("org_id", ctx.org.id).single()) as Pick<Person, "status">;
      if (current.status === "terminated" && row.status !== "terminated") {
        // readmissão: limpa a data de desligamento
        must(await ctx.supabase.from("people").update({ ...row, termination_date: null }).eq("id", id));
      } else {
        must(await ctx.supabase.from("people").update({ ...row, status: row.status === "terminated" ? current.status : row.status }).eq("id", id));
      }
      return { id };
    }
    const created = must(await ctx.supabase.from("people").insert({ ...row, status: row.status === "terminated" ? "active" : row.status, org_id: ctx.org.id }).select("id").single()) as { id: string };
    return { id: created.id };
  }, "Cadastro salvo.");
}

/** Desligamento: encerra a folha futura (histórico preservado) e mantém o cadastro. */
export async function terminatePerson(input: { id: string; date: string; reason: string }) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    const d = z.object({ id: zId, date: zDate, reason: zReason }).parse(input);
    must(
      await ctx.supabase
        .from("people")
        .update({ status: "terminated", termination_date: d.date })
        .eq("id", d.id)
        .eq("org_id", ctx.org.id),
    );
    const sb = financeWriter(ctx);
    let canceled = 0;
    if (sb) canceled = await cancelOpenGenerated(sb, ctx.org.id, { column: "person_id", value: d.id, fromCompetence: d.date, source: "payroll" }, `Desligamento: ${d.reason}`);
    // responsabilidades e acessos
    await ctx.supabase.from("client_assignments").delete().eq("person_id", d.id).eq("org_id", ctx.org.id);
    await ctx.supabase.from("memberships").update({ active: false }).eq("person_id", d.id).eq("org_id", ctx.org.id).neq("role", "owner");
    return { canceled };
  }, (r) => `Desligamento registrado.${r.canceled ? ` ${r.canceled} pagamento(s) futuro(s) cancelado(s).` : ""} Verifique equipamentos sob responsabilidade da pessoa.`);
}

const compSchema = z.object({
  person_id: zId,
  base_pay_cents: zCentsZero,
  pay_day: z.number().int().min(1).max(31),
  benefits_cents: zCentsZero,
  benefits_description: zOptText(500),
  /** texto livre (banco/agência/conta ou chave Pix) — armazenado criptografado; vazio = manter */
  payment_info: z.string().trim().max(500).optional(),
  generate_payroll: z.boolean(),
  payroll_start_date: zOptDate,
  effective_date: zDate,
  reason: zOptText(500),
});

/**
 * Remuneração (dado sensível: somente quem tem people.compensation).
 * Alterações geram histórico e atualizam os pagamentos futuros ainda em aberto, sem duplicar lançamentos.
 */
export async function saveCompensation(input: z.input<typeof compSchema>) {
  return run(async () => {
    const ctx = await actionContext("people.compensation");
    const d = compSchema.parse(input);
    const { data: currentRow } = await ctx.supabase.from("people_compensation").select("*").eq("person_id", d.person_id).maybeSingle();
    const current = currentRow as Compensation | null;
    let payment_info_encrypted = current?.payment_info_encrypted ?? null;
    if (d.payment_info !== undefined && d.payment_info !== "") {
      if (!isEncryptionConfigured()) throw new ActionError("Defina APP_ENCRYPTION_KEY no servidor para armazenar dados de pagamento.");
      payment_info_encrypted = encrypt(d.payment_info);
    }
    const row = {
      person_id: d.person_id,
      org_id: ctx.org.id,
      base_pay_cents: d.base_pay_cents,
      pay_day: d.pay_day,
      benefits_cents: d.benefits_cents,
      benefits_description: d.benefits_description,
      payment_info_encrypted,
      generate_payroll: d.generate_payroll,
      payroll_start_date: d.payroll_start_date,
    };
    must(await ctx.supabase.from("people_compensation").upsert(row, { onConflict: "person_id" }));
    const changed = !current || current.base_pay_cents !== d.base_pay_cents || current.benefits_cents !== d.benefits_cents;
    if (changed) {
      must(
        await ctx.supabase.from("compensation_history").insert({
          org_id: ctx.org.id,
          person_id: d.person_id,
          base_pay_cents: d.base_pay_cents,
          benefits_cents: d.benefits_cents,
          effective_date: d.effective_date,
          reason: d.reason ?? (current ? "Alteração de remuneração" : "Remuneração inicial"),
        }),
      );
    }
    const sb = financeWriter(ctx);
    let updated = 0;
    if (sb && current) {
      if (!d.generate_payroll) {
        await cancelOpenGenerated(sb, ctx.org.id, { column: "person_id", value: d.person_id, fromDue: ctx.today, source: "payroll" }, "Geração automática de folha desativada");
      } else if (changed) {
        // remuneração e benefícios têm chaves próprias; atualiza cada tipo separadamente
        const { data: open } = await sb
          .from("transactions")
          .select("id, recurrence_key, competence_date")
          .eq("org_id", ctx.org.id)
          .eq("person_id", d.person_id)
          .eq("source", "payroll")
          .in("status", ["planned", "pending"])
          .gte("competence_date", d.effective_date.slice(0, 7) + "-01");
        for (const t of open ?? []) {
          const isBenefit = String(t.recurrence_key ?? "").startsWith("benefits:");
          const amount = isBenefit ? d.benefits_cents : d.base_pay_cents;
          if (amount > 0) {
            const { error } = await sb.from("transactions").update({ amount_cents: amount }).eq("id", t.id);
            if (!error) updated++;
          }
        }
      }
    }
    const sched = d.generate_payroll ? await scheduleNow(ctx) : { created: 0 };
    return { updated, created: sched.created };
  }, (r) => `Remuneração salva.${r.updated ? ` ${r.updated} pagamento(s) futuro(s) atualizado(s).` : ""}${r.created ? ` ${r.created} pagamento(s) previsto(s) gerado(s).` : ""}`);
}

const paymentSchema = z.object({
  person_id: zId,
  kind: z.enum(["commission", "bonus", "freelancer", "other"]),
  description: zText("a descrição", 2, 200),
  amount_cents: zCents,
  competence_date: zDate,
  due_date: zDate,
  client_id: zOptId,
  account_id: zOptId,
  paid: z.boolean().default(false),
});

const KIND_CATEGORY: Record<string, string> = { commission: "commissions", bonus: "bonus", freelancer: "freelancers", other: "payroll" };

/** Comissões, bonificações e pagamentos de freelancers — integrados ao financeiro (um único lançamento). */
export async function recordPersonPayment(input: z.input<typeof paymentSchema>) {
  return run(async () => {
    const ctx = await actionContext(["people.view", "finance.edit"]);
    const d = paymentSchema.parse(input);
    const person = must(await ctx.supabase.from("people").select("full_name").eq("id", d.person_id).eq("org_id", ctx.org.id).single()) as { full_name: string };
    const { data: cat } = await ctx.supabase.from("categories").select("id").eq("org_id", ctx.org.id).eq("system_key", KIND_CATEGORY[d.kind]).maybeSingle();
    const tx = must(
      await ctx.supabase
        .from("transactions")
        .insert({
          org_id: ctx.org.id,
          direction: "out",
          description: `${d.description} — ${person.full_name}`,
          category_id: cat?.id ?? null,
          person_id: d.person_id,
          client_id: d.client_id,
          supplier: person.full_name,
          amount_cents: d.amount_cents,
          competence_date: d.competence_date,
          due_date: d.due_date,
          account_id: d.account_id,
          source: "manual",
        })
        .select("id")
        .single(),
    ) as { id: string };
    if (d.paid) {
      if (!d.account_id) throw new ActionError("Informe a conta para registrar o pagamento.");
      must(await ctx.supabase.from("settlements").insert({ org_id: ctx.org.id, transaction_id: tx.id, account_id: d.account_id, amount_cents: d.amount_cents, paid_at: d.due_date > ctx.today ? ctx.today : d.due_date }));
    }
  }, "Pagamento registrado no financeiro.");
}

const timeOffSchema = z.object({
  id: zOptId,
  person_id: zId,
  type: z.enum(["vacation", "absence", "sick_leave", "day_off", "other"]),
  start_date: zDate,
  end_date: zDate,
  status: z.enum(["requested", "approved", "rejected"]).default("approved"),
  notes: zOptText(1000),
});

export async function saveTimeOff(input: z.input<typeof timeOffSchema>) {
  return run(async () => {
    const ctx = await actionContext();
    const d = timeOffSchema.parse(input);
    if (d.end_date < d.start_date) throw new ActionError("A data final deve ser posterior à inicial.");
    const { id, ...row } = d;
    if (!ctx.perms.has("people.edit")) {
      // colaborador: apenas solicita para si mesmo (RLS garante)
      if (id) throw new ActionError("Você não tem permissão para alterar esta solicitação.");
      must(await ctx.supabase.from("time_off").insert({ ...row, status: "requested", org_id: ctx.org.id }));
      return;
    }
    if (id) must(await ctx.supabase.from("time_off").update(row).eq("id", id).eq("org_id", ctx.org.id));
    else must(await ctx.supabase.from("time_off").insert({ ...row, org_id: ctx.org.id }));
  }, "Registro salvo.");
}

export async function deleteTimeOff(id: string) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    must(await ctx.supabase.from("time_off").delete().eq("id", zId.parse(id)).eq("org_id", ctx.org.id));
  }, "Registro removido.");
}

const entrySchema = z.object({
  person_id: zId,
  client_id: zOptId,
  date: zDate,
  hours: z.number().positive("Informe as horas").max(24),
  description: zOptText(500),
});

export async function addTimeEntry(input: z.input<typeof entrySchema>) {
  return run(async () => {
    const ctx = await actionContext();
    const d = entrySchema.parse(input);
    must(await ctx.supabase.from("time_entries").insert({ ...d, org_id: ctx.org.id }));
  }, "Horas registradas.");
}

export async function deleteTimeEntry(id: string) {
  return run(async () => {
    const ctx = await actionContext();
    must(await ctx.supabase.from("time_entries").delete().eq("id", zId.parse(id)).eq("org_id", ctx.org.id));
  }, "Registro removido.");
}

const assignmentSchema = z.object({
  person_id: zId,
  client_id: zId,
  role: zOptText(80),
  monthly_hours: z.number().min(0).max(400).default(0),
});

export async function saveAssignment(input: z.input<typeof assignmentSchema>) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    const d = assignmentSchema.parse(input);
    must(await ctx.supabase.from("client_assignments").upsert({ ...d, org_id: ctx.org.id }, { onConflict: "person_id,client_id" }));
  }, "Alocação salva.");
}

export async function deleteAssignment(id: string) {
  return run(async () => {
    const ctx = await actionContext("people.edit");
    must(await ctx.supabase.from("client_assignments").delete().eq("id", zId.parse(id)).eq("org_id", ctx.org.id));
  }, "Alocação removida.");
}

/** Revela os dados de pagamento (descriptografados apenas no servidor, sob demanda, para quem tem permissão). */
export async function revealPaymentInfo(personId: string) {
  return run(async () => {
    const ctx = await actionContext("people.compensation");
    const row = must(await ctx.supabase.from("people_compensation").select("payment_info_encrypted").eq("person_id", zId.parse(personId)).eq("org_id", ctx.org.id).single()) as {
      payment_info_encrypted: string | null;
    };
    const { decrypt } = await import("@/lib/crypto");
    // registra o acesso ao dado sensível
    await ctx.supabase.rpc("log_sensitive_access", { _org: ctx.org.id, _entity: "people_compensation", _entity_id: personId, _action: "reveal_payment_info" });
    return { value: decrypt(row.payment_info_encrypted) };
  });
}
