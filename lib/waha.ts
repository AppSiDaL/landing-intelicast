/**
 * WAHA (WhatsApp HTTP API, devlike.pro) auto-reply.
 *
 * Every WhatsApp number that should auto-reply is a WAHA *session* (e.g.
 * "rsm" for Rodolfo). The session's webhook points at
 *   https://<domain>/api/waha/webhook
 * and signs each request with HMAC-SHA512 using WAHA_WEBHOOK_SECRET.
 * The reply is sent back through the same session that received the message.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export interface WahaConfig {
  /** Base URL of the WAHA server, e.g. https://waha.example.com */
  url: string;
  /** WAHA API key (sent as X-Api-Key). */
  apiKey: string;
  /** HMAC key configured in the session webhook (config.webhooks[].hmac.key). */
  webhookSecret: string;
  /** Optional allowlist of session names that may auto-reply. Empty = any. */
  sessions: string[];
}

/** Read WAHA config from env. Returns null when something required is missing. */
export function getWahaConfig(): WahaConfig | null {
  const url = process.env.WAHA_URL?.trim().replace(/\/+$/, "");
  const apiKey = process.env.WAHA_API_KEY?.trim();
  const webhookSecret = process.env.WAHA_WEBHOOK_SECRET?.trim();
  if (!url || !apiKey || !webhookSecret) return null;

  const sessions = (process.env.WAHA_SESSIONS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return { url, apiKey, webhookSecret, sessions };
}

/**
 * Verify WAHA's webhook signature: X-Webhook-Hmac is the hex HMAC-SHA512 of
 * the raw request body, keyed with the session's hmac.key.
 */
export function verifySignature(
  rawBody: string,
  signature: string | null,
  algorithm: string | null,
  secret: string,
): boolean {
  if (!signature) return false;
  if (algorithm && algorithm.toLowerCase() !== "sha512") return false;

  const expected = createHmac("sha512", secret).update(rawBody).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature.trim(), "hex");
  } catch {
    return false;
  }
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/** Inbound 1:1 text message worth answering, or null. */
export interface InboundMessage {
  session: string;
  chatId: string;
  text: string;
}

/**
 * Pull session, sender chatId and text out of a WAHA "message" webhook:
 *   { event: "message", session: "rsm",
 *     payload: { from: "5215545641120@c.us", fromMe: false, body: "Intelite" } }
 * Ignores our own messages, groups, channels and status updates.
 */
export function extractInbound(body: unknown): InboundMessage | null {
  const b = body as {
    event?: string;
    session?: string;
    payload?: { from?: string; fromMe?: boolean; body?: string };
  };
  if (b?.event !== "message") return null;
  if (typeof b.session !== "string") return null;

  const p = b.payload;
  if (!p || p.fromMe) return null;

  const chatId = p.from;
  if (typeof chatId !== "string") return null;
  // Only private chats: phone ids (@c.us) and hidden user ids (@lid).
  if (!chatId.endsWith("@c.us") && !chatId.endsWith("@lid")) return null;

  return { session: b.session, chatId, text: typeof p.body === "string" ? p.body : "" };
}

/** Keyword that triggers the auto-reply (accent/case-insensitive substring). */
const TRIGGER_KEYWORD = "intelite";

/** True if the incoming message text contains the trigger keyword. */
export function matchesKeyword(text: string): boolean {
  const normalized = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  return normalized.includes(TRIGGER_KEYWORD);
}

/**
 * Auto-reply text. WhatsApp buttons are deprecated/unreliable on WAHA, so the
 * two links go as plain text; WhatsApp renders a preview for the first one.
 */
export const REPLY_TEXT = [
  "Es un gusto estar a tus órdenes 🙌",
  "",
  "📦 Catálogo:",
  "https://catalogo-intelite.vercel.app/",
  "",
  "🌐 El Medio de Medios:",
  "https://www.elmediodemedios.com/",
].join("\n");

/** Send the auto-reply through WAHA. Throws on failure so callers can log it. */
export async function sendReply(
  config: WahaConfig,
  session: string,
  chatId: string,
): Promise<void> {
  const res = await fetch(`${config.url}/api/sendText`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Api-Key": config.apiKey,
    },
    body: JSON.stringify({ session, chatId, text: REPLY_TEXT, linkPreview: true }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`WAHA sendText ${res.status}: ${detail.slice(0, 500)}`);
  }
}
