import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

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

const AUTH_PARAMS = ['code', 'error', 'error_code', 'error_description', 'type'];

/** Removes the tokens/params left in the address bar after opening an email confirm or reset link. */
export function cleanAuthParamsFromUrl() {
  const u = new URL(window.location.href);
  const had = AUTH_PARAMS.some((k) => u.searchParams.has(k));
  if (!had && !/access_token|error_description/.test(u.hash)) return;
  AUTH_PARAMS.forEach((k) => u.searchParams.delete(k));
  window.history.replaceState(null, '', u.pathname + (u.search === '?' ? '' : u.search));
}

/** Error Supabase puts in the URL when an email link fails (e.g. expired). */
export function authErrorFromUrl(): string | null {
  const u = new URL(window.location.href);
  const hash = new URLSearchParams(u.hash.replace(/^#/, ''));
  const msg = u.searchParams.get('error_description') || hash.get('error_description');
  return msg ? msg.replace(/\+/g, ' ') : null;
}

export function displayName(user: User | null | undefined): string {
  const m = user?.user_metadata || {};
  return m.full_name || m.name || user?.email?.split('@')[0] || 'You';
}
