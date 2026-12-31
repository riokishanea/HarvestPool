"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  FileSearch,
  LogOut,
  ShieldCheck,
  Sprout,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { BillAuditorTab } from "@/components/coordinator/BillAuditorTab";
import { BreakevenAndPulseTab } from "@/components/coordinator/BreakevenAndPulseTab";
import { FarmerRegistryTab } from "@/components/coordinator/FarmerRegistryTab";
import { TruckBiddingAndPoolTab } from "@/components/coordinator/TruckBiddingAndPoolTab";
import { UI_COPY, formatINR, formatNumber } from "@/constants/translations";
import { useSyncedPool } from "@/hooks/useSyncedPool";
import type { Language } from "@/types/harvestpool";

type CoordinatorTabId = "bidding" | "farmers" | "pulse" | "audit";

const SESSION_KEY = "hp_kb_officer";
const DEMO_OFFICER_ID = "KB-KTP-01";

const TAB_ITEMS: Array<{
  id: CoordinatorTabId;
  icon: typeof Truck;
}> = [
  { id: "bidding", icon: Truck },
  { id: "farmers", icon: Users },
  { id: "pulse", icon: TrendingUp },
  { id: "audit", icon: FileSearch },
];

export function CoordinatorPortal() {
  const [lang, setLang] = useState<Language>("en");
  const [officerId, setOfficerId] = useState<string | null>(null);
  const [inputOfficerId, setInputOfficerId] = useState("");
  const [showOfficerForm, setShowOfficerForm] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [activeTab, setActiveTab] = useState<CoordinatorTabId>("bidding");

  const {
    config,
    result,
    farmers,
    audits,
    auditSummary,
    storageMode,
    isOffline,
    isLoading,
    lastError,
    clearError,
    createFarmerProfile,
    updateFarmerProfile,
    deleteFarmerProfile,
    assignFarmerToPool,
    applyLiveMarketToPool,
    saveBillAudit,
    selectBid,
    addBid,
    resetPool,
  } = useSyncedPool();

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(SESSION_KEY);
      if (saved && saved.trim()) {
        setOfficerId(saved.trim());
      }
    } catch {
      // sessionStorage unavailable
    }
  }, []);

  const copy = UI_COPY[lang];
  const isMl = lang === "ml";
  const roundedExtraProfit = Math.round(result.totalExtraProfitVsBroker) || 0;

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (currentIndex + 1) % TAB_ITEMS.length;
    else if (e.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = TAB_ITEMS.length - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTab = TAB_ITEMS[nextIndex].id;
    setActiveTab(nextTab);
    document.getElementById(`tab-${nextTab}`)?.focus();
  };

  const persistLogin = (id: string) => {
    const clean = id.trim().toUpperCase();
    setOfficerId(clean);
    setLoginError("");
    try {
      window.sessionStorage.setItem(SESSION_KEY, clean);
    } catch {
      // Ignore storage error
    }
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputOfficerId.trim();
    if (!trimmed) {
      setLoginError(
        isMl
          ? "ദയവായി ഓഫീസർ ID നൽകുക."
          : "Enter an Officer ID to continue."
      );
      return;
    }
    persistLogin(trimmed);
  };

  const handleSignOut = () => {
    setOfficerId(null);
    setInputOfficerId("");
    setShowOfficerForm(false);
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage error
    }
  };

  // Clean, single-action Sign-In Gate
  if (!officerId) {
    return (
      <main className="min-h-dvh bg-[#F8F6F1] flex flex-col items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="w-full max-w-sm bg-white border border-[#E5E0D5] rounded-2xl p-6 sm:p-7 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-[#14532D] flex items-center justify-center text-white shrink-0">
                <Sprout className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <span className="text-base font-semibold text-[#1A1A17]">
                {copy.brand}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "ml" : "en")}
              aria-label="Toggle language between English and Malayalam"
              className="min-h-[44px] px-3 rounded-lg bg-[#F2EFE8] text-xs font-semibold text-[#1A1A17] active:scale-[0.98] cursor-pointer"
            >
              {lang === "en" ? "മലയാളം" : "EN"}
            </button>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-semibold text-[#1A1A17] tracking-tight">
              {copy.coordinator.loginTitle}
            </h1>
            <p className="text-sm text-[#57534E] leading-relaxed">
              {copy.coordinator.loginSubtitle}
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => persistLogin(DEMO_OFFICER_ID)}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl bg-[#14532D] text-white text-sm font-semibold hover:bg-[#114224] active:scale-[0.98] transition-transform cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {copy.coordinator.demoQuickLogin}
            </button>

            <button
              type="button"
              aria-expanded={showOfficerForm}
              onClick={() => setShowOfficerForm((prev) => !prev)}
              className="w-full min-h-[44px] text-xs font-medium text-[#57534E] hover:text-[#1A1A17] cursor-pointer"
            >
              {showOfficerForm
                ? isMl
                  ? "മറയ്ക്കുക"
                  : "Hide Officer ID form"
                : isMl
                  ? "മറ്റൊരു ഓഫീസർ ID ഉപയോഗിക്കുക"
                  : "Use another Officer ID"}
            </button>

            {showOfficerForm ? (
              <form onSubmit={handleLoginSubmit} className="space-y-3 pt-1">
                <input
                  type="text"
                  value={inputOfficerId}
                  onChange={(e) => {
                    setInputOfficerId(e.target.value);
                    if (loginError) setLoginError("");
                  }}
                  placeholder={copy.coordinator.officerIdPlaceholder}
                  autoComplete="username"
                  aria-label={copy.coordinator.officerIdLabel}
                  className="w-full min-h-[44px] rounded-lg border border-[#D5CEC0] bg-white px-3.5 text-base text-[#1A1A17]"
                />
                {loginError ? (
                  <p className="text-xs font-medium text-[#991B1B]" role="alert">
                    {loginError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-lg border border-[#14532D] bg-white text-[#14532D] text-sm font-semibold hover:bg-[#F2EFE8] active:scale-[0.98] cursor-pointer"
                >
                  {copy.coordinator.signInButton}
                </button>
              </form>
            ) : null}
          </div>

          <div className="border-t border-[#E5E0D5] pt-4 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-sm font-medium text-[#57534E] hover:text-[#14532D]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
              {copy.backToFarmerBot}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8F6F1] flex flex-col">
      {/* Minimal Header */}
      <header className="no-print bg-white border-b border-[#E5E0D5] pt-[env(safe-area-inset-top)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <div className="h-8 w-8 rounded-lg bg-[#14532D] flex items-center justify-center text-white">
                <Sprout className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <span className="text-base font-semibold text-[#1A1A17]">
                {copy.brand}
              </span>
            </div>

            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E]">
              <Building2 className="h-3.5 w-3.5 text-[#14532D]" strokeWidth={1.75} />
              {officerId === DEMO_OFFICER_ID
                ? copy.coordinator.officeBadge
                : officerId}
            </span>

            <span
              className={`hidden md:inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                storageMode === "supabase"
                  ? "bg-[#ECFDF5] text-[#14532D]"
                  : "bg-[#F2EFE8] text-[#57534E]"
              }`}
            >
              {storageMode === "supabase" ? "Supabase DB" : isMl ? "ഡെമോ DB" : "Demo DB"}
            </span>

            {isOffline ? (
              <span className="text-xs font-medium text-[#9A3412]">
                {isMl ? "ഓഫ്‌ലൈൻ" : "Offline"}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "ml" : "en")}
              aria-label="Toggle language between English and Malayalam"
              className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg bg-[#F2EFE8] text-xs font-semibold text-[#1A1A17] active:scale-[0.98] cursor-pointer"
            >
              {lang === "en" ? "മലയാളം" : "EN"}
            </button>

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 rounded-lg text-sm font-medium text-[#57534E] hover:bg-[#F2EFE8] hover:text-[#1A1A17] active:scale-[0.98]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
              <span className="hidden sm:inline">{copy.backToFarmerBot}</span>
            </Link>

            <button
              type="button"
              onClick={handleSignOut}
              aria-label={copy.coordinator.signOut}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg text-sm font-medium text-[#57534E] hover:bg-[#F2EFE8] hover:text-[#1A1A17] active:scale-[0.98] cursor-pointer"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {/* Clean 4-Metric Hairline Summary */}
        <section
          aria-label="Pool summary"
          aria-busy={isLoading}
          className="no-print bg-white border border-[#E5E0D5] rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4"
        >
          <div className="p-4 border-b border-r lg:border-b-0 border-[#E5E0D5]">
            <div className="text-xs text-[#57534E]">
              {copy.coordinator.kpi.farmers}
            </div>
            <div className="text-xl font-semibold text-[#1A1A17] tabular-nums mt-0.5">
              {isLoading ? "—" : result.slips.length}
            </div>
          </div>

          <div
            className={`p-4 border-b lg:border-b-0 lg:border-r border-[#E5E0D5] ${
              !isLoading && result.isOverCapacity ? "bg-[#FEF2F2]" : "bg-white"
            }`}
          >
            <div
              className={`text-xs ${
                !isLoading && result.isOverCapacity ? "text-[#991B1B]" : "text-[#57534E]"
              }`}
            >
              {copy.coordinator.kpi.load}
            </div>
            <div
              className={`text-xl font-semibold tabular-nums mt-0.5 ${
                !isLoading && result.isOverCapacity ? "text-[#991B1B]" : "text-[#1A1A17]"
              }`}
            >
              {isLoading ? (
                "—"
              ) : (
                <>
                  {formatNumber(result.totalWeightKg)}
                  <span className="text-sm font-normal opacity-75">
                    /{formatNumber(config.truckCapacityKg)} kg
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="p-4 border-r border-[#E5E0D5]">
            <div className="text-xs text-[#57534E]">
              {copy.coordinator.kpi.freight}
            </div>
            <div className="text-xl font-semibold text-[#1A1A17] tabular-nums mt-0.5">
              {isLoading ? (
                "—"
              ) : (
                <>
                  {formatINR(result.pooledFreightPerKg, 2)}
                  <span className="text-sm font-normal text-[#57534E]">/kg</span>
                </>
              )}
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-[#57534E]">
              {copy.coordinator.kpi.extraProfit}
            </div>
            <div
              className={`text-xl font-semibold tabular-nums mt-0.5 ${
                !isLoading && roundedExtraProfit < 0 ? "text-[#991B1B]" : "text-[#14532D]"
              }`}
            >
              {isLoading ? (
                "—"
              ) : (
                <>
                  {roundedExtraProfit >= 0 ? "+" : ""}
                  {formatINR(roundedExtraProfit)}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Simple Underline Tabs */}
        {lastError ? (
          <div
            role="alert"
            className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#991B1B]"
          >
            <span>{lastError}</span>
            <button
              type="button"
              onClick={clearError}
              className="min-h-[32px] rounded-md px-2.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
            >
              {isMl ? "അടയ്ക്കുക" : "Dismiss"}
            </button>
          </div>
        ) : null}

        <div
          role="tablist"
          aria-label="Coordinator workspace"
          className="no-print border-b border-[#E5E0D5] flex items-center gap-1 overflow-x-auto overscroll-x-contain"
        >
          {TAB_ITEMS.map(({ id, icon: Icon }, idx) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                id={`tab-${id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`panel-${id}`}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 text-sm font-medium whitespace-nowrap border-b-2 transition-colors active:scale-[0.98] cursor-pointer ${
                  active
                    ? "border-[#14532D] text-[#14532D]"
                    : "border-transparent text-[#57534E] hover:text-[#1A1A17]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                {copy.coordinator.tabs[id]}
              </button>
            );
          })}
        </div>

        {/* Active Tab */}
        <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
        {isLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="bg-white border border-[#E5E0D5] rounded-xl px-5 py-10 text-center text-sm text-[#57534E]"
          >
            {isMl ? "വിവരങ്ങൾ ലോഡ് ചെയ്യുന്നു..." : "Loading live pool data..."}
          </div>
        ) : null}
        {!isLoading && activeTab === "bidding" ? (
          <TruckBiddingAndPoolTab
            config={config}
            result={result}
            lang={lang}
            onSelectBid={selectBid}
            onAddBid={addBid}
            onApplyLiveMarket={applyLiveMarketToPool}
            onResetPool={resetPool}
          />
        ) : null}

        {!isLoading && activeTab === "farmers" ? (
          <FarmerRegistryTab
            farmers={farmers}
            result={result}
            lang={lang}
            storageMode={storageMode}
            onCreateFarmer={createFarmerProfile}
            onUpdateFarmer={updateFarmerProfile}
            onAssignFarmerToPool={assignFarmerToPool}
            onDeleteFarmer={deleteFarmerProfile}
          />
        ) : null}

        {!isLoading && activeTab === "pulse" ? (
          <BreakevenAndPulseTab
            lang={lang}
            pooledFreightPerKg={result.pooledFreightPerKg}
            onApplyMandiToPool={applyLiveMarketToPool}
          />
        ) : null}

        {!isLoading && activeTab === "audit" ? (
          <BillAuditorTab
            lang={lang}
            audits={audits}
            auditSummary={auditSummary}
            onSaveAudit={saveBillAudit}
          />
        ) : null}
        </div>
      </main>

      <footer className="no-print border-t border-[#E5E0D5] bg-white mt-8 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E]">
          <span>{copy.footer.privacy}</span>
          <span>{copy.footer.sources}</span>
        </div>
      </footer>
    </div>
  );
}
