import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// The admin database connection (Supabase service role). Server code only.
// It skips the database's row rules, so the code that uses it must check permissions first.

// Returns null when the settings are missing, for code that should stop politely (cron jobs, emails).
export function getAdminClientOrNull(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey);
}

// Throws a clear error when the settings are missing.
export function createAdminClient(): SupabaseClient {
  const client = getAdminClientOrNull();
  if (!client) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  return client;
}
