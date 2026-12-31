import type { Language } from "@/types/harvestpool";

export const UI_COPY = {
  en: {
    brand: "HarvestPool",
    tagline: "Farm economics co-pilot",
    indicativeBadge: "Indicative rates",
    coordinatorPortalLink: "Krishi Bhavan",
    backToFarmerBot: "WhatsApp Bot",
    farmer: {
      title: "Use HarvestPool on WhatsApp",
      subtitle:
        "No app to install. Check your fair crop price, join a shared village truck, or check a buyer bill in English or Malayalam.",
      scenariosTitle: "Try it now",
      scenarios: {
        breakeven: "Check Tomato Price (400 kg)",
        joinPool: "Join Shared Village Truck",
        auditSample: "Check an Unfair Buyer Bill",
        rates: "Today's Nearby Mandi Rates",
        malayalam: "മലയാളം",
      },
      poolCardTitle: "Active Village Truck",
      poolCardSub: "Synced with Krishi Bhavan",
      farmersLabel: "farmers",
      filledLabel: "loaded",
      freightLabel: "freight",
      webhookTitle: "Developer webhook & Phase 2 Voice AI",
      webhookDesc:
        "This bot engine powers /api/whatsapp/webhook. User-initiated replies within 24h are free on Meta Cloud API; Twilio Sandbox offers a free trial with opt-in; this simulator and wa.me links are free forever.",
      voiceTitle: "Phase 2: Toll-Free Voice Call (No Smartphone)",
      voiceSub:
        "Today, farmers without a smartphone visit Krishi Bhavan for a printed slip. In Phase 2, they dial a toll-free Malayalam voice line (Bhashini) and receive an SMS payout slip.",
      enwrTitle: "Phase 2: e-NWR Split-Selling",
      enwrDesc:
        "Warehouse rent + 7% pledge loan modeling for storable crops (onion, paddy, spices).",
      botName: "HarvestPool Bot",
      botStatus: "Online · EN / മലയാളം",
      inputPlaceholder: "Message or tap a button above",
      send: "Send",
      resetChat: "Reset",
      readAloud: "Listen",
      shareWa: "Share",
      copySlip: "Copy",
      copied: "Copied",
    },
    coordinator: {
      loginTitle: "Krishi Bhavan Desk",
      loginSubtitle:
        "Manage shared truck bids, village farmers, mandi prices, and buyer bill checks.",
      officerIdLabel: "Officer ID",
      officerIdPlaceholder: "e.g. KB-KTP-01",
      signInButton: "Sign In",
      demoQuickLogin: "Continue as Demo Officer (KB-KTP-01)",
      signOut: "Sign Out",
      officeBadge: "KB-KTP-01 · Kuttippuram",
      tabs: {
        bidding: "Truck & Bids",
        farmers: "Farmers",
        pulse: "Prices",
        audit: "Bill Check",
      },
      kpi: {
        farmers: "Farmers",
        load: "Truck Load",
        freight: "Freight",
        extraProfit: "Extra vs Broker",
      },
    },
    footer: {
      privacy:
        "Local-first demo · Masked phone numbers · Deterministic math · Indicative APMC/VFPCK/RBI rates.",
      sources: "Sources: RBI (2024–25), PLFS 2023–24, NABCONS / MoFPI.",
    },
  },
  ml: {
    brand: "HarvestPool",
    tagline: "കർഷക സഹായി",
    indicativeBadge: "സൂചക നിരക്കുകൾ",
    coordinatorPortalLink: "കൃഷിഭവൻ",
    backToFarmerBot: "വാട്സാപ്പ് ബോട്ട്",
    farmer: {
      title: "വാട്സാപ്പിൽ HarvestPool ഉപയോഗിക്കാം",
      subtitle:
        "പുതിയ ആപ്പ് വേണ്ട. ന്യായമായ വില അറിയാനും പങ്കിട്ട ട്രക്കിൽ ചേരാനും ബിൽ പരിശോധിക്കാനും മലയാളത്തിലോ ഇംഗ്ലീഷിലോ ടാപ്പ് ചെയ്യൂ.",
      scenariosTitle: "ഇപ്പോൾ പരീക്ഷിക്കൂ",
      scenarios: {
        breakeven: "തക്കാളി വില അറിയുക (400 kg)",
        joinPool: "പങ്കിട്ട ട്രക്കിൽ ചേരുക",
        auditSample: "അന്യായ ബിൽ പരിശോധിക്കുക",
        rates: "ഇന്നത്തെ മണ്ഡി നിരക്ക്",
        malayalam: "English",
      },
      poolCardTitle: "വില്ലേജ് ട്രക്ക്",
      poolCardSub: "കൃഷിഭവൻ ഡെസ്കുമായി ബന്ധിപ്പിച്ചത്",
      farmersLabel: "കർഷകർ",
      filledLabel: "ലോഡ്",
      freightLabel: "വാടക",
      webhookTitle: "ഡെവലപ്പർ വെബ്ഹുക്കും ഫേസ് 2 വോയ്സ് കോളും",
      webhookDesc:
        "/api/whatsapp/webhook പ്രവർത്തിപ്പിക്കുന്നത് ഇതേ ബോട്ട് എഞ്ചിനാണ്. Meta Cloud API-ൽ 24 മണിക്കൂർ മറുപടികൾ സൗജന്യമാണ്; Twilio Sandbox സൗജന്യ ട്രയൽ നൽകുന്നു; ഈ സിമുലേറ്ററും wa.me ലിങ്കുകളും എന്നും സൗജന്യമാണ്.",
      voiceTitle: "ഫേസ് 2: സ്മാർട്ട്ഫോൺ ഇല്ലാത്തവർക്ക് വോയ്സ് കോൾ",
      voiceSub:
        "ഇന്ന് കൃഷിഭവനിൽ നേരിട്ടെത്തി സ്ലിപ്പ് വാങ്ങാം. ഫേസ് 2-ൽ ടോൾ-ഫ്രീ മലയാളം വോയ്സ് ലൈനും (Bhashini) SMS സ്ലിപ്പും ലഭിക്കും.",
      enwrTitle: "ഫേസ് 2: e-NWR വിഭജിത വിൽപ്പന",
      enwrDesc: "സവാള, നെല്ല്, സുഗന്ധവ്യഞ്ജനങ്ങൾ എന്നിവയ്ക്കായി വെയർഹൗസ് വായ്പാ കണക്ക്.",
      botName: "HarvestPool ബോട്ട്",
      botStatus: "ഓൺലൈൻ · മലയാളം / EN",
      inputPlaceholder: "മുകളിൽ ടാപ്പ് ചെയ്യുക അല്ലെങ്കിൽ ടൈപ്പ് ചെയ്യുക",
      send: "അയക്കുക",
      resetChat: "റീസെറ്റ്",
      readAloud: "കേൾക്കുക",
      shareWa: "പങ്കിടുക",
      copySlip: "പകർത്തുക",
      copied: "പകർത്തി",
    },
    coordinator: {
      loginTitle: "കൃഷിഭവൻ ഡെസ്ക്",
      loginSubtitle:
        "ട്രക്ക് ബിഡ്സ്, കർഷക വിവരങ്ങൾ, വിലകൾ, ബിൽ പരിശോധന എന്നിവ നിയന്ത്രിക്കുക.",
      officerIdLabel: "ഓഫീസർ ID",
      officerIdPlaceholder: "ഉദാ: KB-KTP-01",
      signInButton: "പ്രവേശിക്കുക",
      demoQuickLogin: "ഡെമോ ഓഫീസറായി തുടരുക (KB-KTP-01)",
      signOut: "പുറത്തുകടക്കുക",
      officeBadge: "KB-KTP-01 · കുറ്റിപ്പുറം",
      tabs: {
        bidding: "ട്രക്ക് & ബിഡ്സ്",
        farmers: "കർഷകർ",
        pulse: "വിലകൾ",
        audit: "ബിൽ പരിശോധന",
      },
      kpi: {
        farmers: "കർഷകർ",
        load: "ട്രക്ക് ലോഡ്",
        freight: "വാടക",
        extraProfit: "അധിക ലാഭം",
      },
    },
    footer: {
      privacy:
        "ലോക്കൽ-ഫസ്റ്റ് ഡെമോ · സുരക്ഷിത നമ്പറുകൾ · കൃത്യമായ കണക്കുകൾ · സൂചക APMC/VFPCK/RBI നിരക്കുകൾ.",
      sources: "സ്രോതസ്സുകൾ: RBI (2024–25), PLFS 2023–24, NABCONS / MoFPI.",
    },
  },
} as const;

export type CopyBundle = (typeof UI_COPY)[Language];

export function formatINR(amount: number, decimals = 0): string {
  const safeDecimals = Number.isFinite(decimals)
    ? Math.min(20, Math.max(0, Math.trunc(decimals)))
    : 0;
  const raw = Number.isFinite(amount) ? amount : 0;
  const safe = Math.abs(raw) < 0.5 * Math.pow(10, -safeDecimals) ? 0 : raw;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: safeDecimals,
    maximumFractionDigits: safeDecimals,
  }).format(safe);
}

export function formatNumber(value: number, decimals = 0): string {
  const safeDecimals = Number.isFinite(decimals)
    ? Math.min(20, Math.max(0, Math.trunc(decimals)))
    : 0;
  const raw = Number.isFinite(value) ? value : 0;
  const safe = Math.abs(raw) < 0.5 * Math.pow(10, -safeDecimals) ? 0 : raw;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: safeDecimals,
    maximumFractionDigits: safeDecimals,
  }).format(safe);
}
