import { NextResponse } from "next/server";
import { CROP_ORDER } from "@/constants/crops-and-mandis";
import { updatePoolAsync } from "@/lib/db/repository";
import { getLiveMarketSnapshot } from "@/lib/market/vfpck";
import type { CropId, CropMarketSnapshot } from "@/types/harvestpool";

function isCropId(val: string | null | undefined): val is CropId {
  return typeof val === "string" && CROP_ORDER.includes(val as CropId);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function positiveNum(value: unknown, min = 1, max = 1000): number | null {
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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const cropParam = (searchParams.get("crop") || "tomato").toLowerCase();
    const forceRefresh = searchParams.get("refresh") === "1";

    if (cropParam === "all") {
      const entries = await Promise.all(
        CROP_ORDER.map(async (cropId) => [
          cropId,
          await getLiveMarketSnapshot(cropId, { forceRefresh }),
        ] as const)
      );
      const snapshots = Object.fromEntries(entries) as Record<CropId, CropMarketSnapshot>;
      return NextResponse.json({ snapshots });
    }

    if (!isCropId(cropParam)) {
      return NextResponse.json(
        { error: `Invalid crop. Expected one of: ${CROP_ORDER.join(", ")}, all` },
        { status: 400 }
      );
    }

    const snapshot = await getLiveMarketSnapshot(cropParam, { forceRefresh });
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error("GET /api/market-rates failed:", err);
    return NextResponse.json({ error: "Failed to fetch live market rates" }, { status: 500 });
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

  if (body.action !== "apply_to_pool") {
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  }

  const cropId = typeof body.cropId === "string" ? body.cropId.toLowerCase() : "tomato";
  if (!isCropId(cropId)) {
    return NextResponse.json({ error: "Invalid cropId" }, { status: 400 });
  }

  const mandiId = typeof body.mandiId === "string" ? body.mandiId.trim() : "";

  try {
    const snapshot = await getLiveMarketSnapshot(cropId);
    const chosenMandi =
      snapshot.mandis.find((m) => m.id === mandiId) ?? snapshot.mandis[0];
    if (!chosenMandi) {
      return NextResponse.json({ error: "No mandi rates available" }, { status: 503 });
    }

    const gradeARatePerKg =
      body.gradeARatePerKg !== undefined
        ? positiveNum(body.gradeARatePerKg)
        : chosenMandi.gradeARatePerKg;
    const gradeBRatePerKg =
      body.gradeBRatePerKg !== undefined
        ? positiveNum(body.gradeBRatePerKg)
        : chosenMandi.gradeBRatePerKg;
    const localBrokerRatePerKg =
      body.localBrokerRatePerKg !== undefined
        ? positiveNum(body.localBrokerRatePerKg)
        : snapshot.localBrokerRatePerKg;
    const cityRetailRatePerKg =
      body.cityRetailRatePerKg !== undefined
        ? positiveNum(body.cityRetailRatePerKg)
        : chosenMandi.retailRatePerKg ?? snapshot.cityRetailRatePerKg;

    if (
      gradeARatePerKg === null ||
      gradeBRatePerKg === null ||
      localBrokerRatePerKg === null ||
      cityRetailRatePerKg === null
    ) {
      return NextResponse.json({ error: "Rates must be between 1 and 1000" }, { status: 400 });
    }

    const targetMandiName =
      typeof body.targetMandiName === "string" && body.targetMandiName.trim()
        ? body.targetMandiName.trim().slice(0, 60)
        : chosenMandi.name;
    const targetMandiNameMl =
      typeof body.targetMandiNameMl === "string" && body.targetMandiNameMl.trim()
        ? body.targetMandiNameMl.trim().slice(0, 80)
        : chosenMandi.nameMl;

    const pool = await updatePoolAsync({
      cropId,
      targetMandiName,
      targetMandiNameMl,
      gradeARatePerKg,
      gradeBRatePerKg,
      localBrokerRatePerKg,
      cityRetailRatePerKg,
      apmcFeePct: chosenMandi.apmcFeePct,
      soloTruckReferenceCost: chosenMandi.soloTruckCost,
    });

    return NextResponse.json({ ...pool, snapshot });
  } catch (err) {
    console.error("POST /api/market-rates failed:", err);
    return NextResponse.json({ error: "Failed to apply live rate to pool" }, { status: 500 });
  }
}
