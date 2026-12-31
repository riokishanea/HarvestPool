import type {
  MandiEvaluation,
  MarketPulseInput,
  MarketPulseResult,
} from "@/types/harvestpool";

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Evaluates local broker vs nearby mandis under both solo truck hire and pooled freight.
 */
export function evaluateMarketPulse(input: MarketPulseInput): MarketPulseResult {
  const yieldKg = nonNeg(input.yieldKg);
  const brokerRate = nonNeg(input.localBrokerRatePerKg);
  const retailRate = nonNeg(input.cityRetailRatePerKg);
  const pooledFreightPerKg = nonNeg(input.pooledFreightPerKg);

  const localBrokerNet = yieldKg * brokerRate;
  const cityRetailTotal = yieldKg * retailRate;
  const localBrokerSharePct = retailRate > 0 ? (brokerRate / retailRate) * 100 : 0;

  const evaluations: MandiEvaluation[] = input.mandis.map((mandi) => {
    const ratePerKg = nonNeg(
      input.grade === "A" ? mandi.gradeARatePerKg : mandi.gradeBRatePerKg
    );
    const apmcFeePct = Math.min(100, nonNeg(mandi.apmcFeePct));
    const soloTruckCost = nonNeg(mandi.soloTruckCost);
    const grossPayout = yieldKg * ratePerKg;

    const soloNetPayout = grossPayout - soloTruckCost;
    const soloEffectivePerKg = yieldKg > 0 ? soloNetPayout / yieldKg : 0;

    const pooledFreightCost = yieldKg * pooledFreightPerKg;
    const pooledApmcFee = grossPayout * (apmcFeePct / 100);
    const pooledNetPayout = grossPayout - pooledFreightCost - pooledApmcFee;
    const pooledEffectivePerKg = yieldKg > 0 ? pooledNetPayout / yieldKg : 0;
    const farmerSharePct = retailRate > 0 ? (pooledEffectivePerKg / retailRate) * 100 : 0;

    return {
      id: mandi.id,
      name: mandi.name,
      nameMl: mandi.nameMl,
      distanceKm: nonNeg(mandi.distanceKm),
      ratePerKg,
      apmcFeePct,
      grossPayout,
      soloTruckCost,
      soloNetPayout,
      soloEffectivePerKg,
      pooledFreightCost,
      pooledApmcFee,
      pooledNetPayout,
      pooledEffectivePerKg,
      farmerSharePct,
      gainVsBrokerPooled: pooledNetPayout - localBrokerNet,
      gainVsBrokerSolo: soloNetPayout - localBrokerNet,
    };
  });

  const fallbackMandi: MandiEvaluation = {
    id: "none",
    name: "No Mandi",
    nameMl: "മണ്ഡി ഇല്ല",
    distanceKm: 0,
    ratePerKg: brokerRate,
    apmcFeePct: 0,
    grossPayout: localBrokerNet,
    soloTruckCost: 0,
    soloNetPayout: localBrokerNet,
    soloEffectivePerKg: brokerRate,
    pooledFreightCost: 0,
    pooledApmcFee: 0,
    pooledNetPayout: localBrokerNet,
    pooledEffectivePerKg: brokerRate,
    farmerSharePct: localBrokerSharePct,
    gainVsBrokerPooled: 0,
    gainVsBrokerSolo: 0,
  };

  let netBestMandi = evaluations[0] ?? fallbackMandi;
  let soloBestMandi = evaluations[0] ?? fallbackMandi;

  for (const item of evaluations) {
    if (item.pooledNetPayout > netBestMandi.pooledNetPayout) {
      netBestMandi = item;
    }
    if (item.soloNetPayout > soloBestMandi.soloNetPayout) {
      soloBestMandi = item;
    }
  }

  const soloFreightPerKg =
    yieldKg > 0 ? netBestMandi.soloTruckCost / yieldKg : 0;
  const freightDropPct =
    soloFreightPerKg > 0
      ? Math.max(0, ((soloFreightPerKg - pooledFreightPerKg) / soloFreightPerKg) * 100)
      : 0;

  return {
    localBrokerNet,
    localBrokerSharePct,
    cityRetailTotal,
    evaluations,
    netBestMandi,
    soloBestMandi,
    bestGainVsBroker: netBestMandi.pooledNetPayout - localBrokerNet,
    workedComparison: {
      localBrokerNet,
      soloBestNet: netBestMandi.soloNetPayout,
      pooledBestNet: netBestMandi.pooledNetPayout,
      extraProfitVsBroker: netBestMandi.pooledNetPayout - localBrokerNet,
      freightDropPct,
    },
  };
}
