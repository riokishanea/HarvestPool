import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return "Hidden";
  return `+91 ••••• ${digits.slice(-5)}`;
}

export function hashPhone(raw: string): string {
  const normalized = (raw || "demo-farmer").replace(/\D/g, "") || raw.trim().toLowerCase();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function getSupabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}

function getSupabaseSecretKey(): string | undefined {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseSecretKey());
}

let cachedClient: SupabaseClient | null = null;
let cachedKey = "";

/**
 * Server-only Supabase admin client (bypasses RLS strictly inside Next.js API routes).
 * Never import this module into Client Components.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseSecretKey();
  if (!url || !key) return null;

  const signature = `${url}:${key.slice(0, 8)}`;
  if (!cachedClient || cachedKey !== signature) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedKey = signature;
  }
  return cachedClient;
}
