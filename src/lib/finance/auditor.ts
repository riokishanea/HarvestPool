import { APMC_RULES } from "@/constants/apmc-rules";
import { formatINR, formatNumber } from "@/constants/translations";
import type {
  AuditFlag,
  BillAuditInput,
  BillAuditResult,
  Language,
} from "@/types/harvestpool";

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Deterministic Regulated Mandi / APMC–VFPCK settlement slip auditor.
 * Supports a configurable commission cap (defaults to 2% APMC benchmark).
 */
export function auditBuyerBill(input: BillAuditInput): BillAuditResult {
  const weightKg = nonNeg(input.weightKg);
  const agreedRatePerKg = nonNeg(input.agreedRatePerKg);
  const commissionCharged = nonNeg(input.commissionCharged);
  const moistureCutKg = nonNeg(input.moistureCutKg);
  const handlingFeesCharged = nonNeg(input.handlingFeesCharged);
  const commissionCapPct =
    typeof input.commissionCapPct === "number" &&
    Number.isFinite(input.commissionCapPct) &&
    input.commissionCapPct >= 0
      ? Math.min(100, input.commissionCapPct)
      : APMC_RULES.MAX_COMMISSION_PCT;

  const grossAmount = roundMoney(weightKg * agreedRatePerKg);
  const maxAllowedCommission = roundMoney(grossAmount * (commissionCapPct / 100));
  const maxAllowedMoistureKg = roundMoney(weightKg * (APMC_RULES.MAX_MOISTURE_CUT_PCT / 100));
  const moistureChargedValue = roundMoney(moistureCutKg * agreedRatePerKg);
  const maxAllowedMoistureValue = roundMoney(maxAllowedMoistureKg * agreedRatePerKg);
  const maxAllowedHandling =
    weightKg > 0
      ? roundMoney(
          Math.max(
            APMC_RULES.MIN_HANDLING_ALLOWANCE_INR,
            weightKg * APMC_RULES.MAX_HANDLING_FEE_PER_KG
          )
        )
      : 0;

  const commissionOvercharge = roundMoney(Math.max(0, commissionCharged - maxAllowedCommission));
  const moistureOvercharge = roundMoney(Math.max(0, moistureChargedValue - maxAllowedMoistureValue));
  const handlingOvercharge = roundMoney(Math.max(0, handlingFeesCharged - maxAllowedHandling));

  const totalChargedDeductions = roundMoney(
    commissionCharged + moistureChargedValue + handlingFeesCharged
  );
  const totalAllowedDeductions = roundMoney(
    maxAllowedCommission + maxAllowedMoistureValue + maxAllowedHandling
  );

  const expectedSlipArithmeticNet = roundMoney(Math.max(0, grossAmount - totalChargedDeductions));
  const hasCashPaid =
    typeof input.netPaidByBuyer === "number" && Number.isFinite(input.netPaidByBuyer);
  const actualSlipPayout = hasCashPaid
    ? roundMoney(nonNeg(input.netPaidByBuyer as number))
    : expectedSlipArithmeticNet;

  // Positive discrepancy means buyer paid less than the slip's own math says.
  const arithmeticDiscrepancy = hasCashPaid
    ? roundMoney(Math.max(0, expectedSlipArithmeticNet - actualSlipPayout))
    : 0;

  const flags: AuditFlag[] = [
    {
      id: "commission",
      title: `Commission Fee (Cap ${commissionCapPct}%)`,
      titleMl: `കമ്മീഷൻ ഫീസ് (പരിധി ${commissionCapPct}%)`,
      severity: commissionOvercharge > 0.5 ? "violation" : "ok",
      chargedAmount: commissionCharged,
      allowedAmount: maxAllowedCommission,
      illegalOvercharge: commissionOvercharge > 0.5 ? commissionOvercharge : 0,
      detail:
        commissionOvercharge > 0.5
          ? grossAmount > 0
            ? `Charged ${((commissionCharged / grossAmount) * 100).toFixed(1)}% vs ${commissionCapPct}% regulated norm.`
            : `Charged ${formatINR(commissionCharged)} on ₹0 gross value (cap ${commissionCapPct}%).`
          : `Within ${commissionCapPct}% APMC/VFPCK norm.`,
      detailMl:
        commissionOvercharge > 0.5
          ? grossAmount > 0
            ? `${commissionCapPct}% പരിധിക്കപ്പുറം ${((commissionCharged / grossAmount) * 100).toFixed(1)}% ഈടാക്കി.`
            : `₹0 മൊത്തം തുകയിൽ ${formatINR(commissionCharged)} കമ്മീഷൻ ഈടാക്കി (പരിധി ${commissionCapPct}%).`
          : `${commissionCapPct}% നിയമാനുസൃത പരിധിക്കുള്ളിലാണ്.`,
    },
    {
      id: "moisture",
      title: `Moisture / Weight Cut (Cap ${APMC_RULES.MAX_MOISTURE_CUT_PCT}%)`,
      titleMl: `ഈർപ്പം / ഭാരം കുറവ് (പരിധി ${APMC_RULES.MAX_MOISTURE_CUT_PCT}%)`,
      severity: moistureOvercharge > 0.5 ? "violation" : "ok",
      chargedAmount: moistureChargedValue,
      allowedAmount: maxAllowedMoistureValue,
      illegalOvercharge: moistureOvercharge > 0.5 ? moistureOvercharge : 0,
      detail:
        moistureOvercharge > 0.5
          ? `${formatNumber(moistureCutKg, 1)} kg cut vs max ${formatNumber(maxAllowedMoistureKg, 1)} kg allowed without lab test.`
          : `${formatNumber(moistureCutKg, 1)} kg cut is within ${APMC_RULES.MAX_MOISTURE_CUT_PCT}% allowance.`,
      detailMl:
        moistureOvercharge > 0.5
          ? `ലാബ് ടെസ്റ്റ് ഇല്ലാതെ ${formatNumber(moistureCutKg, 1)} kg കുറച്ചു (പരമാവധി ${formatNumber(maxAllowedMoistureKg, 1)} kg).`
          : `ഭാരം കുറവ് അനുവദനീയ പരിധിക്കുള്ളിലാണ്.`,
    },
    {
      id: "handling",
      title: "Handling / Hamali Fees",
      titleMl: "ചുമട്ടുകൂലി / മറ്റ് ഫീസ്",
      severity: handlingOvercharge > 0.5 ? "violation" : "ok",
      chargedAmount: handlingFeesCharged,
      allowedAmount: maxAllowedHandling,
      illegalOvercharge: handlingOvercharge > 0.5 ? handlingOvercharge : 0,
      detail:
        handlingOvercharge > 0.5
          ? `Inflated handling vs ₹${APMC_RULES.MAX_HANDLING_FEE_PER_KG.toFixed(2)}/kg benchmark (min ₹${APMC_RULES.MIN_HANDLING_ALLOWANCE_INR}).`
          : `Within standard handling norm.`,
      detailMl:
        handlingOvercharge > 0.5
          ? `സാധാരണ നിരക്കായ ₹${APMC_RULES.MAX_HANDLING_FEE_PER_KG.toFixed(2)}/kg-നേക്കാൾ കൂടുതൽ.`
          : `ചുമട്ടുകൂലി ന്യായമായ പരിധിയിലാണ്.`,
    },
    {
      id: "arithmetic",
      title: "Slip Arithmetic Check",
      titleMl: "ബിൽ കണക്ക് പരിശോധന",
      severity: arithmeticDiscrepancy > 1 ? "violation" : "ok",
      chargedAmount: actualSlipPayout,
      allowedAmount: expectedSlipArithmeticNet,
      illegalOvercharge: arithmeticDiscrepancy > 1 ? arithmeticDiscrepancy : 0,
      detail:
        arithmeticDiscrepancy > 1
          ? `Paid ${formatINR(actualSlipPayout)} instead of slip arithmetic net ${formatINR(expectedSlipArithmeticNet)}.`
          : `Buyer payout matches slip deductions accurately.`,
      detailMl:
        arithmeticDiscrepancy > 1
          ? `ബിൽ പ്രകാരം ${formatINR(expectedSlipArithmeticNet)} കിട്ടേണ്ടിടത്ത് ${formatINR(actualSlipPayout)} മാത്രമാണ് നൽകിയത്.`
          : `ബില്ലിലെ കണക്കും കിട്ടിയ തുകയും പൊരുത്തപ്പെടുന്നു.`,
    },
  ];

  const totalIllegalOvercharge = roundMoney(
    flags.reduce((sum, f) => sum + f.illegalOvercharge, 0)
  );
  const expectedFairPayout = roundMoney(Math.max(0, grossAmount - totalAllowedDeductions));
  const hasViolation = flags.some((f) => f.severity === "violation");

  return {
    grossAmount,
    commissionCapPct,
    maxAllowedCommission,
    maxAllowedMoistureKg,
    moistureChargedValue,
    maxAllowedMoistureValue,
    maxAllowedHandling,
    totalChargedDeductions,
    totalAllowedDeductions,
    totalIllegalOvercharge,
    expectedFairPayout,
    expectedSlipArithmeticNet,
    actualSlipPayout,
    arithmeticDiscrepancy,
    flags,
    verdict: hasViolation ? "overcharged" : "clean",
  };
}

/**
 * Formats a shareable WhatsApp APMC/VFPCK bill audit receipt (EN or ML).
 */
export function formatWhatsAppAuditReceipt(
  result: BillAuditResult,
  input: BillAuditInput,
  lang: Language
): string {
  const violatedFlags = result.flags.filter((f) => f.severity === "violation");
  const safeWeight = nonNeg(input.weightKg);
  const safeRate = nonNeg(input.agreedRatePerKg);

  if (lang === "ml") {
    const lines = [
      `*HarvestPool ബിൽ ഓഡിറ്റ് രസീത്*`,
      `ഭാരം: ${formatNumber(safeWeight)} കി.ഗ്രാം @ ${formatINR(safeRate)}/kg`,
      `മൊത്തം തുക: ${formatINR(result.grossAmount)}`,
      `----------------------------`,
      result.verdict === "overcharged"
        ? `*അധിക ചാർജ് കണ്ടെത്തി: ${formatINR(Math.round(result.totalIllegalOvercharge))}*`
        : `*ബിൽ ശരിയാണ് (APMC/VFPCK പരിധിക്കുള്ളിൽ)*`,
      ...violatedFlags.map(
        (f) => `- ${f.titleMl}: +${formatINR(Math.round(f.illegalOvercharge))} അധികം`
      ),
      `----------------------------`,
      `ന്യായമായ തുക: ${formatINR(Math.round(result.expectedFairPayout))}`,
      `ബിൽ തുക: ${formatINR(Math.round(result.actualSlipPayout))}`,
      ``,
      `സൂചക APMC/VFPCK പരിശോധന · HarvestPool`,
    ];
    return lines.join("\n");
  }

  const lines = [
    `*HarvestPool Bill Audit Receipt*`,
    `Lot: ${formatNumber(safeWeight)} kg @ ${formatINR(safeRate)}/kg`,
    `Gross Value: ${formatINR(result.grossAmount)}`,
    `----------------------------`,
    result.verdict === "overcharged"
      ? `*ILLEGAL OVERCHARGE: ${formatINR(Math.round(result.totalIllegalOvercharge))}*`
      : `*CLEAN BILL (Within APMC/VFPCK Norms)*`,
    ...violatedFlags.map(
      (f) => `- ${f.title}: +${formatINR(Math.round(f.illegalOvercharge))} excess`
    ),
    `----------------------------`,
    `Fair Payout: ${formatINR(Math.round(result.expectedFairPayout))}`,
    `Buyer Paid: ${formatINR(Math.round(result.actualSlipPayout))}`,
    ``,
    `Indicative APMC/VFPCK audit · HarvestPool`,
  ];
  return lines.join("\n");
}
