import type { BillAuditInput } from "@/types/harvestpool";

/**
 * Deterministic Regulated Mandi / APMC–VFPCK benchmark caps.
 * Kerala markets largely operate via VFPCK / Horticorp / municipal yards;
 * the 2% cap is the default APMC benchmark and can be adjusted per market.
 */
export const APMC_RULES = {
  MAX_COMMISSION_PCT: 2,
  MAX_MOISTURE_CUT_PCT: 1,
  MAX_HANDLING_FEE_PER_KG: 0.5,
  MIN_HANDLING_ALLOWANCE_INR: 50,
} as const;

export const BILL_AUDIT_PRESETS: Record<
  "unfair-broker" | "fair-apmc",
  {
    label: string;
    labelMl: string;
    description: string;
    descriptionMl: string;
    input: BillAuditInput;
  }
> = {
  "unfair-broker": {
    label: "Unfair Broker Slip (Sample)",
    labelMl: "അന്യായ ബ്രോക്കർ ബിൽ (ഉദാഹരണം)",
    description: "400 kg @ ₹32 · 8% commission, 25 kg moisture cut, ₹650 handling",
    descriptionMl: "400 കി.ഗ്രാം @ ₹32 · 8% കമ്മീഷൻ, 25 കി.ഗ്രാം കുറവ്, ₹650 കൂലി",
    input: {
      weightKg: 400,
      agreedRatePerKg: 32,
      commissionCharged: 1024,
      moistureCutKg: 25,
      handlingFeesCharged: 650,
      netPaidByBuyer: 9800,
      commissionCapPct: 2,
    },
  },
  "fair-apmc": {
    label: "Fair APMC / VFPCK Slip",
    labelMl: "നിയമാനുസൃത APMC / VFPCK ബിൽ",
    description: "400 kg @ ₹32 · 2% commission, 3 kg weight norm, ₹180 handling",
    descriptionMl: "400 കി.ഗ്രാം @ ₹32 · 2% കമ്മീഷൻ, 3 കി.ഗ്രാം കുറവ്, ₹180 ചുമട്ടുകൂലി",
    input: {
      weightKg: 400,
      agreedRatePerKg: 32,
      commissionCharged: 256,
      moistureCutKg: 3,
      handlingFeesCharged: 180,
      netPaidByBuyer: 12268,
      commissionCapPct: 2,
    },
  },
};
