import { BILL_AUDIT_PRESETS } from "@/constants/apmc-rules";
import { CROP_ORDER, CROP_PRESETS } from "@/constants/crops-and-mandis";
import { formatINR, formatNumber } from "@/constants/translations";
import { auditBuyerBill, formatWhatsAppAuditReceipt } from "@/lib/finance/auditor";
import { calculateBreakeven } from "@/lib/finance/breakeven";
import { evaluateMarketPulse } from "@/lib/finance/market-pulse";
import { formatWhatsAppPayoutSlip } from "@/lib/finance/truck-pool";
import {
  addLotToPoolAsync,
  getBotSessionAsync,
  getPoolStateAsync,
  saveBillAuditAsync,
  setBotSessionAsync,
} from "@/lib/db/repository";
import { getLiveMarketSnapshot } from "@/lib/market/vfpck";
import {
  addFarmerToPool,
  getBotSession,
  getPoolState,
  resetBotSession,
  setBotSession,
} from "@/lib/store/pool-store";
import type {
  BillAuditInput,
  BotSession,
  CropId,
  CropMarketSnapshot,
  Language,
  QualityGrade,
  TruckPoolConfig,
  TruckPoolResult,
  WhatsAppBotReply,
  WhatsAppQuickReply,
} from "@/types/harvestpool";

interface EngineContext {
  poolState?: { config: TruckPoolConfig; result: TruckPoolResult };
  marketSnapshot?: CropMarketSnapshot;
  deferPoolMutation?: boolean;
  deferAuditSave?: boolean;
  sessionOverride?: BotSession;
  onSessionUpdate?: (next: BotSession) => void;
}

interface InternalBotReply extends WhatsAppBotReply {
  pendingJoin?: { weightKg: number; grade: QualityGrade; name: string };
  pendingAudit?: BillAuditInput;
}

function menuReplies(lang: Language): WhatsAppQuickReply[] {
  if (lang === "ml") {
    return [
      { id: "m1", label: "1. ബ്രേക്ക് ഈവൻ & മണ്ഡി", value: "1" },
      { id: "m2", label: "2. ട്രക്കിൽ ചേരുക", value: "2" },
      { id: "m3", label: "3. ബിൽ പരിശോധന", value: "3" },
      { id: "m4", label: "4. ഇന്നത്തെ നിരക്ക്", value: "4" },
      { id: "m5", label: "5. English", value: "en" },
    ];
  }
  return [
    { id: "m1", label: "1. Breakeven & Mandi", value: "1" },
    { id: "m2", label: "2. Join Truck Pool", value: "2" },
    { id: "m3", label: "3. Audit Buyer Bill", value: "3" },
    { id: "m4", label: "4. Today's Rates", value: "4" },
    { id: "m5", label: "5. മലയാളം", value: "ml" },
  ];
}

function cropReplies(lang: Language): WhatsAppQuickReply[] {
  return CROP_ORDER.map((id, idx) => ({
    id: `crop-${id}`,
    label: `${idx + 1}. ${lang === "ml" ? CROP_PRESETS[id].nameMl : CROP_PRESETS[id].name}`,
    value: String(idx + 1),
  }));
}

function weightReplies(lang: Language): WhatsAppQuickReply[] {
  return [
    { id: "w200", label: lang === "ml" ? "200 കി.ഗ്രാം" : "200 kg", value: "200" },
    { id: "w400", label: lang === "ml" ? "400 കി.ഗ്രാം" : "400 kg", value: "400" },
    { id: "w600", label: lang === "ml" ? "600 കി.ഗ്രാം" : "600 kg", value: "600" },
    { id: "wmenu", label: lang === "ml" ? "മെനു" : "Menu", value: "0" },
  ];
}

function parseCrop(raw: string): CropId | null {
  const t = raw.trim().toLowerCase();
  if (t === "1" || t.includes("tomato") || t.includes("തക്കാളി")) return "tomato";
  if (t === "2" || t.includes("onion") || t.includes("സവാള")) return "onion";
  if (t === "3" || t.includes("potato") || t.includes("ഉരുള")) return "potato";
  if (t === "4" || t.includes("banana") || t.includes("nendran") || t.includes("നേന്ത്ര"))
    return "banana";
  if (t === "5" || t.includes("paddy") || t.includes("rice") || t.includes("നെല്ല്"))
    return "paddy";
  return null;
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || /^-\s*\d/.test(trimmed)) return null;
  const cleaned = trimmed.replace(/(?:rs\.?|₹|kgs?|[\s,])/gi, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

function buildMainMenu(
  lang: Language,
  poolOverride?: { config: TruckPoolConfig; result: TruckPoolResult }
): WhatsAppBotReply {
  const { config, result } = poolOverride ?? getPoolState();
  if (lang === "ml") {
    return {
      language: "ml",
      channelHint: "menu",
      text: [
        `*HarvestPool കർഷക സഹായി*`,
        `ഒരു ബട്ടൺ ടാപ്പ് ചെയ്യൂ (സൗജന്യവും കൃത്യവുമായ കണക്കുകൾ):`,
        ``,
        `1. ബ്രേക്ക് ഈവൻ & മികച്ച മണ്ഡി`,
        `2. കൃഷിഭവൻ ട്രക്കിൽ ചേരുക (${result.slips.length} കർഷകർ · ${formatINR(result.pooledFreightPerKg, 2)}/kg)`,
        `3. വാങ്ങുന്നയാളുടെ ബിൽ പരിശോധിക്കുക`,
        `4. ഇന്നത്തെ മണ്ഡി നിരക്കുകൾ`,
        `5. Switch to English`,
        ``,
        `ലക്ഷ്യ മണ്ഡി: ${config.targetMandiNameMl}`,
      ].join("\n"),
      quickReplies: menuReplies("ml"),
    };
  }
  return {
    language: "en",
    channelHint: "menu",
    text: [
      `*HarvestPool Farmer Assistant*`,
      `Tap a button below (zero guesswork, 100% deterministic math):`,
      ``,
      `1. Breakeven & Best Mandi`,
      `2. Join Krishi Bhavan Truck (${result.slips.length} farmers · ${formatINR(result.pooledFreightPerKg, 2)}/kg)`,
      `3. Audit Buyer Bill (APMC/VFPCK check)`,
      `4. Today's Nearby Mandi Rates`,
      `5. മലയാളത്തിലേക്ക് മാറ്റുക`,
      ``,
      `Active Pool: ${config.targetMandiName}`,
    ].join("\n"),
    quickReplies: menuReplies("en"),
  };
}

function formatBreakevenSummary(
  cropId: CropId,
  yieldKg: number,
  totalCost: number,
  lang: Language,
  ctx?: EngineContext
): WhatsAppBotReply {
  const crop = CROP_PRESETS[cropId];
  const pool = ctx?.poolState ?? getPoolState();
  const snap =
    ctx?.marketSnapshot?.cropId === cropId && ctx.marketSnapshot.mandis.length > 0
      ? ctx.marketSnapshot
      : undefined;
  const mandis = snap ? snap.mandis : crop.mandis;
  const brokerRate = snap ? snap.localBrokerRatePerKg : crop.localBrokerRatePerKg;
  const retailRate = snap ? snap.cityRetailRatePerKg : crop.cityRetailRatePerKg;
  const bestMandiRate =
    snap && snap.mandis.length > 0
      ? Math.max(...mandis.map((m) => m.gradeARatePerKg))
      : crop.bestMandiGradeARatePerKg;

  const be = calculateBreakeven({
    cropId,
    yieldKg,
    seeds: totalCost * 0.18,
    fertilizer: totalCost * 0.28,
    labor: totalCost * 0.38,
    other: totalCost * 0.16,
    localBrokerRatePerKg: brokerRate,
    bestMandiRatePerKg: bestMandiRate,
    cityRetailRatePerKg: retailRate,
  });

  const pulse = evaluateMarketPulse({
    cropId,
    yieldKg,
    grade: "A",
    localBrokerRatePerKg: brokerRate,
    cityRetailRatePerKg: retailRate,
    mandis,
    pooledFreightPerKg: pool.result.pooledFreightPerKg || 1.39,
  });

  const lightWord =
    be.trafficLight === "red"
      ? lang === "ml"
        ? "നഷ്ടം (RED)"
        : "LOSS ALERT (RED)"
      : be.trafficLight === "amber"
        ? lang === "ml"
          ? "കുറഞ്ഞ ലാഭം (AMBER)"
          : "THIN MARGIN (AMBER)"
        : lang === "ml"
          ? "നല്ല ലാഭം (GREEN)"
          : "HEALTHY (GREEN)";

  const best = pulse.netBestMandi;
  const sourceNote = snap
    ? `\n_${snap.sourceLabel}_`
    : lang === "ml"
      ? `\n_സൂചക APMC/VFPCK നിരക്കുകൾ_`
      : `\n_Indicative APMC/VFPCK reference rates_`;

  if (lang === "ml") {
    return {
      language: "ml",
      channelHint: "breakeven",
      text: [
        `*${crop.nameMl} (${formatNumber(yieldKg)} kg) ബ്രേക്ക് ഈവൻ റിപ്പോർട്ട്*`,
        `ചെലവ്: ${formatINR(totalCost)} -> *${formatINR(be.breakevenPerKg, 2)}/kg*`,
        `ലോക്കൽ ബ്രോക്കർ (${formatINR(brokerRate)}/kg): ${lightWord}`,
        `ഉപഭോക്തൃ രൂപയിലെ കർഷക വിഹിതം: *${formatNumber(be.farmerShareAtBrokerPct, 0)}%* (പാൽ: 70%)`,
        `----------------------------`,
        `ബ്രോക്കർ തുക: ${formatINR(Math.round(pulse.localBrokerNet))}`,
        `ഒറ്റയ്ക്ക് ട്രക്ക് (${best.nameMl}): ${formatINR(Math.round(best.soloNetPayout))}`,
        `*പങ്കിട്ട ട്രക്ക് (${best.nameMl}): ${formatINR(Math.round(best.pooledNetPayout))}*`,
        `*കൂടുതൽ ലാഭം: +${formatINR(Math.round(best.gainVsBrokerPooled))}*${sourceNote}`,
      ].join("\n"),
      quickReplies: [
        { id: "join", label: `ട്രക്കിൽ ചേരുക (${yieldKg} kg A)`, value: `${yieldKg} A` },
        { id: "rates", label: "മണ്ഡി നിരക്കുകൾ", value: "4" },
        { id: "menu", label: "പ്രധാന മെനു", value: "0" },
      ],
    };
  }

  return {
    language: "en",
    channelHint: "breakeven",
    text: [
      `*${crop.name} (${formatNumber(yieldKg)} kg) Breakeven Report*`,
      `Total Cost: ${formatINR(totalCost)} -> *Floor ${formatINR(be.breakevenPerKg, 2)}/kg*`,
      `Local Broker (${formatINR(brokerRate)}/kg): ${lightWord}`,
      `Farmer Share of Retail (${formatINR(retailRate)}/kg): *${formatNumber(be.farmerShareAtBrokerPct, 0)}%* (Dairy: 70%)`,
      `----------------------------`,
      `Local Broker: ${formatINR(Math.round(pulse.localBrokerNet))}`,
      `Solo Haul (${best.name}): ${formatINR(Math.round(best.soloNetPayout))}`,
      `*Pooled Truck (${best.name}): ${formatINR(Math.round(best.pooledNetPayout))}*`,
      `*Extra Profit: +${formatINR(Math.round(best.gainVsBrokerPooled))}*${sourceNote}`,
    ].join("\n"),
    quickReplies: [
      { id: "join", label: `Join Truck (${yieldKg} kg A)`, value: `${yieldKg} A` },
      { id: "rates", label: "Mandi Rates", value: "4" },
      { id: "menu", label: "Main Menu", value: "0" },
    ],
  };
}

function formatRatesSummary(
  cropId: CropId,
  lang: Language,
  ctx?: EngineContext
): WhatsAppBotReply {
  const crop = CROP_PRESETS[cropId];
  const pool = ctx?.poolState ?? getPoolState();
  const snap =
    ctx?.marketSnapshot?.cropId === cropId && ctx.marketSnapshot.mandis.length > 0
      ? ctx.marketSnapshot
      : undefined;
  const mandis = snap ? snap.mandis : crop.mandis;
  const brokerRate = snap ? snap.localBrokerRatePerKg : crop.localBrokerRatePerKg;
  const retailRate = snap ? snap.cityRetailRatePerKg : crop.cityRetailRatePerKg;

  const pulse = evaluateMarketPulse({
    cropId,
    yieldKg: crop.defaultYieldKg,
    grade: "A",
    localBrokerRatePerKg: brokerRate,
    cityRetailRatePerKg: retailRate,
    mandis,
    pooledFreightPerKg: pool.result.pooledFreightPerKg || 1.39,
  });

  const rows = pulse.evaluations.map((m) =>
    lang === "ml"
      ? `- ${m.nameMl} (${m.distanceKm} km): ${formatINR(m.ratePerKg)}/kg · നെറ്റ് ${formatINR(Math.round(m.pooledNetPayout))}`
      : `- ${m.name} (${m.distanceKm} km): ${formatINR(m.ratePerKg)}/kg · Pooled net ${formatINR(Math.round(m.pooledNetPayout))}`
  );
  const attribution = snap
    ? snap.sourceLabel
    : lang === "ml"
      ? "സൂചക APMC/VFPCK നിരക്കുകൾ"
      : "Indicative APMC/VFPCK reference rates";

  if (lang === "ml") {
    return {
      language: "ml",
      channelHint: "rates",
      text: [
        `*ഇന്നത്തെ ${crop.nameMl} നിരക്കുകൾ (${crop.defaultYieldKg} kg)*`,
        `ലോക്കൽ ബ്രോക്കർ: ${formatINR(brokerRate)}/kg | സിറ്റി റീട്ടെയിൽ: ${formatINR(retailRate)}/kg`,
        `----------------------------`,
        ...rows,
        `----------------------------`,
        `*മികച്ചത്: ${pulse.netBestMandi.nameMl}* (+${formatINR(Math.round(pulse.bestGainVsBroker))})`,
        attribution,
      ].join("\n"),
      quickReplies: [
        { id: "join", label: "2. ട്രക്കിൽ ചേരുക", value: "2" },
        { id: "be", label: "1. ബ്രേക്ക് ഈവൻ", value: "1" },
        { id: "menu", label: "മെനു", value: "0" },
      ],
    };
  }

  return {
    language: "en",
    channelHint: "rates",
    text: [
      `*Today's ${crop.name} Rates (${crop.defaultYieldKg} kg lot)*`,
      `Local Broker: ${formatINR(brokerRate)}/kg | City Retail: ${formatINR(retailRate)}/kg`,
      `----------------------------`,
      ...rows,
      `----------------------------`,
      `*Net Best: ${pulse.netBestMandi.name}* (+${formatINR(Math.round(pulse.bestGainVsBroker))} vs broker)`,
      attribution,
    ].join("\n"),
    quickReplies: [
      { id: "join", label: "2. Join Truck Pool", value: "2" },
      { id: "be", label: "1. Breakeven", value: "1" },
      { id: "menu", label: "Menu", value: "0" },
    ],
  };
}

function buildJoinReplyFromState(
  updated: { config: TruckPoolConfig; result: TruckPoolResult; addedId: string },
  lang: Language
): WhatsAppBotReply {
  const slip = updated.result.slips.find((s) => s.entryId === updated.addedId);
  const slipText = slip ? formatWhatsAppPayoutSlip(slip, updated.config, lang) : "";

  const overflowNote = updated.result.isOverCapacity
    ? lang === "ml"
      ? `\n\nശ്രദ്ധിക്കുക: ട്രക്ക് ശേഷി കവിഞ്ഞു (+${formatNumber(updated.result.overflowKg)} kg). കൃഷിഭവൻ ട്രക്ക് #2 ക്രമീകരിക്കും.`
      : `\n\nNote: Truck #1 is over capacity (+${formatNumber(updated.result.overflowKg)} kg). Krishi Bhavan will allocate overflow to Truck #2.`
    : "";

  return {
    language: lang,
    channelHint: "pool",
    poolMutated: true,
    slipText,
    text:
      (lang === "ml"
        ? `*നിങ്ങൾ കൃഷിഭവൻ ട്രക്കിൽ ചേർന്നു!*\nപുതിയ ലോഡ്: ${formatNumber(updated.result.totalWeightKg)} kg · വാടക: ${formatINR(updated.result.pooledFreightPerKg, 2)}/kg\n\n${slipText}`
        : `*Added to Krishi Bhavan Shared Truck!*\nLive Load: ${formatNumber(updated.result.totalWeightKg)} kg · Freight: ${formatINR(updated.result.pooledFreightPerKg, 2)}/kg\n\n${slipText}`) +
      overflowNote,
    quickReplies: [
      { id: "audit", label: lang === "ml" ? "3. ബിൽ പരിശോധന" : "3. Audit Buyer Bill", value: "3" },
      { id: "rates", label: lang === "ml" ? "4. മണ്ഡി നിരക്ക്" : "4. Mandi Rates", value: "4" },
      { id: "menu", label: lang === "ml" ? "പ്രധാന മെനു" : "Main Menu", value: "0" },
    ],
  };
}

function joinPoolAndReply(
  phone: string,
  weightKg: number,
  grade: QualityGrade,
  name: string,
  lang: Language,
  ctx?: EngineContext
): InternalBotReply {
  const safeWeight = Math.max(10, Math.round(weightKg));
  if (ctx?.onSessionUpdate) {
    ctx.onSessionUpdate({ language: lang, flow: "idle" });
  } else {
    setBotSession(phone, { language: lang, flow: "idle" });
  }

  if (ctx?.deferPoolMutation) {
    return {
      language: lang,
      channelHint: "pool",
      poolMutated: true,
      text: "",
      quickReplies: [],
      pendingJoin: { weightKg: safeWeight, grade, name },
    };
  }

  const updated = addFarmerToPool({
    name,
    phone: phone || "+91 98470 99001",
    village: "Kuttippuram",
    weightKg: safeWeight,
    grade,
    channel: "whatsapp",
  });

  return buildJoinReplyFromState(updated, lang);
}

function runSampleAudit(lang: Language): InternalBotReply {
  const input = BILL_AUDIT_PRESETS["unfair-broker"].input;
  const result = auditBuyerBill(input);
  const receipt = formatWhatsAppAuditReceipt(result, input, lang);

  return {
    language: lang,
    channelHint: "audit",
    slipText: receipt,
    text: receipt,
    quickReplies: [
      { id: "own", label: lang === "ml" ? "എന്റെ ബിൽ പരിശോധിക്കൂ" : "Check My Own Slip", value: "check bill" },
      { id: "join", label: lang === "ml" ? "2. ട്രക്കിൽ ചേരുക" : "2. Join Truck Pool", value: "2" },
      { id: "menu", label: lang === "ml" ? "പ്രധാന മെനു" : "Main Menu", value: "0" },
    ],
  };
}

/**
 * 100% deterministic, tap-navigable bilingual WhatsApp bot engine.
 */
function processWhatsAppMessageInternal(
  params: { phone: string; text: string; language?: Language; profileName?: string },
  ctx?: EngineContext
): InternalBotReply {
  const phone = (params.phone || "demo-farmer").trim();
  const raw = (params.text || "").trim();
  const lower = raw.toLowerCase();
  const senderName = (params.profileName || "").trim().slice(0, 60) || "WhatsApp Farmer";

  const session: BotSession = ctx?.sessionOverride
    ? { ...ctx.sessionOverride }
    : getBotSession(phone);
  if (params.language === "en" || params.language === "ml") {
    session.language = params.language;
  }

  const updateSession = (next: BotSession) => {
    if (ctx?.onSessionUpdate) {
      ctx.onSessionUpdate({ ...next });
    } else {
      setBotSession(phone, next);
    }
  };
  const clearSession = (keepLang: Language) => {
    if (ctx?.onSessionUpdate) {
      ctx.onSessionUpdate({ language: keepLang, flow: "idle" });
    } else {
      resetBotSession(phone);
      if (params.language === "en" || params.language === "ml") {
        setBotSession(phone, { language: keepLang, flow: "idle" });
      }
    }
  };

  // Global language switches
  if (
    lower === "ml" ||
    lower === "malayalam" ||
    lower === "മലയാളം" ||
    (lower === "5" && session.flow === "idle")
  ) {
    const nextLang: Language = lower === "5" ? (session.language === "ml" ? "en" : "ml") : "ml";
    updateSession({ language: nextLang, flow: "idle" });
    return buildMainMenu(nextLang, ctx?.poolState);
  }
  if (lower === "en" || lower === "english") {
    updateSession({ language: "en", flow: "idle" });
    return buildMainMenu("en", ctx?.poolState);
  }

  const lang = session.language;

  // Global reset / menu commands
  if (
    !raw ||
    ["0", "hi", "hello", "start", "menu", "help", "നമസ്കാരം", "ഹലോ", "മെനു"].includes(lower)
  ) {
    clearSession(lang);
    return buildMainMenu(lang, ctx?.poolState);
  }

  // Instant shortcuts only when idle (never intercept guided multi-step flows)
  if (session.flow === "idle") {
    // Instant sample audit shortcut
    if (lower === "sample" || lower === "audit sample") {
      updateSession({ language: lang, flow: "idle" });
      return runSampleAudit(lang);
    }

    // Instant truck join shortcut: e.g. "400 A" or "300 b"
    const joinShortcut = lower.match(/^(\d{2,5})\s*(?:kg)?\s*([ab])$/i);
    if (joinShortcut) {
      const weight = Number(joinShortcut[1]);
      if (weight > 0 && weight <= 10000) {
        const grade = joinShortcut[2].toUpperCase() as QualityGrade;
        return joinPoolAndReply(phone, weight, grade, senderName, lang, ctx);
      }
    }

    // Instant breakeven shortcut: e.g. "tomato 400" or "tomato 400 6800"
    const beShortcut = lower.match(
      /^(tomato|onion|potato|banana|paddy)\s+(\d{1,5})(?:\s+(\d{1,7}))?$/i
    );
    if (beShortcut) {
      const cropId = beShortcut[1].toLowerCase() as CropId;
      const crop = CROP_PRESETS[cropId];
      const weight = Number(beShortcut[2]);
      if (weight > 0 && weight <= 10000) {
        const defaultCost =
          crop.defaultCosts.seeds +
          crop.defaultCosts.fertilizer +
          crop.defaultCosts.labor +
          crop.defaultCosts.other;
        const cost = beShortcut[3] ? Number(beShortcut[3]) : defaultCost;
        updateSession({ language: lang, flow: "idle" });
        return formatBreakevenSummary(cropId, weight, cost, lang, ctx);
      }
    }
  }

  // Guided multi-step flows
  switch (session.flow) {
    case "breakeven_crop": {
      const cropId = parseCrop(raw);
      if (!cropId) {
        return {
          language: lang,
          text:
            lang === "ml"
              ? "താഴെയുള്ള വിളകളിൽ ഒന്ന് ടാപ്പ് ചെയ്യുക:"
              : "Please tap one of the crops below:",
          quickReplies: cropReplies(lang),
        };
      }
      updateSession({ ...session, flow: "breakeven_weight", cropId });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `${CROP_PRESETS[cropId].nameMl} തിരഞ്ഞെടുത്തു. പ്രതീക്ഷിക്കുന്ന ഭാരം (kg) ടാപ്പ് ചെയ്യുക:`
            : `${CROP_PRESETS[cropId].name} selected. Tap expected harvest weight:`,
        quickReplies: weightReplies(lang),
      };
    }

    case "breakeven_weight": {
      const weightKg = parseNumber(raw);
      const cropId = session.cropId ?? "tomato";
      if (!weightKg || weightKg <= 0 || weightKg > 50000) {
        return {
          language: lang,
          text:
            lang === "ml"
              ? "ദയവായി ഒരു ഭാരം തിരഞ്ഞെടുക്കുക (1–50,000 kg):"
              : "Please tap a weight or enter 1–50,000 kg:",
          quickReplies: weightReplies(lang),
        };
      }
      const crop = CROP_PRESETS[cropId];
      const avgCost =
        crop.defaultCosts.seeds +
        crop.defaultCosts.fertilizer +
        crop.defaultCosts.labor +
        crop.defaultCosts.other;
      updateSession({ ...session, flow: "breakeven_cost", weightKg });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `ആകെ കൃഷി ചെലവ് എത്രയാണ് (₹)? ശരാശരി ചെലവ് ${formatINR(avgCost)} ഉപയോഗിക്കാൻ ടാപ്പ് ചെയ്യുക.`
            : `Total season input spend (₹)? Tap below to use indicative average (${formatINR(avgCost)}):`,
        quickReplies: [
          {
            id: "avgcost",
            label: lang === "ml" ? `ശരാശരി (${formatINR(avgCost)})` : `Use Avg (${formatINR(avgCost)})`,
            value: String(avgCost),
          },
          { id: "c5k", label: "₹5,000", value: "5000" },
          { id: "c10k", label: "₹10,000", value: "10000" },
          { id: "menu", label: lang === "ml" ? "മെനു" : "Menu", value: "0" },
        ],
      };
    }

    case "breakeven_cost": {
      const totalCost = parseNumber(raw);
      const cropId = session.cropId ?? "tomato";
      const crop = CROP_PRESETS[cropId];
      const avgCost =
        crop.defaultCosts.seeds +
        crop.defaultCosts.fertilizer +
        crop.defaultCosts.labor +
        crop.defaultCosts.other;
      if (totalCost === null || totalCost > 10000000) {
        return {
          language: lang,
          text:
            lang === "ml"
              ? "ആകെ ചെലവ് രൂപയിൽ നൽകുക (ഉദാ: 6800):"
              : "Enter total spend in rupees (e.g. 6800):",
          quickReplies: [{ id: "avg", label: `Use ${formatINR(avgCost)}`, value: String(avgCost) }],
        };
      }
      const weightKg = session.weightKg ?? 400;
      updateSession({ language: lang, flow: "idle" });
      return formatBreakevenSummary(cropId, weightKg, totalCost, lang, ctx);
    }

    case "rates_crop": {
      const cropId = parseCrop(raw);
      if (!cropId) {
        return {
          language: lang,
          text: lang === "ml" ? "ഒരു വിള ടാപ്പ് ചെയ്യുക:" : "Tap a crop to see today's mandi rates:",
          quickReplies: cropReplies(lang),
        };
      }
      updateSession({ language: lang, flow: "idle" });
      return formatRatesSummary(cropId, lang, ctx);
    }

    case "pool_weight": {
      const weightKg = parseNumber(raw);
      if (!weightKg || weightKg <= 0 || weightKg > 10000) {
        return {
          language: lang,
          text:
            lang === "ml"
              ? "നിങ്ങളുടെ വിളവ് ഭാരം നൽകുക (1–10,000 kg):"
              : "Tap or enter your harvest weight (1–10,000 kg):",
          quickReplies: weightReplies(lang),
        };
      }
      updateSession({ ...session, flow: "pool_grade", weightKg });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `${formatNumber(weightKg)} കി.ഗ്രാം · ഗുണനിലവാര ഗ്രേഡ് ടാപ്പ് ചെയ്യുക:`
            : `${formatNumber(weightKg)} kg · Tap your harvest quality grade:`,
        quickReplies: [
          { id: "ga", label: lang === "ml" ? "ഗ്രേഡ് A (മികച്ചത്)" : "Grade A (Best)", value: "A" },
          { id: "gb", label: lang === "ml" ? "ഗ്രേഡ് B (സാധാരണം)" : "Grade B (Standard)", value: "B" },
          { id: "menu", label: lang === "ml" ? "മെനു" : "Menu", value: "0" },
        ],
      };
    }

    case "pool_grade": {
      const grade: QualityGrade | null =
        lower === "a" || lower === "grade a" || lower === "ഗ്രേഡ് a"
          ? "A"
          : lower === "b" || lower === "grade b" || lower === "ഗ്രേഡ് b"
            ? "B"
            : null;
      if (!grade) {
        return {
          language: lang,
          text: lang === "ml" ? "ഗ്രേഡ് A അല്ലെങ്കിൽ B ടാപ്പ് ചെയ്യുക:" : "Tap Grade A or Grade B:",
          quickReplies: [
            { id: "ga", label: "Grade A", value: "A" },
            { id: "gb", label: "Grade B", value: "B" },
          ],
        };
      }
      updateSession({ ...session, flow: "pool_name", grade });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `സ്ലിപ്പിൽ ചേർക്കാൻ നിങ്ങളുടെ പേര് അയക്കുക (അല്ലെങ്കിൽ "Confirm" ടാപ്പ് ചെയ്യുക):`
            : `Send your name for the payout slip (or tap a quick option):`,
        quickReplies: [
          { id: "n1", label: "Anandhu K", value: "Anandhu K" },
          { id: "n2", label: "Meera Nair", value: "Meera Nair" },
          { id: "menu", label: lang === "ml" ? "മെനു" : "Menu", value: "0" },
        ],
      };
    }

    case "pool_name": {
      const weightKg = session.weightKg ?? 400;
      const grade = session.grade ?? "A";
      const safeName = (raw || senderName).trim().slice(0, 60) || senderName;
      return joinPoolAndReply(phone, weightKg, grade, safeName, lang, ctx);
    }

    case "audit_weight": {
      const weightKg = parseNumber(raw);
      if (!weightKg || weightKg <= 0 || weightKg > 50000) {
        return {
          language: lang,
          text:
            lang === "ml"
              ? "കൊടുത്ത ഭാരം നൽകുക (1–50,000 kg):"
              : "Enter delivered weight (1–50,000 kg):",
          quickReplies: weightReplies(lang),
        };
      }
      updateSession({ ...session, flow: "audit_rate", weightKg });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `സമ്മതിച്ച വില (₹/kg) എത്രയാണ്?`
            : `Agreed rate per kg (₹/kg)?`,
        quickReplies: [
          { id: "r28", label: "₹28/kg", value: "28" },
          { id: "r32", label: "₹32/kg", value: "32" },
          { id: "r36", label: "₹36/kg", value: "36" },
        ],
      };
    }

    case "audit_rate": {
      const ratePerKg = parseNumber(raw);
      if (!ratePerKg || ratePerKg <= 0 || ratePerKg > 1000) {
        return {
          language: lang,
          text: lang === "ml" ? "സമ്മതിച്ച വില നൽകുക (1–1000):" : "Enter rate per kg (1–1000):",
          quickReplies: [{ id: "r32", label: "₹32/kg", value: "32" }],
        };
      }
      const lotGross = (session.weightKg ?? 400) * ratePerKg;
      const cap2 = Math.round(lotGross * 0.02);
      const cut8 = Math.round(lotGross * 0.08);
      updateSession({ ...session, flow: "audit_commission", ratePerKg });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `ബില്ലിൽ ഈടാക്കിയ കമ്മീഷൻ (₹) എത്ര?`
            : `Commission charged on buyer slip (₹)?`,
        quickReplies: [
          { id: "c2", label: `${formatINR(cap2)} (2%)`, value: String(cap2) },
          { id: "c8", label: `${formatINR(cut8)} (8%)`, value: String(cut8) },
        ],
      };
    }

    case "audit_commission": {
      const commissionCharged = parseNumber(raw);
      if (commissionCharged === null || commissionCharged > 1000000) {
        return {
          language: lang,
          text: lang === "ml" ? "കമ്മീഷൻ തുക (₹) നൽകുക:" : "Enter commission amount (₹):",
          quickReplies: [{ id: "c1024", label: "₹1,024", value: "1024" }],
        };
      }
      const allowedKg = Math.max(1, Math.round((session.weightKg ?? 400) * 0.01));
      const highCutKg = Math.max(5, Math.round((session.weightKg ?? 400) * 0.06));
      updateSession({ ...session, flow: "audit_moisture", commissionCharged });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `ഈർപ്പം / ഭാരം കുറവ് (kg) എത്ര?`
            : `Moisture / weight cut on slip (kg)?`,
        quickReplies: [
          { id: "m0", label: "0 kg", value: "0" },
          { id: "m1", label: `${allowedKg} kg (1%)`, value: String(allowedKg) },
          { id: "m6", label: `${highCutKg} kg`, value: String(highCutKg) },
        ],
      };
    }

    case "audit_moisture": {
      const moistureCutKg = parseNumber(raw);
      if (moistureCutKg === null || moistureCutKg > 50000) {
        return {
          language: lang,
          text: lang === "ml" ? "കുറച്ച ഭാരം (kg) നൽകുക:" : "Enter weight cut (kg):",
          quickReplies: [{ id: "m25", label: "25 kg", value: "25" }],
        };
      }
      updateSession({ ...session, flow: "audit_handling", moistureCutKg });
      return {
        language: lang,
        text:
          lang === "ml"
            ? `ചുമട്ടുകൂലി / മറ്റ് ഫീസ് (₹) എത്ര?`
            : `Handling / hamali fees charged (₹)?`,
        quickReplies: [
          { id: "h180", label: "₹180", value: "180" },
          { id: "h650", label: "₹650", value: "650" },
        ],
      };
    }

    case "audit_handling": {
      const handlingFeesCharged = parseNumber(raw);
      if (handlingFeesCharged === null || handlingFeesCharged > 1000000) {
        return {
          language: lang,
          text: lang === "ml" ? "ചുമട്ടുകൂലി (₹) നൽകുക:" : "Enter handling fees (₹):",
          quickReplies: [{ id: "h650", label: "₹650", value: "650" }],
        };
      }
      const input = {
        weightKg: session.weightKg ?? 400,
        agreedRatePerKg: session.ratePerKg ?? 32,
        commissionCharged: session.commissionCharged ?? 0,
        moistureCutKg: session.moistureCutKg ?? 0,
        handlingFeesCharged,
        commissionCapPct: 2,
      };
      const result = auditBuyerBill(input);
      const receipt = formatWhatsAppAuditReceipt(result, input, lang);
      updateSession({ language: lang, flow: "idle" });
      return {
        language: lang,
        channelHint: "audit",
        slipText: receipt,
        text: receipt,
        pendingAudit: ctx?.deferAuditSave ? input : undefined,
        quickReplies: [
          { id: "join", label: lang === "ml" ? "2. ട്രക്കിൽ ചേരുക" : "2. Join Truck Pool", value: "2" },
          { id: "menu", label: lang === "ml" ? "പ്രധാന മെനു" : "Main Menu", value: "0" },
        ],
      };
    }

    default:
      break;
  }

  // Idle top-level menu handlers
  if (lower === "1" || lower.includes("breakeven") || lower.includes("cost")) {
    updateSession({ language: lang, flow: "breakeven_crop" });
    return {
      language: lang,
      text:
        lang === "ml"
          ? "ഏത് വിളയുടെ ബ്രേക്ക് ഈവൻ അറിയണം? താഴെ ടാപ്പ് ചെയ്യുക:"
          : "Which crop do you want to check? Tap a crop below:",
      quickReplies: cropReplies(lang),
    };
  }

  if (lower === "2" || lower.includes("pool") || lower.includes("truck") || lower.includes("join")) {
    const { config, result } = ctx?.poolState ?? getPoolState();
    updateSession({ language: lang, flow: "pool_weight" });
    return {
      language: lang,
      channelHint: "pool",
      text:
        lang === "ml"
          ? `*${config.targetMandiNameMl} — കൃഷിഭവൻ ട്രക്ക് പൂൾ*\nചേർന്ന കർഷകർ: ${result.slips.length} | ലോഡ്: ${formatNumber(result.totalWeightKg)}/${formatNumber(config.truckCapacityKg)} kg\nഇപ്പോഴത്തെ വാടക: *${formatINR(result.pooledFreightPerKg, 2)}/kg*\n\nചേരാൻ നിങ്ങളുടെ ഭാരം ടാപ്പ് ചെയ്യുക:`
          : `*${config.targetMandiName} — Krishi Bhavan Pool*\nFarmers: ${result.slips.length} | Load: ${formatNumber(result.totalWeightKg)}/${formatNumber(config.truckCapacityKg)} kg\nWinning Bid Freight: *${formatINR(result.pooledFreightPerKg, 2)}/kg*\n\nTap your harvest weight to join:`,
      quickReplies: weightReplies(lang),
    };
  }

  if (lower === "3" || lower.includes("audit") || lower.includes("bill") || lower.includes("slip")) {
    if (lower === "check bill") {
      updateSession({ language: lang, flow: "audit_weight" });
      return {
        language: lang,
        channelHint: "audit",
        text:
          lang === "ml"
            ? "ബില്ലിൽ കൊടുത്ത ഭാരം (kg) ടാപ്പ് ചെയ്യുക:"
            : "Tap or enter delivered weight (kg) from your buyer slip:",
        quickReplies: weightReplies(lang),
      };
    }
    return {
      language: lang,
      channelHint: "audit",
      text:
        lang === "ml"
          ? "*APMC / VFPCK ബിൽ പരിശോധന*\nനിങ്ങളുടെ കൈയെഴുത്ത് ബില്ലിലെ അന്യായ കമ്മീഷൻ കണ്ടെത്താം."
          : "*APMC / VFPCK Buyer Bill Auditor*\nCheck any buyer slip for illegal commissions (>2%), fake moisture cuts, or inflated fees.",
      quickReplies: [
        { id: "sample", label: lang === "ml" ? "ഉദാഹരണ ബിൽ കാണുക" : "Audit Sample Slip", value: "sample" },
        { id: "own", label: lang === "ml" ? "എന്റെ ബിൽ പരിശോധിക്കൂ" : "Enter My 5 Figures", value: "check bill" },
        { id: "menu", label: lang === "ml" ? "മെനു" : "Menu", value: "0" },
      ],
    };
  }

  if (lower === "4" || lower.includes("rate") || lower.includes("mandi")) {
    updateSession({ language: lang, flow: "rates_crop" });
    return {
      language: lang,
      channelHint: "rates",
      text:
        lang === "ml"
          ? "ഇന്നത്തെ നിരക്ക് കാണാൻ ഒരു വിള ടാപ്പ് ചെയ്യുക:"
          : "Tap a crop to compare local broker vs 4 nearby mandis:",
      quickReplies: cropReplies(lang),
    };
  }

  // Fallback to helpful main menu
  return buildMainMenu(lang, ctx?.poolState);
}

/**
 * 100% deterministic, tap-navigable bilingual WhatsApp bot engine (sync, unit-test friendly).
 */
export function processWhatsAppMessage(params: {
  phone: string;
  text: string;
  language?: Language;
  profileName?: string;
}): WhatsAppBotReply {
  return processWhatsAppMessageInternal(params);
}

/**
 * Formats quick replies as scannable plain-text options for channels
 * that cannot render interactive tap buttons (e.g., Twilio Sandbox TwiML).
 */
export function formatWhatsAppPlainTextReply(reply: WhatsAppBotReply): string {
  if (!reply.quickReplies.length) {
    return reply.text;
  }

  if (reply.channelHint === "menu") {
    const hint =
      reply.language === "ml"
        ? "_1–5 നമ്പർ അയക്കുക (മെനുവിന് 0)_"
        : "_Reply 1–5 (or 0 anytime for Menu)_";
    return `${reply.text}\n\n${hint}`;
  }

  const lines = reply.quickReplies.map((qr) => {
    if (qr.label.startsWith(`${qr.value}.`)) {
      return `• ${qr.label}`;
    }
    if (qr.label.trim().toLowerCase() === qr.value.trim().toLowerCase()) {
      return `• *${qr.value}*`;
    }
    return `• *${qr.value}* — ${qr.label}`;
  });

  const heading = reply.language === "ml" ? "*മറുപടി അയക്കുക:*" : "*Reply with:*";
  return `${reply.text}\n\n${heading}\n${lines.join("\n")}`;
}

export function escapeXml(str: string): string {
  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildTwiMLResponse(message: string): string {
  const safeMsg = message.length > 1590 ? `${message.slice(0, 1587)}...` : message;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(safeMsg)}</Message></Response>`;
}

/**
 * Async wrapper that loads live Supabase pool state + live Kerala VFPCK rates,
 * persists WhatsApp sessions, executes pool joins once (zero double-mutation),
 * and logs completed buyer bill audits to the Krishi Bhavan database.
 */
export async function processWhatsAppMessageAsync(params: {
  phone: string;
  text: string;
  language?: Language;
  profileName?: string;
}): Promise<WhatsAppBotReply> {
  const senderName = (params.profileName || "").trim().slice(0, 60) || "WhatsApp Farmer";
  const [sessionBefore, poolState] = await Promise.all([
    getBotSessionAsync(params.phone),
    getPoolStateAsync(),
  ]);
  let sessionAfter: BotSession = { ...sessionBefore };

  // Detect if this turn needs live Kerala VFPCK mandi rates
  const lower = (params.text || "").trim().toLowerCase();
  let marketSnapshot: CropMarketSnapshot | undefined;
  let cropForLive: CropId | null = null;

  if (sessionBefore.flow === "rates_crop") {
    cropForLive = parseCrop(params.text);
  } else if (sessionBefore.flow === "breakeven_cost") {
    cropForLive = sessionBefore.cropId ?? "tomato";
  } else if (sessionBefore.flow === "idle") {
    const beShortcut = lower.match(
      /^(tomato|onion|potato|banana|paddy)\s+(\d{1,5})(?:\s+(\d{1,7}))?$/i
    );
    if (beShortcut) {
      cropForLive = beShortcut[1].toLowerCase() as CropId;
    }
  }

  if (cropForLive) {
    marketSnapshot = await getLiveMarketSnapshot(cropForLive).catch(() => undefined);
  }

  const rawReply = processWhatsAppMessageInternal(params, {
    poolState,
    marketSnapshot,
    deferPoolMutation: true,
    deferAuditSave: true,
    sessionOverride: sessionBefore,
    onSessionUpdate: (next) => {
      sessionAfter = { ...next };
    },
  });

  let finalReply: WhatsAppBotReply = {
    text: rawReply.text,
    language: rawReply.language,
    quickReplies: rawReply.quickReplies,
    slipText: rawReply.slipText,
    poolMutated: rawReply.poolMutated,
    channelHint: rawReply.channelHint,
  };

  if (rawReply.pendingJoin) {
    const updated = await addLotToPoolAsync({
      name: rawReply.pendingJoin.name,
      phone: params.phone,
      village: "Kuttippuram",
      weightKg: rawReply.pendingJoin.weightKg,
      grade: rawReply.pendingJoin.grade,
      channel: "whatsapp",
    });
    finalReply = buildJoinReplyFromState(updated, rawReply.language);
  }

  if (rawReply.pendingAudit) {
    await saveBillAuditAsync({
      ...rawReply.pendingAudit,
      farmerName: senderName,
      channel: "whatsapp",
    }).catch(() => undefined);
  }

  await setBotSessionAsync(params.phone, sessionAfter);
  return finalReply;
}
