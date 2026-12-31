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

-- Enable Row Level Security on every exposed table (deny-by-default for anon/authenticated)
alter table public.farmers enable row level security;
alter table public.truck_pools enable row level security;
alter table public.truck_bids enable row level security;
alter table public.pool_entries enable row level security;
alter table public.whatsapp_sessions enable row level security;

-- Revoke direct public Data API access; Next.js server uses SUPABASE_SECRET_KEY
revoke all on table public.farmers from anon, authenticated;
revoke all on table public.truck_pools from anon, authenticated;
revoke all on table public.truck_bids from anon, authenticated;
revoke all on table public.pool_entries from anon, authenticated;
revoke all on table public.whatsapp_sessions from anon, authenticated;

-- Idempotent Seed Data matching the verified 400 kg Tomato worked example:
-- 2,515 kg total in winning ₹3,500 Eicher bid -> ₹1.39/kg freight
-- Ramesh Nair (400 kg A): Gross ₹12,800 - Freight ₹556.66 - 2% fee ₹256 = ₹11,987 (+₹4,787 vs ₹7,200 broker)
insert into public.farmers (
  farmer_code, name, phone_masked, village, panchayat, primary_crop, land_acres, channel
) values
  ('HP-KTP-001', 'Ramesh Nair',     '+91 ••••• 11201', 'Kuttippuram', 'Kuttippuram Krishi Bhavan', 'tomato', 1.75, 'whatsapp'),
  ('HP-KTP-002', 'Lakshmi Devi',    '+91 ••••• 11202', 'Valanchery',  'Kuttippuram Krishi Bhavan', 'tomato', 2.40, 'whatsapp'),
  ('HP-KTP-003', 'Suresh Kumar',    '+91 ••••• 11203', 'Edappal',     'Kuttippuram Krishi Bhavan', 'banana', 2.10, 'whatsapp'),
  ('HP-KTP-004', 'Fathima Beevi',   '+91 ••••• 11204', 'Pattambi',    'Kuttippuram Krishi Bhavan', 'tomato', 1.50, 'krishibhavan-walkin'),
  ('HP-KTP-005', 'Joseph Varghese', '+91 ••••• 11205', 'Tirur',       'Kuttippuram Krishi Bhavan', 'onion',  2.00, 'krishibhavan-walkin')
on conflict (farmer_code) do nothing;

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
