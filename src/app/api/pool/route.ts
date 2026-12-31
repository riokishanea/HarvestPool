import { NextResponse } from "next/server";
import {
  addFarmerToPool,
  addTruckBid,
  getPoolState,
  removeFarmerFromPool,
  resetPoolState,
  selectTruckBid,
  updateFarmerInPool,
  updatePoolConfig,
} from "@/lib/store/pool-store";
import type {
  FarmerChannel,
  QualityGrade,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return "Hidden";
  return `+91 ••••• ${digits.slice(-5)}`;
}

function sanitizePublicPool(state: {
  config: TruckPoolConfig;
  result: TruckPoolResult;
}) {
  return {
    config: {
      ...state.config,
      entries: state.config.entries.map((e) => ({
        ...e,
        phone: maskPhone(e.phone),
      })),
    },
    result: {
      ...state.result,
      slips: state.result.slips.map((s) => ({
        ...s,
        phone: maskPhone(s.phone),
      })),
    },
  };
}

function boundedPositive(value: unknown, min: number, max: number): number | null {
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
  return NextResponse.json(sanitizePublicPool(getPoolState()));
}

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = String(body.action || "");

  switch (action) {
    case "add_farmer":
    case "add": {
      const f = (body.farmer ?? {}) as Record<string, unknown>;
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
      const state = addFarmerToPool({
        name: cleanStr(f.name, "Village Farmer", 60),
        phone: maskPhone(cleanStr(f.phone, "+91 98470 00000", 24)),
        village: cleanStr(f.village, "Kuttippuram", 50),
        weightKg,
        grade,
        channel,
      });
      return NextResponse.json(sanitizePublicPool(state));
    }

    case "update_farmer": {
      const id = cleanStr(body.id, "", 60);
      const patch = (body.patch ?? {}) as Record<string, unknown>;
      if (!id) {
        return NextResponse.json({ error: "Farmer id required" }, { status: 400 });
      }
      const current = getPoolState();
      if (!current.config.entries.some((e) => e.id === id)) {
        return NextResponse.json({ error: "Farmer not found" }, { status: 404 });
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
      const state = updateFarmerInPool(id, {
        name: typeof patch.name === "string" ? cleanStr(patch.name, "", 60) : undefined,
        village:
          typeof patch.village === "string" ? cleanStr(patch.village, "", 50) : undefined,
        weightKg: nextWeight,
        grade: patch.grade === "A" || patch.grade === "B" ? patch.grade : undefined,
        channel:
          patch.channel === "whatsapp" || patch.channel === "krishibhavan-walkin"
            ? patch.channel
            : undefined,
      });
      return NextResponse.json(sanitizePublicPool(state));
    }

    case "remove_farmer":
    case "remove": {
      const id = cleanStr(body.id, "", 60);
      const current = getPoolState();
      if (!id || !current.config.entries.some((e) => e.id === id)) {
        return NextResponse.json({ error: "Farmer not found" }, { status: 404 });
      }
      return NextResponse.json(sanitizePublicPool(removeFarmerFromPool(id)));
    }

    case "select_bid": {
      const bidId = cleanStr(body.bidId, "", 60);
      const current = getPoolState();
      if (!bidId || !current.config.bids.some((b) => b.id === bidId)) {
        return NextResponse.json({ error: "Truck bid not found" }, { status: 404 });
      }
      return NextResponse.json(sanitizePublicPool(selectTruckBid(bidId)));
    }

    case "add_bid": {
      const b = (body.bid ?? {}) as Record<string, unknown>;
      const capacityKg = boundedPositive(b.capacityKg, 100, 25000);
      const quotedHireCost = boundedPositive(b.quotedHireCost, 100, 100000);
      if (capacityKg === null || quotedHireCost === null) {
        return NextResponse.json(
          { error: "capacityKg (100–25000) and quotedHireCost (100–100000) are required" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        sanitizePublicPool(
          addTruckBid({
            operatorName: cleanStr(b.operatorName, "Local Carrier", 60),
            vehicleName: cleanStr(b.vehicleName, "Truck", 50),
            capacityKg,
            quotedHireCost,
            etaLabel: cleanStr(b.etaLabel, "Tomorrow 6:00 AM", 40),
            contactPhone: maskPhone(cleanStr(b.contactPhone, "+91 98470 55199", 24)),
          })
        )
      );
    }

    case "update_pool":
    case "update": {
      const patch = (body.patch ?? {}) as Record<string, unknown>;
      const nextPatch: Parameters<typeof updatePoolConfig>[0] = {};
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
      if (patch.apmcFeePct !== undefined) {
        const v = boundedPositive(patch.apmcFeePct, 0, 25);
        if (v === null) return NextResponse.json({ error: "apmcFeePct must be 0–25" }, { status: 400 });
        nextPatch.apmcFeePct = v;
      }
      return NextResponse.json(sanitizePublicPool(updatePoolConfig(nextPatch)));
    }

    case "reset": {
      return NextResponse.json(sanitizePublicPool(resetPoolState()));
    }

    default:
      return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  }
}
