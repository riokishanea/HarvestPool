"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  RotateCcw,
  Send,
  Sprout,
  Volume2,
  VolumeX,
} from "lucide-react";
import { UI_COPY } from "@/constants/translations";
import {
  buildWhatsAppShareUrl,
  speakText,
  stopSpeaking,
} from "@/lib/whatsapp/share";
import type { Language, WhatsAppMessage } from "@/types/harvestpool";

interface WhatsAppPhoneSimulatorProps {
  language: Language;
  messages: WhatsAppMessage[];
  isSending: boolean;
  onSend: (text: string) => void;
  onReset: () => void;
}

function renderBoldSegments(line: string, keyPrefix: string) {
  const parts = line.split(/(\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-[#1A1A17]">
          {part.slice(1, -1)}
        </strong>
      );
    }
    return <span key={`${keyPrefix}-${idx}`}>{part}</span>;
  });
}

function FormattedBotText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1 text-[0.9375rem] leading-relaxed text-[#1A1A17] tabular-nums">
      {lines.map((line, idx) => {
        if (/^-{4,}$/.test(line.trim())) {
          return (
            <hr
              key={`sep-${idx}`}
              className="my-2 border-0 border-t border-[#E5E0D5]"
            />
          );
        }
        if (line.trim() === "") {
          return <div key={`sp-${idx}`} className="h-1.5" aria-hidden="true" />;
        }
        return (
          <p key={`ln-${idx}`} className="break-words">
            {renderBoldSegments(line, `ln-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

export function WhatsAppPhoneSimulator({
  language,
  messages,
  isSending,
  onSend,
  onReset,
}: WhatsAppPhoneSimulatorProps) {
  const copy = UI_COPY[language].farmer;
  const [draft, setDraft] = useState("");
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [speechNotice, setSpeechNotice] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const speechTimerRef = useRef<number | null>(null);

  // Latest bot message quick replies derived during render
  let latestQuickReplies = messages[0]?.quickReplies ?? [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].sender === "bot") {
      latestQuickReplies = messages[i].quickReplies ?? [];
      break;
    }
  }

  useEffect(() => {
    const el = scrollerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, isSending]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    stopSpeaking();
    setSpeakingId(null);
  }, [language]);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isSending) return;
    setDraft("");
    onSend(trimmed);
  };

  const handleReadAloud = (msg: WhatsAppMessage) => {
    if (speakingId === msg.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    const started = speakText(msg.slipText ?? msg.text, language, () => {
      setSpeakingId(null);
    });
    if (!started) {
      setSpeechNotice(true);
      setSpeakingId(null);
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current);
      }
      speechTimerRef.current = window.setTimeout(() => setSpeechNotice(false), 3000);
      return;
    }
    setSpeechNotice(false);
    setSpeakingId(msg.id);
  };

  const handleCopySlip = async (msgId: string, slipText: string) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(slipText);
      ok = true;
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = slipText;
        area.setAttribute("readonly", "");
        area.style.position = "absolute";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand("copy");
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    if (!ok) return;
    setCopiedId(msgId);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
    }, 1800);
  };

  const handleResetClick = () => {
    stopSpeaking();
    setSpeakingId(null);
    setDraft("");
    onReset();
  };

  return (
    <section
      aria-label={copy.botName}
      className="flex flex-col overflow-hidden rounded-[24px] border border-[#D5CEC0] bg-[#ECE5DD]"
    >
      {/* WhatsApp header chrome */}
      <div className="flex items-center justify-between gap-3 bg-[#075E54] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#14532D] text-white">
            <Sprout className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[0.95rem] font-semibold leading-tight tracking-tight">
              {copy.botName}
            </p>
            <p className="truncate text-[0.75rem] leading-tight text-[#DCF8C6]">
              {copy.botStatus}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetClick}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[#064E46] px-3 py-1.5 text-[0.75rem] font-medium text-white transition-transform hover:bg-[#05413A] active:scale-[0.98]"
          aria-label={copy.resetChat}
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{copy.resetChat}</span>
        </button>
      </div>

      {/* Chat message area */}
      <div
        ref={scrollerRef}
        role="log"
        aria-live="polite"
        aria-busy={isSending}
        className="overscroll-contain-y flex h-[430px] flex-col gap-3 bg-[#ECE5DD] px-3 py-4 sm:h-[480px] sm:px-4"
      >

        {messages.map((msg) => {
          const isBot = msg.sender === "bot";

          if (!isBot) {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[84%] rounded-2xl rounded-tr-sm bg-[#DCF8C6] px-3.5 py-2.5 text-[#1A1A17]">
                  <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed tabular-nums">
                    {msg.text}
                  </p>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[0.7rem] text-[#3F4E3C] tabular-nums">
                    <span>{msg.timestamp}</span>
                    <span className="inline-flex items-center" aria-hidden="true">
                      <Check className="h-3 w-3 text-[#075E54]" strokeWidth={2} />
                      <Check className="-ml-1.5 h-3 w-3 text-[#075E54]" strokeWidth={2} />
                    </span>
                  </div>
                </div>
              </div>
            );
          }

          const isSpeaking = speakingId === msg.id;
          const isCopied = copiedId === msg.id;

          return (
            <div key={msg.id} className="flex justify-start">
              <div className="w-full max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3.5 py-3 text-[#1A1A17]">
                <FormattedBotText text={msg.text} />

                {msg.slipText ? (
                  <pre className="mt-2.5 select-text overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-[#F2EFE8] p-3 font-mono text-[0.75rem] leading-relaxed text-[#1A1A17] tabular-nums">
                    {msg.slipText}
                  </pre>
                ) : null}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EFE8] pt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleReadAloud(msg)}
                      className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-lg bg-[#F2EFE8] px-3 py-1 text-[0.75rem] font-medium text-[#1A1A17] transition-transform hover:bg-[#E5E0D5] active:scale-[0.98]"
                      aria-label={
                        isSpeaking
                          ? language === "ml"
                            ? "നിർത്തുക"
                            : "Stop reading"
                          : copy.readAloud
                      }
                    >
                      {isSpeaking ? (
                        <VolumeX
                          className="h-3.5 w-3.5 text-[#9A3412]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Volume2
                          className="h-3.5 w-3.5 text-[#14532D]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {isSpeaking
                          ? language === "ml"
                            ? "നിർത്തുക"
                            : "Stop"
                          : copy.readAloud}
                      </span>
                    </button>

                    {msg.slipText ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopySlip(msg.id, msg.slipText!)}
                          className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-lg bg-[#F2EFE8] px-3 py-1 text-[0.75rem] font-medium text-[#1A1A17] transition-transform hover:bg-[#E5E0D5] active:scale-[0.98]"
                        >
                          {isCopied ? (
                            <Check
                              className="h-3.5 w-3.5 text-[#14532D]"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy
                              className="h-3.5 w-3.5 text-[#57534E]"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>{isCopied ? copy.copied : copy.copySlip}</span>
                        </button>

                        <a
                          href={buildWhatsAppShareUrl(msg.slipText)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-1 text-[0.75rem] font-medium text-white transition-transform hover:bg-[#114626] active:scale-[0.98]"
                        >
                          <ExternalLink
                            className="h-3.5 w-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{copy.shareWa}</span>
                        </a>
                      </>
                    ) : null}
                  </div>

                  <span className="text-[0.7rem] text-[#57534E] tabular-nums">
                    {msg.timestamp}
                  </span>
                </div>
              </div>
            </div>
          );
        })}

        {isSending ? (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-tl-sm bg-white px-4 py-2.5 text-[0.85rem] text-[#57534E]">
              {language === "ml" ? "കണക്കാക്കുന്നു..." : "Calculating..."}
            </div>
          </div>
        ) : null}
      </div>

      {speechNotice ? (
        <div className="bg-[#F2EFE8] px-4 py-1.5 text-[0.75rem] text-[#57534E]">
          {language === "ml"
            ? "ഈ ബ്രൗസറിൽ വോയ്സ് റീഡ്-അലൗഡ് ലഭ്യമല്ല."
            : "Read Aloud is not supported in this browser."}
        </div>
      ) : null}

      {/* Quick reply chips */}
      {latestQuickReplies.length > 0 ? (
        <div
          aria-label={language === "ml" ? "വേഗത്തിലുള്ള മറുപടികൾ" : "Quick replies"}
          className="flex flex-wrap gap-2 border-t border-[#D5CEC0] bg-[#F2EFE8] px-3 py-2.5"
        >
          {latestQuickReplies.map((qr) => (
            <button
              key={qr.id}
              type="button"
              disabled={isSending}
              onClick={() => onSend(qr.value)}
              className="min-h-[44px] rounded-full border border-[#14532D] bg-white px-3.5 py-2 text-left text-[0.8125rem] font-medium text-[#14532D] transition-transform hover:bg-[#14532D] hover:text-white active:scale-[0.98] disabled:opacity-50"
            >
              {qr.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Message input bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#D5CEC0] bg-[#F8F6F1] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={copy.inputPlaceholder}
          enterKeyHint="send"
          disabled={isSending}
          aria-label={copy.inputPlaceholder}
          className="min-h-[44px] min-w-0 flex-1 rounded-full border border-[#E5E0D5] bg-white px-4 text-base text-[#1A1A17] placeholder:text-[#78716C] focus:border-[#14532D] focus-visible:outline-2 focus-visible:outline-[#14532D] focus-visible:outline-offset-0 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={isSending || !draft.trim()}
          aria-label={copy.send}
          className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-[#075E54] text-white transition-transform hover:bg-[#064E46] active:scale-[0.98] disabled:opacity-45"
        >
          <Send className="h-4.5 w-4.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
