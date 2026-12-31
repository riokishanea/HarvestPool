import { NextResponse } from "next/server";
import { CROP_ORDER } from "@/constants/crops-and-mandis";
import {
  createFarmerAsync,
  deleteFarmerAsync,
  listFarmersAsync,
  updateFarmerAsync,
} from "@/lib/db/repository";
import type { CropId, FarmerChannel, QualityGrade } from "@/types/harvestpool";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanStr(value: unknown, fallback: string, maxLen = 80): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || fallback;
}

function boundedNumber(value: unknown, min: number, max: number): number | null {
  if (
    value === null ||
    value === undefined ||
    typeof value === "boolean" ||
    Array.isArray(value) ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function parseCropId(value: unknown): CropId | undefined {
  if (typeof value !== "string") return undefined;
  return CROP_ORDER.includes(value as CropId) ? (value as CropId) : undefined;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") ?? undefined;
    const rawChannel = searchParams.get("channel");
    const channel: "all" | FarmerChannel =
      rawChannel === "whatsapp" || rawChannel === "krishibhavan-walkin" ? rawChannel : "all";

    const data = await listFarmersAsync({ search, channel });
    return NextResponse.json(data);
  } catch (err) {
    console.error("GET /api/farmers failed:", err);
    return NextResponse.json({ error: "Failed to load farmers" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await request.json();
    if (!isPlainObject(parsed)) {
      return NextResponse.json({ error: "JSON body must be an object" }, { status: 400 });
    }
    body = parsed;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const name = cleanStr(body.name, "", 60);
  if (!name) {
    return NextResponse.json({ error: "Farmer name is required" }, { status: 400 });
  }

  const landAcres =
    body.landAcres === undefined ? 1.5 : boundedNumber(body.landAcres, 0.1, 500);
  if (landAcres === null) {
    return NextResponse.json(
      { error: "landAcres must be between 0.1 and 500" },
      { status: 400 }
    );
  }

  let weightKg: number | undefined;
  if (body.weightKg !== undefined && body.weightKg !== null && body.weightKg !== "") {
    const parsed = boundedNumber(body.weightKg, 1, 10000);
    if (parsed === null) {
      return NextResponse.json(
        { error: "weightKg must be between 1 and 10,000" },
        { status: 400 }
      );
    }
    weightKg = parsed;
  }

  const channel: FarmerChannel =
    body.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp";
  const grade: QualityGrade = body.grade === "B" ? "B" : "A";

  try {
    const created = await createFarmerAsync({
      name,
      phone: cleanStr(body.phone, "+91 98470 00000", 24),
      village: cleanStr(body.village, "Kuttippuram", 50),
      panchayat: cleanStr(body.panchayat, "Kuttippuram Krishi Bhavan", 80),
      primaryCrop: parseCropId(body.primaryCrop) ?? "tomato",
      landAcres,
      channel,
      weightKg,
      grade,
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("POST /api/farmers failed:", err);
    return NextResponse.json({ error: "Failed to create farmer" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await request.json();
    if (!isPlainObject(parsed)) {
      return NextResponse.json({ error: "JSON body must be an object" }, { status: 400 });
    }
    body = parsed;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const id = cleanStr(body.id, "", 60);
  if (!id) {
    return NextResponse.json({ error: "Farmer id is required" }, { status: 400 });
  }

  const patch: Parameters<typeof updateFarmerAsync>[1] = {};
  if (typeof body.name === "string") {
    const nextName = cleanStr(body.name, "", 60);
    if (nextName) patch.name = nextName;
  }
  if (typeof body.village === "string") {
    const nextVillage = cleanStr(body.village, "", 50);
    if (nextVillage) patch.village = nextVillage;
  }
  const crop = parseCropId(body.primaryCrop);
  if (crop) patch.primaryCrop = crop;
  if (body.landAcres !== undefined) {
    const v = boundedNumber(body.landAcres, 0.1, 500);
    if (v === null) {
      return NextResponse.json({ error: "Invalid landAcres" }, { status: 400 });
    }
    patch.landAcres = v;
  }
  if (body.channel === "whatsapp" || body.channel === "krishibhavan-walkin") {
    patch.channel = body.channel;
  }
  if (body.weightKg !== undefined) {
    const v = boundedNumber(body.weightKg, 1, 10000);
    if (v === null) {
      return NextResponse.json({ error: "weightKg must be 1–10,000" }, { status: 400 });
    }
    patch.weightKg = v;
  }
  if (body.grade === "A" || body.grade === "B") patch.grade = body.grade;

  try {
    const updated = await updateFarmerAsync(id, patch);
    if (!updated) {
      return NextResponse.json({ error: "Farmer not found" }, { status: 404 });
    }
    return NextResponse.json(updated);
  } catch (err) {
    console.error("PATCH /api/farmers failed:", err);
    return NextResponse.json({ error: "Failed to update farmer" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  let id = cleanStr(searchParams.get("id"), "", 60);

  if (!id) {
    try {
      const parsed: unknown = await request.json();
      if (isPlainObject(parsed)) {
        id = cleanStr(parsed.id, "", 60);
      }
    } catch {
      // No body
    }
  }

  if (!id) {
    return NextResponse.json({ error: "Farmer id is required" }, { status: 400 });
  }

  try {
    const deleted = await deleteFarmerAsync(id);
    if (!deleted) {
      return NextResponse.json({ error: "Farmer not found" }, { status: 404 });
    }
    return NextResponse.json(deleted);
  } catch (err) {
    console.error("DELETE /api/farmers failed:", err);
    return NextResponse.json({ error: "Failed to delete farmer" }, { status: 500 });
  }
}
