import { CROP_PRESETS } from "@/constants/crops-and-mandis";
import { formatINR, formatNumber } from "@/constants/translations";
import type {
  FarmerPayoutSlip,
  Language,
  TruckBid,
  TruckBidEvaluation,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

const TARGET_FREIGHT_PER_KG = 2;

/**
 * Evaluates competing local transporter bids against the current pooled load.
 */
export function evaluateTruckBids(
  bids: TruckBid[],
  totalWeightKg: number
): TruckBidEvaluation[] {
  const safeWeight = nonNeg(totalWeightKg);
  if (bids.length === 0) return [];

  let highestCost = 0;
  for (const bid of bids) {
    const cost = nonNeg(bid.quotedHireCost);
    if (cost > highestCost) highestCost = cost;
  }

  let lowestFittingCost = Number.POSITIVE_INFINITY;
  let lowestFittingId = "";

  for (const bid of bids) {
    const cost = nonNeg(bid.quotedHireCost);
    const cap = nonNeg(bid.capacityKg);
    const fits = cap > 0 && safeWeight <= cap;
    if (fits && cost < lowestFittingCost) {
      lowestFittingCost = cost;
      lowestFittingId = bid.id;
    }
  }

  return bids.map((bid) => {
    const cost = nonNeg(bid.quotedHireCost);
    const cap = nonNeg(bid.capacityKg);
    const fitsCurrentLoad = cap > 0 && safeWeight <= cap;
    const overflowKg = fitsCurrentLoad ? 0 : Math.max(0, safeWeight - cap);
    const costPerKg = safeWeight > 0 ? cost / safeWeight : cap > 0 ? cost / cap : 0;
    const savingsVsHighestBid = Math.max(0, highestCost - cost);

    return {
      bid,
      costPerKg,
      fitsCurrentLoad,
      overflowKg,
      savingsVsHighestBid,
      isLowestFitting: bid.id === lowestFittingId,
    };
  });
}

/**
 * Pure, deterministic shared truck pool splitter:
 * - Freight split strictly proportional to weight
 * - Payout priced independently by Grade A/B
 * - Includes capacity overflow & low-fill (< ₹2/kg target) guards
 */
export function calculateTruckPool(config: TruckPoolConfig): TruckPoolResult {
  const selectedBid = config.bids.find((b) => b.id === config.selectedBidId);
  const truckHireCost = nonNeg(selectedBid ? selectedBid.quotedHireCost : config.truckHireCost);
  const truckCapacityKg = nonNeg(
    selectedBid ? selectedBid.capacityKg : config.truckCapacityKg
  );
  const gradeARate = nonNeg(config.gradeARatePerKg);
  const gradeBRate = nonNeg(config.gradeBRatePerKg);
  const brokerRate = nonNeg(config.localBrokerRatePerKg);
  const retailRate = nonNeg(config.cityRetailRatePerKg);
  const apmcFeePct = Math.min(100, nonNeg(config.apmcFeePct));
  const soloRefCost = nonNeg(config.soloTruckReferenceCost);

  const validEntries = config.entries.filter((e) => nonNeg(e.weightKg) > 0);
  const totalWeightKg = validEntries.reduce((acc, e) => acc + nonNeg(e.weightKg), 0);

  const capacityUsedPct = truckCapacityKg > 0 ? (totalWeightKg / truckCapacityKg) * 100 : 0;
  const isOverCapacity = truckCapacityKg > 0 && totalWeightKg > truckCapacityKg;
  const overflowKg = isOverCapacity ? totalWeightKg - truckCapacityKg : 0;
  const remainingCapacityKg = Math.max(0, truckCapacityKg - totalWeightKg);

  const pooledFreightPerKg = totalWeightKg > 0 ? truckHireCost / totalWeightKg : 0;
  const minKgForTargetFreight =
    truckHireCost > 0 ? Math.ceil(truckHireCost / TARGET_FREIGHT_PER_KG) : 0;
  const isLowFill = totalWeightKg > 0 && pooledFreightPerKg > TARGET_FREIGHT_PER_KG;

  const bidEvaluations = evaluateTruckBids(config.bids, totalWeightKg);

  let totalGrossPayout = 0;
  let totalFreightAllocated = 0;
  let totalApmcFees = 0;
  let totalNetPayout = 0;
  let totalBrokerBaseline = 0;
  let dropSum = 0;

  const slips: FarmerPayoutSlip[] = validEntries.map((entry) => {
    const weightKg = nonNeg(entry.weightKg);
    const ratePerKg = entry.grade === "A" ? gradeARate : gradeBRate;
    const grossPayout = weightKg * ratePerKg;
    const freightShare =
      totalWeightKg > 0 ? truckHireCost * (weightKg / totalWeightKg) : 0;
    const apmcFee = grossPayout * (apmcFeePct / 100);
    const netPayout = grossPayout - freightShare - apmcFee;
    const effectiveRatePerKg = weightKg > 0 ? netPayout / weightKg : 0;

    const localBrokerEquivalent = weightKg * brokerRate;
    const soloTruckCostPerKg = weightKg > 0 ? soloRefCost / weightKg : 0;
    const soloNetEquivalent = grossPayout - soloRefCost;
    const freightDropPct =
      soloTruckCostPerKg > 0
        ? Math.max(0, ((soloTruckCostPerKg - pooledFreightPerKg) / soloTruckCostPerKg) * 100)
        : 0;
    const extraProfitVsBroker = netPayout - localBrokerEquivalent;
    const farmerShareOfRetailPct =
      retailRate > 0 ? (effectiveRatePerKg / retailRate) * 100 : 0;

    totalGrossPayout += grossPayout;
    totalFreightAllocated += freightShare;
    totalApmcFees += apmcFee;
    totalNetPayout += netPayout;
    totalBrokerBaseline += localBrokerEquivalent;
    dropSum += freightDropPct;

    return {
      entryId: entry.id,
      farmerId: entry.farmerId,
      name: entry.name,
      phone: entry.phone,
      village: entry.village,
      weightKg,
      grade: entry.grade,
      channel: entry.channel,
      ratePerKg,
      grossPayout,
      freightShare,
      freightPerKg: pooledFreightPerKg,
      apmcFee,
      netPayout,
      effectiveRatePerKg,
      localBrokerEquivalent,
      soloTruckCostPerKg,
      soloNetEquivalent,
      freightDropPct,
      extraProfitVsBroker,
      farmerShareOfRetailPct,
    };
  });

  const avgFreightDropPct = slips.length > 0 ? dropSum / slips.length : 0;
  const totalExtraProfitVsBroker = totalNetPayout - totalBrokerBaseline;

  return {
    totalWeightKg,
    remainingCapacityKg,
    capacityUsedPct,
    isOverCapacity,
    overflowKg,
    minKgForTargetFreight,
    isLowFill,
    pooledFreightPerKg,
    totalGrossPayout,
    totalFreightAllocated,
    totalApmcFees,
    totalNetPayout,
    totalBrokerBaseline,
    totalExtraProfitVsBroker,
    avgFreightDropPct,
    bidEvaluations,
    slips,
  };
}

/**
 * Formats an itemized Splitwise-style WhatsApp payout slip (EN or ML).
 */
export function formatWhatsAppPayoutSlip(
  slip: FarmerPayoutSlip,
  config: TruckPoolConfig,
  lang: Language
): string {
  const crop = CROP_PRESETS[config.cropId] ?? CROP_PRESETS.tomato;
  const roundedNet = Math.round(slip.netPayout);
  const roundedBroker = Math.round(slip.localBrokerEquivalent);
  const roundedGain = roundedNet - roundedBroker;
  const signedGain =
    roundedGain >= 0 ? `+${formatINR(roundedGain)}` : formatINR(roundedGain);
  const selectedBid = config.bids.find((b) => b.id === config.selectedBidId);
  const effectiveHireCost = nonNeg(
    selectedBid ? selectedBid.quotedHireCost : config.truckHireCost
  );
  const effectiveCapacityKg = nonNeg(
    selectedBid ? selectedBid.capacityKg : config.truckCapacityKg
  );
  const truckLabel = selectedBid
    ? selectedBid.vehicleName
    : `${effectiveCapacityKg} kg Truck`;

  if (lang === "ml") {
    const diffLabel = roundedGain >= 0 ? "അധിക ലാഭം" : "ബ്രോക്കറുമായി വ്യത്യാസം";
    return [
      `*HarvestPool പേയ്മെന്റ് സ്ലിപ്പ്*`,
      `കർഷകൻ: ${slip.name} (${slip.village})`,
      `വിള: ${crop.nameMl} · ${formatNumber(slip.weightKg)} കി.ഗ്രാം (ഗ്രേഡ് ${slip.grade})`,
      `മണ്ഡി: ${config.targetMandiNameMl}`,
      `ട്രക്ക്: ${truckLabel} (${formatINR(effectiveHireCost)})`,
      `----------------------------`,
      `മൊത്തം തുക (@ ${formatINR(slip.ratePerKg)}/kg): ${formatINR(slip.grossPayout, 2)}`,
      `പങ്കിട്ട വാടക (${formatINR(slip.freightPerKg, 2)}/kg): -${formatINR(slip.freightShare, 2)}`,
      `APMC/VFPCK ഫീ (${config.apmcFeePct}%): -${formatINR(slip.apmcFee, 2)}`,
      `----------------------------`,
      `*കയ്യിൽ ലഭിക്കുന്നത്: ${formatINR(roundedNet)}*`,
      `ലോക്കൽ ബ്രോക്കർ: ${formatINR(roundedBroker)}`,
      `*${diffLabel}: ${signedGain}*`,
      `വാടക കുറവ്: ${formatNumber(slip.freightDropPct, 0)}% (ഒറ്റയ്ക്കുള്ള ട്രക്കിനെ അപേക്ഷിച്ച്)`,
      ``,
      `സൂചക കണക്ക് · HarvestPool`,
    ].join("\n");
  }

  const diffLabel = roundedGain >= 0 ? "EXTRA PROFIT" : "DIFF VS BROKER";
  return [
    `*HarvestPool Payout Slip*`,
    `Farmer: ${slip.name} (${slip.village})`,
    `Crop: ${crop.name} · ${formatNumber(slip.weightKg)} kg (Grade ${slip.grade})`,
    `Mandi: ${config.targetMandiName}`,
    `Truck: ${truckLabel} (${formatINR(effectiveHireCost)})`,
    `----------------------------`,
    `Gross (@ ${formatINR(slip.ratePerKg)}/kg): ${formatINR(slip.grossPayout, 2)}`,
    `Shared Freight (${formatINR(slip.freightPerKg, 2)}/kg): -${formatINR(slip.freightShare, 2)}`,
    `APMC/VFPCK Fee (${config.apmcFeePct}%): -${formatINR(slip.apmcFee, 2)}`,
    `----------------------------`,
    `*NET PAYOUT: ${formatINR(roundedNet)}*`,
    `Local Broker Baseline: ${formatINR(roundedBroker)}`,
    `*${diffLabel}: ${signedGain}*`,
    `Freight Drop vs Solo: ${formatNumber(slip.freightDropPct, 0)}%`,
    ``,
    `Indicative calculation · Verified by Krishi Bhavan`,
  ].join("\n");
}

/**
 * Formats a compact printable/SMS counter slip for walk-in non-smartphone farmers.
 */
export function formatPrintableCounterSlip(
  slip: FarmerPayoutSlip,
  config: TruckPoolConfig,
  lang: Language
): string {
  const crop = CROP_PRESETS[config.cropId] ?? CROP_PRESETS.tomato;
  const roundedNet = Math.round(slip.netPayout);
  const roundedGain = roundedNet - Math.round(slip.localBrokerEquivalent);
  const signedGain =
    roundedGain >= 0 ? `+${formatINR(roundedGain)}` : formatINR(roundedGain);
  const poolShort = config.id.toUpperCase();

  if (lang === "ml") {
    return [
      `KRISHI BHAVAN COUNTER SLIP [${poolShort}]`,
      `കർഷകൻ: ${slip.name} | ${slip.phone}`,
      `${crop.nameMl} ${formatNumber(slip.weightKg)}kg (ഗ്രേഡ് ${slip.grade}) -> ${config.targetMandiNameMl}`,
      `മൊത്തം ${formatINR(slip.grossPayout)} - വാടക ${formatINR(slip.freightShare)} - ഫീ ${formatINR(slip.apmcFee)}`,
      `ലഭിക്കുന്ന തുക: ${formatINR(roundedNet)} (${signedGain} ${roundedGain >= 0 ? "അധികം" : "വ്യത്യാസം"})`,
    ].join("\n");
  }

  return [
    `KRISHI BHAVAN COUNTER SLIP [${poolShort}]`,
    `Farmer: ${slip.name} | ${slip.phone}`,
    `${crop.name} ${formatNumber(slip.weightKg)}kg (Grade ${slip.grade}) -> ${config.targetMandiName}`,
    `Gross ${formatINR(slip.grossPayout)} - Freight ${formatINR(slip.freightShare)} - Fee ${formatINR(slip.apmcFee)}`,
    `NET PAYOUT: ${formatINR(roundedNet)} (${signedGain} vs broker)`,
  ].join("\n");
}
