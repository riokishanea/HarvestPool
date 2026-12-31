import type { Language } from "@/types/harvestpool";

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Strips WhatsApp markdown symbols (* _) so browser Speech Synthesis reads cleanly.
 */
function cleanForSpeech(text: string): string {
  return text
    .replace(/[*_`~]/g, "")
    .replace(/-{4,}/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Free built-in browser Read Aloud (Web Speech API, zero external API cost).
 * Calls onEnd when playback finishes or errors so UI buttons reset cleanly.
 */
export function speakText(text: string, lang: Language, onEnd?: () => void): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanForSpeech(text));
    utterance.lang = lang === "ml" ? "ml-IN" : "en-IN";
    utterance.rate = 0.95;
    if (onEnd) {
      utterance.onend = onEnd;
      utterance.onerror = onEnd;
    }
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}
