export type Language = "en" | "ml";

export type CropId = "tomato" | "onion" | "potato" | "banana" | "paddy";

export type QualityGrade = "A" | "B";

export type FarmerChannel = "whatsapp" | "krishibhavan-walkin";

export type TrafficLight = "red" | "amber" | "green";

export type StorageMode = "supabase" | "memory-demo";

export interface FarmerRecord {
  id: string;
  farmerCode: string;
  name: string;
  phoneMasked: string;
  village: string;
  panchayat: string;
  primaryCrop: CropId;
  landAcres: number;
  channel: FarmerChannel;
  createdAt: string;
}

export interface MandiQuote {
  id: string;
  name: string;
  nameMl: string;
  distanceKm: number;
  gradeARatePerKg: number;
  gradeBRatePerKg: number;
  soloTruckCost: number;
  apmcFeePct: number;
}

export interface CropPreset {
  id: CropId;
  name: string;
  nameMl: string;
  defaultYieldKg: number;
  defaultCosts: {
    seeds: number;
    fertilizer: number;
    labor: number;
    other: number;
  };
  localBrokerRatePerKg: number;
  cityRetailRatePerKg: number;
  bestMandiGradeARatePerKg: number;
  bestMandiGradeBRatePerKg: number;
  defaultSoloTruckCost: number;
  mandis: MandiQuote[];
}

export interface TruckBid {
  id: string;
  operatorName: string;
  vehicleName: string;
  capacityKg: number;
  quotedHireCost: number;
  etaLabel: string;
  contactPhone: string;
}

export interface TruckBidEvaluation {
  bid: TruckBid;
  costPerKg: number;
  fitsCurrentLoad: boolean;
  overflowKg: number;
  savingsVsHighestBid: number;
  isLowestFitting: boolean;
}

export interface BreakevenInput {
  cropId: CropId;
  yieldKg: number;
  seeds: number;
  fertilizer: number;
  labor: number;
  other: number;
  localBrokerRatePerKg: number;
  bestMandiRatePerKg: number;
  cityRetailRatePerKg: number;
}

export interface CostBucketShare {
  key: "seeds" | "fertilizer" | "labor" | "other";
  amount: number;
  pct: number;
}

export interface BreakevenResult {
  totalCost: number;
  breakevenPerKg: number;
  costBreakdown: CostBucketShare[];
  localBrokerGross: number;
  localBrokerNetProfit: number;
  farmerShareAtBrokerPct: number;
  farmerShareAtMandiPct: number;
  trafficLight: TrafficLight;
  marginVsBrokerPerKg: number;
  marginVsBrokerPct: number;
}

export interface MarketPulseInput {
  cropId: CropId;
  yieldKg: number;
  grade: QualityGrade;
  localBrokerRatePerKg: number;
  cityRetailRatePerKg: number;
  mandis: MandiQuote[];
  pooledFreightPerKg: number;
}

export interface MandiEvaluation {
  id: string;
  name: string;
  nameMl: string;
  distanceKm: number;
  ratePerKg: number;
  apmcFeePct: number;
  grossPayout: number;
  soloTruckCost: number;
  soloNetPayout: number;
  soloEffectivePerKg: number;
  pooledFreightCost: number;
  pooledApmcFee: number;
  pooledNetPayout: number;
  pooledEffectivePerKg: number;
  farmerSharePct: number;
  gainVsBrokerPooled: number;
  gainVsBrokerSolo: number;
}

export interface MarketPulseResult {
  localBrokerNet: number;
  localBrokerSharePct: number;
  cityRetailTotal: number;
  evaluations: MandiEvaluation[];
  netBestMandi: MandiEvaluation;
  soloBestMandi: MandiEvaluation;
  bestGainVsBroker: number;
  workedComparison: {
    localBrokerNet: number;
    soloBestNet: number;
    pooledBestNet: number;
    extraProfitVsBroker: number;
    freightDropPct: number;
  };
}

export interface PoolFarmerEntry {
  id: string;
  farmerId?: string;
  name: string;
  phone: string;
  village: string;
  weightKg: number;
  grade: QualityGrade;
  channel: FarmerChannel;
  joinedAt: string;
}

export interface TruckPoolConfig {
  id: string;
  cropId: CropId;
  targetMandiName: string;
  targetMandiNameMl: string;
  windowHours: number;
  selectedBidId: string;
  bids: TruckBid[];
  truckHireCost: number;
  truckCapacityKg: number;
  gradeARatePerKg: number;
  gradeBRatePerKg: number;
  localBrokerRatePerKg: number;
  cityRetailRatePerKg: number;
  apmcFeePct: number;
  soloTruckReferenceCost: number;
  entries: PoolFarmerEntry[];
}

export interface FarmerPayoutSlip {
  entryId: string;
  farmerId?: string;
  name: string;
  phone: string;
  village: string;
  weightKg: number;
  grade: QualityGrade;
  channel: FarmerChannel;
  ratePerKg: number;
  grossPayout: number;
  freightShare: number;
  freightPerKg: number;
  apmcFee: number;
  netPayout: number;
  effectiveRatePerKg: number;
  localBrokerEquivalent: number;
  soloTruckCostPerKg: number;
  soloNetEquivalent: number;
  freightDropPct: number;
  extraProfitVsBroker: number;
  farmerShareOfRetailPct: number;
}

export interface TruckPoolResult {
  totalWeightKg: number;
  remainingCapacityKg: number;
  capacityUsedPct: number;
  isOverCapacity: boolean;
  overflowKg: number;
  minKgForTargetFreight: number;
  isLowFill: boolean;
  pooledFreightPerKg: number;
  totalGrossPayout: number;
  totalFreightAllocated: number;
  totalApmcFees: number;
  totalNetPayout: number;
  totalBrokerBaseline: number;
  totalExtraProfitVsBroker: number;
  avgFreightDropPct: number;
  bidEvaluations: TruckBidEvaluation[];
  slips: FarmerPayoutSlip[];
}

export interface BillAuditInput {
  weightKg: number;
  agreedRatePerKg: number;
  commissionCharged: number;
  moistureCutKg: number;
  handlingFeesCharged: number;
  netPaidByBuyer?: number;
  commissionCapPct?: number;
}

export type AuditSeverity = "ok" | "violation";

export interface AuditFlag {
  id: "commission" | "moisture" | "handling" | "arithmetic";
  title: string;
  titleMl: string;
  severity: AuditSeverity;
  chargedAmount: number;
  allowedAmount: number;
  illegalOvercharge: number;
  detail: string;
  detailMl: string;
}

export interface BillAuditResult {
  grossAmount: number;
  commissionCapPct: number;
  maxAllowedCommission: number;
  maxAllowedMoistureKg: number;
  moistureChargedValue: number;
  maxAllowedMoistureValue: number;
  maxAllowedHandling: number;
  totalChargedDeductions: number;
  totalAllowedDeductions: number;
  totalIllegalOvercharge: number;
  expectedFairPayout: number;
  expectedSlipArithmeticNet: number;
  actualSlipPayout: number;
  arithmeticDiscrepancy: number;
  flags: AuditFlag[];
  verdict: "clean" | "overcharged";
}

export interface WhatsAppQuickReply {
  id: string;
  label: string;
  value: string;
}

export interface WhatsAppBotReply {
  text: string;
  language: Language;
  quickReplies: WhatsAppQuickReply[];
  slipText?: string;
  poolMutated?: boolean;
  channelHint?: "pool" | "audit" | "breakeven" | "rates" | "menu";
}

export interface WhatsAppMessage {
  id: string;
  sender: "bot" | "farmer";
  text: string;
  timestamp: string;
  slipText?: string;
  quickReplies?: WhatsAppQuickReply[];
  sourceLabel?: string;
}

export type BotFlow =
  | "idle"
  | "breakeven_crop"
  | "breakeven_weight"
  | "breakeven_cost"
  | "rates_crop"
  | "pool_weight"
  | "pool_grade"
  | "pool_name"
  | "audit_weight"
  | "audit_rate"
  | "audit_commission"
  | "audit_moisture"
  | "audit_handling";

export interface BotSession {
  language: Language;
  flow: BotFlow;
  cropId?: CropId;
  weightKg?: number;
  totalCost?: number;
  grade?: QualityGrade;
  ratePerKg?: number;
  commissionCharged?: number;
  moistureCutKg?: number;
}

export type MarketDataSource =
  | "vfpck-live"
  | "supabase-cache"
  | "supplyco-statutory"
  | "offline-benchmark";

export interface LiveMandiQuote extends MandiQuote {
  wholesaleKerala?: number;
  retailKerala?: number;
  wholesaleOutOfState?: number;
  retailOutOfState?: number;
  retailRatePerKg: number;
}

export interface CropMarketSnapshot {
  cropId: CropId;
  source: MarketDataSource;
  sourceLabel: string;
  sourceUrl?: string;
  marketDate: string;
  fetchedAt: string;
  localBrokerRatePerKg: number;
  cityRetailRatePerKg: number;
  mandis: LiveMandiQuote[];
  totalMarketsParsed: number;
}

export interface BillAuditRecord {
  id: string;
  farmerName: string;
  channel: FarmerChannel;
  weightKg: number;
  agreedRatePerKg: number;
  commissionCharged: number;
  moistureCutKg: number;
  handlingFeesCharged: number;
  netPaidByBuyer?: number;
  commissionCapPct: number;
  expectedFairPayout: number;
  actualSlipPayout: number;
  totalIllegalOvercharge: number;
  verdict: "clean" | "overcharged";
  flags: AuditFlag[];
  createdAt: string;
}

export interface BillAuditSummary {
  totalAudits: number;
  overchargedCount: number;
  totalOverchargesFlaggedInr: number;
}
