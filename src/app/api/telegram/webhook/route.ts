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

interface TelegramChat {
  id?: number | string;
}

interface TelegramMessage {
  chat?: TelegramChat;
  text?: string;
}

interface TelegramCallbackQuery {
  id?: string;
  data?: string;
  message?: TelegramMessage;
}

interface TelegramUpdate {
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

/**
 * Health check for the Telegram Bot webhook endpoint.
 * Never exposes TELEGRAM_BOT_TOKEN.
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    configured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    webhookUrl: "https://harvestpool-zeta.vercel.app/api/telegram/webhook",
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
  }

  let update: TelegramUpdate = {};
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  let chatId: number | string | undefined;
  let text = "";
  let callbackQueryId: string | undefined;

  if (update.callback_query) {
    chatId = update.callback_query.message?.chat?.id;
    text = (update.callback_query.data || "").trim().slice(0, 200);
    callbackQueryId = update.callback_query.id;
  } else if (update.message) {
    chatId = update.message.chat?.id;
    text = normalizeTelegramCommand(update.message.text || "").slice(0, 200);
  }

  if (chatId === undefined || chatId === null || !text) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const reply = await processWhatsAppMessageAsync({
    phone: `tg:${String(chatId).slice(0, 32)}`,
    text,
  });

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (token) {
    const apiBase = `https://api.telegram.org/bot${token}`;

    if (callbackQueryId) {
      await fetch(`${apiBase}/answerCallbackQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callback_query_id: callbackQueryId }),
      }).catch((err) => {
        console.error("Telegram answerCallbackQuery error:", err);
      });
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

    await fetch(`${apiBase}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sendPayload),
    }).catch((err) => {
      console.error("Telegram sendMessage error:", err);
    });
  }

  return NextResponse.json({ ok: true, reply });
}
