import { NextRequest, NextResponse } from "next/server";
import {
  extractInbound,
  getWahaConfig,
  matchesKeyword,
  sendReply,
  verifySignature,
} from "@/lib/waha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * WAHA webhook. Configure each WAHA session (one per WhatsApp number) with:
 *   url:    https://<domain>/api/waha/webhook
 *   events: ["message"]
 *   hmac:   { key: WAHA_WEBHOOK_SECRET }
 *
 * When an inbound private message contains "Intelite", replies with the
 * catalogue + El Medio de Medios links through the same session.
 */
export async function POST(req: NextRequest) {
  const config = getWahaConfig();
  if (!config) {
    console.error("[waha] missing WAHA_URL / WAHA_API_KEY / WAHA_WEBHOOK_SECRET");
    return NextResponse.json({ error: "not configured" }, { status: 500 });
  }

  // The signature covers the exact raw body, so read it as text first.
  const rawBody = await req.text();
  const valid = verifySignature(
    rawBody,
    req.headers.get("x-webhook-hmac"),
    req.headers.get("x-webhook-hmac-algorithm"),
    config.webhookSecret,
  );
  if (!valid) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const inbound = extractInbound(body);
  if (!inbound || !matchesKeyword(inbound.text)) {
    return NextResponse.json({ ok: true, replied: false });
  }

  if (config.sessions.length > 0 && !config.sessions.includes(inbound.session)) {
    console.warn(`[waha] session "${inbound.session}" not in WAHA_SESSIONS, skipping`);
    return NextResponse.json({ ok: true, replied: false });
  }

  try {
    await sendReply(config, inbound.session, inbound.chatId);
    console.log(`[waha] replied via "${inbound.session}" to ${inbound.chatId}`);
  } catch (err) {
    // Answer 200 anyway: a WAHA retry would not fix a send error and could
    // double-send if the message actually went out.
    console.error(`[waha] reply via "${inbound.session}" failed`, err);
    return NextResponse.json({ ok: true, replied: false, error: "send failed" });
  }

  return NextResponse.json({ ok: true, replied: true });
}
