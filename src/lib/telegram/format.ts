import type { WhatsAppQuickReply } from "@/types/harvestpool";

export interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

const SLASH_COMMAND_MAP: Record<string, string> = {
  start: "hi",
  menu: "menu",
  help: "menu",
  ml: "ml",
  en: "en",
  rates: "4",
  join: "2",
  pool: "2",
  audit: "3",
  sample: "sample",
  breakeven: "1",
};

/**
 * Normalizes Telegram slash commands (e.g. "/start ref", "/rates@BotName")
 * into commands understood by the shared HarvestPool bot engine.
 */
export function normalizeTelegramCommand(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("/")) {
    const firstToken = trimmed.split(/\s+/)[0];
    const cmd = firstToken.slice(1).split("@")[0].toLowerCase();
    if (cmd in SLASH_COMMAND_MAP) {
      return SLASH_COMMAND_MAP[cmd];
    }
    const rest = trimmed.slice(firstToken.length).trim();
    return rest ? `${cmd} ${rest}` : cmd;
  }

  return trimmed;
}

/**
 * Escapes HTML entities and converts WhatsApp-style *bold* and _italic_
 * formatting to Telegram-safe HTML (truncated to stay under 4096 chars).
 */
export function whatsappMarkdownToTelegramHtml(text: string): string {
  const escaped = (text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

  const converted = escaped
    .replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s.,!?:;)])/gm, "$1<i>$2</i>");

  return converted.length > 4000 ? `${converted.slice(0, 3997)}...` : converted;
}

function truncateUtf8(str: string, maxBytes: number): string {
  const buf = Buffer.from(str, "utf8");
  if (buf.length <= maxBytes) return str;
  let out = "";
  for (const ch of str) {
    if (Buffer.byteLength(out + ch, "utf8") > maxBytes) break;
    out += ch;
  }
  return out;
}

/**
 * Converts quick-reply options into Telegram inline keyboard rows.
 * Uses 1 button/row for longer/Malayalam labels, 2/row for compact labels,
 * and caps callback_data to Telegram's 64-byte UTF-8 limit.
 */
export function buildInlineKeyboard(
  quickReplies: WhatsAppQuickReply[]
): TelegramInlineButton[][] {
  if (!quickReplies || quickReplies.length === 0) return [];

  const rows: TelegramInlineButton[][] = [];
  let pendingRow: TelegramInlineButton[] = [];

  for (const qr of quickReplies) {
    const btn: TelegramInlineButton = {
      text: qr.label.slice(0, 48),
      callback_data: truncateUtf8(qr.value, 64),
    };

    if (btn.text.length > 18) {
      if (pendingRow.length > 0) {
        rows.push(pendingRow);
        pendingRow = [];
      }
      rows.push([btn]);
    } else {
      pendingRow.push(btn);
      if (pendingRow.length === 2) {
        rows.push(pendingRow);
        pendingRow = [];
      }
    }
  }

  if (pendingRow.length > 0) {
    rows.push(pendingRow);
  }

  return rows;
}
