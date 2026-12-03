"use server";

import { z } from "zod";
import { actionContext, ActionError } from "@/lib/auth/context";
import { must, run } from "./_run";
import { zId } from "@/lib/validation";

const ENTITY = z.enum(["client", "contract", "person", "equipment", "transaction", "settlement", "subscription", "organization"]);
const KIND = z.enum(["file", "contract", "receipt", "invoice", "photo"]);
const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp)|application\/vnd\.openxmlformats-officedocument\..+|application\/msword|text\/plain|text\/csv)$/;

function safeName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(-120);
}

/** Upload de documento (PDF de contrato, comprovante, nota fiscal, foto...) para o bucket privado. */
export async function uploadDocument(form: FormData) {
  return run(async () => {
    const ctx = await actionContext();
    const entity_type = ENTITY.parse(form.get("entity_type"));
    const entity_id = zId.parse(form.get("entity_id"));
    const kind = KIND.parse(form.get("kind") ?? "file");
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ActionError("Selecione um arquivo.");
    if (file.size > MAX_BYTES) throw new ActionError("Arquivo acima de 20 MB.");
    if (!ALLOWED.test(file.type)) throw new ActionError("Formato não permitido. Envie PDF, imagem, documento do Office, TXT ou CSV.");
    const path = `${ctx.org.id}/${entity_type}/${entity_id}/${Date.now()}-${safeName(file.name)}`;
    const up = await ctx.supabase.storage.from("documents").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw new ActionError(/row-level security|unauthorized/i.test(up.error.message) ? "Você não tem permissão para anexar arquivos aqui." : up.error.message);
    const ins = await ctx.supabase.from("documents").insert({
      org_id: ctx.org.id,
      entity_type,
      entity_id,
      kind,
      name: file.name.slice(0, 200),
      storage_path: path,
      mime_type: file.type,
      size_bytes: file.size,
    });
    if (ins.error) {
      await ctx.supabase.storage.from("documents").remove([path]);
      throw new ActionError(ins.error.message);
    }
  }, "Arquivo anexado.");
}

/** Link temporário (5 minutos) para visualizar/baixar um documento privado. */
export async function documentUrl(id: string) {
  return run(async () => {
    const ctx = await actionContext();
    const doc = must(await ctx.supabase.from("documents").select("storage_path, name").eq("id", zId.parse(id)).eq("org_id", ctx.org.id).single()) as {
      storage_path: string;
      name: string;
    };
    const { data, error } = await ctx.supabase.storage.from("documents").createSignedUrl(doc.storage_path, 300);
    if (error || !data) throw new ActionError("Não foi possível gerar o link do arquivo.");
    return { url: data.signedUrl };
  });
}

export async function deleteDocument(input: { id: string }) {
  return run(async () => {
    const ctx = await actionContext();
    const doc = must(await ctx.supabase.from("documents").select("id, storage_path").eq("id", zId.parse(input.id)).eq("org_id", ctx.org.id).single()) as {
      id: string;
      storage_path: string;
    };
    // remove o registro primeiro (RLS valida a permissão); o arquivo em seguida
    must(await ctx.supabase.from("documents").delete().eq("id", doc.id));
    await ctx.supabase.storage.from("documents").remove([doc.storage_path]);
  }, "Arquivo removido.");
}
