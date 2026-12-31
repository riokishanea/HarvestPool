"use client";

import { useMemo, useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { formatINR, formatNumber } from "@/constants/translations";
import type {
  FarmerChannel,
  Language,
  QualityGrade,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

interface FarmerRegistryTabProps {
  config: TruckPoolConfig;
  result: TruckPoolResult;
  lang: Language;
  onAddFarmer: (farmer: {
    name: string;
    phone: string;
    village: string;
    weightKg: number;
    grade: QualityGrade;
    channel: FarmerChannel;
  }) => Promise<void>;
  onUpdateFarmer: (
    id: string,
    patch: Partial<{ weightKg: number; grade: QualityGrade }>
  ) => Promise<void>;
  onRemoveFarmer: (id: string) => Promise<void>;
}

const EMPTY_FORM = {
  name: "",
  phone: "",
  village: "Kuttippuram",
  weightKg: "300",
  grade: "A" as QualityGrade,
  channel: "krishibhavan-walkin" as FarmerChannel,
};

export function FarmerRegistryTab({
  config,
  result,
  lang,
  onAddFarmer,
  onUpdateFarmer,
  onRemoveFarmer,
}: FarmerRegistryTabProps) {
  const isMl = lang === "ml";
  const [query, setQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState<"all" | FarmerChannel>("all");
  const [showAddForm, setShowAddForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");

  const slipMap = useMemo(
    () => new Map(result.slips.map((s) => [s.entryId, s])),
    [result.slips]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return config.entries.filter((entry) => {
      if (channelFilter !== "all" && entry.channel !== channelFilter) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.village.toLowerCase().includes(q) ||
        entry.phone.toLowerCase().includes(q)
      );
    });
  }, [channelFilter, config.entries, query]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const weightKg = Number(form.weightKg);
    if (!form.name.trim()) {
      setFormError(isMl ? "കർഷകന്റെ പേര് നൽകുക." : "Enter farmer name.");
      return;
    }
    if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 10000) {
      setFormError(isMl ? "ശരിയായ ഭാരം നൽകുക (1–10,000 kg)." : "Enter valid weight (1–10,000 kg).");
      return;
    }
    await onAddFarmer({
      name: form.name.trim(),
      phone: form.phone.trim() || "+91 98470 00000",
      village: form.village.trim() || "Kuttippuram",
      weightKg,
      grade: form.grade,
      channel: form.channel,
    });
    setForm(EMPTY_FORM);
    setFormError("");
    setShowAddForm(false);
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
            placeholder={isMl ? "തിരയുക..." : "Search farmer or village"}
            aria-label="Search farmers"
            className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-[#D5CEC0] bg-[#F8F6F1] pl-9 pr-3 text-base text-[#1A1A17]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg bg-[#14532D] text-white text-sm font-medium active:scale-[0.98] cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            {isMl ? "കർഷകനെ ചേർക്കുക" : "Add Farmer"}
          </button>
        </div>
      </div>

      {/* Inline Add Farmer Form */}
      {showAddForm ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="border-b border-[#E5E0D5] bg-[#F8F6F1] px-4 py-4 sm:px-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              placeholder={isMl ? "പേര്" : "Farmer name"}
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            />
            <input
              type="text"
              placeholder={isMl ? "ഗ്രാമം" : "Village"}
              value={form.village}
              onChange={(e) => setForm((p) => ({ ...p, village: e.target.value }))}
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            />
            <input
              type="number"
              inputMode="numeric"
              placeholder={isMl ? "ഭാരം (kg)" : "Weight (kg)"}
              value={form.weightKg}
              onChange={(e) => setForm((p) => ({ ...p, weightKg: e.target.value }))}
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
            <select
              value={form.channel}
              onChange={(e) =>
                setForm((p) => ({ ...p, channel: e.target.value as FarmerChannel }))
              }
              aria-label="Channel"
              className="min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3 text-base text-[#1A1A17]"
            >
              <option value="krishibhavan-walkin">
                {isMl ? "നേരിട്ട് (സ്മാർട്ട്ഫോൺ ഇല്ല)" : "Walk-in (No Smartphone)"}
              </option>
              <option value="whatsapp">WhatsApp Bot</option>
            </select>
          </div>
          {formError ? <p className="text-xs font-medium text-[#991B1B]">{formError}</p> : null}
          <div className="flex gap-2">
            <button
              type="submit"
              className="min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-[#14532D] text-white text-sm font-medium active:scale-[0.98] cursor-pointer"
            >
              {isMl ? "സേവ്" : "Save Farmer"}
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-[#F2EFE8] text-[#1A1A17] text-sm font-medium active:scale-[0.98] cursor-pointer"
            >
              {isMl ? "റദ്ദാക്കുക" : "Cancel"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Simplified 4-Column Farmer List */}
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E5E0D5] bg-[#F8F6F1] text-xs font-medium text-[#57534E]">
              <th className="px-4 py-2.5 sm:px-5">{isMl ? "കർഷകൻ" : "Farmer"}</th>
              <th className="px-4 py-2.5">{isMl ? "വിളവ്" : "Harvest Lot"}</th>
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
              filtered.map((entry) => {
                const slip = slipMap.get(entry.id);
                return (
                  <tr key={entry.id} className="bg-white">
                    <td className="px-4 py-3 sm:px-5">
                      <div className="text-sm font-medium text-[#1A1A17]">{entry.name}</div>
                      <div className="text-xs text-[#57534E]">
                        {entry.village} · {entry.channel === "whatsapp" ? "WhatsApp" : isMl ? "നേരിട്ട്" : "Walk-in"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        <span className="font-medium text-[#1A1A17]">
                          {formatNumber(entry.weightKg)} kg
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateFarmer(entry.id, {
                              grade: entry.grade === "A" ? "B" : "A",
                            })
                          }
                          aria-label={`Toggle grade for ${entry.name}`}
                          className="min-h-[36px] sm:min-h-[28px] rounded-md bg-[#F2EFE8] px-2 font-medium text-[#14532D] hover:bg-[#E5E0D5] active:scale-[0.98] cursor-pointer"
                        >
                          {isMl ? "ഗ്രേഡ്" : "Grade"} {entry.grade}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="text-sm font-semibold text-[#1A1A17]">
                        {slip ? formatINR(Math.round(slip.netPayout)) : "—"}
                      </div>
                      {slip ? (
                        <div className="text-xs font-medium text-[#14532D]">
                          +{formatINR(Math.round(slip.extraProfitVsBroker))}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 sm:px-5 text-right">
                      <button
                        type="button"
                        onClick={() => void onRemoveFarmer(entry.id)}
                        aria-label={`Remove ${entry.name}`}
                        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] rounded-lg text-[#57534E] hover:bg-[#FEF2F2] hover:text-[#991B1B] active:scale-[0.98] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </button>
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
