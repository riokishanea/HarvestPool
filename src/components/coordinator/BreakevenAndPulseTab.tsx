"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, RefreshCw, Truck } from "lucide-react";
import {
  CROP_ORDER,
  CROP_PRESETS,
  EVIDENCE_BENCHMARKS,
} from "@/constants/crops-and-mandis";
import { formatINR, formatNumber } from "@/constants/translations";
import { calculateBreakeven } from "@/lib/finance/breakeven";
import { evaluateMarketPulse } from "@/lib/finance/market-pulse";
import type {
  CropId,
  CropMarketSnapshot,
  Language,
  QualityGrade,
} from "@/types/harvestpool";

interface BreakevenAndPulseTabProps {
  lang: Language;
  pooledFreightPerKg: number;
  onApplyMandiToPool: (payload: {
    cropId: CropId;
    mandiId?: string;
    gradeARatePerKg?: number;
    gradeBRatePerKg?: number;
    localBrokerRatePerKg?: number;
    cityRetailRatePerKg?: number;
    targetMandiName?: string;
    targetMandiNameMl?: string;
  }) => Promise<CropMarketSnapshot | null>;
}

export function BreakevenAndPulseTab({
  lang,
  pooledFreightPerKg,
  onApplyMandiToPool,
}: BreakevenAndPulseTabProps) {
  const isMl = lang === "ml";
  const [cropId, setCropId] = useState<CropId>("tomato");
  const [grade, setGrade] = useState<QualityGrade>("A");
  const [yieldKg, setYieldKg] = useState(400);
  const [seeds, setSeeds] = useState(1200);
  const [fertilizer, setFertilizer] = useState(1900);
  const [labor, setLabor] = useState(2600);
  const [other, setOther] = useState(1100);
  const [brokerRate, setBrokerRate] = useState(18);
  const [retailRate, setRetailRate] = useState(60);
  const [marketSnapshot, setMarketSnapshot] = useState<CropMarketSnapshot | null>(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [appliedMandiId, setAppliedMandiId] = useState<string | null>(null);

  const crop = CROP_PRESETS[cropId];

  const fetchMarketRates = useCallback(async (targetCrop: CropId, refresh = false) => {
    setLoadingRates(true);
    try {
      const url = `/api/market-rates?crop=${encodeURIComponent(targetCrop)}${
        refresh ? "&refresh=1" : ""
      }`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snap = (await res.json()) as CropMarketSnapshot;
      setMarketSnapshot(snap);
      if (snap.source === "vfpck-live" || snap.source === "supabase-cache" || snap.source === "supplyco-statutory") {
        setBrokerRate(snap.localBrokerRatePerKg);
        setRetailRate(snap.cityRetailRatePerKg);
      }
    } catch {
      setMarketSnapshot(null);
    } finally {
      setLoadingRates(false);
    }
  }, []);

  useEffect(() => {
    void fetchMarketRates(cropId, false);
  }, [cropId, fetchMarketRates]);

  const handleSelectCrop = (nextId: CropId) => {
    const preset = CROP_PRESETS[nextId];
    setCropId(nextId);
    setYieldKg(preset.defaultYieldKg);
    setSeeds(preset.defaultCosts.seeds);
    setFertilizer(preset.defaultCosts.fertilizer);
    setLabor(preset.defaultCosts.labor);
    setOther(preset.defaultCosts.other);
    setBrokerRate(preset.localBrokerRatePerKg);
    setRetailRate(preset.cityRetailRatePerKg);
    setAppliedMandiId(null);
  };

  const activeMandis =
    marketSnapshot && marketSnapshot.cropId === cropId
      ? marketSnapshot.mandis
      : crop.mandis;

  const bestMandiRate = useMemo(() => {
    if (activeMandis.length === 0) {
      return grade === "A" ? crop.bestMandiGradeARatePerKg : crop.bestMandiGradeBRatePerKg;
    }
    return Math.max(
      ...activeMandis.map((m) => (grade === "A" ? m.gradeARatePerKg : m.gradeBRatePerKg))
    );
  }, [activeMandis, crop.bestMandiGradeARatePerKg, crop.bestMandiGradeBRatePerKg, grade]);

  const be = useMemo(
    () =>
      calculateBreakeven({
        cropId,
        yieldKg,
        seeds,
        fertilizer,
        labor,
        other,
        localBrokerRatePerKg: brokerRate,
        bestMandiRatePerKg: bestMandiRate,
        cityRetailRatePerKg: retailRate,
      }),
    [bestMandiRate, brokerRate, cropId, fertilizer, labor, other, retailRate, seeds, yieldKg]
  );

  const pulse = useMemo(
    () =>
      evaluateMarketPulse({
        cropId,
        yieldKg,
        grade,
        localBrokerRatePerKg: brokerRate,
        cityRetailRatePerKg: retailRate,
        mandis: activeMandis,
        pooledFreightPerKg,
      }),
    [activeMandis, brokerRate, cropId, grade, pooledFreightPerKg, retailRate, yieldKg]
  );

  const statusText =
    be.trafficLight === "red"
      ? isMl
        ? "നഷ്ടം"
        : "Loss"
      : be.trafficLight === "amber"
        ? isMl
          ? "കുറഞ്ഞ ലാഭം"
          : "Thin Margin"
        : isMl
          ? "നല്ല ലാഭം"
          : "Healthy";

  const statusClass =
    be.trafficLight === "red"
      ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
      : be.trafficLight === "amber"
        ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
        : "border-[#BBF7D0] bg-[#ECFDF5] text-[#14532D]";

  return (
    <div className="no-print grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-6 items-start">
      {/* Left: Compact Inputs */}
      <section className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap gap-1.5">
          {CROP_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectCrop(id)}
              className={`min-h-[40px] sm:min-h-[34px] px-3 rounded-full text-xs font-medium active:scale-[0.98] cursor-pointer ${
                cropId === id
                  ? "bg-[#14532D] text-white"
                  : "bg-[#F2EFE8] text-[#1A1A17] hover:bg-[#E5E0D5]"
              }`}
            >
              {isMl ? CROP_PRESETS[id].nameMl : CROP_PRESETS[id].name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ഭാരം (kg)" : "Yield (kg)"}
            <input
              type="number"
              inputMode="numeric"
              value={yieldKg}
              onChange={(e) => setYieldKg(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <div className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ഗ്രേഡ്" : "Grade"}
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-[#F2EFE8] p-1">
              {(["A", "B"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGrade(g)}
                  className={`min-h-[34px] rounded-md text-xs font-semibold cursor-pointer ${
                    grade === g ? "bg-white text-[#14532D]" : "text-[#57534E]"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "വിത്ത് (₹)" : "Seeds (₹)"}
            <input
              type="number"
              inputMode="numeric"
              value={seeds}
              onChange={(e) => setSeeds(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "വളം (₹)" : "Inputs (₹)"}
            <input
              type="number"
              inputMode="numeric"
              value={fertilizer}
              onChange={(e) => setFertilizer(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "കൂലി (₹)" : "Labor (₹)"}
            <input
              type="number"
              inputMode="numeric"
              value={labor}
              onChange={(e) => setLabor(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "മറ്റുള്ളവ (₹)" : "Other (₹)"}
            <input
              type="number"
              inputMode="numeric"
              value={other}
              onChange={(e) => setOther(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "ബ്രോക്കർ (₹/kg)" : "Broker (₹/kg)"}
            <input
              type="number"
              inputMode="decimal"
              value={brokerRate}
              onChange={(e) => setBrokerRate(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
          <label className="block text-xs font-medium text-[#57534E]">
            {isMl ? "റീട്ടെയിൽ (₹/kg)" : "Retail (₹/kg)"}
            <input
              type="number"
              inputMode="decimal"
              value={retailRate}
              onChange={(e) => setRetailRate(Number(e.target.value) || 0)}
              className="mt-1 w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
          </label>
        </div>
      </section>

      {/* Right: Clear Verdict + 3-Step Progression + 4-Mandi List */}
      <div className="space-y-5">
        <section className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[#57534E]">
                {isMl ? "ബ്രേക്ക് ഈവൻ വില" : "Minimum Breakeven Price"}
              </div>
              <div className="text-3xl font-semibold text-[#1A1A17] tabular-nums mt-0.5">
                {formatINR(be.breakevenPerKg, 2)}
                <span className="text-base font-normal text-[#57534E]">/kg</span>
              </div>
              <div className="text-xs text-[#57534E] tabular-nums mt-0.5">
                {isMl ? "ആകെ ചെലവ്" : "Total cost"}: {formatINR(be.totalCost)} ·{" "}
                {isMl ? "കർഷക വിഹിതം" : "Farmer share"}:{" "}
                {formatNumber(be.farmerShareAtBrokerPct, 0)}% vs{" "}
                {EVIDENCE_BENCHMARKS.dairyFarmerSharePct}% {isMl ? "പാൽ" : "dairy"}
              </div>
            </div>
            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusClass}`}>
              {statusText}
            </span>
          </div>

          {/* 3-Step Progression */}
          <div className="flex flex-wrap items-center gap-3 border-t border-[#E5E0D5] pt-4 text-sm tabular-nums">
            <div>
              <div className="text-xs text-[#57534E]">{isMl ? "ബ്രോക്കർ" : "Local Broker"}</div>
              <div className="font-semibold text-[#1A1A17]">
                {formatINR(Math.round(pulse.workedComparison.localBrokerNet))}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[#57534E]" strokeWidth={1.75} />
            <div>
              <div className="text-xs text-[#57534E]">{isMl ? "ഒറ്റയ്ക്ക് ട്രക്ക്" : "Solo Haul"}</div>
              <div className="font-semibold text-[#1A1A17]">
                {formatINR(Math.round(pulse.workedComparison.soloBestNet))}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[#14532D]" strokeWidth={1.75} />
            <div>
              <div className="text-xs font-medium text-[#14532D]">
                {isMl ? "പങ്കിട്ട ട്രക്ക്" : "Pooled Truck"}
              </div>
              <div className="text-lg font-semibold text-[#14532D]">
                {formatINR(Math.round(pulse.workedComparison.pooledBestNet))}
                <span className="ml-1.5 text-xs font-medium">
                  (+{formatINR(Math.round(pulse.workedComparison.extraProfitVsBroker))})
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Clean Live Mandi Table */}
        <section className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5 border-b border-[#E5E0D5]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[#1A1A17]">
                {isMl ? "സമീപത്തെ മണ്ഡി നിരക്കുകൾ" : "Nearby Mandi Comparison"}
              </span>
              {marketSnapshot ? (
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    marketSnapshot.source === "vfpck-live"
                      ? "bg-[#ECFDF5] text-[#14532D]"
                      : marketSnapshot.source === "supplyco-statutory"
                        ? "bg-[#EFF6FF] text-[#1E40AF]"
                        : "bg-[#F2EFE8] text-[#57534E]"
                  }`}
                >
                  {marketSnapshot.sourceLabel}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              disabled={loadingRates}
              onClick={() => void fetchMarketRates(cropId, true)}
              className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[32px] px-3 rounded-lg border border-[#D5CEC0] bg-white text-xs font-medium text-[#1A1A17] hover:bg-[#F2EFE8] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingRates ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
              {isMl ? "പുതുക്കുക" : "Refresh Live"}
            </button>
          </div>
          <div className="overflow-x-auto overscroll-x-contain">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E0D5] bg-[#F8F6F1] text-xs font-medium text-[#57534E]">
                  <th className="px-4 py-2.5 sm:px-5">{isMl ? "മണ്ഡി" : "Nearby Mandi"}</th>
                  <th className="px-4 py-2.5">{isMl ? "വില" : "Rate"}</th>
                  <th className="px-4 py-2.5">{isMl ? "പൂൾഡ് നെറ്റ്" : "Pooled Net"}</th>
                  <th className="px-4 py-2.5">{isMl ? "ലാഭം" : "vs Broker"}</th>
                  <th className="px-4 py-2.5 sm:px-5 text-right">{isMl ? "ട്രക്ക്" : "Pool"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2EFE8]">
                {pulse.evaluations.map((m) => {
                  const isBest = m.id === pulse.netBestMandi.id;
                  const rawMandi = activeMandis.find((x) => x.id === m.id);
                  const isApplied = appliedMandiId === m.id;
                  return (
                    <tr key={m.id} className={isBest ? "bg-[#F4F8F4]" : "bg-white"}>
                      <td className="px-4 py-3 sm:px-5">
                        <div className="text-sm font-medium text-[#1A1A17]">
                          {isMl ? m.nameMl : m.name}
                          {isBest ? (
                            <span className="ml-2 rounded-full bg-[#14532D] px-2 py-0.5 text-[11px] font-medium text-white">
                              {isMl ? "മികച്ചത്" : "Best"}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-[#57534E] tabular-nums">
                          {m.distanceKm} km
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-[#1A1A17] tabular-nums">
                        {formatINR(m.ratePerKg)}/kg
                      </td>
                      <td className="px-4 py-3 text-sm font-semibold text-[#1A1A17] tabular-nums">
                        {formatINR(Math.round(m.pooledNetPayout))}
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-[#14532D] tabular-nums">
                        {m.gainVsBrokerPooled >= 0 ? "+" : ""}
                        {formatINR(Math.round(m.gainVsBrokerPooled))}
                      </td>
                      <td className="px-4 py-3 sm:px-5 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await onApplyMandiToPool({
                              cropId,
                              mandiId: m.id,
                              gradeARatePerKg: rawMandi?.gradeARatePerKg ?? m.ratePerKg,
                              gradeBRatePerKg: rawMandi?.gradeBRatePerKg ?? Math.round(m.ratePerKg * 0.82),
                              localBrokerRatePerKg: brokerRate,
                              cityRetailRatePerKg: retailRate,
                              targetMandiName: m.name,
                              targetMandiNameMl: m.nameMl,
                            });
                            setAppliedMandiId(m.id);
                          }}
                          className={`inline-flex items-center gap-1 min-h-[36px] sm:min-h-[30px] px-2.5 rounded-lg text-xs font-medium active:scale-[0.98] cursor-pointer ${
                            isApplied
                              ? "bg-[#14532D] text-white"
                              : "border border-[#D5CEC0] bg-white text-[#1A1A17] hover:bg-[#F2EFE8]"
                          }`}
                        >
                          {isApplied ? (
                            <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          ) : (
                            <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                          {isApplied
                            ? isMl
                              ? "സെറ്റ്"
                              : "Applied"
                            : isMl
                              ? "പൂളിൽ ഇടുക"
                              : "Use"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
