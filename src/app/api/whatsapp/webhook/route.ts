import crypto from "crypto";
import { NextResponse } from "next/server";
import { getPoolStateAsync, resetBotSessionAsync } from "@/lib/db/repository";
import { maskPhone } from "@/lib/db/supabase";
import {
  buildTwiMLResponse,
  formatWhatsAppPlainTextReply,
  processWhatsAppMessageAsync,
} from "@/lib/whatsapp/bot-engine";
import type { Language } from "@/types/harvestpool";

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getPublicRequestUrl(request: Request): string {
  const rawHost = request.headers.get("x-forwarded-host");
  if (!rawHost) return request.url;
  const forwardedHost = rawHost.split(",")[0].trim();
  if (!forwardedHost || /[\s/@\\]/.test(forwardedHost)) return request.url;
  const rawProto = (request.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  const proto = rawProto === "http" ? "http" : "https";
  const parsed = new URL(request.url);
  return `${proto}://${forwardedHost}${parsed.pathname}${parsed.search}`;
}

function sanitizeSimulatorPhone(raw: unknown): string {
  const cleaned =
    typeof raw === "string"
      ? raw.trim().replace(/^(?:tg|whatsapp):/i, "").trim().slice(0, 40)
      : "";
  return cleaned || "demo-farmer";
}

function verifyTwilioSignature(
  url: string,
  params: URLSearchParams,
  signature: string | null,
  authToken: string
): boolean {
  if (!signature) return false;
  const keys = Array.from(new Set(params.keys())).sort();
  let data = url;
  for (const key of keys) {
    for (const val of params.getAll(key)) {
      data += key + val;
    }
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
 * Unified WhatsApp webhook handler backed by Supabase PostgreSQL (with demo store fallback):
 * 1. Twilio WhatsApp Sandbox/Production (form-encoded -> TwiML XML)
 * 2. Meta WhatsApp Cloud API (JSON)
 * 3. Built-in Simulator JSON ({ phone, text, language? })
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  const rawBody = await request.text();

  // 1. Twilio WhatsApp Form-Encoded Webhook
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(rawBody);
    const publicUrl = getPublicRequestUrl(request);
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;
    if (twilioToken) {
      const sig = request.headers.get("x-twilio-signature");
      if (!verifyTwilioSignature(publicUrl, form, sig, twilioToken)) {
        console.warn("Invalid Twilio signature for URL:", publicUrl);
        return new Response("Invalid Twilio signature", { status: 403 });
      }
    } else if (process.env.NODE_ENV === "production") {
      console.warn("TWILIO_AUTH_TOKEN is not set; Twilio webhook signature check skipped.");
    }
    const from = (form.get("From") || "twilio-farmer").slice(0, 40);
    const body = (form.get("Body") || "").slice(0, 200);
    const profileName = (form.get("ProfileName") || "").trim().slice(0, 60) || undefined;

    try {
      const reply = await processWhatsAppMessageAsync({
        phone: from,
        text: body,
        profileName,
      });
      const xml = buildTwiMLResponse(formatWhatsAppPlainTextReply(reply));
      return new Response(xml, {
        status: 200,
        headers: { "Content-Type": "text/xml; charset=utf-8" },
      });
    } catch (err) {
      console.error("Twilio webhook processing error:", err);
      const xml = buildTwiMLResponse(
        "HarvestPool is temporarily busy. Please reply 0 for the menu in a moment."
      );
      return new Response(xml, {
        status: 200,
        headers: { "Content-Type": "text/xml; charset=utf-8" },
      });
    }
  }

  let bodyJson: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!isPlainObject(parsed)) {
      return NextResponse.json({ error: "JSON payload must be an object" }, { status: 400 });
    }
    bodyJson = parsed;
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
    } else if (process.env.NODE_ENV === "production") {
      console.warn("WHATSAPP_APP_SECRET is not set; Meta webhook signature check skipped.");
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
    const contacts = Array.isArray(value.contacts) ? value.contacts : [];
    const firstContact = contacts[0] as Record<string, unknown> | undefined;
    const profile = firstContact?.profile as Record<string, unknown> | undefined;
    const profileName =
      typeof profile?.name === "string" ? profile.name.trim().slice(0, 60) || undefined : undefined;

    const textObj = msg.text as Record<string, unknown> | undefined;
    const interactive = msg.interactive as Record<string, unknown> | undefined;
    const btnReply = interactive?.button_reply as Record<string, unknown> | undefined;
    const listReply = interactive?.list_reply as Record<string, unknown> | undefined;
    const text = String(
      textObj?.body || btnReply?.id || btnReply?.title || listReply?.id || ""
    ).slice(0, 200);

    try {
      const reply = await processWhatsAppMessageAsync({
        phone: rawFrom,
        text,
        profileName,
      });

      const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (accessToken && phoneNumberId) {
        try {
          const seenIds = new Set<string>();
          const buttons = reply.quickReplies
            .map((qr) => ({
              type: "reply",
              reply: {
                id: qr.value.trim().slice(0, 256),
                title: qr.label.trim().slice(0, 20),
              },
            }))
            .filter((b) => {
              if (!b.reply.id || !b.reply.title || seenIds.has(b.reply.id)) return false;
              seenIds.add(b.reply.id);
              return true;
            });

          const useInteractiveButtons =
            reply.quickReplies.length >= 1 &&
            reply.quickReplies.length <= 3 &&
            buttons.length === reply.quickReplies.length;

          const outboundPayload = useInteractiveButtons
            ? {
                messaging_product: "whatsapp",
                to: rawFrom,
                type: "interactive",
                interactive: {
                  type: "button",
                  body: { text: reply.text.slice(0, 1024) },
                  action: { buttons },
                },
              }
            : {
                messaging_product: "whatsapp",
                to: rawFrom,
                type: "text",
                text: { body: formatWhatsAppPlainTextReply(reply).slice(0, 4096) },
              };

          const metaRes = await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              signal: AbortSignal.timeout(8000),
              body: JSON.stringify(outboundPayload),
            }
          );
          if (!metaRes.ok) {
            console.warn("Meta Cloud API outbound send status:", metaRes.status);
          }
        } catch (err) {
          console.error("Meta Cloud API outbound send error:", err);
        }
      }

      return NextResponse.json({ ok: true, reply });
    } catch (err) {
      console.error("Meta webhook processing error:", err);
      return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
    }
  }

  // 3. Built-in Simulator JSON
  const phone = sanitizeSimulatorPhone(bodyJson.phone);
  const language: Language | undefined =
    bodyJson.language === "ml" || bodyJson.language === "en"
      ? bodyJson.language
      : undefined;

  try {
    if (bodyJson.action === "reset") {
      await resetBotSessionAsync(phone, language);
      const reply = await processWhatsAppMessageAsync({ phone, text: "menu", language });
      return NextResponse.json({ ok: true, reset: true, reply });
    }

    const text =
      typeof bodyJson.text === "string" ? bodyJson.text.slice(0, 200) : "menu";

    const reply = await processWhatsAppMessageAsync({ phone, text, language });
    const poolState = await getPoolStateAsync();
    const maskedPool = {
      ...poolState,
      config: {
        ...poolState.config,
        entries: poolState.config.entries.map((e) => ({ ...e, phone: maskPhone(e.phone) })),
      },
      result: {
        ...poolState.result,
        slips: poolState.result.slips.map((s) => ({ ...s, phone: maskPhone(s.phone) })),
      },
    };

    return NextResponse.json({ reply, pool: maskedPool });
  } catch (err) {
    console.error("Simulator webhook processing error:", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
