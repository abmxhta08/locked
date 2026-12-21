import { getEnv, json, requireUser } from '../shared/util.ts';

// Proxy to the Hevy public API (https://api.hevyapp.com, requires Hevy Pro).
// The browser can't call Hevy directly (CORS), so it calls:
//   POST /api/hevy  { method: "GET", path: "/v1/workouts", query: { page: 1, pageSize: 10 }, body?: {...} }
// with the user's key in the "x-hevy-key" header, or the HEVY_API_KEY env var is used.

const BASE = 'https://api.hevyapp.com';

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let input: { method?: string; path?: string; query?: Record<string, string | number>; body?: unknown };
  try {
    input = await req.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const userKey = req.headers.get('x-hevy-key')?.trim();
  let key = userKey;
  if (!key) {
    key = getEnv('HEVY_API_KEY');
    if (!key) return json({ error: 'No Hevy API key. Add it in Settings → Hevy.' }, 400);
    const denied = await requireUser(req); // server key: only for signed-in users
    if (denied) return denied;
  }

  const method = (input.method || 'GET').toUpperCase();
  const path = input.path || '';
  if (!/^\/v1\/[a-z_/0-9-]+$/i.test(path) || !['GET', 'POST', 'PUT'].includes(method)) {
    return json({ error: 'Path not allowed' }, 400);
  }
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(input.query || {})) url.searchParams.set(k, String(v));

  const r = await fetch(url, {
    method,
    headers: { 'api-key': key, accept: 'application/json', ...(input.body ? { 'content-type': 'application/json' } : {}) },
    body: input.body ? JSON.stringify(input.body) : undefined,
  });
  const text = await r.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  if (!r.ok) {
    const msg =
      r.status === 401 || r.status === 403
        ? 'Hevy rejected the API key. Check it at hevy.com/settings?developer (requires Hevy Pro).'
        : `Hevy API error ${r.status}`;
    return json({ error: msg, details: data }, r.status);
  }
  return json(data);
};

export const config = { path: '/api/hevy' };
