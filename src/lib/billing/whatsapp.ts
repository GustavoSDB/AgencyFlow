import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Integração com a API oficial do WhatsApp Business Platform (Cloud API da Meta).
 * Depende de configuração externa: WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID.
 *
 * Mensagens iniciadas pela empresa (fora da janela de 24h de atendimento) exigem
 * MODELOS APROVADOS pela Meta. Por isso, no modo API, cada etapa da régua precisa
 * ter o nome do modelo aprovado; sem ele, o envio é recusado com explicação.
 */

export function isWhatsAppConfigured() {
  return !!process.env.WHATSAPP_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID;
}

export interface SendResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
}

export async function sendTemplateMessage(input: {
  to: string;
  templateName: string;
  language: string;
  bodyParameters: string[];
}): Promise<SendResult> {
  if (!isWhatsAppConfigured()) return { ok: false, error: "WhatsApp Business não configurado" };
  const version = process.env.WHATSAPP_API_VERSION || "v23.0";
  const url = `https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: input.to,
        type: "template",
        template: {
          name: input.templateName,
          language: { code: input.language },
          components: [
            {
              type: "body",
              parameters: input.bodyParameters.map((text) => ({ type: "text", text })),
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return { ok: false, error: json.error?.message ? `${json.error.message} (código ${json.error.code ?? res.status})` : `HTTP ${res.status}` };
    }
    return { ok: true, providerMessageId: json.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Falha de rede" };
  }
}

/** Valida a assinatura X-Hub-Signature-256 enviada pela Meta nos webhooks. */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !signatureHeader?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const received = signatureHeader.slice(7);
  if (expected.length !== received.length) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(received, "hex"));
}

export interface StatusUpdate {
  id: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string;
  error?: string;
}

/** Extrai as atualizações de status (enviada/entregue/lida/falha) do payload do webhook. */
export function parseStatusUpdates(payload: unknown): StatusUpdate[] {
  const updates: StatusUpdate[] = [];
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { statuses?: unknown[] } }> }> })?.entry ?? [];
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      for (const raw of change.value?.statuses ?? []) {
        const s = raw as { id?: string; status?: string; timestamp?: string; errors?: Array<{ title?: string; message?: string }> };
        if (!s.id || !s.status || !["sent", "delivered", "read", "failed"].includes(s.status)) continue;
        updates.push({
          id: s.id,
          status: s.status as StatusUpdate["status"],
          timestamp: s.timestamp ?? String(Math.floor(Date.now() / 1000)),
          error: s.errors?.map((e) => e.message ?? e.title).filter(Boolean).join("; ") || undefined,
        });
      }
    }
  }
  return updates;
}

export interface InboundMessage {
  id: string;
  from: string;
  text: string;
  timestamp: string;
}

/** Extrai mensagens recebidas (respostas de clientes) do payload do webhook. */
export function parseInboundMessages(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { messages?: unknown[] } }> }> })?.entry ?? [];
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      for (const raw of change.value?.messages ?? []) {
        const m = raw as { id?: string; from?: string; timestamp?: string; type?: string; text?: { body?: string }; button?: { text?: string } };
        if (!m.id || !m.from) continue;
        out.push({
          id: m.id,
          from: m.from.replace(/\D/g, ""),
          text: (m.text?.body ?? m.button?.text ?? `[${m.type ?? "mensagem"}]`).slice(0, 1000),
          timestamp: m.timestamp ?? String(Math.floor(Date.now() / 1000)),
        });
      }
    }
  }
  return out;
}

/** Pedido de descadastro (LGPD / política do WhatsApp). */
export function isOptOut(text: string): boolean {
  const t = text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /^(parar|pare|sair|stop|cancelar|descadastrar|nao quero (mais )?receber)\b/.test(t);
}
