import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { isOptOut, parseInboundMessages, parseStatusUpdates, verifyWebhookSignature } from "@/lib/billing/whatsapp";

export const runtime = "nodejs";

const RANK: Record<string, number> = { sending: 0, sent: 1, delivered: 2, read: 3 };

/** Verificação do webhook pela Meta (hub.challenge). */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN ?? "";
  const given = p.get("hub.verify_token") ?? "";
  const ok =
    p.get("hub.mode") === "subscribe" && token.length > 0 && given.length === token.length && timingSafeEqual(Buffer.from(given), Buffer.from(token));
  if (!ok) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
}

/**
 * Atualizações de status (enviada/entregue/lida/falha) e respostas de clientes.
 * A assinatura X-Hub-Signature-256 é obrigatória. Pedidos de descadastro (ex.: "PARAR")
 * desativam imediatamente novas mensagens para o cliente (LGPD).
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });
  }
  if (!hasServiceRole()) return NextResponse.json({ ok: false }, { status: 500 });
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const sb = createAdminClient();

  for (const u of parseStatusUpdates(payload)) {
    const { data: msg } = await sb.from("billing_messages").select("id, status").eq("provider_message_id", u.id).maybeSingle();
    if (!msg) continue;
    const at = new Date(Number(u.timestamp) * 1000).toISOString();
    if (u.status === "failed") {
      await sb.from("billing_messages").update({ status: "failed", error: u.error ?? "Falha informada pelo WhatsApp", failed_at: at }).eq("id", msg.id);
      continue;
    }
    if ((RANK[u.status] ?? 0) <= (RANK[msg.status] ?? -1)) continue; // nunca regride (lida → entregue)
    const patch: Record<string, unknown> = { status: u.status };
    if (u.status === "delivered") patch.delivered_at = at;
    if (u.status === "read") patch.read_at = at;
    await sb.from("billing_messages").update(patch).eq("id", msg.id);
  }

  for (const m of parseInboundMessages(payload)) {
    const local = m.from.startsWith("55") ? m.from.slice(2) : m.from;
    const { data: clients } = await sb.from("clients").select("id, org_id, company_name").or(`whatsapp.eq.${m.from},whatsapp.eq.${local}`);
    for (const c of (clients ?? []) as Array<{ id: string; org_id: string; company_name: string }>) {
      const optOut = isOptOut(m.text);
      if (optOut) {
        await sb.from("clients").update({ contact_opt_out: true }).eq("id", c.id);
        await sb
          .from("billing_messages")
          .update({ status: "canceled", cancel_reason: "Cliente pediu para não receber mensagens" })
          .eq("client_id", c.id)
          .in("status", ["scheduled", "awaiting_approval", "approved"]);
      }
      await sb.from("client_interactions").insert({
        org_id: c.org_id,
        client_id: c.id,
        type: "whatsapp",
        content: optOut ? `Cliente pediu descadastro pelo WhatsApp ("${m.text.slice(0, 80)}"). Envios automáticos desativados.` : `Resposta do cliente pelo WhatsApp: ${m.text}`,
      });
      await sb.from("notifications").upsert(
        {
          org_id: c.org_id,
          type: "billing_reply",
          severity: optOut ? "warning" : "info",
          title: optOut ? `${c.company_name} pediu para não receber mensagens` : `${c.company_name} respondeu pelo WhatsApp`,
          body: m.text.slice(0, 200),
          link: `/clientes/${c.id}?aba=historico`,
          required_perm: "billing.view",
          dedupe_key: `wa-in:${m.id}`,
        },
        { onConflict: "org_id,dedupe_key", ignoreDuplicates: true },
      );
    }
  }
  return NextResponse.json({ ok: true });
}
