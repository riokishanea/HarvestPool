-- HarvestPool Farmer Database & Shared Truck Pool Schema (Supabase PostgreSQL)
-- Run in Supabase Dashboard -> SQL Editor (idempotent; safe to re-run).
-- Security: RLS is enabled on every table with zero permissive anon/authenticated policies.
-- Server-side Next.js API routes query these tables using SUPABASE_SECRET_KEY.

-- 1. Master Farmer Database
create table if not exists public.farmers (
  id bigint generated always as identity primary key,
  farmer_code text not null unique,
  name text not null,
  phone_masked text not null,
  phone_hash text,
  village text not null default 'Kuttippuram',
  panchayat text not null default 'Kuttippuram Krishi Bhavan',
  primary_crop text not null default 'tomato'
    check (primary_crop in ('tomato', 'onion', 'potato', 'banana', 'paddy')),
  land_acres numeric(6,2) not null default 1.50
    check (land_acres > 0 and land_acres <= 500),
  channel text not null default 'whatsapp'
    check (channel in ('whatsapp', 'krishibhavan-walkin')),
  created_at timestamptz not null default now()
);

create index if not exists idx_farmers_village on public.farmers (village);
create index if not exists idx_farmers_phone_hash on public.farmers (phone_hash);

-- 2. Shared Village Truck Pools
create table if not exists public.truck_pools (
  id text primary key,
  crop_id text not null
    check (crop_id in ('tomato', 'onion', 'potato', 'banana', 'paddy')),
  target_mandi_name text not null,
  target_mandi_name_ml text not null,
  window_hours integer not null default 48 check (window_hours between 1 and 168),
  selected_bid_id text,
  grade_a_rate_per_kg numeric(8,2) not null check (grade_a_rate_per_kg > 0),
  grade_b_rate_per_kg numeric(8,2) not null check (grade_b_rate_per_kg > 0),
  local_broker_rate_per_kg numeric(8,2) not null check (local_broker_rate_per_kg > 0),
  city_retail_rate_per_kg numeric(8,2) not null check (city_retail_rate_per_kg > 0),
  apmc_fee_pct numeric(5,2) not null default 2.00 check (apmc_fee_pct between 0 and 25),
  solo_truck_reference_cost numeric(10,2) not null default 3500 check (solo_truck_reference_cost >= 0),
  updated_at timestamptz not null default now()
);

-- 3. Transporter Truck Bids
create table if not exists public.truck_bids (
  id text primary key,
  pool_id text not null references public.truck_pools (id) on delete cascade,
  operator_name text not null,
  vehicle_name text not null,
  capacity_kg integer not null check (capacity_kg between 100 and 25000),
  quoted_hire_cost numeric(10,2) not null check (quoted_hire_cost between 100 and 100000),
  eta_label text not null,
  contact_phone text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_truck_bids_pool_id on public.truck_bids (pool_id);

-- 4. Active Pool Entries (Harvest Lots linked to Farmers)
create table if not exists public.pool_entries (
  id text primary key,
  pool_id text not null references public.truck_pools (id) on delete cascade,
  farmer_id bigint not null references public.farmers (id) on delete cascade,
  weight_kg integer not null check (weight_kg between 1 and 10000),
  grade text not null check (grade in ('A', 'B')),
  joined_via text not null check (joined_via in ('whatsapp', 'krishibhavan-walkin')),
  joined_at timestamptz not null default now()
);

create index if not exists idx_pool_entries_pool_id on public.pool_entries (pool_id);
create index if not exists idx_pool_entries_farmer_id on public.pool_entries (farmer_id);

-- 5. Persistent Bilingual WhatsApp Bot Sessions
create table if not exists public.whatsapp_sessions (
  phone_hash text primary key,
  language text not null default 'en' check (language in ('en', 'ml')),
  flow text not null default 'idle',
  session_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 6. Cached Live Kerala Mandi Prices (VFPCK / Supplyco)
create table if not exists public.mandi_prices (
  id text primary key,
  crop_id text not null
    check (crop_id in ('tomato', 'onion', 'potato', 'banana', 'paddy')),
  market_slug text not null,
  market_name text not null,
  market_name_ml text not null,
  distance_km integer not null check (distance_km > 0),
  grade_a_rate numeric(8,2) not null check (grade_a_rate > 0),
  grade_b_rate numeric(8,2) not null check (grade_b_rate > 0),
  retail_rate numeric(8,2) not null check (retail_rate > 0),
  solo_truck_cost numeric(10,2) not null check (solo_truck_cost >= 0),
  apmc_fee_pct numeric(5,2) not null default 2.00 check (apmc_fee_pct between 0 and 25),
  source text not null default 'vfpck-live',
  market_date text not null,
  fetched_at timestamptz not null default now()
);

create index if not exists idx_mandi_prices_crop_id on public.mandi_prices (crop_id);

-- 7. Audited Buyer Settlement Slips (Coordinator + WhatsApp Bot)
create table if not exists public.bill_audits (
  id bigint generated always as identity primary key,
  farmer_name text not null default 'Village Farmer',
  channel text not null default 'krishibhavan-walkin'
    check (channel in ('whatsapp', 'krishibhavan-walkin')),
  weight_kg numeric(10,2) not null check (weight_kg > 0),
  agreed_rate_per_kg numeric(8,2) not null check (agreed_rate_per_kg > 0),
  commission_charged numeric(10,2) not null default 0 check (commission_charged >= 0),
  moisture_cut_kg numeric(10,2) not null default 0 check (moisture_cut_kg >= 0),
  handling_fees_charged numeric(10,2) not null default 0 check (handling_fees_charged >= 0),
  net_paid_by_buyer numeric(12,2),
  commission_cap_pct numeric(5,2) not null default 2.00 check (commission_cap_pct between 0 and 25),
  expected_fair_payout numeric(12,2) not null,
  actual_slip_payout numeric(12,2) not null,
  total_illegal_overcharge numeric(12,2) not null default 0,
  verdict text not null check (verdict in ('clean', 'overcharged')),
  flags jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_bill_audits_created_at on public.bill_audits (created_at desc);

-- Enable Row Level Security on every exposed table (deny-by-default for anon/authenticated)
alter table public.farmers enable row level security;
alter table public.truck_pools enable row level security;
alter table public.truck_bids enable row level security;
alter table public.pool_entries enable row level security;
alter table public.whatsapp_sessions enable row level security;
alter table public.mandi_prices enable row level security;
alter table public.bill_audits enable row level security;

-- Revoke direct public Data API access; Next.js server uses SUPABASE_SECRET_KEY
revoke all on table public.farmers from anon, authenticated;
revoke all on table public.truck_pools from anon, authenticated;
revoke all on table public.truck_bids from anon, authenticated;
revoke all on table public.pool_entries from anon, authenticated;
revoke all on table public.whatsapp_sessions from anon, authenticated;
revoke all on table public.mandi_prices from anon, authenticated;
revoke all on table public.bill_audits from anon, authenticated;

-- Explicit grants for server-only service_role (required on new Supabase projects with opt-in Data API grants)
grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.farmers,
  public.truck_pools,
  public.truck_bids,
  public.pool_entries,
  public.whatsapp_sessions,
  public.mandi_prices,
  public.bill_audits
to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Idempotent Seed Data matching the verified 400 kg Tomato worked example:
-- 2,515 kg total in winning ₹3,500 Eicher bid -> ₹1.39/kg freight
-- Ramesh Nair (400 kg A): Gross ₹12,800 - Freight ₹556.66 - 2% fee ₹256 = ₹11,987 (+₹4,787 vs ₹7,200 broker)
insert into public.farmers (
  farmer_code, name, phone_masked, phone_hash, village, panchayat, primary_crop, land_acres, channel
) values
  ('HP-KTP-001', 'Ramesh Nair',     '+91 ••••• 11201', encode(sha256('919847011201'::bytea), 'hex'), 'Kuttippuram', 'Kuttippuram Krishi Bhavan', 'tomato', 1.75, 'whatsapp'),
  ('HP-KTP-002', 'Lakshmi Devi',    '+91 ••••• 11202', encode(sha256('919847011202'::bytea), 'hex'), 'Valanchery',  'Kuttippuram Krishi Bhavan', 'tomato', 2.40, 'whatsapp'),
  ('HP-KTP-003', 'Suresh Kumar',    '+91 ••••• 11203', encode(sha256('919847011203'::bytea), 'hex'), 'Edappal',     'Kuttippuram Krishi Bhavan', 'banana', 2.10, 'whatsapp'),
  ('HP-KTP-004', 'Fathima Beevi',   '+91 ••••• 11204', encode(sha256('919847011204'::bytea), 'hex'), 'Pattambi',    'Kuttippuram Krishi Bhavan', 'tomato', 1.50, 'krishibhavan-walkin'),
  ('HP-KTP-005', 'Joseph Varghese', '+91 ••••• 11205', encode(sha256('919847011205'::bytea), 'hex'), 'Tirur',       'Kuttippuram Krishi Bhavan', 'onion',  2.00, 'krishibhavan-walkin')
on conflict (farmer_code) do nothing;

-- Backfill phone_hash on existing seeded rows (idempotent)
update public.farmers set phone_hash = encode(sha256('919847011201'::bytea), 'hex') where farmer_code = 'HP-KTP-001' and phone_hash is null;
update public.farmers set phone_hash = encode(sha256('919847011202'::bytea), 'hex') where farmer_code = 'HP-KTP-002' and phone_hash is null;
update public.farmers set phone_hash = encode(sha256('919847011203'::bytea), 'hex') where farmer_code = 'HP-KTP-003' and phone_hash is null;
update public.farmers set phone_hash = encode(sha256('919847011204'::bytea), 'hex') where farmer_code = 'HP-KTP-004' and phone_hash is null;
update public.farmers set phone_hash = encode(sha256('919847011205'::bytea), 'hex') where farmer_code = 'HP-KTP-005' and phone_hash is null;

insert into public.truck_pools (
  id, crop_id, target_mandi_name, target_mandi_name_ml, window_hours, selected_bid_id,
  grade_a_rate_per_kg, grade_b_rate_per_kg, local_broker_rate_per_kg,
  city_retail_rate_per_kg, apmc_fee_pct, solo_truck_reference_cost
) values (
  'pool-kerala-tomato-01', 'tomato', 'Ernakulam Market', 'എറണാകുളം മാർക്കറ്റ്', 48, 'bid-eicher-3500',
  32.00, 26.00, 18.00, 60.00, 2.00, 3500.00
) on conflict (id) do nothing;

insert into public.truck_bids (
  id, pool_id, operator_name, vehicle_name, capacity_kg, quoted_hire_cost, eta_label, contact_phone
) values
  ('bid-eicher-3500',    'pool-kerala-tomato-01', 'Malabar Agro Logistics',   'Eicher 1059 (3T)',     3000, 3500.00, 'Tomorrow 5:30 AM', '+91 ••••• 55101'),
  ('bid-greenline-4200', 'pool-kerala-tomato-01', 'GreenLine Freight',        'Eicher 1059 (3T)',     3000, 4200.00, 'Tomorrow 6:00 AM', '+91 ••••• 55102'),
  ('bid-bolero-2400',    'pool-kerala-tomato-01', 'Kuttippuram Pickup Union', 'Bolero Pickup (1.5T)', 1500, 2400.00, 'Today 8:00 PM',    '+91 ••••• 55103')
on conflict (id) do nothing;

insert into public.pool_entries (id, pool_id, farmer_id, weight_kg, grade, joined_via)
select v.entry_id, 'pool-kerala-tomato-01', f.id, v.weight_kg, v.grade, v.joined_via
from (
  values
    ('f-ramesh',  'HP-KTP-001', 400, 'A', 'whatsapp'),
    ('f-lakshmi', 'HP-KTP-002', 615, 'A', 'whatsapp'),
    ('f-suresh',  'HP-KTP-003', 520, 'A', 'whatsapp'),
    ('f-fathima', 'HP-KTP-004', 480, 'B', 'krishibhavan-walkin'),
    ('f-joseph',  'HP-KTP-005', 500, 'A', 'krishibhavan-walkin')
) as v(entry_id, farmer_code, weight_kg, grade, joined_via)
join public.farmers f on f.farmer_code = v.farmer_code
on conflict (id) do nothing;

-- Seed 2 canonical buyer bill audit records (idempotent, matches BILL_AUDIT_PRESETS exactly)
insert into public.bill_audits (
  farmer_name, channel, weight_kg, agreed_rate_per_kg, commission_charged,
  moisture_cut_kg, handling_fees_charged, net_paid_by_buyer, commission_cap_pct,
  expected_fair_payout, actual_slip_payout, total_illegal_overcharge, verdict, flags
)
select * from (
  values
    (
      'Ramesh Nair', 'whatsapp', 400.00, 32.00, 1024.00,
      25.00, 650.00, 9800.00, 2.00,
      12216.00, 9800.00, 2416.00, 'overcharged',
      '[{"id":"commission","title":"Commission Fee (Cap 2%)","titleMl":"കമ്മീഷൻ ഫീസ് (പരിധി 2%)","severity":"violation","chargedAmount":1024,"allowedAmount":256,"illegalOvercharge":768,"detail":"Charged 8.0% vs 2% regulated norm.","detailMl":"2% പരിധിക്കപ്പുറം 8.0% ഈടാക്കി."},{"id":"moisture","title":"Moisture / Weight Cut (Cap 1%)","titleMl":"ഈർപ്പം / ഭാരം കുറവ് (പരിധി 1%)","severity":"violation","chargedAmount":800,"allowedAmount":128,"illegalOvercharge":672,"detail":"25.0 kg cut vs max 4.0 kg allowed without lab test.","detailMl":"ലാബ് ടെസ്റ്റ് ഇല്ലാതെ 25.0 kg കുറച്ചു (പരമാവധി 4.0 kg)."},{"id":"handling","title":"Handling / Hamali Fees","titleMl":"ചുമട്ടുകൂലി / മറ്റ് ഫീസ്","severity":"violation","chargedAmount":650,"allowedAmount":200,"illegalOvercharge":450,"detail":"Inflated handling vs ₹0.50/kg benchmark (min ₹50).","detailMl":"സാധാരണ നിരക്കായ ₹0.50/kg-നേക്കാൾ കൂടുതൽ."},{"id":"arithmetic","title":"Slip Arithmetic Check","titleMl":"ബിൽ കണക്ക് പരിശോധന","severity":"violation","chargedAmount":9800,"allowedAmount":10326,"illegalOvercharge":526,"detail":"Paid ₹9,800 instead of slip arithmetic net ₹10,326.","detailMl":"ബിൽ പ്രകാരം ₹10,326 കിട്ടേണ്ടിടത്ത് ₹9,800 മാത്രമാണ് നൽകിയത്."}]'::jsonb
    ),
    (
      'Lakshmi Devi', 'krishibhavan-walkin', 400.00, 32.00, 256.00,
      3.00, 180.00, 12268.00, 2.00,
      12216.00, 12268.00, 0.00, 'clean',
      '[{"id":"commission","title":"Commission Fee (Cap 2%)","titleMl":"കമ്മീഷൻ ഫീസ് (പരിധി 2%)","severity":"ok","chargedAmount":256,"allowedAmount":256,"illegalOvercharge":0,"detail":"Within 2% APMC/VFPCK norm.","detailMl":"2% നിയമാനുസൃത പരിധിക്കുള്ളിലാണ്."},{"id":"moisture","title":"Moisture / Weight Cut (Cap 1%)","titleMl":"ഈർപ്പം / ഭാരം കുറവ് (പരിധി 1%)","severity":"ok","chargedAmount":96,"allowedAmount":128,"illegalOvercharge":0,"detail":"3.0 kg cut is within 1% allowance.","detailMl":"ഭാരം കുറവ് അനുവദനീയ പരിധിക്കുള്ളിലാണ്."},{"id":"handling","title":"Handling / Hamali Fees","titleMl":"ചുമട്ടുകൂലി / മറ്റ് ഫീസ്","severity":"ok","chargedAmount":180,"allowedAmount":200,"illegalOvercharge":0,"detail":"Within standard handling norm.","detailMl":"ചുമട്ടുകൂലി ന്യായമായ പരിധിയിലാണ്."},{"id":"arithmetic","title":"Slip Arithmetic Check","titleMl":"ബിൽ കണക്ക് പരിശോധന","severity":"ok","chargedAmount":12268,"allowedAmount":12268,"illegalOvercharge":0,"detail":"Buyer payout matches slip deductions accurately.","detailMl":"ബില്ലിലെ കണക്കും കിട്ടിയ തുകയും പൊരുത്തപ്പെടുന്നു."}]'::jsonb
    )
) as s(
  farmer_name, channel, weight_kg, agreed_rate_per_kg, commission_charged,
  moisture_cut_kg, handling_fees_charged, net_paid_by_buyer, commission_cap_pct,
  expected_fair_payout, actual_slip_payout, total_illegal_overcharge, verdict, flags
)
where not exists (select 1 from public.bill_audits);
