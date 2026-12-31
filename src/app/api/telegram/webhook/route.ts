import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  buildInlineKeyboard,
  normalizeTelegramCommand,
  whatsappMarkdownToTelegramHtml,
} from "@/lib/telegram/format";
import { processWhatsAppMessageAsync } from "@/lib/whatsapp/bot-engine";

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getWebhookOrigin(request: Request): string {
  const rawHost = request.headers.get("x-forwarded-host");
  const rawProto = (request.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  const proto = rawProto === "http" ? "http" : "https";
  if (rawHost) {
    const host = rawHost.split(",")[0].trim();
    if (host && !/[\s/@\\]/.test(host)) {
      return `${proto}://${host}`;
    }
  }
  return new URL(request.url).origin;
}

interface TelegramUser {
  first_name?: string;
  last_name?: string;
}

interface TelegramChat {
  id?: number | string;
}

interface TelegramMessage {
  chat?: TelegramChat;
  from?: TelegramUser;
  text?: string;
}

interface TelegramCallbackQuery {
  id?: string;
  from?: TelegramUser;
  data?: string;
  message?: TelegramMessage;
}

interface TelegramUpdate {
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

function extractTelegramName(user?: TelegramUser): string | undefined {
  if (!user) return undefined;
  const full = [user.first_name, user.last_name]
    .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    .join(" ")
    .trim()
    .slice(0, 60);
  return full || undefined;
}

/**
 * Health check for the Telegram Bot webhook endpoint.
 * Never exposes TELEGRAM_BOT_TOKEN.
 */
export async function GET(request: Request) {
  return NextResponse.json({
    ok: true,
    configured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    secretConfigured: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
    webhookUrl: `${getWebhookOrigin(request)}/api/telegram/webhook`,
  });
}

/**
 * Telegram Bot API webhook handler reusing the exact same bilingual HarvestPool
 * deterministic engine, Supabase DB, and live Kerala VFPCK rates.
 */
export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret) {
    const header = request.headers.get("x-telegram-bot-api-secret-token") || "";
    if (!header || !safeEqual(header, secret)) {
      return NextResponse.json({ error: "Invalid secret token" }, { status: 403 });
    }
  } else if (process.env.NODE_ENV === "production") {
    console.warn("TELEGRAM_WEBHOOK_SECRET is not set; Telegram webhook signature check skipped.");
  }

  let update: TelegramUpdate = {};
  try {
    const parsed: unknown = await request.json();
    if (!isPlainObject(parsed)) {
      return NextResponse.json({ error: "JSON body must be an object" }, { status: 400 });
    }
    update = parsed as TelegramUpdate;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  let chatId: number | string | undefined;
  let text = "";
  let callbackQueryId: string | undefined;
  let profileName: string | undefined;

  const callbackQuery = isPlainObject(update.callback_query)
    ? (update.callback_query as TelegramCallbackQuery)
    : undefined;
  const message = isPlainObject(update.message)
    ? (update.message as TelegramMessage)
    : undefined;

  if (callbackQuery) {
    const rawChatId = callbackQuery.message?.chat?.id;
    if (typeof rawChatId === "number" || typeof rawChatId === "string") {
      chatId = rawChatId;
    }
    if (typeof callbackQuery.data === "string") {
      text = callbackQuery.data.trim().slice(0, 200);
    }
    if (typeof callbackQuery.id === "string") {
      callbackQueryId = callbackQuery.id;
    }
    profileName = extractTelegramName(callbackQuery.from);
  } else if (message) {
    const rawChatId = message.chat?.id;
    if (typeof rawChatId === "number" || typeof rawChatId === "string") {
      chatId = rawChatId;
    }
    if (typeof message.text === "string") {
      text = normalizeTelegramCommand(message.text).slice(0, 200);
    }
    profileName = extractTelegramName(message.from);
  }

  if (chatId === undefined || chatId === null || !text) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const apiBase = token ? `https://api.telegram.org/bot${token}` : "";

  try {
    const reply = await processWhatsAppMessageAsync({
      phone: `tg:${String(chatId).slice(0, 32)}`,
      text,
      profileName,
    });

    if (token) {
      if (callbackQueryId) {
        const ackRes = await fetch(`${apiBase}/answerCallbackQuery`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ callback_query_id: callbackQueryId }),
        }).catch((err) => {
          console.error("Telegram answerCallbackQuery error:", err);
          return null;
        });
        if (ackRes && !ackRes.ok) {
          console.warn("Telegram answerCallbackQuery status:", ackRes.status);
        }
      }

      const keyboard = buildInlineKeyboard(reply.quickReplies);
      const sendPayload: Record<string, unknown> = {
        chat_id: chatId,
        text: whatsappMarkdownToTelegramHtml(reply.text),
        parse_mode: "HTML",
      };
      if (keyboard.length > 0) {
        sendPayload.reply_markup = { inline_keyboard: keyboard };
      }

      const sendRes = await fetch(`${apiBase}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify(sendPayload),
      }).catch((err) => {
        console.error("Telegram sendMessage error:", err);
        return null;
      });

      if (sendRes && !sendRes.ok) {
        console.warn("Telegram sendMessage failed with status:", sendRes.status);
        // Retry once without HTML parse_mode in case of malformed entity formatting
        if (sendRes.status === 400) {
          const fallbackPayload: Record<string, unknown> = {
            chat_id: chatId,
            text: reply.text.slice(0, 4000),
          };
          if (keyboard.length > 0) {
            fallbackPayload.reply_markup = { inline_keyboard: keyboard };
          }
          await fetch(`${apiBase}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify(fallbackPayload),
          }).catch((err) => {
            console.error("Telegram plain fallback sendMessage error:", err);
          });
        }
      }
    }

    return NextResponse.json({ ok: true, reply });
  } catch (err) {
    console.error("POST /api/telegram/webhook failed:", err);
    if (token && callbackQueryId) {
      await fetch(`${apiBase}/answerCallbackQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          callback_query_id: callbackQueryId,
          text: "Temporarily busy. Please try again.",
        }),
      }).catch(() => undefined);
    }
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
