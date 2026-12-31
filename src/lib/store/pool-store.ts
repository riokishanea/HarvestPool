import { DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import { maskPhone } from "@/lib/db/supabase";
import type {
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
  farmerSeq: number;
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

function getStore(): StoreState {
  if (!globalForStore.__harvestPoolStore) {
    globalForStore.__harvestPoolStore = {
      farmers: DEFAULT_FARMER_RECORDS.map((f) => ({ ...f })),
      poolConfig: buildSeededPool(),
      sessions: new Map<string, BotSession>(),
      farmerSeq: 6,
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
  if (patch.primaryCrop) farmer.primaryCrop = patch.primaryCrop;
  if (typeof patch.landAcres === "number" && Number.isFinite(patch.landAcres) && patch.landAcres > 0) {
    farmer.landAcres = Math.round(patch.landAcres * 100) / 100;
  }
  if (patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin") {
    farmer.channel = patch.channel;
  }

  // Keep matching active pool entry in sync
  const entry = store.poolConfig.entries.find((e) => e.farmerId === id);
  if (entry) {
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

  const existingFarmer = store.farmers.find(
    (f) => f.name.toLowerCase() === input.name.trim().toLowerCase() && f.phoneMasked === masked
  );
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
      | "targetMandiName"
      | "targetMandiNameMl"
      | "windowHours"
      | "gradeARatePerKg"
      | "gradeBRatePerKg"
      | "localBrokerRatePerKg"
      | "apmcFeePct"
      | "truckHireCost"
      | "truckCapacityKg"
    >
  >
): { config: TruckPoolConfig; result: TruckPoolResult } {
  const store = getStore();
  Object.assign(store.poolConfig, patch);
  const config = clonePoolConfig(store.poolConfig);
  return { config, result: calculateTruckPool(config) };
}

export function resetPoolState(): { config: TruckPoolConfig; result: TruckPoolResult } {
  const store = getStore();
  store.farmers = DEFAULT_FARMER_RECORDS.map((f) => ({ ...f }));
  store.poolConfig = buildSeededPool();
  store.farmerSeq = 6;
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
  store.sessions.set((phone || "demo-farmer").trim(), { ...session });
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
