"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Globe,
  PhoneCall,
  RotateCcw,
  Sprout,
  Truck,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { WhatsAppPhoneSimulator } from "@/components/farmer/WhatsAppPhoneSimulator";
import { UI_COPY, formatINR, formatNumber } from "@/constants/translations";
import { useSyncedPool } from "@/hooks/useSyncedPool";
import type {
  CropMarketSnapshot,
  Language,
  TruckPoolConfig,
  WhatsAppBotReply,
  WhatsAppMessage,
  WhatsAppQuickReply,
} from "@/types/harvestpool";

const CURL_SNIPPET = `# Test local webhook
curl -X POST http://localhost:3000/api/whatsapp/webhook \\
  -H "Content-Type: application/x-www-form-urlencoded" \\
  -d "From=whatsapp:+919847011201&Body=sample"

# Twilio / Meta production webhook URL:
# https://harvestpool-zeta.vercel.app/api/whatsapp/webhook`;

interface VoiceTurn {
  speaker: "farmer" | "bot";
  en: string;
  ml: string;
}

const VOICE_TURNS: VoiceTurn[] = [
  {
    speaker: "farmer",
    en: "I have 300 kg of tomatoes. What is the best rate today?",
    ml: "എനിക്ക് 300 കിലോ തക്കാളിയുണ്ട്. ഇന്ന് എവിടെയാണ് നല്ല വില?",
  },
  {
    speaker: "bot",
    en: "Local broker pays ₹18/kg (₹5,400). The Krishi Bhavan truck to Ernakulam pays ~₹29.97/kg net (+₹3,591 extra). Want to join?",
    ml: "ലോക്കൽ ബ്രോക്കർ ₹18/kg (₹5,400). കൃഷിഭവൻ ട്രക്ക് വഴി എറണാകുളത്ത് ഏകദേശം ₹29.97/kg (+₹3,591 അധികം). ചേരണോ?",
  },
  {
    speaker: "farmer",
    en: "Yes, book 300 kg Grade A.",
    ml: "അതെ, 300 കിലോ ഗ്രേഡ് A ബുക്ക് ചെയ്യൂ.",
  },
  {
    speaker: "bot",
    en: "Booked for tomorrow 5:30 AM. Your payout slip has been sent by SMS.",
    ml: "നാളെ രാവിലെ 5:30-ന് ബുക്ക് ചെയ്തു. പേയ്മെന്റ് സ്ലിപ്പ് SMS ആയി അയച്ചിട്ടുണ്ട്.",
  },
];

function getClockTime(): string {
  const now = new Date();
  return now.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function getWelcomeQuickReplies(lang: Language): WhatsAppQuickReply[] {
  if (lang === "ml") {
    return [
      { id: "m1", label: "1. വില & ബ്രേക്ക് ഈവൻ", value: "1" },
      { id: "m2", label: "2. ട്രക്കിൽ ചേരുക", value: "2" },
      { id: "m3", label: "3. ബിൽ പരിശോധന", value: "3" },
      { id: "m4", label: "4. ഇന്നത്തെ നിരക്ക്", value: "4" },
    ];
  }
  return [
    { id: "m1", label: "1. Breakeven", value: "1" },
    { id: "m2", label: "2. Join Truck", value: "2" },
    { id: "m3", label: "3. Audit Bill", value: "3" },
    { id: "m4", label: "4. Mandi Rates", value: "4" },
  ];
}

function buildWelcomeMessage(
  lang: Language,
  farmerCount: number,
  freightPerKg: number
): WhatsAppMessage {
  const text =
    lang === "ml"
      ? [
          `*നമസ്കാരം! HarvestPool*`,
          `താഴെ ഒരു ബട്ടൺ ടാപ്പ് ചെയ്യൂ:`,
          `1. വില & ബ്രേക്ക് ഈവൻ`,
          `2. ട്രക്കിൽ ചേരുക (${farmerCount} കർഷകർ · ${formatINR(freightPerKg, 2)}/kg)`,
          `3. ബിൽ പരിശോധന`,
          `4. ഇന്നത്തെ മണ്ഡി നിരക്ക്`,
        ].join("\n")
      : [
          `*Hello! HarvestPool*`,
          `Tap a button to start:`,
          `1. Check breakeven & best mandi`,
          `2. Join shared truck (${farmerCount} farmers · ${formatINR(freightPerKg, 2)}/kg)`,
          `3. Audit a buyer bill`,
          `4. Today's mandi rates`,
        ].join("\n");

  return {
    id: `welcome-${lang}-init`,
    sender: "bot",
    text,
    timestamp: lang === "ml" ? "ഇപ്പോൾ" : "Now",
    quickReplies: getWelcomeQuickReplies(lang),
  };
}

export function FarmerWhatsAppHub() {
  const [language, setLanguage] = useState<Language>("en");
  const { config, result, storageMode, isOffline, applyState } = useSyncedPool();
  const [liveTomato, setLiveTomato] = useState<CropMarketSnapshot | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/market-rates?crop=tomato", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((snap: CropMarketSnapshot | null) => {
        if (active && snap) setLiveTomato(snap);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const [messages, setMessages] = useState<WhatsAppMessage[]>(() => [
    buildWelcomeMessage("en", result.slips.length, result.pooledFreightPerKg),
  ]);
  const [isSending, setIsSending] = useState(false);
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [voiceStep, setVoiceStep] = useState(2);
  const [curlCopied, setCurlCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const msgIdRef = useRef(0);
  const chatEpochRef = useRef(0);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copy = UI_COPY[language];
  const fillPct = Math.min(100, Math.round(result.capacityUsedPct));
  const mandiLabel =
    language === "ml" ? config.targetMandiNameMl : config.targetMandiName;

  // Keep the untouched welcome bubble synced with live pool stats
  const displayedMessages =
    messages.length === 1 && messages[0].id.startsWith("welcome-")
      ? [
          buildWelcomeMessage(
            language,
            result.slips.length,
            result.pooledFreightPerKg
          ),
        ]
      : messages;

  const sendMessage = useCallback(
    async (rawText: string, languageOverride?: Language) => {
      const text = rawText.trim();
      if (!text || isSending) return;

      const requestedLang = languageOverride ?? language;
      const epoch = chatEpochRef.current;
      msgIdRef.current += 1;
      const farmerMsgId = `f-${msgIdRef.current}`;
      setMessages((prev) => [
        ...prev,
        {
          id: farmerMsgId,
          sender: "farmer",
          text,
          timestamp: getClockTime(),
        },
      ]);
      setIsSending(true);

      try {
        const res = await fetch("/api/whatsapp/webhook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: "farmer-demo",
            text,
            language: requestedLang,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const data = (await res.json()) as {
          reply: WhatsAppBotReply;
          pool?: { config: TruckPoolConfig };
        };

        if (data.pool) {
          applyState(data.pool.config);
        }

        if (epoch !== chatEpochRef.current) return;

        if (data.reply.language && data.reply.language !== requestedLang) {
          setLanguage(data.reply.language);
        }

        msgIdRef.current += 1;
        const botMsgId = `b-${msgIdRef.current}`;
        setMessages((prev) => [
          ...prev,
          {
            id: botMsgId,
            sender: "bot",
            text: data.reply.text,
            timestamp: getClockTime(),
            slipText: data.reply.slipText,
            quickReplies: data.reply.quickReplies,
          },
        ]);
      } catch {
        if (epoch !== chatEpochRef.current) return;
        const fallbackText =
          requestedLang === "ml"
            ? "കണക്ഷൻ തടസ്സം. വീണ്ടും ശ്രമിക്കുക."
            : "Connection issue. Please tap a button to try again.";
        msgIdRef.current += 1;
        const errMsgId = `err-${msgIdRef.current}`;
        setMessages((prev) => [
          ...prev,
          {
            id: errMsgId,
            sender: "bot",
            text: fallbackText,
            timestamp: getClockTime(),
            quickReplies: getWelcomeQuickReplies(requestedLang),
          },
        ]);
      } finally {
        if (epoch === chatEpochRef.current) {
          setIsSending(false);
        }
      }
    },
    [applyState, isSending, language]
  );

  const handleResetChat = useCallback(() => {
    chatEpochRef.current += 1;
    setIsSending(false);
    setMessages([
      buildWelcomeMessage(
        language,
        result.slips.length,
        result.pooledFreightPerKg
      ),
    ]);
    // Reset backend bot session so any in-progress flow is cleared cleanly
    void fetch("/api/whatsapp/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: "farmer-demo",
        text: "0",
        language,
      }),
    }).catch(() => undefined);
  }, [language, result.pooledFreightPerKg, result.slips.length]);

  const handleLanguageToggle = () => {
    if (isSending) return;
    const nextLang: Language = language === "en" ? "ml" : "en";
    setLanguage(nextLang);
    void sendMessage(nextLang, nextLang);
  };

  const handleCopyCurl = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(CURL_SNIPPET);
      ok = true;
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = CURL_SNIPPET;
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
    setCurlCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCurlCopied(false), 1800);
  };

  const quickActions = [
    {
      id: "be",
      command: "tomato 400",
      label: copy.farmer.scenarios.breakeven,
      icon: Calculator,
    },
    {
      id: "pool",
      command: "400 A",
      label: copy.farmer.scenarios.joinPool,
      icon: Truck,
    },
    {
      id: "audit",
      command: "sample",
      label: copy.farmer.scenarios.auditSample,
      icon: FileText,
    },
  ];

  return (
    <div className="min-h-dvh bg-[#F8F6F1] text-[#1A1A17] flex flex-col">
      {/* Minimal Header */}
      <header className="border-b border-[#E5E0D5] bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#14532D] text-white">
              <Sprout className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <span className="text-[1.0625rem] font-semibold tracking-tight text-[#1A1A17]">
              {copy.brand}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSending}
              onClick={handleLanguageToggle}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E5E0D5] bg-[#F8F6F1] px-3 text-[0.8125rem] font-medium text-[#1A1A17] transition-transform hover:bg-[#F2EFE8] active:scale-[0.98] disabled:opacity-50"
              aria-label="Toggle language between English and Malayalam"
            >
              <Globe className="h-4 w-4 text-[#14532D]" strokeWidth={1.75} aria-hidden="true" />
              <span>{language === "en" ? "മലയാളം" : "EN"}</span>
            </button>

            <Link
              href="/coordinator"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-[0.8125rem] font-medium text-[#14532D] transition-colors hover:bg-[#F2EFE8] active:scale-[0.98]"
            >
              <span>{copy.coordinatorPortalLink}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      {/* Calm, Focused 2-Column Layout */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:py-10">
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12">
          {/* Left: Clear intro + 3 simple buttons + slim truck line */}
          <div className="space-y-8">
            <div>
              <h1 className="text-[1.875rem] font-semibold leading-[1.15] tracking-tight text-[#1A1A17] sm:text-[2.25rem]">
                {copy.farmer.title}
              </h1>
              <p className="mt-3 max-w-[48ch] text-[1rem] leading-relaxed text-[#57534E]">
                {copy.farmer.subtitle}
              </p>
            </div>

            {/* 3 Simple Try-it-Now Buttons */}
            <div>
              <p className="mb-3 text-[0.8125rem] font-medium text-[#57534E]">
                {copy.farmer.scenariosTitle}
              </p>
              <div className="space-y-2.5">
                {quickActions.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isSending}
                      onClick={() => void sendMessage(item.command)}
                      className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl border border-[#E5E0D5] bg-white px-4 py-3 text-left transition-transform hover:border-[#14532D] active:scale-[0.98] disabled:opacity-50"
                    >
                      <span className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F2EFE8] text-[#14532D]">
                          <Icon className="h-4.5 w-4.5" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <span className="text-[0.95rem] font-medium text-[#1A1A17]">
                          {item.label}
                        </span>
                      </span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-[#57534E]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Slim Live Village Truck Strip */}
            <div className="space-y-2.5 pt-2 border-t border-[#E5E0D5]">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[0.875rem]">
                <span className="font-medium text-[#1A1A17]">
                  {copy.farmer.poolCardTitle} · {mandiLabel}
                </span>
                <span className="font-semibold text-[#14532D] tabular-nums">
                  {formatINR(result.pooledFreightPerKg, 2)}/kg
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-[#E5E0D5]"
                role="progressbar"
                aria-valuenow={fillPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Truck capacity used"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    result.isOverCapacity ? "bg-[#9A3412]" : "bg-[#14532D]"
                  }`}
                  style={{ width: `${fillPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[0.78rem] text-[#57534E] tabular-nums">
                <span>
                  {formatNumber(result.slips.length)} {copy.farmer.farmersLabel} ·{" "}
                  {formatNumber(result.totalWeightKg)}/{formatNumber(config.truckCapacityKg)} kg{" "}
                  {copy.farmer.filledLabel}
                </span>
                {isOffline ? (
                  <span className="font-medium text-[#9A3412]">
                    {language === "ml" ? "ഓഫ്‌ലൈൻ കാഷ്" : "Offline cache"}
                  </span>
                ) : null}
              </div>

              {/* Compact Live Data & DB Status Row */}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[0.75rem]">
                {liveTomato ? (
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium tabular-nums ${
                      liveTomato.source === "vfpck-live"
                        ? "bg-[#ECFDF5] text-[#14532D]"
                        : "bg-[#F2EFE8] text-[#57534E]"
                    }`}
                  >
                    {liveTomato.source === "vfpck-live"
                      ? `${language === "ml" ? "ലൈവ് VFPCK" : "Live VFPCK"} · ${
                          language === "ml"
                            ? (liveTomato.mandis.find((m) => m.id === "ernakulam")?.nameMl ??
                              liveTomato.mandis[0]?.nameMl ??
                              "")
                            : (liveTomato.mandis.find((m) => m.id === "ernakulam")?.name ??
                              liveTomato.mandis[0]?.name ??
                              "")
                        } ${formatINR(
                          liveTomato.mandis.find((m) => m.id === "ernakulam")?.gradeARatePerKg ??
                            liveTomato.mandis[0]?.gradeARatePerKg ??
                            0
                        )}/kg`
                      : liveTomato.sourceLabel}
                  </span>
                ) : null}
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ${
                    storageMode === "supabase"
                      ? "bg-[#ECFDF5] text-[#14532D]"
                      : "bg-[#F2EFE8] text-[#57534E]"
                  }`}
                >
                  {storageMode === "supabase"
                    ? "Supabase DB"
                    : language === "ml"
                      ? "ഡെമോ DB"
                      : "Demo DB"}
                </span>
              </div>
            </div>

            {/* Quiet Progressive Disclosure for Technical / Phase 2 Info */}
            <div className="pt-1">
              <button
                type="button"
                aria-expanded={extrasOpen}
                aria-controls="extras-panel"
                onClick={() => setExtrasOpen((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-[0.8125rem] font-medium text-[#57534E] transition-colors hover:text-[#1A1A17] active:scale-[0.98]"
              >
                <span>{copy.farmer.webhookTitle}</span>
                {extrasOpen ? (
                  <ChevronUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>

              {extrasOpen ? (
                <div
                  id="extras-panel"
                  className="mt-3 space-y-6 rounded-2xl border border-[#E5E0D5] bg-white p-5 text-[0.875rem] leading-relaxed text-[#57534E]"
                >
                  {/* Webhook setup */}
                  <div className="space-y-3">
                    <p>{copy.farmer.webhookDesc}</p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[0.75rem] font-medium text-[#1A1A17]">
                        TwiML test command
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCurl()}
                        className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md bg-[#F2EFE8] px-3 text-[0.75rem] font-medium text-[#1A1A17] active:scale-[0.98]"
                      >
                        {curlCopied ? (
                          <Check className="h-3.5 w-3.5 text-[#14532D]" strokeWidth={2} />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-[#57534E]" strokeWidth={1.75} />
                        )}
                        <span>{curlCopied ? copy.farmer.copied : copy.farmer.copySlip}</span>
                      </button>
                    </div>
                    <pre className="select-text overflow-x-auto overscroll-x-contain rounded-lg bg-[#F2EFE8] p-3 font-mono text-[0.75rem] text-[#1A1A17]">
                      {CURL_SNIPPET}
                    </pre>
                  </div>

                  {/* Phase 2 Voice Call */}
                  <div className="space-y-3 border-t border-[#E5E0D5] pt-5">
                    <div className="flex items-center gap-2 font-semibold text-[#1A1A17]">
                      <PhoneCall className="h-4 w-4 text-[#9A3412]" strokeWidth={1.75} />
                      <span>{copy.farmer.voiceTitle}</span>
                    </div>
                    <p className="text-[0.8125rem]">{copy.farmer.voiceSub}</p>
                    <div className="space-y-2">
                      {VOICE_TURNS.slice(0, voiceStep).map((turn, idx) => (
                        <div
                          key={`vt-${idx}`}
                          className="rounded-lg bg-[#F8F6F1] px-3 py-2 text-[0.8125rem] text-[#1A1A17]"
                        >
                          <span className="mr-2 font-semibold text-[#14532D]">
                            {turn.speaker === "farmer"
                              ? language === "ml"
                                ? "കർഷകൻ:"
                                : "Farmer:"
                              : "AI:"}
                          </span>
                          {language === "ml" ? turn.ml : turn.en}
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      {voiceStep < VOICE_TURNS.length ? (
                        <button
                          type="button"
                          onClick={() =>
                            setVoiceStep((prev) => Math.min(VOICE_TURNS.length, prev + 1))
                          }
                          className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-lg bg-[#14532D] px-3.5 text-[0.8125rem] font-medium text-white active:scale-[0.98]"
                        >
                          {language === "ml" ? "അടുത്തത്" : "Next turn"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setVoiceStep(1)}
                        className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-lg bg-[#F2EFE8] px-3.5 text-[0.8125rem] font-medium text-[#1A1A17] active:scale-[0.98]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>{language === "ml" ? "റീസെറ്റ്" : "Restart"}</span>
                      </button>
                    </div>
                    <div className="flex items-start gap-2 pt-2 text-[0.78rem] text-[#57534E]">
                      <Warehouse className="mt-0.5 h-4 w-4 shrink-0 text-[#9A3412]" strokeWidth={1.75} />
                      <span>
                        <strong className="text-[#1A1A17]">{copy.farmer.enwrTitle}:</strong>{" "}
                        {copy.farmer.enwrDesc}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Right: Clean WhatsApp Phone Simulator */}
          <div className="lg:sticky lg:top-6">
            <WhatsAppPhoneSimulator
              language={language}
              messages={displayedMessages}
              isSending={isSending}
              onSend={(text) => void sendMessage(text)}
              onReset={handleResetChat}
            />
          </div>
        </div>
      </main>

      {/* Quiet Single-Line Footer */}
      <footer className="border-t border-[#E5E0D5] bg-white pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 text-[0.75rem] text-[#57534E] sm:px-6">
          <span>{copy.footer.privacy}</span>
          <span>{copy.footer.sources}</span>
        </div>
      </footer>
    </div>
  );
}
