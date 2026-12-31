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
 * formatting to Telegram-safe HTML (truncated safely under 4096 chars).
 */
export function whatsappMarkdownToTelegramHtml(text: string): string {
  const escaped = (text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

  const converted = escaped
    .replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s.,!?:;)])/gm, "$1<i>$2</i>");

  if (converted.length <= 4000) return converted;

  let truncated = converted.slice(0, 3985);
  // Avoid cutting inside an open HTML tag or entity
  const lastLt = truncated.lastIndexOf("<");
  const lastGt = truncated.lastIndexOf(">");
  if (lastLt > lastGt) {
    truncated = truncated.slice(0, lastLt);
  }
  const lastAmp = truncated.lastIndexOf("&");
  const lastSemi = truncated.lastIndexOf(";");
  if (lastAmp > lastSemi && truncated.length - lastAmp <= 6) {
    truncated = truncated.slice(0, lastAmp);
  }

  // Close any unclosed <b> or <i> tags in reverse nesting order
  const openTags: string[] = [];
  for (const m of truncated.matchAll(/<\/?(b|i)>/g)) {
    const tag = m[1];
    if (m[0].startsWith("</")) {
      const idx = openTags.lastIndexOf(tag);
      if (idx !== -1) openTags.splice(idx, 1);
    } else {
      openTags.push(tag);
    }
  }
  const closing = openTags.reverse().map((t) => `</${t}>`).join("");
  return `${truncated}...${closing}`;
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

function truncateCodePoints(str: string, maxLen: number): string {
  const points = Array.from(str);
  return points.length > maxLen ? points.slice(0, maxLen).join("") : str;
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
    const label = truncateCodePoints((qr.label || "").trim(), 48);
    const data = truncateUtf8((qr.value || "").trim(), 64);
    if (!label || !data) continue;

    const btn: TelegramInlineButton = {
      text: label,
      callback_data: data,
    };

    if (Array.from(btn.text).length > 18) {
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
