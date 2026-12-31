import crypto from "crypto";
import { DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { getSupabaseAdmin, hashPhone, isSupabaseConfigured, maskPhone } from "@/lib/db/supabase";
import { auditBuyerBill } from "@/lib/finance/auditor";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import {
  addExistingFarmerToPool,
  addFarmerToPool,
  addTruckBid,
  createFarmer,
  deleteFarmerRecord,
  getBotSession,
  getPoolState,
  listBillAudits,
  listFarmers,
  removeFarmerFromPool,
  resetBotSession,
  resetPoolState,
  saveBillAudit,
  selectTruckBid,
  setBotSession,
  updateFarmerInPool,
  updateFarmerRecord,
  updatePoolConfig,
} from "@/lib/store/pool-store";
import type {
  AuditFlag,
  BillAuditInput,
  BillAuditRecord,
  BillAuditResult,
  BillAuditSummary,
  BotFlow,
  BotSession,
  CropId,
  CropMarketSnapshot,
  FarmerChannel,
  FarmerRecord,
  Language,
  LiveMandiQuote,
  PoolFarmerEntry,
  QualityGrade,
  StorageMode,
  TruckBid,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

const DEFAULT_POOL_ID = DEFAULT_TOMATO_POOL.id;

const VALID_BOT_FLOWS = new Set<BotFlow>([
  "idle",
  "breakeven_crop",
  "breakeven_weight",
  "breakeven_cost",
  "rates_crop",
  "pool_weight",
  "pool_grade",
  "pool_name",
  "audit_weight",
  "audit_rate",
  "audit_commission",
  "audit_moisture",
  "audit_handling",
]);

function isNumericId(id: string): boolean {
  return /^\d+$/.test(id.trim());
}

function isReusablePhone(raw: string): boolean {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed.toLowerCase().startsWith("tg:")) return false;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7) return false;
  if (digits === "919847000000" || digits === "9847000000") return false;
  return true;
}

interface DbFarmerRow {
  id: number | string;
  farmer_code: string;
  name: string;
  phone_masked: string;
  village: string;
  panchayat: string;
  primary_crop: CropId;
  land_acres: number | string;
  channel: FarmerChannel;
  created_at: string;
}

interface DbPoolRow {
  id: string;
  crop_id: CropId;
  target_mandi_name: string;
  target_mandi_name_ml: string;
  window_hours: number;
  selected_bid_id: string | null;
  grade_a_rate_per_kg: number | string;
  grade_b_rate_per_kg: number | string;
  local_broker_rate_per_kg: number | string;
  city_retail_rate_per_kg: number | string;
  apmc_fee_pct: number | string;
  solo_truck_reference_cost: number | string;
}

interface DbBidRow {
  id: string;
  operator_name: string;
  vehicle_name: string;
  capacity_kg: number;
  quoted_hire_cost: number | string;
  eta_label: string;
  contact_phone: string;
}

interface DbEntryRow {
  id: string;
  farmer_id: number | string;
  weight_kg: number;
  grade: QualityGrade;
  joined_via: FarmerChannel;
  joined_at: string;
  farmers?:
    | { name: string; phone_masked: string; village: string }
    | Array<{ name: string; phone_masked: string; village: string }>
    | null;
}

function mapFarmerRow(row: DbFarmerRow): FarmerRecord {
  return {
    id: String(row.id),
    farmerCode: row.farmer_code,
    name: row.name,
    phoneMasked: row.phone_masked,
    village: row.village,
    panchayat: row.panchayat,
    primaryCrop: row.primary_crop,
    landAcres: Number(row.land_acres),
    channel: row.channel,
    createdAt: row.created_at,
  };
}

function mapBidRow(row: DbBidRow): TruckBid {
  return {
    id: row.id,
    operatorName: row.operator_name,
    vehicleName: row.vehicle_name,
    capacityKg: Number(row.capacity_kg),
    quotedHireCost: Number(row.quoted_hire_cost),
    etaLabel: row.eta_label,
    contactPhone: row.contact_phone,
  };
}

function mapEntryRow(row: DbEntryRow): PoolFarmerEntry {
  const joined = Array.isArray(row.farmers) ? row.farmers[0] : row.farmers;
  return {
    id: row.id,
    farmerId: String(row.farmer_id),
    name: joined?.name ?? "Village Farmer",
    phone: joined?.phone_masked ?? "Hidden",
    village: joined?.village ?? "Kuttippuram",
    weightKg: Number(row.weight_kg),
    grade: row.grade,
    channel: row.joined_via,
    joinedAt: row.joined_at,
  };
}

export function getStorageMode(): StorageMode {
  return isSupabaseConfigured() ? "supabase" : "memory-demo";
}

export async function getPoolStateAsync(): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...getPoolState(), storageMode: "memory-demo" };
  }

  const [poolRes, bidsRes, entriesRes] = await Promise.all([
    db.from("truck_pools").select("*").eq("id", DEFAULT_POOL_ID).single(),
    db.from("truck_bids").select("*").eq("pool_id", DEFAULT_POOL_ID).order("created_at", { ascending: true }),
    db
      .from("pool_entries")
      .select("id, farmer_id, weight_kg, grade, joined_via, joined_at, farmers(name, phone_masked, village)")
      .eq("pool_id", DEFAULT_POOL_ID)
      .order("joined_at", { ascending: true }),
  ]);

  if (poolRes.error || !poolRes.data) {
    throw new Error(poolRes.error?.message ?? "Active truck pool not found in Supabase");
  }
  if (bidsRes.error) throw new Error(bidsRes.error.message);
  if (entriesRes.error) throw new Error(entriesRes.error.message);

  const poolRow = poolRes.data as DbPoolRow;
  const bids = ((bidsRes.data ?? []) as DbBidRow[]).map(mapBidRow);
  const selectedBid = bids.find((b) => b.id === poolRow.selected_bid_id) ?? bids[0];
  const entries = ((entriesRes.data ?? []) as DbEntryRow[]).map(mapEntryRow);

  const config: TruckPoolConfig = {
    id: poolRow.id,
    cropId: poolRow.crop_id,
    targetMandiName: poolRow.target_mandi_name,
    targetMandiNameMl: poolRow.target_mandi_name_ml,
    windowHours: Number(poolRow.window_hours),
    selectedBidId: selectedBid?.id ?? "",
    bids,
    truckHireCost: selectedBid?.quotedHireCost ?? DEFAULT_TOMATO_POOL.truckHireCost,
    truckCapacityKg: selectedBid?.capacityKg ?? DEFAULT_TOMATO_POOL.truckCapacityKg,
    gradeARatePerKg: Number(poolRow.grade_a_rate_per_kg),
    gradeBRatePerKg: Number(poolRow.grade_b_rate_per_kg),
    localBrokerRatePerKg: Number(poolRow.local_broker_rate_per_kg),
    cityRetailRatePerKg: Number(poolRow.city_retail_rate_per_kg),
    apmcFeePct: Number(poolRow.apmc_fee_pct),
    soloTruckReferenceCost: Number(poolRow.solo_truck_reference_cost),
    entries,
  };

  return { config, result: calculateTruckPool(config), storageMode: "supabase" };
}

export async function listFarmersAsync(filters?: {
  search?: string;
  channel?: "all" | FarmerChannel;
}): Promise<{ farmers: FarmerRecord[]; storageMode: StorageMode }> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { farmers: listFarmers(filters), storageMode: "memory-demo" };
  }

  let query = db.from("farmers").select("*").order("created_at", { ascending: true });
  if (filters?.channel && filters.channel !== "all") {
    query = query.eq("channel", filters.channel);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const q = (filters?.search ?? "").trim().toLowerCase();
  const farmers = ((data ?? []) as DbFarmerRow[])
    .map(mapFarmerRow)
    .filter((f) =>
      !q
        ? true
        : f.name.toLowerCase().includes(q) ||
          f.village.toLowerCase().includes(q) ||
          f.farmerCode.toLowerCase().includes(q) ||
          f.phoneMasked.toLowerCase().includes(q)
    );

  return { farmers, storageMode: "supabase" };
}

export async function createFarmerAsync(input: {
  name: string;
  phone: string;
  village?: string;
  panchayat?: string;
  primaryCrop?: CropId;
  landAcres?: number;
  channel: FarmerChannel;
  weightKg?: number;
  grade?: QualityGrade;
}): Promise<{
  farmer: FarmerRecord;
  farmers: FarmerRecord[];
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...createFarmer(input), storageMode: "memory-demo" };
  }

  const code = `HP-KTP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const { data, error } = await db
    .from("farmers")
    .insert({
      farmer_code: code,
      name: input.name.trim() || "Village Farmer",
      phone_masked: maskPhone(input.phone),
      phone_hash: hashPhone(input.phone),
      village: (input.village || "Kuttippuram").trim(),
      panchayat: (input.panchayat || "Kuttippuram Krishi Bhavan").trim(),
      primary_crop: input.primaryCrop ?? "tomato",
      land_acres:
        typeof input.landAcres === "number" && Number.isFinite(input.landAcres) && input.landAcres > 0
          ? Math.round(input.landAcres * 100) / 100
          : 1.5,
      channel: input.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp",
    })
    .select("*")
    .single();

  if (error || !data) throw new Error(error?.message ?? "Failed to insert farmer");

  const farmer = mapFarmerRow(data as DbFarmerRow);

  if (typeof input.weightKg === "number" && Number.isFinite(input.weightKg) && input.weightKg > 0) {
    const entryId = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const { error: entryErr } = await db.from("pool_entries").insert({
      id: entryId,
      pool_id: DEFAULT_POOL_ID,
      farmer_id: Number(farmer.id),
      weight_kg: Math.round(input.weightKg),
      grade: input.grade === "B" ? "B" : "A",
      joined_via: farmer.channel,
    });
    if (entryErr) throw new Error(entryErr.message);
  }

  const [{ farmers }, pool] = await Promise.all([listFarmersAsync(), getPoolStateAsync()]);
  return { farmer, farmers, config: pool.config, result: pool.result, storageMode: "supabase" };
}

export async function updateFarmerAsync(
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
): Promise<{
  farmers: FarmerRecord[];
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
} | null> {
  const db = getSupabaseAdmin();
  if (!db) {
    const updated = updateFarmerRecord(id, patch);
    return updated ? { ...updated, storageMode: "memory-demo" } : null;
  }

  if (!isNumericId(id)) return null;

  const farmerPatch: Record<string, unknown> = {};
  if (typeof patch.name === "string" && patch.name.trim()) {
    farmerPatch.name = patch.name.trim();
  }
  if (typeof patch.village === "string" && patch.village.trim()) {
    farmerPatch.village = patch.village.trim();
  }
  if (patch.primaryCrop) farmerPatch.primary_crop = patch.primaryCrop;
  if (
    typeof patch.landAcres === "number" &&
    Number.isFinite(patch.landAcres) &&
    patch.landAcres > 0
  ) {
    farmerPatch.land_acres = Math.round(patch.landAcres * 100) / 100;
  }
  if (patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin") {
    farmerPatch.channel = patch.channel;
  }

  if (Object.keys(farmerPatch).length > 0) {
    const { data, error } = await db
      .from("farmers")
      .update(farmerPatch)
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
  } else {
    const { data, error } = await db
      .from("farmers")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
  }

  const entryPatch: Record<string, unknown> = {};
  if (
    typeof patch.weightKg === "number" &&
    Number.isFinite(patch.weightKg) &&
    patch.weightKg > 0
  ) {
    entryPatch.weight_kg = Math.round(patch.weightKg);
  }
  if (patch.grade === "A" || patch.grade === "B") entryPatch.grade = patch.grade;
  if (patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin") {
    entryPatch.joined_via = patch.channel;
  }
  if (Object.keys(entryPatch).length > 0) {
    const { error: entryErr } = await db
      .from("pool_entries")
      .update(entryPatch)
      .eq("pool_id", DEFAULT_POOL_ID)
      .eq("farmer_id", id);
    if (entryErr) throw new Error(entryErr.message);
  }

  const [{ farmers }, pool] = await Promise.all([listFarmersAsync(), getPoolStateAsync()]);
  return { farmers, config: pool.config, result: pool.result, storageMode: "supabase" };
}

export async function deleteFarmerAsync(id: string): Promise<{
  farmers: FarmerRecord[];
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
} | null> {
  const db = getSupabaseAdmin();
  if (!db) {
    const deleted = deleteFarmerRecord(id);
    return deleted ? { ...deleted, storageMode: "memory-demo" } : null;
  }

  if (!isNumericId(id)) return null;

  const { data, error } = await db
    .from("farmers")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  const [{ farmers }, pool] = await Promise.all([listFarmersAsync(), getPoolStateAsync()]);
  return { farmers, config: pool.config, result: pool.result, storageMode: "supabase" };
}

export async function addLotToPoolAsync(input: {
  name: string;
  phone: string;
  village?: string;
  weightKg: number;
  grade: QualityGrade;
  channel: FarmerChannel;
}): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  addedId: string;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...addFarmerToPool(input), storageMode: "memory-demo" };
  }

  let farmerId: number | null = null;
  if (isReusablePhone(input.phone)) {
    const phoneHash = hashPhone(input.phone);
    const { data: existing, error: existingErr } = await db
      .from("farmers")
      .select("id")
      .eq("phone_hash", phoneHash)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (existingErr) throw new Error(existingErr.message);
    if (existing?.id) {
      farmerId = Number(existing.id);
    }
  }

  if (farmerId === null) {
    const created = await createFarmerAsync({
      name: input.name,
      phone: input.phone,
      village: input.village,
      channel: input.channel,
    });
    farmerId = Number(created.farmer.id);
  }

  const addedId = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { error } = await db.from("pool_entries").insert({
    id: addedId,
    pool_id: DEFAULT_POOL_ID,
    farmer_id: farmerId,
    weight_kg: Math.max(1, Math.round(input.weightKg)),
    grade: input.grade === "B" ? "B" : "A",
    joined_via: input.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp",
  });
  if (error) throw new Error(error.message);

  const pool = await getPoolStateAsync();
  return { ...pool, addedId };
}

export async function updateLotInPoolAsync(
  id: string,
  patch: Partial<{ weightKg: number; grade: QualityGrade; channel: FarmerChannel }>
): Promise<{ config: TruckPoolConfig; result: TruckPoolResult; storageMode: StorageMode } | null> {
  const db = getSupabaseAdmin();
  if (!db) {
    const current = getPoolState();
    if (!current.config.entries.some((e) => e.id === id)) return null;
    return { ...updateFarmerInPool(id, patch), storageMode: "memory-demo" };
  }

  const entryPatch: Record<string, unknown> = {};
  if (
    typeof patch.weightKg === "number" &&
    Number.isFinite(patch.weightKg) &&
    patch.weightKg > 0
  ) {
    entryPatch.weight_kg = Math.round(patch.weightKg);
  }
  if (patch.grade === "A" || patch.grade === "B") entryPatch.grade = patch.grade;
  if (patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin") {
    entryPatch.joined_via = patch.channel;
  }

  if (Object.keys(entryPatch).length === 0) {
    const { data, error } = await db
      .from("pool_entries")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return getPoolStateAsync();
  }

  const { data, error } = await db
    .from("pool_entries")
    .update(entryPatch)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  return getPoolStateAsync();
}

export async function removeLotFromPoolAsync(id: string): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
} | null> {
  const db = getSupabaseAdmin();
  if (!db) {
    const current = getPoolState();
    if (!current.config.entries.some((e) => e.id === id)) return null;
    return { ...removeFarmerFromPool(id), storageMode: "memory-demo" };
  }

  const { data, error } = await db
    .from("pool_entries")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  return getPoolStateAsync();
}

export async function selectBidAsync(bidId: string): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
} | null> {
  const db = getSupabaseAdmin();
  if (!db) {
    const current = getPoolState();
    if (!current.config.bids.some((b) => b.id === bidId)) return null;
    return { ...selectTruckBid(bidId), storageMode: "memory-demo" };
  }

  const { data: bid, error: bidErr } = await db
    .from("truck_bids")
    .select("id")
    .eq("id", bidId)
    .eq("pool_id", DEFAULT_POOL_ID)
    .maybeSingle();
  if (bidErr) throw new Error(bidErr.message);
  if (!bid) return null;

  const { error } = await db
    .from("truck_pools")
    .update({ selected_bid_id: bidId, updated_at: new Date().toISOString() })
    .eq("id", DEFAULT_POOL_ID);
  if (error) throw new Error(error.message);

  return getPoolStateAsync();
}

export async function addBidAsync(bid: Omit<TruckBid, "id">): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...addTruckBid(bid), storageMode: "memory-demo" };
  }

  const id = `bid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { error } = await db.from("truck_bids").insert({
    id,
    pool_id: DEFAULT_POOL_ID,
    operator_name: bid.operatorName.trim(),
    vehicle_name: bid.vehicleName.trim(),
    capacity_kg: Math.round(bid.capacityKg),
    quoted_hire_cost: Math.round(bid.quotedHireCost),
    eta_label: bid.etaLabel.trim(),
    contact_phone: maskPhone(bid.contactPhone),
  });
  if (error) throw new Error(error.message);

  return getPoolStateAsync();
}

export async function updatePoolAsync(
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
      | "soloTruckReferenceCost"
    >
  >
): Promise<{ config: TruckPoolConfig; result: TruckPoolResult; storageMode: StorageMode }> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...updatePoolConfig(patch), storageMode: "memory-demo" };
  }

  const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.cropId !== undefined) dbPatch.crop_id = patch.cropId;
  if (patch.targetMandiName !== undefined) dbPatch.target_mandi_name = patch.targetMandiName;
  if (patch.targetMandiNameMl !== undefined) dbPatch.target_mandi_name_ml = patch.targetMandiNameMl;
  if (patch.windowHours !== undefined && Number.isFinite(patch.windowHours)) {
    dbPatch.window_hours = Math.round(patch.windowHours);
  }
  if (patch.gradeARatePerKg !== undefined && Number.isFinite(patch.gradeARatePerKg)) {
    dbPatch.grade_a_rate_per_kg = patch.gradeARatePerKg;
  }
  if (patch.gradeBRatePerKg !== undefined && Number.isFinite(patch.gradeBRatePerKg)) {
    dbPatch.grade_b_rate_per_kg = patch.gradeBRatePerKg;
  }
  if (patch.localBrokerRatePerKg !== undefined && Number.isFinite(patch.localBrokerRatePerKg)) {
    dbPatch.local_broker_rate_per_kg = patch.localBrokerRatePerKg;
  }
  if (patch.cityRetailRatePerKg !== undefined && Number.isFinite(patch.cityRetailRatePerKg)) {
    dbPatch.city_retail_rate_per_kg = patch.cityRetailRatePerKg;
  }
  if (patch.apmcFeePct !== undefined && Number.isFinite(patch.apmcFeePct)) {
    dbPatch.apmc_fee_pct = patch.apmcFeePct;
  }
  if (patch.soloTruckReferenceCost !== undefined && Number.isFinite(patch.soloTruckReferenceCost)) {
    dbPatch.solo_truck_reference_cost = patch.soloTruckReferenceCost;
  }

  const { error } = await db.from("truck_pools").update(dbPatch).eq("id", DEFAULT_POOL_ID);
  if (error) throw new Error(error.message);

  return getPoolStateAsync();
}

export async function assignFarmerToPoolAsync(
  farmerId: string,
  weightKg: number,
  grade: QualityGrade
): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  addedId: string;
  storageMode: StorageMode;
} | null> {
  const db = getSupabaseAdmin();
  if (!db) {
    const added = addExistingFarmerToPool(farmerId, weightKg, grade);
    return added ? { ...added, storageMode: "memory-demo" } : null;
  }

  if (!isNumericId(farmerId)) return null;

  const { data: farmer, error: fErr } = await db
    .from("farmers")
    .select("id, channel")
    .eq("id", farmerId)
    .maybeSingle();
  if (fErr) throw new Error(fErr.message);
  if (!farmer) return null;

  const addedId = `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { error } = await db.from("pool_entries").insert({
    id: addedId,
    pool_id: DEFAULT_POOL_ID,
    farmer_id: Number(farmer.id),
    weight_kg: Math.max(1, Math.round(weightKg)),
    grade: grade === "B" ? "B" : "A",
    joined_via: farmer.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp",
  });
  if (error) throw new Error(error.message);

  const pool = await getPoolStateAsync();
  return { ...pool, addedId };
}

interface DbMandiPriceRow {
  id: string;
  crop_id: CropId;
  market_slug: string;
  market_name: string;
  market_name_ml: string;
  distance_km: number;
  grade_a_rate: number | string;
  grade_b_rate: number | string;
  retail_rate: number | string;
  solo_truck_cost: number | string;
  apmc_fee_pct: number | string;
  source: string;
  market_date: string;
  fetched_at: string;
}

export async function getCachedMandiPricesAsync(
  cropId: CropId
): Promise<CropMarketSnapshot | null> {
  const db = getSupabaseAdmin();
  if (!db) return null;

  const { data, error } = await db
    .from("mandi_prices")
    .select("*")
    .eq("crop_id", cropId)
    .order("distance_km", { ascending: true });

  if (error || !data || data.length === 0) return null;

  const rows = data as DbMandiPriceRow[];
  const mandis: LiveMandiQuote[] = rows.map((row) => ({
    id: row.market_slug,
    name: row.market_name,
    nameMl: row.market_name_ml,
    distanceKm: Number(row.distance_km),
    gradeARatePerKg: Number(row.grade_a_rate),
    gradeBRatePerKg: Number(row.grade_b_rate),
    retailRatePerKg: Number(row.retail_rate),
    soloTruckCost: Number(row.solo_truck_cost),
    apmcFeePct: Number(row.apmc_fee_pct),
  }));

  const minWp = Math.min(...mandis.map((m) => m.gradeARatePerKg));
  const cityRetail = mandis[0]?.retailRatePerKg ?? Math.max(1, Math.round(minWp * 1.4));
  const freshest = rows.reduce((latest, row) =>
    row.fetched_at > latest.fetched_at ? row : latest
  );

  return {
    cropId,
    source: "supabase-cache",
    sourceLabel: `Supabase Cache (${freshest.market_date})`,
    marketDate: freshest.market_date,
    fetchedAt: freshest.fetched_at,
    localBrokerRatePerKg: Math.max(1, Math.min(minWp - 2, Math.round(minWp * 0.72))),
    cityRetailRatePerKg: cityRetail,
    mandis,
    totalMarketsParsed: mandis.length,
  };
}

export async function upsertMandiPricesAsync(snapshot: CropMarketSnapshot): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db || snapshot.mandis.length === 0) return;

  const seenIds = new Set<string>();
  const payload = snapshot.mandis
    .filter(
      (m) =>
        m.id &&
        Number.isFinite(m.gradeARatePerKg) &&
        m.gradeARatePerKg > 0 &&
        Number.isFinite(m.gradeBRatePerKg) &&
        m.gradeBRatePerKg > 0 &&
        Number.isFinite(m.retailRatePerKg) &&
        m.retailRatePerKg > 0
    )
    .map((m) => ({
      id: `${snapshot.cropId}:${m.id}`,
      crop_id: snapshot.cropId,
      market_slug: m.id,
      market_name: m.name,
      market_name_ml: m.nameMl,
      distance_km: Math.max(1, Math.round(m.distanceKm)),
      grade_a_rate: m.gradeARatePerKg,
      grade_b_rate: m.gradeBRatePerKg,
      retail_rate: m.retailRatePerKg,
      solo_truck_cost: Math.max(0, m.soloTruckCost),
      apmc_fee_pct: Math.min(25, Math.max(0, m.apmcFeePct)),
      source: snapshot.source,
      market_date: snapshot.marketDate,
      fetched_at: snapshot.fetchedAt,
    }))
    .filter((row) => {
      if (seenIds.has(row.id)) return false;
      seenIds.add(row.id);
      return true;
    });

  if (payload.length === 0) return;

  const { error } = await db.from("mandi_prices").upsert(payload, { onConflict: "id" });
  if (error) {
    console.warn("upsertMandiPricesAsync failed:", error.message);
  }
}

interface DbBillAuditRow {
  id: number | string;
  farmer_name: string;
  channel: FarmerChannel;
  weight_kg: number | string;
  agreed_rate_per_kg: number | string;
  commission_charged: number | string;
  moisture_cut_kg: number | string;
  handling_fees_charged: number | string;
  net_paid_by_buyer: number | string | null;
  commission_cap_pct: number | string;
  expected_fair_payout: number | string;
  actual_slip_payout: number | string;
  total_illegal_overcharge: number | string;
  verdict: "clean" | "overcharged";
  flags: AuditFlag[];
  created_at: string;
}

function mapBillAuditRow(row: DbBillAuditRow): BillAuditRecord {
  return {
    id: String(row.id),
    farmerName: row.farmer_name,
    channel: row.channel,
    weightKg: Number(row.weight_kg),
    agreedRatePerKg: Number(row.agreed_rate_per_kg),
    commissionCharged: Number(row.commission_charged),
    moistureCutKg: Number(row.moisture_cut_kg),
    handlingFeesCharged: Number(row.handling_fees_charged),
    netPaidByBuyer: row.net_paid_by_buyer == null ? undefined : Number(row.net_paid_by_buyer),
    commissionCapPct: Number(row.commission_cap_pct),
    expectedFairPayout: Number(row.expected_fair_payout),
    actualSlipPayout: Number(row.actual_slip_payout),
    totalIllegalOvercharge: Number(row.total_illegal_overcharge),
    verdict: row.verdict,
    flags: Array.isArray(row.flags) ? row.flags : [],
    createdAt: row.created_at,
  };
}

function summarizeAudits(audits: BillAuditRecord[]): BillAuditSummary {
  return {
    totalAudits: audits.length,
    overchargedCount: audits.filter((a) => a.verdict === "overcharged").length,
    totalOverchargesFlaggedInr: Math.round(
      audits.reduce((sum, a) => sum + a.totalIllegalOvercharge, 0)
    ),
  };
}

export async function listBillAuditsAsync(): Promise<{
  audits: BillAuditRecord[];
  summary: BillAuditSummary;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...listBillAudits(), storageMode: "memory-demo" };
  }

  const [recentRes, summaryRes] = await Promise.all([
    db
      .from("bill_audits")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("bill_audits")
      .select("verdict, total_illegal_overcharge"),
  ]);

  if (recentRes.error) throw new Error(recentRes.error.message);
  if (summaryRes.error) throw new Error(summaryRes.error.message);

  const audits = ((recentRes.data ?? []) as DbBillAuditRow[]).map(mapBillAuditRow);
  const allRows = (summaryRes.data ?? []) as Array<{
    verdict: "clean" | "overcharged";
    total_illegal_overcharge: number | string;
  }>;
  const summary: BillAuditSummary =
    allRows.length > 0
      ? {
          totalAudits: allRows.length,
          overchargedCount: allRows.filter((a) => a.verdict === "overcharged").length,
          totalOverchargesFlaggedInr: Math.round(
            allRows.reduce((sum, a) => sum + Number(a.total_illegal_overcharge || 0), 0)
          ),
        }
      : summarizeAudits(audits);

  return {
    audits,
    summary,
    storageMode: "supabase",
  };
}

export async function saveBillAuditAsync(
  input: BillAuditInput & { farmerName?: string; channel?: FarmerChannel }
): Promise<{
  audit: BillAuditRecord;
  result: BillAuditResult;
  audits: BillAuditRecord[];
  summary: BillAuditSummary;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...saveBillAudit(input), storageMode: "memory-demo" };
  }

  const result = auditBuyerBill(input);
  const { data, error } = await db
    .from("bill_audits")
    .insert({
      farmer_name: (input.farmerName || "Village Farmer").trim().slice(0, 60),
      channel: input.channel === "whatsapp" ? "whatsapp" : "krishibhavan-walkin",
      weight_kg: input.weightKg,
      agreed_rate_per_kg: input.agreedRatePerKg,
      commission_charged: input.commissionCharged,
      moisture_cut_kg: input.moistureCutKg,
      handling_fees_charged: input.handlingFeesCharged,
      net_paid_by_buyer: input.netPaidByBuyer ?? null,
      commission_cap_pct: result.commissionCapPct,
      expected_fair_payout: result.expectedFairPayout,
      actual_slip_payout: result.actualSlipPayout,
      total_illegal_overcharge: result.totalIllegalOvercharge,
      verdict: result.verdict,
      flags: result.flags,
    })
    .select("*")
    .single();

  if (error || !data) throw new Error(error?.message ?? "Failed to save bill audit");

  const audit = mapBillAuditRow(data as DbBillAuditRow);
  const list = await listBillAuditsAsync();
  return { audit, result, audits: list.audits, summary: list.summary, storageMode: "supabase" };
}

export async function resetPoolAsync(): Promise<{
  config: TruckPoolConfig;
  result: TruckPoolResult;
  storageMode: StorageMode;
}> {
  const db = getSupabaseAdmin();
  if (!db) {
    return { ...resetPoolState(), storageMode: "memory-demo" };
  }

  // Reset all pool settings back to the canonical tomato benchmark
  const { error } = await db
    .from("truck_pools")
    .update({
      crop_id: DEFAULT_TOMATO_POOL.cropId,
      target_mandi_name: DEFAULT_TOMATO_POOL.targetMandiName,
      target_mandi_name_ml: DEFAULT_TOMATO_POOL.targetMandiNameMl,
      window_hours: DEFAULT_TOMATO_POOL.windowHours,
      selected_bid_id: DEFAULT_TOMATO_POOL.selectedBidId,
      grade_a_rate_per_kg: DEFAULT_TOMATO_POOL.gradeARatePerKg,
      grade_b_rate_per_kg: DEFAULT_TOMATO_POOL.gradeBRatePerKg,
      local_broker_rate_per_kg: DEFAULT_TOMATO_POOL.localBrokerRatePerKg,
      city_retail_rate_per_kg: DEFAULT_TOMATO_POOL.cityRetailRatePerKg,
      apmc_fee_pct: DEFAULT_TOMATO_POOL.apmcFeePct,
      solo_truck_reference_cost: DEFAULT_TOMATO_POOL.soloTruckReferenceCost,
      updated_at: new Date().toISOString(),
    })
    .eq("id", DEFAULT_POOL_ID);
  if (error) throw new Error(error.message);

  return getPoolStateAsync();
}

export async function getBotSessionAsync(phone: string): Promise<BotSession> {
  const db = getSupabaseAdmin();
  if (!db) {
    return getBotSession(phone);
  }

  const key = hashPhone(phone);
  const { data, error } = await db
    .from("whatsapp_sessions")
    .select("language, flow, session_data")
    .eq("phone_hash", key)
    .maybeSingle();

  if (error) {
    console.warn("getBotSessionAsync failed:", error.message);
  }

  if (!data) {
    return { language: "en", flow: "idle" };
  }

  const rawFlow = String(data.flow ?? "idle") as BotFlow;
  const extra = (data.session_data ?? {}) as Omit<BotSession, "language" | "flow">;
  return {
    language: data.language === "ml" ? "ml" : "en",
    flow: VALID_BOT_FLOWS.has(rawFlow) ? rawFlow : "idle",
    ...extra,
  };
}

export async function setBotSessionAsync(phone: string, session: BotSession): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) {
    setBotSession(phone, session);
    return;
  }

  const { language, flow, ...rest } = session;
  const { error } = await db.from("whatsapp_sessions").upsert({
    phone_hash: hashPhone(phone),
    language: language === "ml" ? "ml" : "en",
    flow: VALID_BOT_FLOWS.has(flow) ? flow : "idle",
    session_data: rest,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.warn("setBotSessionAsync failed:", error.message);
  }
}

export async function resetBotSessionAsync(phone: string, keepLang?: Language): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) {
    if (keepLang) {
      setBotSession(phone, { language: keepLang, flow: "idle" });
    } else {
      resetBotSession(phone);
    }
    return;
  }
  const current = await getBotSessionAsync(phone);
  await setBotSessionAsync(phone, {
    language: keepLang ?? current.language,
    flow: "idle",
  });
}
