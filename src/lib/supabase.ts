import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = __SUPABASE_URL__;
const anon = __SUPABASE_ANON_KEY__;

/** null when Supabase isn't configured — the app then runs in on-device mode. */
export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null;

export async function authHeader(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}
