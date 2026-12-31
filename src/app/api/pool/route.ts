import { NextResponse } from "next/server";
import { CROP_ORDER } from "@/constants/crops-and-mandis";
import {
  addBidAsync,
  addLotToPoolAsync,
  assignFarmerToPoolAsync,
  getPoolStateAsync,
  removeLotFromPoolAsync,
  resetPoolAsync,
  selectBidAsync,
  updateLotInPoolAsync,
  updatePoolAsync,
} from "@/lib/db/repository";
import type { CropId, FarmerChannel, QualityGrade } from "@/types/harvestpool";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function boundedPositive(value: unknown, min: number, max: number): number | null {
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

function cleanStr(value: unknown, fallback: string, maxLen = 80): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || fallback;
}

export async function GET() {
  try {
    return NextResponse.json(await getPoolStateAsync());
  } catch (err) {
    console.error("GET /api/pool failed:", err);
    return NextResponse.json({ error: "Failed to load pool" }, { status: 500 });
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

  const action = String(body.action || "");

  try {
    switch (action) {
      case "add_farmer":
      case "add": {
        const f = isPlainObject(body.farmer) ? body.farmer : {};
        const weightKg = boundedPositive(f.weightKg, 1, 10000);
        if (weightKg === null) {
          return NextResponse.json(
            { error: "weightKg must be between 1 and 10,000" },
            { status: 400 }
          );
        }
        const grade: QualityGrade = f.grade === "B" ? "B" : "A";
        const channel: FarmerChannel =
          f.channel === "krishibhavan-walkin" ? "krishibhavan-walkin" : "whatsapp";
        const state = await addLotToPoolAsync({
          name: cleanStr(f.name, "Village Farmer", 60),
          phone: cleanStr(f.phone, "+91 98470 00000", 24),
          village: cleanStr(f.village, "Kuttippuram", 50),
          weightKg,
          grade,
          channel,
        });
        return NextResponse.json(state);
      }

      case "assign_farmer": {
        const farmerId = cleanStr(body.farmerId, "", 60);
        const weightKg = boundedPositive(body.weightKg, 1, 10000);
        if (!farmerId || weightKg === null) {
          return NextResponse.json(
            { error: "farmerId and weightKg (1–10,000) are required" },
            { status: 400 }
          );
        }
        const grade: QualityGrade = body.grade === "B" ? "B" : "A";
        const state = await assignFarmerToPoolAsync(farmerId, weightKg, grade);
        if (!state) {
          return NextResponse.json({ error: "Farmer not found" }, { status: 404 });
        }
        return NextResponse.json(state);
      }

      case "update_farmer": {
        const id = cleanStr(body.id, "", 60);
        const patch = isPlainObject(body.patch) ? body.patch : {};
        if (!id) {
          return NextResponse.json({ error: "Entry id required" }, { status: 400 });
        }
        let nextWeight: number | undefined;
        if (patch.weightKg !== undefined) {
          const parsed = boundedPositive(patch.weightKg, 1, 10000);
          if (parsed === null) {
            return NextResponse.json(
              { error: "weightKg must be between 1 and 10,000" },
              { status: 400 }
            );
          }
          nextWeight = parsed;
        }
        const state = await updateLotInPoolAsync(id, {
          weightKg: nextWeight,
          grade: patch.grade === "A" || patch.grade === "B" ? patch.grade : undefined,
          channel:
            patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin"
              ? patch.channel
              : undefined,
        });
        if (!state) {
          return NextResponse.json({ error: "Entry not found" }, { status: 404 });
        }
        return NextResponse.json(state);
      }

      case "remove_farmer":
      case "remove": {
        const id = cleanStr(body.id, "", 60);
        if (!id) {
          return NextResponse.json({ error: "Entry id required" }, { status: 400 });
        }
        const state = await removeLotFromPoolAsync(id);
        if (!state) {
          return NextResponse.json({ error: "Entry not found" }, { status: 404 });
        }
        return NextResponse.json(state);
      }

      case "select_bid": {
        const bidId = cleanStr(body.bidId, "", 60);
        if (!bidId) {
          return NextResponse.json({ error: "bidId required" }, { status: 400 });
        }
        const state = await selectBidAsync(bidId);
        if (!state) {
          return NextResponse.json({ error: "Truck bid not found" }, { status: 404 });
        }
        return NextResponse.json(state);
      }

      case "add_bid": {
        const b = isPlainObject(body.bid) ? body.bid : {};
        const capacityKg = boundedPositive(b.capacityKg, 100, 25000);
        const quotedHireCost = boundedPositive(b.quotedHireCost, 100, 100000);
        if (capacityKg === null || quotedHireCost === null) {
          return NextResponse.json(
            { error: "capacityKg (100–25000) and quotedHireCost (100–100000) are required" },
            { status: 400 }
          );
        }
        return NextResponse.json(
          await addBidAsync({
            operatorName: cleanStr(b.operatorName, "Local Carrier", 60),
            vehicleName: cleanStr(b.vehicleName, "Truck", 50),
            capacityKg,
            quotedHireCost,
            etaLabel: cleanStr(b.etaLabel, "Tomorrow 6:00 AM", 40),
            contactPhone: cleanStr(b.contactPhone, "+91 98470 55199", 24),
          })
        );
      }

      case "update_pool":
      case "update": {
        const patch = isPlainObject(body.patch) ? body.patch : {};
        const nextPatch: Parameters<typeof updatePoolAsync>[0] = {};
        if (typeof patch.cropId === "string" && CROP_ORDER.includes(patch.cropId as CropId)) {
          nextPatch.cropId = patch.cropId as CropId;
        }
        if (typeof patch.targetMandiName === "string") {
          nextPatch.targetMandiName = cleanStr(patch.targetMandiName, "Ernakulam Market", 60);
        }
        if (typeof patch.targetMandiNameMl === "string") {
          nextPatch.targetMandiNameMl = cleanStr(patch.targetMandiNameMl, "എറണാകുളം മാർക്കറ്റ്", 80);
        }
        if (patch.windowHours !== undefined) {
          const v = boundedPositive(patch.windowHours, 1, 168);
          if (v === null) return NextResponse.json({ error: "Invalid windowHours" }, { status: 400 });
          nextPatch.windowHours = v;
        }
        if (patch.gradeARatePerKg !== undefined) {
          const v = boundedPositive(patch.gradeARatePerKg, 1, 1000);
          if (v === null) return NextResponse.json({ error: "Invalid gradeARatePerKg" }, { status: 400 });
          nextPatch.gradeARatePerKg = v;
        }
        if (patch.gradeBRatePerKg !== undefined) {
          const v = boundedPositive(patch.gradeBRatePerKg, 1, 1000);
          if (v === null) return NextResponse.json({ error: "Invalid gradeBRatePerKg" }, { status: 400 });
          nextPatch.gradeBRatePerKg = v;
        }
        if (patch.localBrokerRatePerKg !== undefined) {
          const v = boundedPositive(patch.localBrokerRatePerKg, 1, 1000);
          if (v === null) return NextResponse.json({ error: "Invalid localBrokerRatePerKg" }, { status: 400 });
          nextPatch.localBrokerRatePerKg = v;
        }
        if (patch.cityRetailRatePerKg !== undefined) {
          const v = boundedPositive(patch.cityRetailRatePerKg, 1, 1000);
          if (v === null) return NextResponse.json({ error: "Invalid cityRetailRatePerKg" }, { status: 400 });
          nextPatch.cityRetailRatePerKg = v;
        }
        if (patch.apmcFeePct !== undefined) {
          const v = boundedPositive(patch.apmcFeePct, 0, 25);
          if (v === null) return NextResponse.json({ error: "apmcFeePct must be 0–25" }, { status: 400 });
          nextPatch.apmcFeePct = v;
        }
        return NextResponse.json(await updatePoolAsync(nextPatch));
      }

      case "reset": {
        return NextResponse.json(await resetPoolAsync());
      }

      default:
        return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
    }
  } catch (err) {
    console.error("POST /api/pool failed:", err);
    return NextResponse.json({ error: "Database operation failed" }, { status: 500 });
  }
}
