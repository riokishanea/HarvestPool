"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink } from "lucide-react";
import { APMC_RULES, BILL_AUDIT_PRESETS } from "@/constants/apmc-rules";
import { formatINR } from "@/constants/translations";
import { auditBuyerBill, formatWhatsAppAuditReceipt } from "@/lib/finance/auditor";
import { buildWhatsAppShareUrl } from "@/lib/whatsapp/share";
import type { BillAuditInput, Language } from "@/types/harvestpool";

interface BillAuditorTabProps {
  lang: Language;
}

export function BillAuditorTab({ lang }: BillAuditorTabProps) {
  const isMl = lang === "ml";
  const [input, setInput] = useState<BillAuditInput>(
    BILL_AUDIT_PRESETS["unfair-broker"].input
  );
  const [showCapEdit, setShowCapEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const result = useMemo(() => auditBuyerBill(input), [input]);
  const receiptText = useMemo(
    () => formatWhatsAppAuditReceipt(result, input, lang),
    [input, lang, result]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
    } catch {
      const area = document.createElement("textarea");
      area.value = receiptText;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="no-print grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
      {/* Left: 5 Slip Inputs + 2 Sample Presets */}
      <section className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setInput(BILL_AUDIT_PRESETS["unfair-broker"].input)}
            className="min-h-[40px] sm:min-h-[34px] px-3 rounded-lg bg-[#FEF2F2] text-[#991B1B] text-xs font-medium active:scale-[0.98] cursor-pointer"
          >
            {isMl ? "അന്യായ ഉദാഹരണം" : "Try Unfair Sample"}
          </button>
          <button
            type="button"
            onClick={() => setInput(BILL_AUDIT_PRESETS["fair-apmc"].input)}
            className="min-h-[40px] sm:min-h-[34px] px-3 rounded-lg bg-[#ECFDF5] text-[#14532D] text-xs font-medium active:scale-[0.98] cursor-pointer"
          >
            {isMl ? "ന്യായമായ ഉദാഹരണം" : "Try Fair Sample"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ഭാരം (kg)" : "Weight (kg)"}
            <input
              type="number"
              inputMode="decimal"
              value={input.weightKg}
              onChange={(e) => setInput((p) => ({ ...p, weightKg: Number(e.target.value) || 0 }))}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "വില (₹/kg)" : "Rate (₹/kg)"}
            <input
              type="number"
              inputMode="decimal"
              value={input.agreedRatePerKg}
              onChange={(e) =>
                setInput((p) => ({ ...p, agreedRatePerKg: Number(e.target.value) || 0 }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കമ്മീഷൻ (₹)" : "Commission (₹)"}
            <input
              type="number"
              inputMode="decimal"
              value={input.commissionCharged}
              onChange={(e) =>
                setInput((p) => ({ ...p, commissionCharged: Number(e.target.value) || 0 }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ഭാരം കുറവ് (kg)" : "Weight cut (kg)"}
            <input
              type="number"
              inputMode="decimal"
              value={input.moistureCutKg}
              onChange={(e) =>
                setInput((p) => ({ ...p, moistureCutKg: Number(e.target.value) || 0 }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കൂലി / ഫീസ് (₹)" : "Handling (₹)"}
            <input
              type="number"
              inputMode="decimal"
              value={input.handlingFeesCharged}
              onChange={(e) =>
                setInput((p) => ({ ...p, handlingFeesCharged: Number(e.target.value) || 0 }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കയ്യിൽ കിട്ടിയത് (₹)" : "Cash paid (₹)"}
            <input
              type="number"
              inputMode="decimal"
              value={input.netPaidByBuyer ?? ""}
              onChange={(e) =>
                setInput((p) => ({
                  ...p,
                  netPaidByBuyer: e.target.value === "" ? undefined : Number(e.target.value),
                }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
        </div>

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowCapEdit((prev) => !prev)}
            className="text-xs font-medium text-[#57534E] hover:text-[#1A1A17] cursor-pointer"
          >
            {isMl
              ? `APMC/VFPCK പരിധി: ${input.commissionCapPct ?? APMC_RULES.MAX_COMMISSION_PCT}% (മാറ്റുക)`
              : `Regulated commission cap: ${input.commissionCapPct ?? APMC_RULES.MAX_COMMISSION_PCT}% (edit)`}
          </button>
          {showCapEdit ? (
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={25}
              step={0.5}
              aria-label="Commission cap percentage"
              value={input.commissionCapPct ?? APMC_RULES.MAX_COMMISSION_PCT}
              onChange={(e) =>
                setInput((p) => ({
                  ...p,
                  commissionCapPct: Math.max(0, Math.min(25, Number(e.target.value) || 0)),
                }))
              }
              className="mt-2 w-28 min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          ) : null}
        </div>
      </section>

      {/* Right: Bold Verdict + 4 Check Lines + Share */}
      <section className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#E5E0D5] ${
            result.verdict === "overcharged"
              ? "bg-[#FEF2F2] text-[#991B1B]"
              : "bg-[#ECFDF5] text-[#14532D]"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {result.verdict === "overcharged" ? (
              <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.75} />
            )}
            <div>
              <div className="text-base font-semibold tabular-nums">
                {result.verdict === "overcharged"
                  ? isMl
                    ? `അധിക ചാർജ്: ${formatINR(Math.round(result.totalIllegalOvercharge))}`
                    : `Overcharge detected: ${formatINR(Math.round(result.totalIllegalOvercharge))}`
                  : isMl
                    ? "ബിൽ ശരിയാണ്"
                    : "Clean bill — within norms"}
              </div>
              <div className="text-xs opacity-90 tabular-nums">
                {isMl ? "ന്യായമായ തുക" : "Fair payout"}:{" "}
                {formatINR(Math.round(result.expectedFairPayout))} ·{" "}
                {isMl ? "നൽകിയത്" : "Paid"}: {formatINR(Math.round(result.actualSlipPayout))}
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-white border border-[#D5CEC0] text-xs font-medium text-[#1A1A17] active:scale-[0.98] cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#14532D]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? (isMl ? "പകർത്തി" : "Copied") : (isMl ? "പകർത്തുക" : "Copy")}
            </button>
            <a
              href={buildWhatsAppShareUrl(receiptText)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-[#14532D] text-white text-xs font-medium active:scale-[0.98]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              WhatsApp
            </a>
          </div>
        </div>

        <div className="divide-y divide-[#F2EFE8]">
          {result.flags.map((flag) => (
            <div
              key={flag.id}
              className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5"
            >
              <div>
                <div className="text-sm font-medium text-[#1A1A17]">
                  {isMl ? flag.titleMl : flag.title}
                </div>
                <div className="text-xs text-[#57534E]">
                  {isMl ? flag.detailMl : flag.detail}
                </div>
              </div>
              <div className="text-right tabular-nums">
                {flag.severity === "violation" ? (
                  <span className="text-sm font-semibold text-[#991B1B]">
                    +{formatINR(Math.round(flag.illegalOvercharge))}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-[#14532D]">
                    {isMl ? "ശരി" : "OK"}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
