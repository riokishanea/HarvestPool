import type {
  BreakevenInput,
  BreakevenResult,
  CostBucketShare,
  TrafficLight,
} from "@/types/harvestpool";

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Pure, deterministic breakeven & consumer-rupee share calculator.
 * Guards against zero/negative inputs (never returns NaN or Infinity).
 */
export function calculateBreakeven(input: BreakevenInput): BreakevenResult {
  const yieldKg = nonNeg(input.yieldKg);
  const seeds = nonNeg(input.seeds);
  const fertilizer = nonNeg(input.fertilizer);
  const labor = nonNeg(input.labor);
  const other = nonNeg(input.other);
  const brokerRate = nonNeg(input.localBrokerRatePerKg);
  const bestMandiRate = nonNeg(input.bestMandiRatePerKg);
  const retailRate = nonNeg(input.cityRetailRatePerKg);

  const totalCost = seeds + fertilizer + labor + other;
  const breakevenPerKg = yieldKg > 0 ? totalCost / yieldKg : 0;

  const rawBuckets: Array<{ key: CostBucketShare["key"]; amount: number }> = [
    { key: "seeds", amount: seeds },
    { key: "fertilizer", amount: fertilizer },
    { key: "labor", amount: labor },
    { key: "other", amount: other },
  ];

  const costBreakdown: CostBucketShare[] = rawBuckets.map((b) => ({
    key: b.key,
    amount: b.amount,
    pct: totalCost > 0 ? (b.amount / totalCost) * 100 : 0,
  }));

  const localBrokerGross = yieldKg * brokerRate;
  const localBrokerNetProfit = localBrokerGross - totalCost;
  const farmerShareAtBrokerPct = retailRate > 0 ? (brokerRate / retailRate) * 100 : 0;
  const farmerShareAtMandiPct = retailRate > 0 ? (bestMandiRate / retailRate) * 100 : 0;

  const marginVsBrokerPerKg = brokerRate - breakevenPerKg;
  const marginVsBrokerPct =
    breakevenPerKg > 0 ? ((brokerRate - breakevenPerKg) / breakevenPerKg) * 100 : 0;

  let trafficLight: TrafficLight = "green";
  if (yieldKg === 0 || brokerRate === 0 || brokerRate < breakevenPerKg) {
    trafficLight = "red";
  } else if (brokerRate < breakevenPerKg * 1.25) {
    trafficLight = "amber";
  }

  return {
    totalCost,
    breakevenPerKg,
    costBreakdown,
    localBrokerGross,
    localBrokerNetProfit,
    farmerShareAtBrokerPct,
    farmerShareAtMandiPct,
    trafficLight,
    marginVsBrokerPerKg,
    marginVsBrokerPct,
  };
}
