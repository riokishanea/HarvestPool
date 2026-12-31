"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, Search, Trash2, Truck } from "lucide-react";
import { CROP_ORDER, CROP_PRESETS } from "@/constants/crops-and-mandis";
import { formatINR, formatNumber } from "@/constants/translations";
import type {
  CropId,
  FarmerChannel,
  FarmerPayoutSlip,
  FarmerRecord,
  Language,
  QualityGrade,
  StorageMode,
  TruckPoolResult,
} from "@/types/harvestpool";

interface FarmerRegistryTabProps {
  farmers: FarmerRecord[];
  result: TruckPoolResult;
  lang: Language;
  storageMode: StorageMode;
  onCreateFarmer: (input: {
    name: string;
    phone: string;
    village: string;
    primaryCrop: CropId;
    landAcres: number;
    channel: FarmerChannel;
    weightKg?: number;
    grade?: QualityGrade;
  }) => Promise<boolean | void>;
  onUpdateFarmer: (
    id: string,
    patch: Partial<{
      weightKg: number;
      grade: QualityGrade;
    }>
  ) => Promise<boolean | void>;
  onAssignFarmerToPool: (
    farmerId: string,
    weightKg: number,
    grade: QualityGrade
  ) => Promise<boolean | void>;
  onDeleteFarmer: (id: string) => Promise<boolean | void>;
}

const EMPTY_FORM = {
  name: "",
  phone: "",
  village: "Kuttippuram",
  primaryCrop: "tomato" as CropId,
  landAcres: "1.5",
  channel: "krishibhavan-walkin" as FarmerChannel,
  weightKg: "300",
  grade: "A" as QualityGrade,
};

export function FarmerRegistryTab({
  farmers,
  result,
  lang,
  storageMode,
  onCreateFarmer,
  onUpdateFarmer,
  onAssignFarmerToPool,
  onDeleteFarmer,
}: FarmerRegistryTabProps) {
  const isMl = lang === "ml";
  const [query, setQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState<"all" | FarmerChannel>("all");
  const [showAddForm, setShowAddForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [assignWeight, setAssignWeight] = useState("300");
  const [assignGrade, setAssignGrade] = useState<QualityGrade>("A");
  const [assignError, setAssignError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Match active truck slip by farmerId first, falling back to name+phone
  const { slipByFarmerId, slipByFarmerName } = useMemo(() => {
    const byId = new Map<string, FarmerPayoutSlip>();
    const byName = new Map<string, FarmerPayoutSlip>();
    for (const s of result.slips) {
      if (s.farmerId) byId.set(s.farmerId, s);
      byName.set(`${s.name.toLowerCase()}|${s.phone}`, s);
    }
    return { slipByFarmerId: byId, slipByFarmerName: byName };
  }, [result.slips]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return farmers.filter((f) => {
      if (channelFilter !== "all" && f.channel !== channelFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.village.toLowerCase().includes(q) ||
        f.farmerCode.toLowerCase().includes(q) ||
        f.phoneMasked.toLowerCase().includes(q)
      );
    });
  }, [channelFilter, farmers, query]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!form.name.trim()) {
      setFormError(isMl ? "കർഷകന്റെ പേര് നൽകുക." : "Enter farmer name.");
      return;
    }
    const landAcres = Number(form.landAcres);
    if (!Number.isFinite(landAcres) || landAcres < 0.1 || landAcres > 500) {
      setFormError(isMl ? "ശരിയായ സ്ഥലം നൽകുക (0.1–500 ഏക്കർ)." : "Enter valid land area (0.1–500 ac).");
      return;
    }
    const rawWeight = form.weightKg.trim();
    const weightKg = rawWeight === "" ? undefined : Number(rawWeight);
    if (weightKg !== undefined && (!Number.isFinite(weightKg) || weightKg < 10 || weightKg > 10000)) {
      setFormError(
        isMl
          ? "ശരിയായ ഭാരം നൽകുക (10–10,000 kg) അല്ലെങ്കിൽ ഒഴിച്ചിടുക."
          : "Enter valid weight (10–10,000 kg) or leave empty."
      );
      return;
    }

    setIsSubmitting(true);
    setFormError("");
    try {
      const ok = await onCreateFarmer({
        name: form.name.trim(),
        phone: form.phone.trim() || "+91 98470 00000",
        village: form.village.trim() || "Kuttippuram",
        primaryCrop: form.primaryCrop,
        landAcres,
        channel: form.channel,
        weightKg,
        grade: form.grade,
      });
      if (ok === false) {
        setFormError(
          isMl
            ? "കർഷകനെ സേവ് ചെയ്യാനായില്ല. വീണ്ടും ശ്രമിക്കുക."
            : "Could not save farmer. Please try again."
        );
        return;
      }
      setForm(EMPTY_FORM);
      setShowAddForm(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="no-print bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
      {/* Simple Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[#E5E0D5]">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isMl ? "പേര്, ID, ഗ്രാമം..." : "Search name, ID or village"}
            aria-label="Search farmers"
            className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-[#D5CEC0] bg-[#F8F6F1] pl-9 pr-3 text-base text-[#1A1A17]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden lg:inline text-xs text-[#57534E]">
            {storageMode === "supabase"
              ? isMl
                ? "Supabase PostgreSQL"
                : "Supabase PostgreSQL"
              : isMl
                ? "ഡെമോ സ്റ്റോർ (Supabase കണക്ട് ചെയ്യൂ)"
                : "Demo store (add Supabase keys to persist)"}
          </span>

          <div className="inline-flex rounded-lg bg-[#F2EFE8] p-1">
            {(
              [
                { id: "all", label: isMl ? "എല്ലാം" : "All" },
                { id: "whatsapp", label: "WhatsApp" },
                { id: "krishibhavan-walkin", label: isMl ? "നേരിട്ട്" : "Walk-in" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={channelFilter === f.id}
                onClick={() => setChannelFilter(f.id)}
                className={`min-h-[38px] sm:min-h-[32px] px-2.5 rounded-md text-xs font-medium active:scale-[0.98] cursor-pointer ${
                  channelFilter === f.id
                    ? "bg-white text-[#14532D]"
                    : "text-[#57534E] hover:text-[#1A1A17]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-expanded={showAddForm}
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setFormError("");
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg bg-[#14532D] text-white text-sm font-medium active:scale-[0.98] cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            {isMl ? "കർഷകനെ ചേർക്കുക" : "Add Farmer"}
          </button>
        </div>
      </div>

      {/* Inline Add Farmer DB Form */}
      {showAddForm ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="border-b border-[#E5E0D5] bg-[#F8F6F1] px-4 py-4 sm:px-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              placeholder={isMl ? "പേര് *" : "Farmer name *"}
              aria-label={isMl ? "കർഷകന്റെ പേര്" : "Farmer name"}
              value={form.name}
              onChange={(e) => {
                setForm((p) => ({ ...p, name: e.target.value }));
                if (formError) setFormError("");
              }}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            />
            <input
              type="tel"
              placeholder={isMl ? "ഫോൺ നമ്പർ" : "Phone (stored masked)"}
              aria-label={isMl ? "ഫോൺ നമ്പർ" : "Phone number"}
              value={form.phone}
              onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            />
            <input
              type="text"
              placeholder={isMl ? "ഗ്രാമം" : "Village"}
              aria-label={isMl ? "ഗ്രാമം" : "Village"}
              value={form.village}
              onChange={(e) => setForm((p) => ({ ...p, village: e.target.value }))}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            />
            <select
              value={form.primaryCrop}
              onChange={(e) => setForm((p) => ({ ...p, primaryCrop: e.target.value as CropId }))}
              aria-label="Primary crop"
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            >
              {CROP_ORDER.map((id) => (
                <option key={id} value={id}>
                  {isMl ? CROP_PRESETS[id].nameMl : CROP_PRESETS[id].name}
                </option>
              ))}
            </select>
            <input
              type="number"
              inputMode="decimal"
              min="0.1"
              max="500"
              step="0.1"
              placeholder={isMl ? "സ്ഥലം (ഏക്കർ)" : "Land (acres)"}
              aria-label={isMl ? "സ്ഥലം (ഏക്കർ)" : "Land area in acres"}
              value={form.landAcres}
              onChange={(e) => {
                setForm((p) => ({ ...p, landAcres: e.target.value }));
                if (formError) setFormError("");
              }}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
            <select
              value={form.channel}
              onChange={(e) =>
                setForm((p) => ({ ...p, channel: e.target.value as FarmerChannel }))
              }
              aria-label="Access channel"
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            >
              <option value="krishibhavan-walkin">
                {isMl ? "നേരിട്ട് (സ്മാർട്ട്ഫോൺ ഇല്ല)" : "Walk-in (No Smartphone)"}
              </option>
              <option value="whatsapp">WhatsApp Bot</option>
            </select>
            <input
              type="number"
              inputMode="numeric"
              min="10"
              max="10000"
              placeholder={isMl ? "ട്രക്ക് ഭാരം kg (ഓപ്ഷണൽ)" : "Truck lot kg (optional)"}
              aria-label={isMl ? "ട്രക്ക് ഭാരം (kg)" : "Truck lot weight in kg"}
              value={form.weightKg}
              onChange={(e) => {
                setForm((p) => ({ ...p, weightKg: e.target.value }));
                if (formError) setFormError("");
              }}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17] tabular-nums"
            />
            <select
              value={form.grade}
              onChange={(e) => setForm((p) => ({ ...p, grade: e.target.value as QualityGrade }))}
              aria-label="Grade"
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            >
              <option value="A">{isMl ? "ഗ്രേഡ് A" : "Grade A"}</option>
              <option value="B">{isMl ? "ഗ്രേഡ് B" : "Grade B"}</option>
            </select>
          </div>
          {formError ? (
            <p className="text-xs font-medium text-[#991B1B]" role="alert">
              {formError}
            </p>
          ) : null}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-[#14532D] text-white text-sm font-medium active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting
                ? isMl
                  ? "സേവ് ചെയ്യുന്നു..."
                  : "Saving..."
                : isMl
                  ? "സേവ്"
                  : "Save to Farmer DB"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError("");
              }}
              className="min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-[#F2EFE8] text-[#1A1A17] text-sm font-medium active:scale-[0.98] cursor-pointer"
            >
              {isMl ? "റദ്ദാക്കുക" : "Cancel"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Clean 4-Column Farmer DB Table */}
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E5E0D5] bg-[#F8F6F1] text-xs font-medium text-[#57534E]">
              <th className="px-4 py-2.5 sm:px-5">{isMl ? "കർഷകൻ" : "Farmer"}</th>
              <th className="px-4 py-2.5">{isMl ? "കൃഷിയും ലോഡും" : "Farm & Lot"}</th>
              <th className="px-4 py-2.5">{isMl ? "തുക" : "Net Payout"}</th>
              <th className="px-4 py-2.5 sm:px-5 text-right">{isMl ? "നീക്കുക" : "Remove"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2EFE8]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-8 text-center text-sm text-[#57534E]">
                  {isMl ? "കർഷകരെ കണ്ടെത്തിയില്ല." : "No matching farmers."}
                </td>
              </tr>
            ) : (
              filtered.map((farmer) => {
                const slip =
                  slipByFarmerId.get(farmer.id) ??
                  slipByFarmerName.get(`${farmer.name.toLowerCase()}|${farmer.phoneMasked}`);
                const crop = CROP_PRESETS[farmer.primaryCrop] ?? CROP_PRESETS.tomato;
                const isAssigning = assigningId === farmer.id;
                return (
                  <tr key={farmer.id} className="bg-white">
                    <td className="px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[#1A1A17]">{farmer.name}</span>
                        <span className="font-mono text-[11px] text-[#57534E]">
                          {farmer.farmerCode}
                        </span>
                      </div>
                      <div className="text-xs text-[#57534E] tabular-nums">
                        {farmer.village} · {farmer.phoneMasked} ·{" "}
                        {farmer.channel === "whatsapp" ? "WhatsApp" : isMl ? "നേരിട്ട്" : "Walk-in"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs text-[#57534E] tabular-nums">
                        {isMl ? crop.nameMl : crop.name} · {formatNumber(farmer.landAcres, 2)} ac
                      </div>
                      {slip ? (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                          <button
                            type="button"
                            disabled={slip.weightKg <= 10}
                            onClick={() =>
                              void onUpdateFarmer(farmer.id, {
                                weightKg: Math.max(10, slip.weightKg - 50),
                              })
                            }
                            aria-label={`Decrease weight for ${farmer.name}`}
                            className="inline-flex min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] items-center justify-center rounded-md bg-[#F2EFE8] text-[#1A1A17] hover:bg-[#E5E0D5] active:scale-[0.98] disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <span className="min-w-[52px] text-center font-medium text-[#1A1A17]">
                            {formatNumber(slip.weightKg)} kg
                          </span>
                          <button
                            type="button"
                            disabled={slip.weightKg >= 10000}
                            onClick={() =>
                              void onUpdateFarmer(farmer.id, {
                                weightKg: Math.min(10000, slip.weightKg + 50),
                              })
                            }
                            aria-label={`Increase weight for ${farmer.name}`}
                            className="inline-flex min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] items-center justify-center rounded-md bg-[#F2EFE8] text-[#1A1A17] hover:bg-[#E5E0D5] active:scale-[0.98] disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateFarmer(farmer.id, {
                                grade: slip.grade === "A" ? "B" : "A",
                              })
                            }
                            aria-label={`Toggle grade for ${farmer.name}`}
                            className="min-h-[36px] sm:min-h-[28px] rounded-md bg-[#F2EFE8] px-2 font-medium text-[#14532D] hover:bg-[#E5E0D5] active:scale-[0.98] cursor-pointer"
                          >
                            {isMl ? "ഗ്രേഡ്" : "Grade"} {slip.grade}
                          </button>
                        </div>
                      ) : isAssigning ? (
                        <div className="mt-1.5 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="number"
                              inputMode="numeric"
                              min={10}
                              max={10000}
                              value={assignWeight}
                              onChange={(e) => {
                                setAssignWeight(e.target.value);
                                if (assignError) setAssignError("");
                              }}
                              aria-label={`Weight kg for ${farmer.name}`}
                              className="w-20 min-h-[36px] rounded-md border border-[#D5CEC0] bg-white px-2 text-sm tabular-nums"
                            />
                            <select
                              value={assignGrade}
                              onChange={(e) => setAssignGrade(e.target.value as QualityGrade)}
                              aria-label={`Grade for ${farmer.name}`}
                              className="min-h-[36px] rounded-md border border-[#D5CEC0] bg-white px-1.5 text-xs"
                            >
                              <option value="A">A</option>
                              <option value="B">B</option>
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                const kg = Number(assignWeight);
                                if (!Number.isFinite(kg) || kg < 10 || kg > 10000) {
                                  setAssignError(
                                    isMl ? "10–10,000 kg നൽകുക" : "Enter 10–10,000 kg"
                                  );
                                  return;
                                }
                                setAssignError("");
                                const ok = await onAssignFarmerToPool(farmer.id, kg, assignGrade);
                                if (ok === false) {
                                  setAssignError(
                                    isMl ? "ചേർക്കാനായില്ല." : "Failed to add to truck."
                                  );
                                  return;
                                }
                                setAssigningId(null);
                              }}
                              className="min-h-[36px] rounded-md bg-[#14532D] px-2.5 text-xs font-medium text-white cursor-pointer"
                            >
                              {isMl ? "ചേർക്കുക" : "Add"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAssigningId(null);
                                setAssignError("");
                              }}
                              className="min-h-[36px] rounded-md bg-[#F2EFE8] px-2 text-xs text-[#57534E] cursor-pointer"
                            >
                              {isMl ? "വേണ്ട" : "Cancel"}
                            </button>
                          </div>
                          {assignError ? (
                            <p className="text-[11px] font-medium text-[#991B1B]" role="alert">
                              {assignError}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                      {slip ? (
                        (() => {
                          const gainRounded = Math.round(slip.extraProfitVsBroker) || 0;
                          return (
                            <>
                              <div className="text-sm font-semibold text-[#1A1A17]">
                                {formatINR(Math.round(slip.netPayout) || 0)}
                              </div>
                              <div
                                className={`text-xs font-medium ${
                                  gainRounded < 0 ? "text-[#991B1B]" : "text-[#14532D]"
                                }`}
                              >
                                {gainRounded >= 0 ? "+" : ""}
                                {formatINR(gainRounded)}
                              </div>
                            </>
                          );
                        })()
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAssigningId(farmer.id);
                            setAssignWeight("300");
                            setAssignGrade("A");
                            setAssignError("");
                          }}
                          className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-[28px] rounded-md border border-[#14532D] bg-[#F4F8F4] px-2.5 text-xs font-medium text-[#14532D] hover:bg-[#ECFDF5] active:scale-[0.98] cursor-pointer"
                        >
                          <Truck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          {isMl ? "ട്രക്കിൽ ചേർക്കുക" : "+ Add to Truck"}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 sm:px-5 text-right">
                      {confirmDeleteId === farmer.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteFarmer(farmer.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[36px] sm:min-h-[30px] rounded-md bg-[#991B1B] px-2.5 text-xs font-medium text-white cursor-pointer"
                          >
                            {isMl ? "ഉറപ്പാക്കുക" : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[36px] sm:min-h-[30px] rounded-md bg-[#F2EFE8] px-2 text-xs text-[#57534E] cursor-pointer"
                          >
                            {isMl ? "വേണ്ട" : "Cancel"}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(farmer.id)}
                          aria-label={`Remove ${farmer.name}`}
                          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] rounded-lg text-[#57534E] hover:bg-[#FEF2F2] hover:text-[#991B1B] active:scale-[0.98] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
