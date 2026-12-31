import { beforeEach, describe, expect, it } from "vitest";
import { BILL_AUDIT_PRESETS } from "@/constants/apmc-rules";
import { CROP_PRESETS, DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { auditBuyerBill } from "@/lib/finance/auditor";
import { calculateBreakeven } from "@/lib/finance/breakeven";
import { evaluateMarketPulse } from "@/lib/finance/market-pulse";
import { calculateTruckPool, evaluateTruckBids } from "@/lib/finance/truck-pool";
import { resetPoolState } from "@/lib/store/pool-store";
import {
  createFarmerAsync,
  deleteFarmerAsync,
  getPoolStateAsync,
  listBillAuditsAsync,
  listFarmersAsync,
  saveBillAuditAsync,
  updateFarmerAsync,
} from "@/lib/db/repository";
import { hashPhone, maskPhone } from "@/lib/db/supabase";
import { parseVfpckHtml } from "@/lib/market/vfpck";
import {
  buildInlineKeyboard,
  normalizeTelegramCommand,
  whatsappMarkdownToTelegramHtml,
} from "@/lib/telegram/format";
import {
  buildTwiMLResponse,
  escapeXml,
  formatWhatsAppPlainTextReply,
  processWhatsAppMessage,
  processWhatsAppMessageAsync,
} from "@/lib/whatsapp/bot-engine";

beforeEach(() => {
  resetPoolState();
});

describe("Report worked example — 400 kg Tomatoes", () => {
  it("reproduces exact broker, solo, pooled freight, net payout, and +₹4,787 extra profit", () => {
    const poolResult = calculateTruckPool(DEFAULT_TOMATO_POOL);
    expect(poolResult.totalWeightKg).toBe(2515);
    expect(poolResult.pooledFreightPerKg).toBeCloseTo(1.39, 2);

    const ramesh = poolResult.slips.find((s) => s.entryId === "f-ramesh");
    expect(ramesh).toBeDefined();
    expect(ramesh!.grossPayout).toBe(12800);
    expect(ramesh!.localBrokerEquivalent).toBe(7200);
    expect(ramesh!.soloNetEquivalent).toBe(9300);
    expect(Math.round(ramesh!.netPayout)).toBe(11987);
    expect(Math.round(ramesh!.extraProfitVsBroker)).toBe(4787);

    const pulse = evaluateMarketPulse({
      cropId: "tomato",
      yieldKg: 400,
      grade: "A",
      localBrokerRatePerKg: 18,
      cityRetailRatePerKg: 60,
      mandis: CROP_PRESETS.tomato.mandis,
      pooledFreightPerKg: poolResult.pooledFreightPerKg,
    });
    expect(pulse.netBestMandi.id).toBe("ernakulam");
    expect(pulse.workedComparison.localBrokerNet).toBe(7200);
    expect(pulse.workedComparison.soloBestNet).toBe(9300);
    expect(Math.round(pulse.workedComparison.pooledBestNet)).toBe(11987);
    expect(Math.round(pulse.workedComparison.extraProfitVsBroker)).toBe(4787);
  });
});

describe("Breakeven calculator", () => {
  it("computes traffic-light thresholds accurately", () => {
    const base = {
      cropId: "tomato" as const,
      yieldKg: 400,
      seeds: 1200,
      fertilizer: 1900,
      labor: 2600,
      other: 1100, // total 6800 -> floor 17.00/kg
      bestMandiRatePerKg: 32,
      cityRetailRatePerKg: 60,
    };

    const red = calculateBreakeven({ ...base, localBrokerRatePerKg: 15 });
    expect(red.breakevenPerKg).toBe(17);
    expect(red.trafficLight).toBe("red");

    const amber = calculateBreakeven({ ...base, localBrokerRatePerKg: 18 });
    expect(amber.trafficLight).toBe("amber");
    expect(amber.farmerShareAtBrokerPct).toBeCloseTo(30, 1);

    const green = calculateBreakeven({ ...base, localBrokerRatePerKg: 25 });
    expect(green.trafficLight).toBe("green");
  });

  it("guards against zero and negative inputs without NaN/Infinity", () => {
    const result = calculateBreakeven({
      cropId: "tomato",
      yieldKg: 0,
      seeds: -100,
      fertilizer: 0,
      labor: 0,
      other: 0,
      localBrokerRatePerKg: 0,
      bestMandiRatePerKg: 0,
      cityRetailRatePerKg: 0,
    });
    expect(Number.isFinite(result.breakevenPerKg)).toBe(true);
    expect(Number.isFinite(result.farmerShareAtBrokerPct)).toBe(true);
    expect(result.totalCost).toBe(0);
    expect(result.trafficLight).toBe("red");
  });
});

describe("Truck bidding & pool invariants", () => {
  it("selects lowest fitting bid and flags undersized vehicles", () => {
    const evals = evaluateTruckBids(DEFAULT_TOMATO_POOL.bids, 2515);
    const eicher3500 = evals.find((e) => e.bid.id === "bid-eicher-3500");
    const greenline4200 = evals.find((e) => e.bid.id === "bid-greenline-4200");
    const bolero2400 = evals.find((e) => e.bid.id === "bid-bolero-2400");

    expect(eicher3500?.isLowestFitting).toBe(true);
    expect(eicher3500?.fitsCurrentLoad).toBe(true);
    expect(eicher3500?.savingsVsHighestBid).toBe(700);
    expect(greenline4200?.isLowestFitting).toBe(false);
    expect(bolero2400?.fitsCurrentLoad).toBe(false);
    expect(bolero2400?.overflowKg).toBe(1015);
  });

  it("conserves allocated freight and separates Grade A vs Grade B pricing", () => {
    const result = calculateTruckPool(DEFAULT_TOMATO_POOL);
    const freightSum = result.slips.reduce((sum, s) => sum + s.freightShare, 0);
    expect(Math.abs(freightSum - DEFAULT_TOMATO_POOL.truckHireCost)).toBeLessThan(0.01);

    const gradeA = result.slips.find((s) => s.grade === "A")!;
    const gradeB = result.slips.find((s) => s.grade === "B")!;
    expect(gradeA.ratePerKg).toBe(32);
    expect(gradeB.ratePerKg).toBe(26);
    expect(result.avgFreightDropPct).toBeGreaterThan(70);
  });

  it("detects over-capacity overflow and low-fill warnings", () => {
    const overloaded = calculateTruckPool({
      ...DEFAULT_TOMATO_POOL,
      entries: [
        ...DEFAULT_TOMATO_POOL.entries,
        {
          id: "f-extra",
          name: "Extra Farmer",
          phone: "+91 98470 99999",
          village: "Tirur",
          weightKg: 700,
          grade: "A",
          channel: "whatsapp",
          joinedAt: "2026-12-31T11:00:00+05:30",
        },
      ],
    });
    expect(overloaded.isOverCapacity).toBe(true);
    expect(overloaded.overflowKg).toBe(215);

    const lowFill = calculateTruckPool({
      ...DEFAULT_TOMATO_POOL,
      entries: [DEFAULT_TOMATO_POOL.entries[0]], // 400 kg -> ₹8.75/kg
    });
    expect(lowFill.isLowFill).toBe(true);
    expect(lowFill.minKgForTargetFreight).toBe(1750);
  });
});

describe("APMC / VFPCK buyer bill auditor", () => {
  it("flags illegal commission, moisture cut, handling fees, and arithmetic discrepancy", () => {
    const result = auditBuyerBill(BILL_AUDIT_PRESETS["unfair-broker"].input);
    expect(result.verdict).toBe("overcharged");
    expect(result.flags.every((f) => f.severity === "violation")).toBe(true);
    expect(result.totalIllegalOvercharge).toBeGreaterThan(1500);
  });

  it("passes fair regulated slip with zero illegal overcharges", () => {
    const result = auditBuyerBill(BILL_AUDIT_PRESETS["fair-apmc"].input);
    expect(result.verdict).toBe("clean");
    expect(result.totalIllegalOvercharge).toBe(0);
  });
});

describe("WhatsApp bot engine & TwiML escaping", () => {
  it("returns bilingual menu, switches to Malayalam, and handles shortcuts", () => {
    const menu = processWhatsAppMessage({ phone: "u1", text: "hi" });
    expect(menu.language).toBe("en");
    expect(menu.quickReplies.length).toBeGreaterThanOrEqual(4);

    const ml = processWhatsAppMessage({ phone: "u1", text: "ml" });
    expect(ml.language).toBe("ml");
    expect(ml.text).toContain("HarvestPool");

    const be = processWhatsAppMessage({ phone: "u2", text: "tomato 400" });
    expect(be.text).toContain("17.00");
    expect(be.text).toContain("Ernakulam Market");
  });

  it("mutates live truck pool when joining and returns an itemized payout slip", () => {
    const join = processWhatsAppMessage({ phone: "u3", text: "400 A" });
    expect(join.poolMutated).toBe(true);
    expect(join.slipText).toContain("HarvestPool Payout Slip");
    expect(join.text).toContain("2,915");
  });

  it("audits sample slip and escapes TwiML XML safely", () => {
    const sample = processWhatsAppMessage({ phone: "u4", text: "sample" });
    expect(sample.slipText).toContain("ILLEGAL OVERCHARGE");

    expect(escapeXml('<tag attr="1">&\'2\'</tag>')).toBe(
      "&lt;tag attr=&quot;1&quot;&gt;&amp;&apos;2&apos;&lt;/tag&gt;"
    );
    const twiml = buildTwiMLResponse("₹11,987 & <ok>");
    expect(twiml).toContain("<Message>₹11,987 &amp; &lt;ok&gt;</Message>");
  });

  it("ignores zero-weight shortcuts and does not intercept guided flows", () => {
    const zero = processWhatsAppMessage({ phone: "u5", text: "tomato 0" });
    expect(zero.channelHint).toBe("menu");

    processWhatsAppMessage({ phone: "u6", text: "2" }); // pool_weight flow
    processWhatsAppMessage({ phone: "u6", text: "300" }); // pool_grade flow
    const invalidGrade = processWhatsAppMessage({ phone: "u6", text: "audit" });
    expect(invalidGrade.poolMutated).toBeUndefined();
    expect(invalidGrade.text).toContain("Grade A");
  });

  it("formats plain-text Twilio replies and clamps oversized TwiML messages", () => {
    const menu = processWhatsAppMessage({ phone: "tw1", text: "hi" });
    const menuText = formatWhatsAppPlainTextReply(menu);
    expect(menuText).toContain("_Reply 1–5 (or 0 anytime for Menu)_");
    expect(menuText.match(/1\. Breakeven/g)).toHaveLength(1);

    const cropStep = processWhatsAppMessage({ phone: "tw1", text: "1" });
    const cropText = formatWhatsAppPlainTextReply(cropStep);
    expect(cropText).toContain("• 1. Tomato");
    expect(cropText).toContain("• 5. Paddy");

    const auditStep = processWhatsAppMessage({ phone: "tw2", text: "3" });
    const auditText = formatWhatsAppPlainTextReply(auditStep);
    expect(auditText).toContain("• *sample*");
    expect(auditText).toContain("• *check bill*");

    const longTwiml = buildTwiMLResponse("a".repeat(2000));
    const match = longTwiml.match(/<Message>(.*)<\/Message>/);
    expect(match).not.toBeNull();
    expect(match![1].length).toBeLessThanOrEqual(1600);
    expect(match![1].endsWith("...")).toBe(true);
  });

  it("uses Twilio ProfileName when persisting WhatsApp pool joins", async () => {
    const reply = await processWhatsAppMessageAsync({
      phone: "whatsapp:+919847066554",
      text: "350 A",
      profileName: "Kiran Menon",
    });
    expect(reply.poolMutated).toBe(true);
    expect(reply.slipText).toContain("Kiran Menon");
    const db = await listFarmersAsync({ search: "Kiran Menon" });
    expect(db.farmers).toHaveLength(1);
    expect(db.farmers[0].name).toBe("Kiran Menon");
  });
});

describe("Farmer Database repository & PII masking", () => {
  it("masks and hashes farmer phone numbers deterministically", () => {
    expect(maskPhone("+91 98470 11201")).toBe("+91 ••••• 11201");
    expect(maskPhone("12")).toBe("Hidden");
    expect(hashPhone("+91 98470 11201")).toBe(hashPhone("919847011201"));
  });

  it("supports full farmer CRUD with cascading pool entry updates and deletes", async () => {
    const initial = await listFarmersAsync();
    expect(initial.farmers.length).toBe(5);
    expect(initial.storageMode).toBe("memory-demo");

    const created = await createFarmerAsync({
      name: "Meera Nair",
      phone: "+91 98470 77889",
      village: "Tirur",
      primaryCrop: "tomato",
      landAcres: 1.25,
      channel: "krishibhavan-walkin",
      weightKg: 250,
      grade: "A",
    });
    expect(created.farmer.phoneMasked).toBe("+91 ••••• 77889");
    expect(created.farmers.length).toBe(6);
    expect(created.result.totalWeightKg).toBe(2765);

    const updated = await updateFarmerAsync(created.farmer.id, {
      weightKg: 350,
      grade: "B",
    });
    expect(updated).not.toBeNull();
    expect(updated!.result.totalWeightKg).toBe(2865);

    const deleted = await deleteFarmerAsync(created.farmer.id);
    expect(deleted).not.toBeNull();
    expect(deleted!.farmers.length).toBe(5);
    expect(deleted!.result.totalWeightKg).toBe(2515);
  });

  it("persists WhatsApp pool joins into the Farmer DB asynchronously without double-counting", async () => {
    const reply = await processWhatsAppMessageAsync({
      phone: "+91 98470 66554",
      text: "300 A",
    });
    expect(reply.poolMutated).toBe(true);
    expect(reply.slipText).toContain("HarvestPool Payout Slip");
    expect(reply.text).toContain("2,815");
    const db = await listFarmersAsync();
    expect(db.farmers.length).toBe(6);
    const pool = await getPoolStateAsync();
    expect(pool.result.totalWeightKg).toBe(2815);
    expect(pool.config.entries.length).toBe(6);
    expect(pool.result.slips.every((s) => Boolean(s.farmerId))).toBe(true);
  });
});

describe("Live VFPCK parser & bill audit persistence", () => {
  it("parses real VFPCK Kerala Tomato HTML table and skips zero-only rows", () => {
    const sampleHtml = `
      <table><tr><td><strong>Date: December&nbsp;30,&nbsp;2026  </strong></td></tr></table>
      <table>
        <tr bordercolor="#FFC61A" bgcolor="#FCFCFC">
          <td>&nbsp;&nbsp; ERNAKULAM </td><td>&nbsp;0 </td><td>&nbsp;0 </td><td>&nbsp;30 </td><td>&nbsp; 35 </td>
        </tr>
        <tr bordercolor="#FFC61A" bgcolor="#FCFCFC">
          <td>&nbsp;&nbsp; THRISSUR </td><td>&nbsp;0 </td><td>&nbsp;0 </td><td>&nbsp;24 </td><td>&nbsp; 30 </td>
        </tr>
        <tr bordercolor="#FFC61A" bgcolor="#FCFCFC">
          <td>&nbsp;&nbsp; MANJERI </td><td>&nbsp;0 </td><td>&nbsp;0 </td><td>&nbsp;23 </td><td>&nbsp; 27 </td>
        </tr>
        <tr bordercolor="#FFC61A" bgcolor="#FCFCFC">
          <td>&nbsp;&nbsp; EMPTY_MKT </td><td>&nbsp;0 </td><td>&nbsp;0 </td><td>&nbsp;0 </td><td>&nbsp; 0 </td>
        </tr>
      </table>`;

    const parsed = parseVfpckHtml(sampleHtml, "tomato");
    expect(parsed.marketDate).toBe("December 30, 2026");
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toEqual({
      marketRaw: "ERNAKULAM",
      keralaWp: 0,
      keralaRp: 0,
      oosWp: 30,
      oosRp: 35,
    });
    expect(parsed.rows[1].oosWp).toBe(24);
    expect(parsed.rows[2].oosWp).toBe(23);
  });

  it("saves and summarizes buyer bill audits accurately", async () => {
    const before = await listBillAuditsAsync();
    expect(before.audits.length).toBe(2);
    expect(before.summary.overchargedCount).toBe(1);
    expect(before.summary.totalOverchargesFlaggedInr).toBe(2416);

    const saved = await saveBillAuditAsync({
      ...BILL_AUDIT_PRESETS["unfair-broker"].input,
      farmerName: "Suresh Kumar",
      channel: "whatsapp",
    });
    expect(saved.audit.verdict).toBe("overcharged");
    expect(saved.audit.totalIllegalOvercharge).toBe(2416);
    expect(saved.summary.totalAudits).toBe(3);
    expect(saved.summary.overchargedCount).toBe(2);
    expect(saved.summary.totalOverchargesFlaggedInr).toBe(4832);
  });
});

describe("Telegram bot formatting helpers", () => {
  it("normalizes slash commands cleanly", () => {
    expect(normalizeTelegramCommand("/start")).toBe("hi");
    expect(normalizeTelegramCommand("/start demo")).toBe("hi");
    expect(normalizeTelegramCommand("/rates@HarvestPoolBot")).toBe("4");
    expect(normalizeTelegramCommand("/ml")).toBe("ml");
    expect(normalizeTelegramCommand("/join")).toBe("2");
    expect(normalizeTelegramCommand("300 A")).toBe("300 A");
  });

  it("escapes HTML and converts WhatsApp markdown to Telegram HTML", () => {
    const html = whatsappMarkdownToTelegramHtml(
      "*HarvestPool* <ok> & _Live VFPCK Kerala_\nNet: ₹11,987"
    );
    expect(html).toBe(
      "<b>HarvestPool</b> &lt;ok&gt; &amp; <i>Live VFPCK Kerala</i>\nNet: ₹11,987"
    );
  });

  it("groups inline keyboard buttons and caps callback_data to 64 UTF-8 bytes", () => {
    const rows = buildInlineKeyboard([
      { id: "1", label: "Short A", value: "1" },
      { id: "2", label: "Short B", value: "2" },
      { id: "3", label: "1. ബ്രേക്ക് ഈവൻ & മണ്ഡി", value: "1" },
      { id: "4", label: "Long", value: "x".repeat(80) },
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveLength(2);
    expect(rows[1]).toHaveLength(1);
    expect(Buffer.byteLength(rows[2][0].callback_data, "utf8")).toBeLessThanOrEqual(64);
  });
});
