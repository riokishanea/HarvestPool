"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, Save } from "lucide-react";
import { APMC_RULES, BILL_AUDIT_PRESETS } from "@/constants/apmc-rules";
import { formatINR, formatNumber } from "@/constants/translations";
import { auditBuyerBill, formatWhatsAppAuditReceipt } from "@/lib/finance/auditor";
import { buildWhatsAppShareUrl } from "@/lib/whatsapp/share";
import type {
  BillAuditInput,
  BillAuditRecord,
  BillAuditSummary,
  FarmerChannel,
  Language,
} from "@/types/harvestpool";

interface BillAuditorTabProps {
  lang: Language;
  audits: BillAuditRecord[];
  auditSummary: BillAuditSummary;
  onSaveAudit: (
    input: BillAuditInput & { farmerName?: string; channel?: FarmerChannel }
  ) => Promise<boolean>;
}

function parseNonNeg(raw: string): number {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export function BillAuditorTab({
  lang,
  audits,
  auditSummary,
  onSaveAudit,
}: BillAuditorTabProps) {
  const isMl = lang === "ml";
  const [input, setInput] = useState<BillAuditInput>(
    BILL_AUDIT_PRESETS["unfair-broker"].input
  );
  const [farmerName, setFarmerName] = useState("Ramesh Nair");
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [showCapEdit, setShowCapEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const result = useMemo(() => auditBuyerBill(input), [input]);
  const receiptText = useMemo(
    () => formatWhatsAppAuditReceipt(result, input, lang),
    [input, lang, result]
  );

  const handleCopy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(receiptText);
      ok = true;
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = receiptText;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand("copy");
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveToLog = async () => {
    setSaving(true);
    setSavedNotice(false);
    setSaveError("");
    const ok = await onSaveAudit({
      ...input,
      farmerName: farmerName.trim() || "Village Farmer",
      channel: "krishibhavan-walkin",
    });
    setSaving(false);
    if (ok) {
      setSavedNotice(true);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => setSavedNotice(false), 2500);
    } else {
      setSaveError(
        isMl
          ? "ബിൽ സേവ് ചെയ്യാനായില്ല. വീണ്ടും ശ്രമിക്കുക."
          : "Could not save audit. Please try again."
      );
    }
  };

  return (
    <div className="no-print space-y-6">
    <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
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

        <label className="block text-xs font-medium text-[#57534E]">
          {isMl ? "കർഷകന്റെ പേര് (രേഖയ്ക്കായി)" : "Farmer name (for Krishi Bhavan log)"}
          <input
            type="text"
            value={farmerName}
            onChange={(e) => setFarmerName(e.target.value)}
            placeholder="Ramesh Nair"
            className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ഭാരം (kg)" : "Weight (kg)"}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={input.weightKg}
              onChange={(e) => setInput((p) => ({ ...p, weightKg: parseNonNeg(e.target.value) }))}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "വില (₹/kg)" : "Rate (₹/kg)"}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={input.agreedRatePerKg}
              onChange={(e) =>
                setInput((p) => ({ ...p, agreedRatePerKg: parseNonNeg(e.target.value) }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കമ്മീഷൻ (₹)" : "Commission (₹)"}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={input.commissionCharged}
              onChange={(e) =>
                setInput((p) => ({ ...p, commissionCharged: parseNonNeg(e.target.value) }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ഭാരം കുറവ് (kg)" : "Weight cut (kg)"}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={input.moistureCutKg}
              onChange={(e) =>
                setInput((p) => ({ ...p, moistureCutKg: parseNonNeg(e.target.value) }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കൂലി / ഫീസ് (₹)" : "Handling (₹)"}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={input.handlingFeesCharged}
              onChange={(e) =>
                setInput((p) => ({ ...p, handlingFeesCharged: parseNonNeg(e.target.value) }))
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കയ്യിൽ കിട്ടിയത് (₹)" : "Cash paid (₹)"}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={input.netPaidByBuyer ?? ""}
              onChange={(e) =>
                setInput((p) => {
                  if (e.target.value === "") return { ...p, netPaidByBuyer: undefined };
                  const num = Number(e.target.value);
                  return {
                    ...p,
                    netPaidByBuyer: Number.isFinite(num) ? Math.max(0, num) : undefined,
                  };
                })
              }
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            aria-expanded={showCapEdit}
            onClick={() => setShowCapEdit((prev) => !prev)}
            className="text-xs font-medium text-[#57534E] hover:text-[#1A1A17] cursor-pointer"
          >
            {isMl
              ? `APMC/VFPCK പരിധി: ${input.commissionCapPct ?? APMC_RULES.MAX_COMMISSION_PCT}% (മാറ്റുക)`
              : `Regulated commission cap: ${input.commissionCapPct ?? APMC_RULES.MAX_COMMISSION_PCT}% (edit)`}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveToLog()}
            className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg bg-[#14532D] text-white text-xs font-medium active:scale-[0.98] disabled:opacity-60 cursor-pointer"
          >
            {savedNotice ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {savedNotice
              ? isMl
                ? "സേവ് ചെയ്തു"
                : "Saved"
              : saving
                ? isMl
                  ? "സേവ് ചെയ്യുന്നു..."
                  : "Saving..."
                : isMl
                  ? "രേഖയിൽ സേവ് ചെയ്യുക"
                  : "Save to Log"}
          </button>
        </div>
        {saveError ? (
          <p className="text-xs font-medium text-[#991B1B]" role="alert">
            {saveError}
          </p>
        ) : null}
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
            className="mt-1 w-28 min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
          />
        ) : null}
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
                {formatINR(Math.round(result.expectedFairPayout) || 0)} ·{" "}
                {isMl ? "നൽകിയത്" : "Paid"}: {formatINR(Math.round(result.actualSlipPayout) || 0)}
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

    {/* Persisted Krishi Bhavan & WhatsApp Audit Log */}
    <section className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5 border-b border-[#E5E0D5]">
        <div>
          <h3 className="text-base font-semibold text-[#1A1A17]">
            {isMl ? "പരിശോധിച്ച ബില്ലുകളുടെ രേഖ" : "Recent Audited Bills"}
          </h3>
          <p className="text-xs text-[#57534E]">
            {isMl
              ? "കൃഷിഭവൻ കൗണ്ടറിൽ നിന്നും WhatsApp ബോട്ടിൽ നിന്നും സേവ് ചെയ്ത ബില്ലുകൾ"
              : "Logged from Krishi Bhavan counter & farmer WhatsApp bot submissions"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span className="rounded-full bg-[#F2EFE8] px-2.5 py-1 font-medium text-[#1A1A17]">
            {auditSummary.totalAudits} {isMl ? "ബില്ലുകൾ" : "audited"}
          </span>
          <span className="rounded-full bg-[#FEF2F2] px-2.5 py-1 font-medium text-[#991B1B]">
            {auditSummary.overchargedCount} {isMl ? "ലംഘനങ്ങൾ" : "flagged"} ·{" "}
            {formatINR(auditSummary.totalOverchargesFlaggedInr)}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E5E0D5] bg-[#F8F6F1] text-xs font-medium text-[#57534E]">
              <th className="px-4 py-2.5 sm:px-5">{isMl ? "കർഷകൻ" : "Farmer"}</th>
              <th className="px-4 py-2.5">{isMl ? "ലോഡ്" : "Lot"}</th>
              <th className="px-4 py-2.5">{isMl ? "നൽകിയത് / ന്യായമായത്" : "Paid vs Fair"}</th>
              <th className="px-4 py-2.5 sm:px-5 text-right">{isMl ? "ഫലം" : "Verdict"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2EFE8]">
            {audits.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-6 text-center text-sm text-[#57534E]">
                  {isMl ? "ഇതുവരെ ബില്ലുകൾ സേവ് ചെയ്തിട്ടില്ല." : "No saved audits yet."}
                </td>
              </tr>
            ) : (
              audits.map((row) => (
                <tr key={row.id} className="bg-white">
                  <td className="px-4 py-3 sm:px-5">
                    <div className="text-sm font-medium text-[#1A1A17]">{row.farmerName}</div>
                    <div className="text-xs text-[#57534E]">
                      {row.channel === "whatsapp" ? "WhatsApp" : isMl ? "നേരിട്ട്" : "Walk-in"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#57534E] tabular-nums">
                    {formatNumber(row.weightKg)} kg @ {formatINR(row.agreedRatePerKg)}/kg
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums whitespace-nowrap">
                    <span className="font-semibold text-[#1A1A17]">
                      {formatINR(Math.round(row.actualSlipPayout) || 0)}
                    </span>{" "}
                    <span className="text-[#57534E]">
                      / {formatINR(Math.round(row.expectedFairPayout) || 0)}
                    </span>
                  </td>
                  <td className="px-4 py-3 sm:px-5 text-right tabular-nums">
                    {row.verdict === "overcharged" ? (
                      <span className="inline-flex items-center rounded-full bg-[#FEF2F2] px-2.5 py-0.5 text-xs font-semibold text-[#991B1B]">
                        +{formatINR(Math.round(row.totalIllegalOvercharge))}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#14532D]">
                        {isMl ? "ശരി" : "Clean"}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
    </div>
  );
}
