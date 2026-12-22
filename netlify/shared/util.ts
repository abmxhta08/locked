// Shared helpers for the Netlify edge functions (run on Deno at Netlify,
// and on Node inside `npm run dev`). No Node- or Deno-only APIs here.

// deno-lint-ignore no-explicit-any
const g = globalThis as any;

export function getEnv(name: string): string | undefined {
  try {
    const v = g.Netlify?.env?.get?.(name);
    if (v) return v;
  } catch {
    /* ignore */
  }
  try {
    const v = g.Deno?.env?.get?.(name);
    if (v) return v;
  } catch {
    /* ignore */
  }
  return g.process?.env?.[name];
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function supabaseConfig() {
  const url =
    getEnv('VITE_SUPABASE_URL') ||
    getEnv('VITE_SUPABASE_DATABASE_URL') ||
    getEnv('SUPABASE_URL') ||
    getEnv('SUPABASE_DATABASE_URL');
  const anon =
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY') ||
    getEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ||
    getEnv('SUPABASE_PUBLISHABLE_KEY');
  return url && anon ? { url: url.replace(/\/$/, ''), anon } : null;
}

/**
 * When Supabase accounts are configured, only signed-in users may call the
 * AI endpoints (so strangers can't burn your quota). Optionally limited to
 * ALLOWED_EMAILS. Returns an error Response, or null when allowed.
 */
export async function requireUser(req: Request): Promise<Response | null> {
  const sb = supabaseConfig();
  if (!sb) return null; // single-user mode, no accounts configured
  const auth = req.headers.get('authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return json({ error: 'Please sign in to use AI features.' }, 401);
  const r = await fetch(`${sb.url}/auth/v1/user`, { headers: { authorization: auth, apikey: sb.anon } });
  if (!r.ok) return json({ error: 'Your session expired. Please sign in again.' }, 401);
  const user = await r.json();
  const allowed = (getEnv('ALLOWED_EMAILS') || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length && !allowed.includes(String(user.email || '').toLowerCase())) {
    return json({ error: 'This account is not allowed to use the AI features.' }, 403);
  }
  return null;
}
