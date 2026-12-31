import { DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import type {
  BotSession,
  FarmerChannel,
  QualityGrade,
  TruckBid,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

interface StoreState {
  poolConfig: TruckPoolConfig;
  sessions: Map<string, BotSession>;
}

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

function getStore(): StoreState {
  if (!globalForStore.__harvestPoolStore) {
    globalForStore.__harvestPoolStore = {
      poolConfig: clonePoolConfig(DEFAULT_TOMATO_POOL),
      sessions: new Map<string, BotSession>(),
    };
  }
  return globalForStore.__harvestPoolStore;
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

  store.poolConfig.entries.push({
    id,
    name: input.name.trim() || "Village Farmer",
    phone: input.phone.trim() || "+91 98470 00000",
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
    if (typeof patch.phone === "string" && patch.phone.trim()) entry.phone = patch.phone.trim();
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
    contactPhone: bid.contactPhone.trim() || "+91 98470 55199",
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
  store.poolConfig = clonePoolConfig(DEFAULT_TOMATO_POOL);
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
