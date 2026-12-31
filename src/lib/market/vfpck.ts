import { CROP_PRESETS } from "@/constants/crops-and-mandis";
import { getCachedMandiPricesAsync, upsertMandiPricesAsync } from "@/lib/db/repository";
import type { CropId, CropMarketSnapshot, LiveMandiQuote } from "@/types/harvestpool";

/**
 * Official Government of Kerala VFPCK item IDs:
 * https://www.vfpck.org/vegprice.asp?ID=<id>
 * Paddy is procured via Kerala Supplyco (statutory MSP + state bonus), not VFPCK.
 */
export const VFPCK_ITEM_IDS: Record<CropId, number | null> = {
  tomato: 64,
  onion: 51, // Onion (big)
  potato: 56,
  banana: 7, // Banana Nendran
  paddy: null,
};

interface KnownMarketMeta {
  slug: string;
  name: string;
  nameMl: string;
  distanceKm: number;
  priority: number;
}

const KNOWN_VFPCK_MARKETS: Record<string, KnownMarketMeta> = {
  ERNAKULAM: {
    slug: "ernakulam",
    name: "Ernakulam Market",
    nameMl: "എറണാകുളം മാർക്കറ്റ്",
    distanceKm: 115,
    priority: 1,
  },
  THRISSUR: {
    slug: "thrissur",
    name: "Thrissur Wholesale",
    nameMl: "തൃശൂർ ഹോൾസെയിൽ",
    distanceKm: 48,
    priority: 2,
  },
  MANJERI: {
    slug: "manjeri",
    name: "Manjeri Market",
    nameMl: "മഞ്ചേരി മാർക്കറ്റ്",
    distanceKm: 36,
    priority: 3,
  },
  PALAKKAD: {
    slug: "palakkad",
    name: "Palakkad APMC",
    nameMl: "പാലക്കാട് APMC",
    distanceKm: 62,
    priority: 4,
  },
  CALICUT: {
    slug: "kozhikode",
    name: "Kozhikode Mandi",
    nameMl: "കോഴിക്കോട് മണ്ഡി",
    distanceKm: 64,
    priority: 5,
  },
  ALUVA: {
    slug: "aluva",
    name: "Aluva Market",
    nameMl: "ആലുവ മാർക്കറ്റ്",
    distanceKm: 96,
    priority: 6,
  },
  COIMBATORE: {
    slug: "coimbatore",
    name: "Coimbatore Yard",
    nameMl: "കോയമ്പത്തൂർ യാർഡ്",
    distanceKm: 118,
    priority: 7,
  },
  PERUMBAVOOR: {
    slug: "perumbavoor",
    name: "Perumbavoor",
    nameMl: "പെരുമ്പാവൂർ",
    distanceKm: 104,
    priority: 8,
  },
  THALASSERY: {
    slug: "thalassery",
    name: "Thalassery",
    nameMl: "തലശ്ശേരി",
    distanceKm: 135,
    priority: 9,
  },
  THODUPUZHA: {
    slug: "thodupuzha",
    name: "Thodupuzha",
    nameMl: "തൊടുപുഴ",
    distanceKm: 152,
    priority: 10,
  },
  ALAPUZHA: {
    slug: "alappuzha",
    name: "Alappuzha",
    nameMl: "ആലപ്പുഴ",
    distanceKm: 170,
    priority: 11,
  },
  KOTTAYAM: {
    slug: "kottayam",
    name: "Kottayam",
    nameMl: "കോട്ടയം",
    distanceKm: 175,
    priority: 12,
  },
  CHALAI: {
    slug: "chalai",
    name: "Chalai Market",
    nameMl: "ചാല മാർക്കറ്റ്",
    distanceKm: 295,
    priority: 13,
  },
};

export interface ParsedVfpckRow {
  marketRaw: string;
  keralaWp: number;
  keralaRp: number;
  oosWp: number;
  oosRp: number;
}

function stripHtmlAndWhitespace(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePriceCell(raw: string): number {
  const cleaned = stripHtmlAndWhitespace(raw).replace(/,/g, "");
  const match = cleaned.match(/\d+(\.\d+)?/);
  if (!match) return 0;
  const val = Number(match[0]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function computeSoloTruckCost(distanceKm: number): number {
  return Math.max(1800, Math.round((1200 + distanceKm * 32) / 100) * 100);
}

/**
 * Pure HTML parser for https://www.vfpck.org/vegprice.asp?ID=<id>.
 * Extracts the official report date and valid non-zero market rows.
 */
export function parseVfpckHtml(
  html: string,
  _cropId: CropId
): { marketDate: string; rows: ParsedVfpckRow[] } {
  void _cropId;
  const sanitized = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");

  const dateMatch = sanitized.match(/<strong>\s*Date:\s*([^<]+)<\/strong>/i);
  const marketDate = dateMatch
    ? stripHtmlAndWhitespace(dateMatch[1])
    : new Date().toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });

  const primaryRowMatches = sanitized.match(
    /<tr[^>]*bordercolor=["']#FFC61A["'][^>]*>([\s\S]*?)<\/tr>/gi
  );
  const rowBlocks =
    primaryRowMatches && primaryRowMatches.length > 0
      ? primaryRowMatches
      : sanitized.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) ?? [];

  const rows: ParsedVfpckRow[] = [];

  for (const block of rowBlocks) {
    const cells = Array.from(block.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) => m[1]);
    if (cells.length !== 5) continue;

    const marketRaw = stripHtmlAndWhitespace(cells[0]).toUpperCase();
    if (!marketRaw || marketRaw === "MARKET" || marketRaw.includes("KERALA")) continue;

    const rawNums = cells.slice(1).map((c) => stripHtmlAndWhitespace(c).replace(/,/g, ""));
    if (!rawNums.every((val) => /^\d+(\.\d+)?$/.test(val))) continue;

    const keralaWp = parsePriceCell(cells[1]);
    const keralaRp = parsePriceCell(cells[2]);
    const oosWp = parsePriceCell(cells[3]);
    const oosRp = parsePriceCell(cells[4]);

    if (keralaWp === 0 && oosWp === 0) continue;

    rows.push({ marketRaw, keralaWp, keralaRp, oosWp, oosRp });
  }

  return { marketDate, rows };
}

function buildSnapshotFromVfpckRows(
  cropId: CropId,
  marketDate: string,
  rows: ParsedVfpckRow[],
  sourceUrl: string
): CropMarketSnapshot {
  const preset = CROP_PRESETS[cropId];

  const seenSlugs = new Set<string>();
  const mapped: Array<LiveMandiQuote & { priority: number }> = [];
  for (const row of rows) {
    const meta = KNOWN_VFPCK_MARKETS[row.marketRaw];
    const slug = meta?.slug ?? row.marketRaw.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (!slug || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const name = meta?.name ?? row.marketRaw.charAt(0) + row.marketRaw.slice(1).toLowerCase();
    const nameMl = meta?.nameMl ?? name;
    const distanceKm = meta?.distanceKm ?? 120;
    const priority = meta?.priority ?? 99;

    const gradeARatePerKg = row.keralaWp > 0 ? row.keralaWp : row.oosWp;
    const gradeBRatePerKg = Math.max(1, Math.round(gradeARatePerKg * 0.82));
    const retailRatePerKg =
      (row.keralaRp > 0 ? row.keralaRp : row.oosRp) || Math.max(1, Math.round(gradeARatePerKg * 1.4));

    mapped.push({
      id: slug,
      name,
      nameMl,
      distanceKm,
      gradeARatePerKg,
      gradeBRatePerKg,
      retailRatePerKg,
      soloTruckCost: computeSoloTruckCost(distanceKm),
      apmcFeePct: 2,
      wholesaleKerala: row.keralaWp,
      retailKerala: row.keralaRp,
      wholesaleOutOfState: row.oosWp,
      retailOutOfState: row.oosRp,
      priority,
    });
  }

  mapped.sort((a, b) => a.priority - b.priority || a.distanceKm - b.distanceKm);
  const selected = mapped.slice(0, 6).map(({ priority: _p, ...quote }) => {
    void _p;
    return quote;
  });

  const minWholesale = Math.min(...selected.map((m) => m.gradeARatePerKg));
  const ernakulamRow = selected.find((m) => m.id === "ernakulam");
  const sortedRetail = [...selected].map((m) => m.retailRatePerKg).sort((a, b) => a - b);
  const medianRetail = sortedRetail[Math.floor(sortedRetail.length / 2)];
  const cityRetailRatePerKg =
    ernakulamRow?.retailRatePerKg ?? medianRetail ?? preset.cityRetailRatePerKg;
  const localBrokerRatePerKg = Math.max(
    1,
    Math.min(minWholesale - 2, Math.round(minWholesale * 0.72))
  );

  return {
    cropId,
    source: "vfpck-live",
    sourceLabel: `Live VFPCK Kerala · ${marketDate}`,
    sourceUrl,
    marketDate,
    fetchedAt: new Date().toISOString(),
    localBrokerRatePerKg,
    cityRetailRatePerKg,
    mandis: selected,
    totalMarketsParsed: rows.length,
  };
}

function buildSupplycoPaddySnapshot(): CropMarketSnapshot {
  const mandis: LiveMandiQuote[] = [
    {
      id: "palakkad",
      name: "Palakkad Supplyco / APMC",
      nameMl: "പാലക്കാട് സപ്ലൈകോ / APMC",
      distanceKm: 62,
      gradeARatePerKg: 28.2,
      gradeBRatePerKg: 24.0,
      retailRatePerKg: 46,
      soloTruckCost: computeSoloTruckCost(62),
      apmcFeePct: 1,
    },
    {
      id: "thrissur",
      name: "Thrissur Mill Yard",
      nameMl: "തൃശൂർ മിൽ യാർഡ്",
      distanceKm: 48,
      gradeARatePerKg: 28.2,
      gradeBRatePerKg: 23.5,
      retailRatePerKg: 46,
      soloTruckCost: computeSoloTruckCost(48),
      apmcFeePct: 1.5,
    },
    {
      id: "ernakulam",
      name: "Ernakulam Grain Mandi",
      nameMl: "എറണാകുളം ധാന്യ മണ്ഡി",
      distanceKm: 115,
      gradeARatePerKg: 27.5,
      gradeBRatePerKg: 23.0,
      retailRatePerKg: 48,
      soloTruckCost: computeSoloTruckCost(115),
      apmcFeePct: 2,
    },
    {
      id: "kozhikode",
      name: "Kozhikode Mandi",
      nameMl: "കോഴിക്കോട് മണ്ഡി",
      distanceKm: 64,
      gradeARatePerKg: 27.5,
      gradeBRatePerKg: 23.0,
      retailRatePerKg: 47,
      soloTruckCost: computeSoloTruckCost(64),
      apmcFeePct: 2,
    },
  ];

  return {
    cropId: "paddy",
    source: "supplyco-statutory",
    sourceLabel: "Kerala Supplyco MSP + Bonus",
    sourceUrl: "https://supplycopaddy.kerala.gov.in/",
    marketDate: "2026–27 Kharif/Rabi Statutory",
    fetchedAt: new Date().toISOString(),
    localBrokerRatePerKg: 19,
    cityRetailRatePerKg: 46,
    mandis,
    totalMarketsParsed: mandis.length,
  };
}

function buildOfflineBenchmarkSnapshot(cropId: CropId): CropMarketSnapshot {
  const preset = CROP_PRESETS[cropId];
  const mandis: LiveMandiQuote[] = preset.mandis.map((m) => ({
    ...m,
    retailRatePerKg: preset.cityRetailRatePerKg,
  }));

  return {
    cropId,
    source: "offline-benchmark",
    sourceLabel: "Offline APMC/VFPCK Benchmark",
    marketDate: "Reference Benchmark",
    fetchedAt: new Date().toISOString(),
    localBrokerRatePerKg: preset.localBrokerRatePerKg,
    cityRetailRatePerKg: preset.cityRetailRatePerKg,
    mandis,
    totalMarketsParsed: mandis.length,
  };
}

interface CacheEntry {
  snapshot: CropMarketSnapshot;
  expiresAt: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const globalForMarket = globalThis as unknown as {
  __harvestPoolMarketCache?: Map<CropId, CacheEntry>;
};

function getMarketCache(): Map<CropId, CacheEntry> {
  if (!globalForMarket.__harvestPoolMarketCache) {
    globalForMarket.__harvestPoolMarketCache = new Map();
  }
  return globalForMarket.__harvestPoolMarketCache;
}

export async function getLiveMarketSnapshot(
  cropId: CropId,
  options?: { forceRefresh?: boolean }
): Promise<CropMarketSnapshot> {
  if (cropId === "paddy") {
    return buildSupplycoPaddySnapshot();
  }

  const cache = getMarketCache();
  const cached = cache.get(cropId);
  if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.snapshot;
  }

  const itemId = VFPCK_ITEM_IDS[cropId];
  if (itemId !== null) {
    const sourceUrl = `https://www.vfpck.org/vegprice.asp?ID=${itemId}`;
    try {
      const response = await fetch(sourceUrl, {
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
        headers: {
          "User-Agent": "HarvestPool/1.0 (Kerala Farm Economics Co-Pilot)",
        },
      });
      if (response.ok) {
        const html = await response.text();
        const parsed = parseVfpckHtml(html, cropId);
        if (parsed.rows.length > 0) {
          const snapshot = buildSnapshotFromVfpckRows(
            cropId,
            parsed.marketDate,
            parsed.rows,
            sourceUrl
          );
          cache.set(cropId, { snapshot, expiresAt: Date.now() + CACHE_TTL_MS });
          // Best-effort persist to Supabase cache
          await upsertMandiPricesAsync(snapshot).catch(() => undefined);
          return snapshot;
        }
      }
    } catch {
      // Fall through cleanly to Supabase cache or offline benchmark
    }
  }

  try {
    const dbCached = await getCachedMandiPricesAsync(cropId);
    if (dbCached) {
      cache.set(cropId, { snapshot: dbCached, expiresAt: Date.now() + 5 * 60 * 1000 });
      return dbCached;
    }
  } catch {
    // Fall through to offline benchmark
  }

  const offlineSnapshot = buildOfflineBenchmarkSnapshot(cropId);
  cache.set(cropId, { snapshot: offlineSnapshot, expiresAt: Date.now() + 60 * 1000 });
  return offlineSnapshot;
}
