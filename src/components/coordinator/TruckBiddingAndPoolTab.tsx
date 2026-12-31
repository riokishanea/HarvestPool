"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
} from "lucide-react";
import { CROP_PRESETS } from "@/constants/crops-and-mandis";
import { formatINR, formatNumber } from "@/constants/translations";
import {
  formatPrintableCounterSlip,
  formatWhatsAppPayoutSlip,
} from "@/lib/finance/truck-pool";
import { buildWhatsAppShareUrl } from "@/lib/whatsapp/share";
import type {
  CropId,
  CropMarketSnapshot,
  Language,
  TruckBid,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

interface TruckBiddingAndPoolTabProps {
  config: TruckPoolConfig;
  result: TruckPoolResult;
  lang: Language;
  onSelectBid: (bidId: string) => Promise<boolean>;
  onAddBid: (bid: Omit<TruckBid, "id">) => Promise<boolean>;
  onApplyLiveMarket: (payload: {
    cropId: CropId;
    mandiId?: string;
    gradeARatePerKg?: number;
    gradeBRatePerKg?: number;
    localBrokerRatePerKg?: number;
    cityRetailRatePerKg?: number;
    targetMandiName?: string;
    targetMandiNameMl?: string;
  }) => Promise<CropMarketSnapshot | null>;
  onResetPool: () => Promise<void>;
}

const EMPTY_BID_FORM = {
  operatorName: "",
  vehicleName: "",
  capacityKg: "3000",
  quotedHireCost: "",
  etaLabel: "Tomorrow 6:00 AM",
  contactPhone: "+91 98470 55199",
};

export function TruckBiddingAndPoolTab({
  config,
  result,
  lang,
  onSelectBid,
  onAddBid,
  onApplyLiveMarket,
  onResetPool,
}: TruckBiddingAndPoolTabProps) {
  const isMl = lang === "ml";
  const crop = CROP_PRESETS[config.cropId];

  const [showAddBid, setShowAddBid] = useState(false);
  const [bidForm, setBidForm] = useState(EMPTY_BID_FORM);
  const [bidError, setBidError] = useState("");
  const [isSubmittingBid, setIsSubmittingBid] = useState(false);
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activePrintSlipId, setActivePrintSlipId] = useState<string | null>(null);
  const [syncingLive, setSyncingLive] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const handleSyncLiveVfpck = async () => {
    setSyncingLive(true);
    setSyncStatus(null);
    setSyncFailed(false);
    const matchedMandi = crop.mandis.find(
      (m) =>
        m.name.toLowerCase() === config.targetMandiName.toLowerCase() ||
        m.nameMl === config.targetMandiNameMl
    );
    const snap = await onApplyLiveMarket({
      cropId: config.cropId,
      mandiId: matchedMandi?.id ?? crop.mandis[0]?.id ?? "ernakulam",
    });
    if (snap) {
      setSyncStatus(
        isMl
          ? `അപ്ഡേറ്റ് ചെയ്തു: ${snap.sourceLabel}`
          : `Synced: ${snap.sourceLabel}`
      );
      setSyncFailed(false);
    } else {
      setSyncStatus(
        isMl ? "ലൈവ് നിരക്ക് ലഭ്യമായില്ല" : "Could not sync live rate"
      );
      setSyncFailed(true);
    }
    setSyncingLive(false);
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copyText = async (text: string, key: string) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = text;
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
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const batchBroadcastText = useMemo(() => {
    const header = isMl
      ? `HarvestPool ${crop.nameMl} ട്രക്ക് പൂൾ -> ${config.targetMandiNameMl} (${formatNumber(result.totalWeightKg)} kg · ${formatINR(result.pooledFreightPerKg, 2)}/kg)`
      : `HarvestPool ${crop.name} Truck Pool -> ${config.targetMandiName} (${formatNumber(result.totalWeightKg)} kg · ${formatINR(result.pooledFreightPerKg, 2)}/kg)`;
    const lines = result.slips.map((s) => {
      const gain = Math.round(s.extraProfitVsBroker) || 0;
      const gainText = `${gain >= 0 ? "+" : ""}${formatINR(gain)}`;
      return `${s.name} (${formatNumber(s.weightKg)}kg ${s.grade}): ${formatINR(Math.round(s.netPayout) || 0)} (${gainText})`;
    });
    return [header, ...lines].join("\n");
  }, [config.targetMandiName, config.targetMandiNameMl, crop.name, crop.nameMl, isMl, result]);

  const activePrintSlip = useMemo(
    () => result.slips.find((s) => s.entryId === activePrintSlipId) ?? null,
    [activePrintSlipId, result.slips]
  );

  const handleAddBidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingBid) return;
    const capacityKg = Number(bidForm.capacityKg);
    const quotedHireCost = Number(bidForm.quotedHireCost);
    if (!bidForm.operatorName.trim() || !bidForm.vehicleName.trim()) {
      setBidError(isMl ? "പേരും വാഹനവും നൽകുക." : "Enter operator and vehicle name.");
      return;
    }
    if (!Number.isFinite(capacityKg) || capacityKg < 100 || !Number.isFinite(quotedHireCost) || quotedHireCost < 100) {
      setBidError(isMl ? "ശരിയായ ശേഷിയും തുകയും നൽകുക." : "Enter valid capacity and hire cost.");
      return;
    }
    setIsSubmittingBid(true);
    setBidError("");
    try {
      const ok = await onAddBid({
        operatorName: bidForm.operatorName.trim(),
        vehicleName: bidForm.vehicleName.trim(),
        capacityKg,
        quotedHireCost,
        etaLabel: bidForm.etaLabel.trim() || "Tomorrow 6:00 AM",
        contactPhone: bidForm.contactPhone.trim() || "+91 98470 55199",
      });
      if (ok === false) {
        setBidError(
          isMl
            ? "ബിഡ് സേവ് ചെയ്യാനായില്ല. വീണ്ടും ശ്രമിക്കുക."
            : "Could not save bid. Please try again."
        );
        return;
      }
      setBidForm(EMPTY_BID_FORM);
      setShowAddBid(false);
    } finally {
      setIsSubmittingBid(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Active Pool Target & One-Click Live VFPCK Sync */}
      <section className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E0D5] bg-white px-4 py-3 sm:px-5">
        <div className="space-y-0.5">
          <div className="text-xs text-[#57534E]">
            {isMl ? "സജീവ ട്രക്ക് പൂൾ & മണ്ഡി നിരക്ക്" : "Active Pool Target & Mandi Rates"}
          </div>
          <div className="text-sm font-semibold text-[#1A1A17] tabular-nums">
            {isMl ? crop.nameMl : crop.name} →{" "}
            {isMl ? config.targetMandiNameMl : config.targetMandiName}{" "}
            <span className="font-normal text-[#57534E]">
              · A {formatINR(config.gradeARatePerKg)}/kg · B {formatINR(config.gradeBRatePerKg)}/kg
              · {isMl ? "ബ്രോക്കർ" : "Broker"} {formatINR(config.localBrokerRatePerKg)}/kg
            </span>
          </div>
          {syncStatus ? (
            <div
              role={syncFailed ? "alert" : "status"}
              className={`text-xs font-medium ${syncFailed ? "text-[#991B1B]" : "text-[#14532D]"}`}
            >
              {syncStatus}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          disabled={syncingLive}
          onClick={() => void handleSyncLiveVfpck()}
          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg border border-[#14532D] bg-[#F4F8F4] text-xs font-medium text-[#14532D] hover:bg-[#ECFDF5] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${syncingLive ? "animate-spin" : ""}`}
            strokeWidth={1.75}
          />
          {syncingLive
            ? isMl
              ? "സിങ്ക് ചെയ്യുന്നു..."
              : "Syncing..."
            : isMl
              ? "ലൈവ് VFPCK നിരക്ക്"
              : "Sync Live VFPCK Rate"}
        </button>
      </section>

      {/* Slim capacity warning only when needed (no duplicate KPI card) */}
      {result.isOverCapacity ? (
        <div
          role="alert"
          className="no-print flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.75} />
          <span>
            <strong>
              {isMl
                ? `ശേഷി കവിഞ്ഞു (+${formatNumber(result.overflowKg)} kg).`
                : `Over capacity (+${formatNumber(result.overflowKg)} kg).`}
            </strong>{" "}
            {isMl
              ? "വലിയ വാഹനം തിരഞ്ഞെടുക്കുക അല്ലെങ്കിൽ ട്രക്ക് #2 അനുവദിക്കുക."
              : "Pick a larger truck bid or assign overflow to Truck #2."}
          </span>
        </div>
      ) : result.isLowFill ? (
        <div
          role="status"
          className="no-print flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.75} />
          <span>
            {isMl
              ? `വാടക ₹2/kg-ൽ താഴെ എത്തിക്കാൻ കുറഞ്ഞത് ${formatNumber(result.minKgForTargetFreight)} kg വേണം.`
              : `Need ${formatNumber(result.minKgForTargetFreight)} kg total to bring freight under ₹2.00/kg.`}
          </span>
        </div>
      ) : null}

      {/* Section 1: Transporter Bids (3 crisp columns) */}
      <section className="no-print bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[#E5E0D5]">
          <div>
            <h2 className="text-base font-semibold text-[#1A1A17]">
              {isMl ? "ട്രക്ക് ബിഡ്സ്" : "Transporter Bids"}
            </h2>
            <p className="text-xs text-[#57534E]">
              {isMl
                ? `${config.targetMandiNameMl} · ഏറ്റവും കുറഞ്ഞ വാടക തിരഞ്ഞെടുക്കൂ`
                : `${config.targetMandiName} · Pick the lowest truck that fits`}
            </p>
          </div>
          <button
            type="button"
            aria-expanded={showAddBid}
            onClick={() => {
              setShowAddBid((prev) => !prev);
              setBidError("");
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg border border-[#D5CEC0] bg-white text-sm font-medium text-[#1A1A17] hover:bg-[#F2EFE8] active:scale-[0.98] cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            {isMl ? "ബിഡ് ചേർക്കുക" : "Add Bid"}
          </button>
        </div>

        {showAddBid ? (
          <form
            onSubmit={(e) => void handleAddBidSubmit(e)}
            className="border-b border-[#E5E0D5] bg-[#F8F6F1] px-4 py-4 sm:px-5 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder={isMl ? "ഓപ്പറേറ്റർ പേര്" : "Operator name"}
                aria-label={isMl ? "ഓപ്പറേറ്റർ പേര്" : "Operator name"}
                value={bidForm.operatorName}
                onChange={(e) => {
                  setBidForm((p) => ({ ...p, operatorName: e.target.value }));
                  if (bidError) setBidError("");
                }}
                className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
              />
              <input
                type="text"
                placeholder={isMl ? "വാഹനം (ഉദാ: Eicher 3T)" : "Vehicle (e.g. Eicher 3T)"}
                aria-label={isMl ? "വാഹനത്തിന്റെ പേര്" : "Vehicle name"}
                value={bidForm.vehicleName}
                onChange={(e) => {
                  setBidForm((p) => ({ ...p, vehicleName: e.target.value }));
                  if (bidError) setBidError("");
                }}
                className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
              />
              <input
                type="number"
                inputMode="numeric"
                min={100}
                placeholder={isMl ? "ശേഷി (kg)" : "Capacity (kg)"}
                aria-label={isMl ? "ശേഷി (kg)" : "Truck capacity in kg"}
                value={bidForm.capacityKg}
                onChange={(e) => {
                  setBidForm((p) => ({ ...p, capacityKg: e.target.value }));
                  if (bidError) setBidError("");
                }}
                className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
              />
              <input
                type="number"
                inputMode="numeric"
                min={100}
                placeholder={isMl ? "വാടക (₹)" : "Quoted hire (₹)"}
                aria-label={isMl ? "വാടക (₹)" : "Quoted hire cost in rupees"}
                value={bidForm.quotedHireCost}
                onChange={(e) => {
                  setBidForm((p) => ({ ...p, quotedHireCost: e.target.value }));
                  if (bidError) setBidError("");
                }}
                className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
              />
            </div>
            {bidError ? (
              <p className="text-xs font-medium text-[#991B1B]" role="alert">
                {bidError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={isSubmittingBid}
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-[#14532D] text-white text-sm font-medium active:scale-[0.98] disabled:opacity-60 cursor-pointer"
              >
                {isMl ? "സേവ്" : "Save Bid"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddBid(false);
                  setBidError("");
                }}
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-[#F2EFE8] text-[#1A1A17] text-sm font-medium active:scale-[0.98] cursor-pointer"
              >
                {isMl ? "റദ്ദാക്കുക" : "Cancel"}
              </button>
            </div>
          </form>
        ) : null}

        <div className="overflow-x-auto overscroll-x-contain">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E0D5] bg-[#F8F6F1] text-xs font-medium text-[#57534E]">
                <th className="px-4 py-2.5 sm:px-5">{isMl ? "വാഹനം" : "Transporter & Vehicle"}</th>
                <th className="px-4 py-2.5">{isMl ? "വാടക" : "Bid Cost"}</th>
                <th className="px-4 py-2.5 sm:px-5 text-right">{isMl ? "തിരഞ്ഞെടുക്കുക" : "Status"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2EFE8]">
              {result.bidEvaluations.map((ev) => {
                const isSelected = ev.bid.id === config.selectedBidId;
                return (
                  <tr
                    key={ev.bid.id}
                    className={isSelected ? "bg-[#F4F8F4]" : "bg-white"}
                  >
                    <td className="px-4 py-3 sm:px-5">
                      <div className="text-sm font-medium text-[#1A1A17]">
                        {ev.bid.operatorName}
                      </div>
                      <div className="text-xs text-[#57534E] tabular-nums">
                        {ev.bid.vehicleName} · {formatNumber(ev.bid.capacityKg)} kg · {ev.bid.etaLabel}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="text-sm font-semibold text-[#1A1A17]">
                        {formatINR(ev.bid.quotedHireCost)}{" "}
                        <span className="font-normal text-[#57534E]">
                          ({formatINR(ev.costPerKg, 2)}/kg)
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-1.5 text-xs">
                        {!ev.fitsCurrentLoad ? (
                          <span className="text-[#991B1B] font-medium">
                            {isMl
                              ? `ചെറുത് (+${formatNumber(ev.overflowKg)} kg)`
                              : `Too small (+${formatNumber(ev.overflowKg)} kg)`}
                          </span>
                        ) : ev.isLowestFitting ? (
                          <span className="text-[#14532D] font-medium">
                            {isMl ? "ഏറ്റവും കുറവ്" : "Lowest fitting"}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 sm:px-5 text-right">
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#14532D] px-3 py-1 text-xs font-medium text-white">
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          {isMl ? "സജീവം" : "Selected"}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onSelectBid(ev.bid.id)}
                          className="min-h-[44px] sm:min-h-[34px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-xs font-medium text-[#1A1A17] hover:bg-[#F2EFE8] active:scale-[0.98] cursor-pointer"
                        >
                          {isMl ? "തിരഞ്ഞെടുക്കുക" : "Select"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Itemized Farmer Payout Slips (4 crisp columns) */}
      <section className="no-print bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[#E5E0D5]">
          <h2 className="text-base font-semibold text-[#1A1A17]">
            {isMl ? "പേയ്മെന്റ് സ്ലിപ്പുകൾ" : "Farmer Payout Slips"}
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={showBroadcast}
              onClick={() => setShowBroadcast((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg bg-[#14532D] text-white text-xs sm:text-sm font-medium active:scale-[0.98] cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              {isMl ? "എല്ലാവർക്കും അയക്കുക" : "Broadcast All"}
            </button>

            {confirmReset ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void onResetPool();
                    setConfirmReset(false);
                    setActivePrintSlipId(null);
                  }}
                  className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg bg-[#9A3412] text-white text-xs font-medium active:scale-[0.98] cursor-pointer"
                >
                  {isMl ? "ഉറപ്പാക്കുക" : "Confirm Reset"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg bg-[#F2EFE8] text-[#1A1A17] text-xs font-medium cursor-pointer"
                >
                  {isMl ? "വേണ്ട" : "Cancel"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 rounded-lg border border-[#D5CEC0] bg-white text-xs font-medium text-[#57534E] hover:text-[#1A1A17] active:scale-[0.98] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isMl ? "റീസെറ്റ്" : "Reset Demo"}
              </button>
            )}
          </div>
        </div>

        {showBroadcast ? (
          <div className="border-b border-[#E5E0D5] bg-[#F8F6F1] px-4 py-4 sm:px-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#1A1A17]">
                {isMl ? "ഗ്രൂപ്പ് സന്ദേശം" : "Ready-to-share WhatsApp group summary"}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(batchBroadcastText, "batch")}
                  className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-3 rounded-lg bg-white border border-[#D5CEC0] text-xs font-medium text-[#1A1A17] active:scale-[0.98] cursor-pointer"
                >
                  {copiedKey === "batch" ? <Check className="h-3.5 w-3.5 text-[#14532D]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === "batch" ? (isMl ? "പകർത്തി" : "Copied") : (isMl ? "പകർത്തുക" : "Copy")}
                </button>
                <a
                  href={buildWhatsAppShareUrl(batchBroadcastText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-3 rounded-lg bg-[#14532D] text-white text-xs font-medium active:scale-[0.98]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              </div>
            </div>
            <pre className="select-text whitespace-pre-wrap rounded-lg bg-white border border-[#E5E0D5] p-3 font-mono text-xs text-[#1A1A17] tabular-nums">
              {batchBroadcastText}
            </pre>
          </div>
        ) : null}

        <div className="overflow-x-auto overscroll-x-contain">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E0D5] bg-[#F8F6F1] text-xs font-medium text-[#57534E]">
                <th className="px-4 py-2.5 sm:px-5">{isMl ? "കർഷകൻ" : "Farmer & Lot"}</th>
                <th className="px-4 py-2.5 hidden md:table-cell">{isMl ? "കണക്ക്" : "Breakdown"}</th>
                <th className="px-4 py-2.5">{isMl ? "കയ്യിൽ ലഭിക്കുന്നത്" : "Net Payout"}</th>
                <th className="px-4 py-2.5 sm:px-5 text-right">{isMl ? "സ്ലിപ്പ്" : "Send"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2EFE8]">
              {result.slips.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-sm text-[#57534E]">
                    {isMl
                      ? "ഈ ട്രക്കിൽ ഇതുവരെ കർഷകരെ ചേർത്തിട്ടില്ല."
                      : "No farmers in this truck pool yet."}
                  </td>
                </tr>
              ) : (
                result.slips.map((slip) => {
                  const waText = formatWhatsAppPayoutSlip(slip, config, lang);
                  const copyId = `slip-${slip.entryId}`;
                  const gainRounded = Math.round(slip.extraProfitVsBroker) || 0;
                  return (
                    <tr key={slip.entryId} className="bg-white">
                      <td className="px-4 py-3 sm:px-5">
                        <div className="text-sm font-medium text-[#1A1A17]">{slip.name}</div>
                        <div className="text-xs text-[#57534E] tabular-nums">
                          {formatNumber(slip.weightKg)} kg · {isMl ? "ഗ്രേഡ്" : "Grade"} {slip.grade} ·{" "}
                          {slip.channel === "whatsapp" ? "WhatsApp" : isMl ? "നേരിട്ട്" : "Walk-in"}
                        </div>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell text-xs text-[#57534E] tabular-nums whitespace-nowrap">
                        {formatINR(slip.grossPayout)} − {formatINR(slip.freightShare)} − {formatINR(slip.apmcFee)}
                      </td>
                      <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                        <div className="text-sm font-semibold text-[#1A1A17]">
                          {formatINR(Math.round(slip.netPayout) || 0)}
                        </div>
                        <div
                          className={`text-xs font-medium ${
                            gainRounded < 0 ? "text-[#991B1B]" : "text-[#14532D]"
                          }`}
                        >
                          {gainRounded >= 0 ? "+" : ""}
                          {formatINR(gainRounded)} {isMl ? "vs ബ്രോക്കർ" : "vs broker"}
                        </div>
                      </td>
                      <td className="px-4 py-3 sm:px-5">
                        <div className="flex items-center justify-end gap-1.5">
                          <a
                            href={buildWhatsAppShareUrl(waText)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Share ${slip.name} slip on WhatsApp`}
                            className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[#14532D] text-white text-xs font-medium active:scale-[0.98]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span className="hidden sm:inline">WA</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => void copyText(waText, copyId)}
                            aria-label={`Copy ${slip.name} slip`}
                            className="inline-flex items-center min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[#F2EFE8] text-[#1A1A17] active:scale-[0.98] cursor-pointer"
                          >
                            {copiedKey === copyId ? (
                              <Check className="h-3.5 w-3.5 text-[#14532D]" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActivePrintSlipId((prev) =>
                                prev === slip.entryId ? null : slip.entryId
                              )
                            }
                            aria-label={`Print counter slip for ${slip.name}`}
                            className="inline-flex items-center min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[#F2EFE8] text-[#1A1A17] active:scale-[0.98] cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Printable Counter Slip (rendered outside .no-print so window.print() works cleanly) */}
      {activePrintSlip ? (
        <section className="bg-white border border-[#E5E0D5] rounded-xl p-4 sm:p-5 space-y-3 print:border-0 print:p-0 print:rounded-none">
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1A1A17]">
              {isMl ? "പ്രിന്റ് സ്ലിപ്പ്" : "Counter Slip"} — {activePrintSlip.name}
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-[#14532D] text-white text-xs font-medium active:scale-[0.98] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                {isMl ? "പ്രിന്റ്" : "Print"}
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    formatPrintableCounterSlip(activePrintSlip, config, lang),
                    `sms-${activePrintSlip.entryId}`
                  )
                }
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-[#F2EFE8] text-[#1A1A17] text-xs font-medium active:scale-[0.98] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                {copiedKey === `sms-${activePrintSlip.entryId}`
                  ? isMl
                    ? "പകർത്തി"
                    : "Copied"
                  : isMl
                    ? "SMS പകർത്തുക"
                    : "Copy SMS"}
              </button>
              <button
                type="button"
                onClick={() => setActivePrintSlipId(null)}
                className="inline-flex items-center min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border border-[#D5CEC0] bg-white text-[#57534E] text-xs font-medium active:scale-[0.98] cursor-pointer"
              >
                {isMl ? "അടയ്ക്കുക" : "Close"}
              </button>
            </div>
          </div>
          <pre className="print-only-slip select-text whitespace-pre-wrap rounded-lg bg-[#F8F6F1] p-3 font-mono text-xs text-[#1A1A17] tabular-nums">
            {formatPrintableCounterSlip(activePrintSlip, config, lang)}
          </pre>
        </section>
      ) : null}
    </div>
  );
}
