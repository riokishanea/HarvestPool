# HarvestPool — Farm-Economics Co-Pilot

A bilingual (**English + മലയാളം**), 100% deterministic farm-economics co-pilot built around **two real-world users** using a **100% open-source & free-tier stack**:

1. **Smallholder Farmers (`/` — WhatsApp Bot Only)**
   - Zero extra app to install or learn. Tap-only buttons in **English** or **മലയാളം** (+ built-in free browser Read Aloud) deliver:
     - Breakeven floor (`₹/kg`) & consumer-rupee share check
     - Nearby mandi rates after freight (Local Broker vs 4 regional mandis)
     - Joining the Krishi Bhavan 48-hour shared truck pool with itemized Splitwise-style payout slips
     - APMC / VFPCK buyer bill auditor (exposes illegal commissions, fake moisture cuts, inflated handling, and arithmetic tampering)
   - Powered by a single deterministic engine serving both the built-in interactive WhatsApp simulator and `/api/whatsapp/webhook` (**Meta WhatsApp Cloud API** & **Twilio WhatsApp Sandbox**).
   - **Phase 2 (Non-Smartphone Farmers):** Toll-free Malayalam Voice AI (Bhashini Govt Indic Speech API) + SMS slip + e-NWR split-selling.

2. **Krishi Bhavan / FPO Coordinators (`/coordinator` — Official Web Dashboard)**
   - Role-gated official portal (1-click demo login: **`KB-KTP-01`** · Kuttippuram Krishi Bhavan).
   - Manages **transporter truck bids**, selects the winning lowest `₹/kg` bid, monitors truck capacity/overflow & low-fill thresholds, manages the **village farmer registry** (including walk-in non-smartphone farmers), runs **Breakeven & 4-Mandi Market Pulse**, audits buyer slips against configurable **APMC/VFPCK norms**, and dispatches WhatsApp or printable counter slips.

---

## 100% Free / Free-Tier Stack

| Layer | Choice | Cost |
| --- | --- | --- |
| App Framework & UI | Next.js App Router, React, TypeScript, Tailwind CSS v4, `lucide-react` | Free (MIT) |
| Tests | Vitest | Free (MIT) |
| Farmer Channel | Built-in WhatsApp Simulator + `wa.me` share links | Free forever |
| Live WhatsApp API | Meta WhatsApp Cloud API (free user-initiated service replies) or Twilio Sandbox (free trial) | Free tier |
| Read Aloud | Browser Web Speech API (`window.speechSynthesis`) | Free built-in |
| Data Storage | Local-first `globalThis` + `localStorage` fallback (upgradeable to Supabase Free Tier) | Free |
| Phase 2 Voice / Feeds | Bhashini (Govt Indic Speech API) + data.gov.in / Agmarknet | Free public APIs |

---

## Commands

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit & bot engine tests
npm run build    # Production build + TypeScript check
npm run start    # Run production server
```

## Routes

- `/` — **Farmer WhatsApp Bot Hub** (default landing route)
- `/coordinator` — **Official Krishi Bhavan / FPO Coordinator Dashboard** (`KB-KTP-01` demo ID)
- `GET /api/pool` & `POST /api/pool` — Live shared truck pool, farmer registry & transporter bids API
- `GET /api/whatsapp/webhook` — Meta WhatsApp Cloud API verification challenge (`WHATSAPP_VERIFY_TOKEN`, default `harvestpool-verify`)
- `POST /api/whatsapp/webhook` — Unified handler for **Twilio form-encoded TwiML**, **Meta Cloud API JSON**, and **Simulator JSON**

## Optional Environment Variables (`.env.local`)

Copy `.env.example` to `.env.local` only when connecting a live Meta or Twilio WhatsApp number:

- `WHATSAPP_VERIFY_TOKEN` — Meta webhook verification token (defaults to `harvestpool-verify`)
- `WHATSAPP_ACCESS_TOKEN` — Meta WhatsApp Cloud API bearer token
- `WHATSAPP_PHONE_NUMBER_ID` — Meta WhatsApp Business phone number ID
- `TWILIO_AUTH_TOKEN` — Optional Twilio webhook auth token

## Worked Example (Verified by Vitest)

400 kg Grade A Tomatoes (`₹60/kg` city retail, `₹3,500` winning 3T Eicher bid across 5 farmers totaling `2,515 kg` → `₹1.39/kg` freight):
- Local Broker (`₹18/kg`): **₹7,200** (`30%` consumer share)
- Solo City Haul (`₹32/kg`, `-₹3,500` truck): **₹9,300**
- Pooled 5-Farmer Truck (`₹1.39/kg` freight + `2%` fee): **₹11,987** (**+₹4,787** extra profit/lot)

> All reference prices are indicative APMC/VFPCK/RBI benchmarks for local-first demonstration; zero external PII is stored.
