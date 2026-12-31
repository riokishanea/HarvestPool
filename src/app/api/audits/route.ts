import { NextResponse } from "next/server";
import { listBillAuditsAsync, saveBillAuditAsync } from "@/lib/db/repository";
import type { FarmerChannel } from "@/types/harvestpool";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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

export async function GET() {
  try {
    return NextResponse.json(await listBillAuditsAsync());
  } catch (err) {
    console.error("GET /api/audits failed:", err);
    return NextResponse.json({ error: "Failed to load bill audits" }, { status: 500 });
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

  const weightKg = boundedNumber(body.weightKg, 1, 50000);
  const agreedRatePerKg = boundedNumber(body.agreedRatePerKg, 1, 1000);
  const commissionCharged = boundedNumber(body.commissionCharged ?? 0, 0, 1000000);
  const moistureCutKg = boundedNumber(body.moistureCutKg ?? 0, 0, 50000);
  const handlingFeesCharged = boundedNumber(body.handlingFeesCharged ?? 0, 0, 1000000);
  const commissionCapPct = boundedNumber(body.commissionCapPct ?? 2, 0, 25);

  if (
    weightKg === null ||
    agreedRatePerKg === null ||
    commissionCharged === null ||
    moistureCutKg === null ||
    handlingFeesCharged === null ||
    commissionCapPct === null
  ) {
    return NextResponse.json(
      { error: "Invalid audit numeric fields" },
      { status: 400 }
    );
  }

  let netPaidByBuyer: number | undefined;
  if (
    body.netPaidByBuyer !== undefined &&
    body.netPaidByBuyer !== null &&
    body.netPaidByBuyer !== ""
  ) {
    const parsed = boundedNumber(body.netPaidByBuyer, 0, 100000000);
    if (parsed === null) {
      return NextResponse.json({ error: "Invalid netPaidByBuyer" }, { status: 400 });
    }
    netPaidByBuyer = parsed;
  }

  const farmerName =
    typeof body.farmerName === "string" && body.farmerName.trim()
      ? body.farmerName.trim().slice(0, 60)
      : "Village Farmer";
  const channel: FarmerChannel =
    body.channel === "whatsapp" ? "whatsapp" : "krishibhavan-walkin";

  try {
    const saved = await saveBillAuditAsync({
      farmerName,
      channel,
      weightKg,
      agreedRatePerKg,
      commissionCharged,
      moistureCutKg,
      handlingFeesCharged,
      netPaidByBuyer,
      commissionCapPct,
    });
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    console.error("POST /api/audits failed:", err);
    return NextResponse.json({ error: "Failed to save bill audit" }, { status: 500 });
  }
}
