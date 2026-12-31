import crypto from "crypto";
import { NextResponse } from "next/server";
import { getPoolState } from "@/lib/store/pool-store";
import { buildTwiMLResponse, processWhatsAppMessage } from "@/lib/whatsapp/bot-engine";
import type { Language } from "@/types/harvestpool";

function maskPhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return "Hidden";
  return `+91 ••••• ${digits.slice(-5)}`;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyMetaSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected =
    "sha256=" + crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return safeEqual(header, expected);
}

function verifyTwilioSignature(
  url: string,
  params: URLSearchParams,
  signature: string | null,
  authToken: string
): boolean {
  if (!signature) return false;
  const keys = Array.from(params.keys()).sort();
  let data = url;
  for (const key of keys) {
    data += key + (params.get(key) ?? "");
  }
  const expected = crypto.createHmac("sha1", authToken).update(data, "utf8").digest("base64");
  return safeEqual(signature, expected);
}

/**
 * Meta WhatsApp Business Cloud API webhook verification challenge.
 * Fails closed when WHATSAPP_VERIFY_TOKEN is not configured.
 */
export async function GET(request: Request) {
  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!expectedToken) {
    return new Response("Webhook verify token not configured", { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token && safeEqual(token, expectedToken) && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return new Response("Forbidden", { status: 403 });
}

/**
 * Unified WhatsApp webhook handler:
 * 1. Twilio WhatsApp Sandbox/Production (form-encoded -> TwiML XML, validates X-Twilio-Signature when TWILIO_AUTH_TOKEN is set)
 * 2. Meta WhatsApp Cloud API (JSON, validates X-Hub-Signature-256 when WHATSAPP_APP_SECRET is set)
 * 3. Built-in Simulator JSON ({ phone, text, language? }) with bounded inputs and masked caller numbers
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  const rawBody = await request.text();

  // 1. Twilio WhatsApp Form-Encoded Webhook
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(rawBody);
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;
    if (twilioToken) {
      const sig = request.headers.get("x-twilio-signature");
      if (!verifyTwilioSignature(request.url, form, sig, twilioToken)) {
        return new Response("Invalid Twilio signature", { status: 403 });
      }
    }
    const from = (form.get("From") || "twilio-farmer").slice(0, 40);
    const body = (form.get("Body") || "").slice(0, 200);
    const reply = processWhatsAppMessage({
      phone: maskPhoneNumber(from),
      text: body,
    });
    const xml = buildTwiMLResponse(reply.text);

    return new Response(xml, {
      status: 200,
      headers: { "Content-Type": "text/xml; charset=utf-8" },
    });
  }

  let bodyJson: Record<string, unknown> = {};
  try {
    bodyJson = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  // 2. Meta WhatsApp Business Cloud API
  if (bodyJson.object === "whatsapp_business_account") {
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    if (appSecret) {
      const sig = request.headers.get("x-hub-signature-256");
      if (!verifyMetaSignature(rawBody, sig, appSecret)) {
        return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
      }
    }

    const entries = Array.isArray(bodyJson.entry) ? bodyJson.entry : [];
    const firstEntry = entries[0] as Record<string, unknown> | undefined;
    const changes = Array.isArray(firstEntry?.changes) ? firstEntry.changes : [];
    const firstChange = changes[0] as Record<string, unknown> | undefined;
    const value = (firstChange?.value as Record<string, unknown> | undefined) ?? {};
    const messages = Array.isArray(value.messages) ? value.messages : [];
    const msg = messages[0] as Record<string, unknown> | undefined;

    if (!msg) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const rawFrom = String(msg.from || "meta-farmer").slice(0, 40);
    const textObj = msg.text as Record<string, unknown> | undefined;
    const interactive = msg.interactive as Record<string, unknown> | undefined;
    const btnReply = interactive?.button_reply as Record<string, unknown> | undefined;
    const listReply = interactive?.list_reply as Record<string, unknown> | undefined;
    const text = String(
      textObj?.body || btnReply?.id || btnReply?.title || listReply?.id || ""
    ).slice(0, 200);

    const reply = processWhatsAppMessage({
      phone: maskPhoneNumber(rawFrom),
      text,
    });

    // Only relay outbound Graph API messages when webhook signature secret is also configured
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (accessToken && phoneNumberId && appSecret) {
      try {
        await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: rawFrom,
            type: "text",
            text: { body: reply.text },
          }),
        });
      } catch (err) {
        console.error("Meta Cloud API outbound send error:", err);
      }
    }

    return NextResponse.json({ ok: true, reply });
  }

  // 3. Built-in Simulator JSON (bounded inputs, masked phones)
  const phone =
    typeof bodyJson.phone === "string" ? bodyJson.phone.slice(0, 40) : "demo-farmer";
  const text =
    typeof bodyJson.text === "string" ? bodyJson.text.slice(0, 200) : "menu";
  const language: Language | undefined =
    bodyJson.language === "ml" || bodyJson.language === "en"
      ? bodyJson.language
      : undefined;

  const reply = processWhatsAppMessage({ phone, text, language });
  const rawPool = getPoolState();
  const maskedPool = {
    config: {
      ...rawPool.config,
      entries: rawPool.config.entries.map((e) => ({
        ...e,
        phone: maskPhoneNumber(e.phone),
      })),
    },
    result: {
      ...rawPool.result,
      slips: rawPool.result.slips.map((s) => ({
        ...s,
        phone: maskPhoneNumber(s.phone),
      })),
    },
  };

  return NextResponse.json({ reply, pool: maskedPool });
}
