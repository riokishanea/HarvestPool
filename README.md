# HarvestPool — Farm-Economics Co-Pilot

A bilingual (**English + മലയാളം**), 100% deterministic farm-economics co-pilot built around **two real-world users** on a **100% open-source & free-tier stack**:

1. **Smallholder Farmers (`/` — WhatsApp Bot Only)**
   - No extra app to install. Tap-only buttons in English or Malayalam (+ free browser Read Aloud) deliver breakeven checks, nearby mandi comparisons, shared village truck pooling, and APMC/VFPCK buyer bill audits.
2. **Krishi Bhavan / FPO Coordinators (`/coordinator` — Official Web Dashboard)**
   - Role-gated official portal (demo ID: **`KB-KTP-01`**) to manage the **Farmer Database**, compare/select **transporter truck bids**, run **Breakeven & Market Pulse**, audit buyer bills, and dispatch WhatsApp or printable counter slips.

---

## Backend & Supabase PostgreSQL Farmer Database

Next.js App Router API routes backed by **Supabase PostgreSQL (Free Tier)** with **Row Level Security (RLS)** enabled on every table:

- **`public.farmers`** — master farmer records (`farmer_code`, `name`, `phone_masked`, `phone_hash`, `village`, `panchayat`, `primary_crop`, `land_acres`, `channel`)
- **`public.truck_pools`** — active 48h village pool config & mandi rates
- **`public.truck_bids`** — competing transporter quotes linked to `pool_id`
- **`public.pool_entries`** — harvest lots linked to `farmer_id` & `pool_id`
- **`public.whatsapp_sessions`** — persistent bilingual WhatsApp bot sessions

### API Endpoints
- `GET / POST / PATCH / DELETE /api/farmers` — Farmer Database CRUD
- `GET / POST /api/pool` — Truck bids, active pool lots, and deterministic calculations
- `GET / POST /api/whatsapp/webhook` — Meta Cloud API (24h free user-initiated replies), Twilio Sandbox, and Simulator JSON

### Connect Your Free Supabase Project (2 Minutes)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run [supabase/migrations/20261231000000_harvestpool_init.sql](supabase/migrations/20261231000000_harvestpool_init.sql) (creates all 5 tables, indexes, RLS policies, and seeds the 5 demo Kerala farmers & 3 truck bids).
3. Copy `.env.example` → `.env.local` (or Vercel Environment Variables) and add:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<your-ref>.supabase.co
   SUPABASE_SECRET_KEY=<your-server-only-secret-or-service-role-key>
   ```
   > **Security:** Never expose `SUPABASE_SECRET_KEY` with a `NEXT_PUBLIC_` prefix. RLS denies direct `anon`/`authenticated` Data API reads; only server-side Next.js API routes query the DB.

Without Supabase env vars, the app runs seamlessly against an in-memory demo store labeled **Demo DB**.

---

## Commands

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit, DB repository & bot engine tests
npm run lint     # Run ESLint
npm run build    # Production build + TypeScript check
npm run start    # Run production server
```
