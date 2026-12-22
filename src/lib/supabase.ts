import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const url = __SUPABASE_URL__;
const anon = __SUPABASE_ANON_KEY__;

/** null when Supabase isn't configured — the app then runs in on-device mode. */
export const supabase: SupabaseClient | null =
  url && anon
    ? createClient(url, anon, {
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

export async function authHeader(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** Sends the user to Google, then back to this page signed in. */
export async function signInWithGoogle() {
  if (!supabase) throw new Error('Accounts are not set up yet.');
  // Ask Supabase first, so a disabled provider shows a clear message instead of a raw JSON error page.
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: anon } });
    if (r.ok) {
      const s = await r.json();
      if (s?.external && s.external.google === false) {
        throw new Error('Google sign-in is not turned on yet: Supabase → Authentication → Sign In / Providers → Google → Enable, paste the Client ID and secret, Save.');
      }
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Google sign-in')) throw e;
    /* network hiccup: just try the redirect */
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' }, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (data?.url) window.location.assign(data.url);
}

/** Removes the ?code=… / #access_token=… left in the address bar after an OAuth redirect. */
export function cleanAuthParamsFromUrl() {
  const u = new URL(window.location.href);
  const had = ['code', 'error', 'error_code', 'error_description', 'state'].some((k) => u.searchParams.has(k));
  if (!had && !u.hash.includes('access_token')) return;
  ['code', 'error', 'error_code', 'error_description', 'state'].forEach((k) => u.searchParams.delete(k));
  window.history.replaceState(null, '', u.pathname + (u.search === '?' ? '' : u.search));
}

/** Error Supabase/Google put in the URL when sign-in fails (e.g. provider not enabled). */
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

export function avatarUrl(user: User | null | undefined): string | null {
  const m = user?.user_metadata || {};
  return m.avatar_url || m.picture || null;
}

export function signInMethod(user: User | null | undefined): string {
  const p = user?.app_metadata?.provider;
  return p === 'google' ? 'Google' : p === 'email' ? 'email & password' : p || 'email';
}
