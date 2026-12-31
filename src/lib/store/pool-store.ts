import { BILL_AUDIT_PRESETS } from "@/constants/apmc-rules";
import { CROP_PRESETS, DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { auditBuyerBill } from "@/lib/finance/auditor";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import { maskPhone } from "@/lib/db/supabase";
import type {
  BillAuditInput,
  BillAuditRecord,
  BillAuditResult,
  BillAuditSummary,
  BotSession,
  CropId,
  FarmerChannel,
  FarmerRecord,
  QualityGrade,
  TruckBid,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

interface StoreState {
  farmers: FarmerRecord[];
  poolConfig: TruckPoolConfig;
  sessions: Map<string, BotSession>;
  billAudits: BillAuditRecord[];
  farmerSeq: number;
  auditSeq: number;
}

const DEFAULT_FARMER_RECORDS: FarmerRecord[] = [
  {
    id: "farmer-1",
    farmerCode: "HP-KTP-001",
    name: "Ramesh Nair",
    phoneMasked: "+91 ••••• 11201",
    village: "Kuttippuram",
    panchayat: "Kuttippuram Krishi Bhavan",
    primaryCrop: "tomato",
    landAcres: 1.75,
    channel: "whatsapp",
    createdAt: "2026-12-31T08:15:00+05:30",
  },
  {
    id: "farmer-2",
    farmerCode: "HP-KTP-002",
    name: "Lakshmi Devi",
    phoneMasked: "+91 ••••• 11202",
    village: "Valanchery",
    panchayat: "Kuttippuram Krishi Bhavan",
    primaryCrop: "tomato",
    landAcres: 2.4,
    channel: "whatsapp",
    createdAt: "2026-12-31T08:40:00+05:30",
  },
  {
    id: "farmer-3",
    farmerCode: "HP-KTP-003",
    name: "Suresh Kumar",
    phoneMasked: "+91 ••••• 11203",
    village: "Edappal",
    panchayat: "Kuttippuram Krishi Bhavan",
    primaryCrop: "banana",
    landAcres: 2.1,
    channel: "whatsapp",
    createdAt: "2026-12-31T09:05:00+05:30",
  },
  {
    id: "farmer-4",
    farmerCode: "HP-KTP-004",
    name: "Fathima Beevi",
    phoneMasked: "+91 ••••• 11204",
    village: "Pattambi",
    panchayat: "Kuttippuram Krishi Bhavan",
    primaryCrop: "tomato",
    landAcres: 1.5,
    channel: "krishibhavan-walkin",
    createdAt: "2026-12-31T09:30:00+05:30",
  },
  {
    id: "farmer-5",
    farmerCode: "HP-KTP-005",
    name: "Joseph Varghese",
    phoneMasked: "+91 ••••• 11205",
    village: "Tirur",
    panchayat: "Kuttippuram Krishi Bhavan",
    primaryCrop: "onion",
    landAcres: 2.0,
    channel: "krishibhavan-walkin",
    createdAt: "2026-12-31T10:10:00+05:30",
  },
];

const ENTRY_FARMER_MAP: Record<string, string> = {
  "f-ramesh": "farmer-1",
  "f-lakshmi": "farmer-2",
  "f-suresh": "farmer-3",
  "f-fathima": "farmer-4",
  "f-joseph": "farmer-5",
};

const globalForStore = globalThis as unknown as {
  __harvestPoolStore?: StoreState;
};

function clonePoolConfig(source: TruckPoolConfig): TruckPoolConfig {
  return {
    ...source,
    bids: source.bids.map((b) => ({ ...b })),
    entries: source.entries.map((e) => ({ ...e })),
  };
}

function buildSeededPool(): TruckPoolConfig {
  const base = clonePoolConfig(DEFAULT_TOMATO_POOL);
  base.entries = base.entries.map((e) => ({
    ...e,
    farmerId: e.farmerId ?? ENTRY_FARMER_MAP[e.id],
    phone: maskPhone(e.phone),
  }));
  return base;
}

function buildSeededAudits(): BillAuditRecord[] {
  const unfairInput = BILL_AUDIT_PRESETS["unfair-broker"].input;
  const unfairResult = auditBuyerBill(unfairInput);
  const fairInput = BILL_AUDIT_PRESETS["fair-apmc"].input;
  const fairResult = auditBuyerBill(fairInput);

  return [
    {
      id: "audit-1",
      farmerName: "Ramesh Nair",
      channel: "whatsapp",
      weightKg: unfairInput.weightKg,
      agreedRatePerKg: unfairInput.agreedRatePerKg,
      commissionCharged: unfairInput.commissionCharged,
      moistureCutKg: unfairInput.moistureCutKg,
      handlingFeesCharged: unfairInput.handlingFeesCharged,
      netPaidByBuyer: unfairInput.netPaidByBuyer,
      commissionCapPct: unfairResult.commissionCapPct,
      expectedFairPayout: unfairResult.expectedFairPayout,
      actualSlipPayout: unfairResult.actualSlipPayout,
      totalIllegalOvercharge: unfairResult.totalIllegalOvercharge,
      verdict: unfairResult.verdict,
      flags: unfairResult.flags,
      createdAt: "2026-12-31T09:45:00+05:30",
    },
    {
      id: "audit-2",
      farmerName: "Lakshmi Devi",
      channel: "krishibhavan-walkin",
      weightKg: fairInput.weightKg,
      agreedRatePerKg: fairInput.agreedRatePerKg,
      commissionCharged: fairInput.commissionCharged,
      moistureCutKg: fairInput.moistureCutKg,
      handlingFeesCharged: fairInput.handlingFeesCharged,
      netPaidByBuyer: fairInput.netPaidByBuyer,
      commissionCapPct: fairResult.commissionCapPct,
      expectedFairPayout: fairResult.expectedFairPayout,
      actualSlipPayout: fairResult.actualSlipPayout,
      totalIllegalOvercharge: fairResult.totalIllegalOvercharge,
      verdict: fairResult.verdict,
      flags: fairResult.flags,
      createdAt: "2026-12-31T10:20:00+05:30",
    },
  ];
}

const MAX_BOT_SESSIONS = 500;

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cloneAuditRecord(record: BillAuditRecord): BillAuditRecord {
  return {
    ...record,
    flags: record.flags.map((f) => ({ ...f })),
  };
}

function computeAuditSummary(audits: BillAuditRecord[]): BillAuditSummary {
  return {
    totalAudits: audits.length,
    overchargedCount: audits.filter((a) => a.verdict === "overcharged").length,
    totalOverchargesFlaggedInr: Math.round(
      audits.reduce((sum, a) => sum + a.totalIllegalOvercharge, 0)
    ),
  };
}

function getStore(): StoreState {
  if (!globalForStore.__harvestPoolStore) {
    globalForStore.__harvestPoolStore = {
      farmers: DEFAULT_FARMER_RECORDS.map((f) => ({ ...f })),
      poolConfig: buildSeededPool(),
      sessions: new Map<string, BotSession>(),
      billAudits: buildSeededAudits(),
      farmerSeq: 6,
      auditSeq: 3,
    };
  }
  return globalForStore.__harvestPoolStore;
}

export function listFarmers(filters?: {
  search?: string;
  channel?: "all" | FarmerChannel;
}): FarmerRecord[] {
  const store = getStore();
  const q = (filters?.search ?? "").trim().toLowerCase();
  const ch = filters?.channel ?? "all";
  return store.farmers
    .filter((f) => {
      if (ch !== "all" && f.channel !== ch) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.village.toLowerCase().includes(q) ||
        f.farmerCode.toLowerCase().includes(q) ||
        f.phoneMasked.toLowerCase().includes(q)
      );
    })
    .map((f) => ({ ...f }));
}

export function createFarmer(input: {
  name: string;
  phone: string;
  village?: string;
  panchayat?: string;
  primaryCrop?: CropId;
  landAcres?: number;
  channel: FarmerChannel;
  weightKg?: number;
  grade?: QualityGrade;
}): {
  farmer: FarmerRecord;
  farmers: FarmerRecord[];
  config: TruckPoolConfig;
  result: TruckPoolResult;
} {
  const store = getStore();
  const code = `HP-KTP-${String(store.farmerSeq++).padStart(3, "0")}`;
  const id = `farmer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const masked = maskPhone(input.phone);

  const farmer: FarmerRecord = {
    id,
    farmerCode: code,
    name: input.name.trim() || "Village Farmer",
    phoneMasked: masked,
    village: (input.village || "Kuttippuram").trim(),
    panchayat: (input.panchayat || "Kuttippuram Krishi Bhavan").trim(),
    primaryCrop: input.primaryCrop ?? "tomato",
    landAcres:
      typeof input.landAcres === "number" && Number.isFinite(input.landAcres) && input.landAcres > 0
        ? Math.round(input.landAcres * 100) / 100
        : 1.5,
    channel: input.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp",
    createdAt: new Date().toISOString(),
  };

  store.farmers.push(farmer);

  if (typeof input.weightKg === "number" && Number.isFinite(input.weightKg) && input.weightKg > 0) {
    store.poolConfig.entries.push({
      id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      farmerId: farmer.id,
      name: farmer.name,
      phone: farmer.phoneMasked,
      village: farmer.village,
      weightKg: Math.round(input.weightKg),
      grade: input.grade === "B" ? "B" : "A",
      channel: farmer.channel,
      joinedAt: new Date().toISOString(),
    });
  }

  const config = clonePoolConfig(store.poolConfig);
  return {
    farmer: { ...farmer },
    farmers: store.farmers.map((f) => ({ ...f })),
    config,
    result: calculateTruckPool(config),
  };
}

export function updateFarmerRecord(
  id: string,
  patch: Partial<{
    name: string;
    village: string;
    primaryCrop: CropId;
    landAcres: number;
    channel: FarmerChannel;
    weightKg: number;
    grade: QualityGrade;
  }>
): {
  farmers: FarmerRecord[];
  config: TruckPoolConfig;
  result: TruckPoolResult;
} | null {
  const store = getStore();
  const farmer = store.farmers.find((f) => f.id === id);
  if (!farmer) return null;

  if (typeof patch.name === "string" && patch.name.trim()) farmer.name = patch.name.trim();
  if (typeof patch.village === "string" && patch.village.trim())
    farmer.village = patch.village.trim();
  if (patch.primaryCrop && Object.hasOwn(CROP_PRESETS, patch.primaryCrop)) {
    farmer.primaryCrop = patch.primaryCrop;
  }
  if (typeof patch.landAcres === "number" && Number.isFinite(patch.landAcres) && patch.landAcres > 0) {
    farmer.landAcres = Math.round(patch.landAcres * 100) / 100;
  }
  if (patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin") {
    farmer.channel = patch.channel;
  }

  // Keep all matching active pool entries in sync (matches Supabase update behavior)
  for (const entry of store.poolConfig.entries) {
    if (entry.farmerId !== id) continue;
    entry.name = farmer.name;
    entry.village = farmer.village;
    entry.channel = farmer.channel;
    if (typeof patch.weightKg === "number" && Number.isFinite(patch.weightKg) && patch.weightKg > 0) {
      entry.weightKg = Math.round(patch.weightKg);
    }
    if (patch.grade === "A" || patch.grade === "B") entry.grade = patch.grade;
  }

  const config = clonePoolConfig(store.poolConfig);
  return {
    farmers: store.farmers.map((f) => ({ ...f })),
    config,
    result: calculateTruckPool(config),
  };
}

export function deleteFarmerRecord(id: string): {
  farmers: FarmerRecord[];
  config: TruckPoolConfig;
  result: TruckPoolResult;
} | null {
  const store = getStore();
  const exists = store.farmers.some((f) => f.id === id);
  if (!exists) return null;
  store.farmers = store.farmers.filter((f) => f.id !== id);
  store.poolConfig.entries = store.poolConfig.entries.filter((e) => e.farmerId !== id);
  const config = clonePoolConfig(store.poolConfig);
  return {
    farmers: store.farmers.map((f) => ({ ...f })),
    config,
    result: calculateTruckPool(config),
  };
}

export function getPoolState(): { config: TruckPoolConfig; result: TruckPoolResult } {
  const store = getStore();
  const config = clonePoolConfig(store.poolConfig);
  const result = calculateTruckPool(config);
  return { config, result };
}

export function addFarmerToPool(input: {
  name: string;
  phone: string;
  village?: string;
  weightKg: number;
  grade: QualityGrade;
  channel: FarmerChannel;
}): { config: TruckPoolConfig; result: TruckPoolResult; addedId: string } {
  const store = getStore();
  const safeWeight = Math.max(1, Math.round(Number(input.weightKg) || 0));
  const id = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const masked = maskPhone(input.phone);

  const existingFarmer =
    masked !== "Hidden"
      ? store.farmers.find(
          (f) => f.name.toLowerCase() === input.name.trim().toLowerCase() && f.phoneMasked === masked
        )
      : undefined;
  let farmerId = existingFarmer?.id;

  if (!farmerId) {
    const code = `HP-KTP-${String(store.farmerSeq++).padStart(3, "0")}`;
    farmerId = `farmer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    store.farmers.push({
      id: farmerId,
      farmerCode: code,
      name: input.name.trim() || "Village Farmer",
      phoneMasked: masked,
      village: (input.village || "Kuttippuram").trim(),
      panchayat: "Kuttippuram Krishi Bhavan",
      primaryCrop: store.poolConfig.cropId,
      landAcres: 1.5,
      channel: input.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp",
      createdAt: new Date().toISOString(),
    });
  }

  store.poolConfig.entries.push({
    id,
    farmerId,
    name: input.name.trim() || "Village Farmer",
    phone: masked,
    village: (input.village || "Kuttippuram").trim(),
    weightKg: safeWeight,
    grade: input.grade === "B" ? "B" : "A",
    channel: input.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp",
    joinedAt: new Date().toISOString(),
  });

  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config), addedId: id };
}

export function updateFarmerInPool(
  id: string,
  patch: Partial<{
    name: string;
    phone: string;
    village: string;
    weightKg: number;
    grade: QualityGrade;
    channel: FarmerChannel;
  }>
): { config: TruckPoolConfig; result: TruckPoolResult } {
  const store = getStore();
  const entry = store.poolConfig.entries.find((e) => e.id === id);
  if (entry) {
    if (typeof patch.name === "string" && patch.name.trim()) entry.name = patch.name.trim();
    if (typeof patch.phone === "string" && patch.phone.trim())
      entry.phone = maskPhone(patch.phone);
    if (typeof patch.village === "string" && patch.village.trim())
      entry.village = patch.village.trim();
    if (typeof patch.weightKg === "number" && Number.isFinite(patch.weightKg) && patch.weightKg > 0) {
      entry.weightKg = Math.round(patch.weightKg);
    }
    if (patch.grade === "A" || patch.grade === "B") entry.grade = patch.grade;
    if (patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin") {
      entry.channel = patch.channel;
    }
  }
  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config) };
}

export function removeFarmerFromPool(id: string): {
  config: TruckPoolConfig;
  result: TruckPoolResult;
} {
  const store = getStore();
  store.poolConfig.entries = store.poolConfig.entries.filter((e) => e.id !== id);
  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config) };
}

export function selectTruckBid(bidId: string): {
  config: TruckPoolConfig;
  result: TruckPoolResult;
} {
  const store = getStore();
  const bid = store.poolConfig.bids.find((b) => b.id === bidId);
  if (bid) {
    store.poolConfig.selectedBidId = bid.id;
    store.poolConfig.truckHireCost = bid.quotedHireCost;
    store.poolConfig.truckCapacityKg = bid.capacityKg;
  }
  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config) };
}

export function addTruckBid(bid: Omit<TruckBid, "id">): {
  config: TruckPoolConfig;
  result: TruckPoolResult;
} {
  const store = getStore();
  const newBid: TruckBid = {
    id: `bid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    operatorName: bid.operatorName.trim() || "Local Carrier",
    vehicleName: bid.vehicleName.trim() || "Pickup Truck",
    capacityKg: Math.max(100, Math.round(Number(bid.capacityKg) || 1500)),
    quotedHireCost: Math.max(100, Math.round(Number(bid.quotedHireCost) || 2500)),
    etaLabel: bid.etaLabel.trim() || "Tomorrow 6:00 AM",
    contactPhone: maskPhone(bid.contactPhone),
  };
  store.poolConfig.bids.push(newBid);
  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config) };
}

export function updatePoolConfig(
  patch: Partial<
    Pick<
      TruckPoolConfig,
      | "cropId"
      | "targetMandiName"
      | "targetMandiNameMl"
      | "windowHours"
      | "gradeARatePerKg"
      | "gradeBRatePerKg"
      | "localBrokerRatePerKg"
      | "cityRetailRatePerKg"
      | "apmcFeePct"
      | "truckHireCost"
      | "truckCapacityKg"
    >
  >
): { config: TruckPoolConfig; result: TruckPoolResult } {
  const store = getStore();
  const target = store.poolConfig;
  if (patch.cropId && Object.hasOwn(CROP_PRESETS, patch.cropId)) {
    target.cropId = patch.cropId;
  }
  if (typeof patch.targetMandiName === "string" && patch.targetMandiName.trim()) {
    target.targetMandiName = patch.targetMandiName.trim().slice(0, 60);
  }
  if (typeof patch.targetMandiNameMl === "string" && patch.targetMandiNameMl.trim()) {
    target.targetMandiNameMl = patch.targetMandiNameMl.trim().slice(0, 80);
  }
  if (typeof patch.windowHours === "number" && Number.isFinite(patch.windowHours) && patch.windowHours > 0) {
    target.windowHours = Math.round(patch.windowHours);
  }
  if (typeof patch.gradeARatePerKg === "number" && Number.isFinite(patch.gradeARatePerKg) && patch.gradeARatePerKg > 0) {
    target.gradeARatePerKg = patch.gradeARatePerKg;
  }
  if (typeof patch.gradeBRatePerKg === "number" && Number.isFinite(patch.gradeBRatePerKg) && patch.gradeBRatePerKg > 0) {
    target.gradeBRatePerKg = patch.gradeBRatePerKg;
  }
  if (typeof patch.localBrokerRatePerKg === "number" && Number.isFinite(patch.localBrokerRatePerKg) && patch.localBrokerRatePerKg > 0) {
    target.localBrokerRatePerKg = patch.localBrokerRatePerKg;
  }
  if (typeof patch.cityRetailRatePerKg === "number" && Number.isFinite(patch.cityRetailRatePerKg) && patch.cityRetailRatePerKg > 0) {
    target.cityRetailRatePerKg = patch.cityRetailRatePerKg;
  }
  if (typeof patch.apmcFeePct === "number" && Number.isFinite(patch.apmcFeePct) && patch.apmcFeePct >= 0) {
    target.apmcFeePct = Math.min(100, patch.apmcFeePct);
  }
  if (typeof patch.truckHireCost === "number" && Number.isFinite(patch.truckHireCost) && patch.truckHireCost > 0) {
    target.truckHireCost = Math.round(patch.truckHireCost);
  }
  if (typeof patch.truckCapacityKg === "number" && Number.isFinite(patch.truckCapacityKg) && patch.truckCapacityKg > 0) {
    target.truckCapacityKg = Math.round(patch.truckCapacityKg);
  }
  const config = clonePoolConfig(target);
  return { config, result: calculateTruckPool(config) };
}

export function addExistingFarmerToPool(
  farmerId: string,
  weightKg: number,
  grade: QualityGrade
): { config: TruckPoolConfig; result: TruckPoolResult; addedId: string } | null {
  const store = getStore();
  const farmer = store.farmers.find((f) => f.id === farmerId);
  if (!farmer) return null;

  const addedId = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  store.poolConfig.entries.push({
    id: addedId,
    farmerId: farmer.id,
    name: farmer.name,
    phone: farmer.phoneMasked,
    village: farmer.village,
    weightKg: Math.max(1, Math.round(Number(weightKg) || 0)),
    grade: grade === "B" ? "B" : "A",
    channel: farmer.channel,
    joinedAt: new Date().toISOString(),
  });

  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config), addedId };
}

export function listBillAudits(): {
  audits: BillAuditRecord[];
  summary: BillAuditSummary;
} {
  const store = getStore();
  const audits = store.billAudits.map(cloneAuditRecord);
  return { audits, summary: computeAuditSummary(audits) };
}

export function saveBillAudit(
  input: BillAuditInput & { farmerName?: string; channel?: FarmerChannel }
): {
  audit: BillAuditRecord;
  result: BillAuditResult;
  audits: BillAuditRecord[];
  summary: BillAuditSummary;
} {
  const store = getStore();
  const result = auditBuyerBill(input);
  const audit: BillAuditRecord = {
    id: `audit-${store.auditSeq++}`,
    farmerName: (input.farmerName || "Village Farmer").trim().slice(0, 60),
    channel: input.channel === "whatsapp" ? "whatsapp" : "krishibhavan-walkin",
    weightKg: nonNeg(input.weightKg),
    agreedRatePerKg: nonNeg(input.agreedRatePerKg),
    commissionCharged: nonNeg(input.commissionCharged),
    moistureCutKg: nonNeg(input.moistureCutKg),
    handlingFeesCharged: nonNeg(input.handlingFeesCharged),
    netPaidByBuyer:
      typeof input.netPaidByBuyer === "number" && Number.isFinite(input.netPaidByBuyer)
        ? nonNeg(input.netPaidByBuyer)
        : undefined,
    commissionCapPct: result.commissionCapPct,
    expectedFairPayout: result.expectedFairPayout,
    actualSlipPayout: result.actualSlipPayout,
    totalIllegalOvercharge: result.totalIllegalOvercharge,
    verdict: result.verdict,
    flags: result.flags.map((f) => ({ ...f })),
    createdAt: new Date().toISOString(),
  };

  store.billAudits.unshift(audit);
  const audits = store.billAudits.map(cloneAuditRecord);
  return { audit: cloneAuditRecord(audit), result, audits, summary: computeAuditSummary(audits) };
}

export function resetPoolState(): { config: TruckPoolConfig; result: TruckPoolResult } {
  const store = getStore();
  store.farmers = DEFAULT_FARMER_RECORDS.map((f) => ({ ...f }));
  store.poolConfig = buildSeededPool();
  store.billAudits = buildSeededAudits();
  store.sessions.clear();
  store.farmerSeq = 6;
  store.auditSeq = 3;
  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config) };
}

export function getBotSession(phone: string): BotSession {
  const store = getStore();
  const key = (phone || "demo-farmer").trim();
  const existing = store.sessions.get(key);
  if (existing) return { ...existing };
  const initial: BotSession = { language: "en", flow: "idle" };
  store.sessions.set(key, initial);
  return { ...initial };
}

export function setBotSession(phone: string, session: BotSession): void {
  const store = getStore();
  const key = (phone || "demo-farmer").trim();
  if (!store.sessions.has(key) && store.sessions.size >= MAX_BOT_SESSIONS) {
    const oldestKey = store.sessions.keys().next().value;
    if (oldestKey !== undefined) store.sessions.delete(oldestKey);
  }
  store.sessions.set(key, { ...session });
}

export function resetBotSession(phone: string): void {
  const store = getStore();
  const key = (phone || "demo-farmer").trim();
  const existing = store.sessions.get(key);
  store.sessions.set(key, {
    language: existing?.language ?? "en",
    flow: "idle",
  });
}
