import { getEnv } from './util.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const FALLBACK_MODEL = 'gemini-2.5-flash';

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };
export type ChatTurn = { role: 'user' | 'model'; text: string };

function apiKey(): string {
  const key = getEnv('GEMINI_API_KEY') || getEnv('GOOGLE_API_KEY');
  if (!key) throw new HttpError(500, 'GEMINI_API_KEY is not set. Add it in Netlify → Site configuration → Environment variables.');
  return key;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function versionOf(name: string): number {
  const m = name.match(/gemini-(\d+)(?:\.(\d+))?/);
  return m ? Number(m[1]) + Number(m[2] || 0) / 10 : 0;
}

// Known-good models to fall back to, in order, when the preferred one is busy or missing.
const BACKUPS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'];
let cachedChain: string[] | null = null;

/** Ordered list of models to try: newest general-purpose Flash first, then lighter/older backups. */
async function modelChain(): Promise<string[]> {
  if (cachedChain) return cachedChain;
  const pinned = getEnv('GEMINI_MODEL')?.replace(/^models\//, '');
  let available: string[] = [];
  try {
    const res = await fetch(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': apiKey() } });
    if (res.ok) {
      const list = await res.json();
      available = (list.models || [])
        .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: { name: string }) => m.name.replace(/^models\//, ''));
    }
  } catch {
    /* fall through to static list */
  }
  const isStable = (n: string) => !/-(preview|exp|\d{2,})/.test(n);
  const flash = available
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/lite/.test(n))
    .filter((n) => !/(image|tts|audio|live|thinking|native|robotics|computer|8b)/.test(n))
    .sort((a, b) => versionOf(b) - versionOf(a) || Number(isStable(b)) - Number(isStable(a)) || a.length - b.length);
  const backups = available.length ? BACKUPS.filter((m) => available.includes(m)) : BACKUPS;
  const chain = [...new Set([...(pinned ? [pinned] : []), ...flash.slice(0, 2), ...backups])].slice(0, 5);
  return (cachedChain = chain.length ? chain : [FALLBACK_MODEL]);
}

async function callModel(model: string, body: unknown) {
  return fetch(`${API}/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey() },
    body: JSON.stringify(body),
  });
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

export type GenerateOpts = {
  system: string;
  prompt: string;
  image?: { mimeType: string; base64: string };
  history?: ChatTurn[];
  json?: boolean;
  temperature?: number;
  /** Claude only: how hard to think. Defaults to low. */
  effort?: 'low' | 'medium' | 'high';
};

export function geminiConfigured(): boolean {
  return !!(getEnv('GEMINI_API_KEY') || getEnv('GOOGLE_API_KEY'));
}

export async function generateGemini(opts: GenerateOpts): Promise<{ text: string; model: string }> {
  const parts: Part[] = [];
  if (opts.image) parts.push({ inline_data: { mime_type: opts.image.mimeType, data: opts.image.base64 } });
  parts.push({ text: opts.prompt });

  const contents = [
    ...(opts.history || []).map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
    { role: 'user', parts },
  ];
  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig: {
      temperature: opts.temperature ?? 0.4,
      ...(opts.json ? { responseMimeType: 'application/json' } : {}),
    },
  };

  const chain = await modelChain();
  let r: Response | null = null;
  let model = chain[0];
  let lastStatus = 0;
  let lastErr = '';
  const started = Date.now();
  outer: for (const m of chain) {
    model = m;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() - started > 20000) break outer; // stay well inside the function time limit
      r = await callModel(m, body);
      if (r.ok) break outer;
      lastStatus = r.status;
      lastErr = await r.text();
      const busy = r.status === 503 || r.status === 500 || r.status === 429;
      const missing = r.status === 404 || (r.status === 400 && /model/i.test(lastErr));
      if (missing) break; // try next model
      if (!busy) break outer; // real error (bad request, bad key): don't keep trying
      if (attempt === 0 && r.status !== 429) await sleep(700); // one quick retry, then next model
      else break;
    }
  }
  if (!r || !r.ok) {
    if (lastStatus === 429) throw new HttpError(429, 'AI limit reached on the free tier. Try again in a minute.');
    if (lastStatus === 503 || lastStatus === 500) throw new HttpError(503, "Google's AI is overloaded right now. Wait a few seconds and try again.");
    if (/api key/i.test(lastErr)) throw new HttpError(401, 'Your GEMINI_API_KEY was rejected. Check it in Netlify environment variables.');
    throw new HttpError(502, `AI request failed (${lastStatus}): ${lastErr.slice(0, 200)}`);
  }
  const data = await r.json();
  const text: string = (data.candidates?.[0]?.content?.parts || [])
    .filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
    .map((p: { text: string }) => p.text)
    .join('');
  if (!text) throw new HttpError(502, 'AI returned an empty response. Try again.');
  return { text, model };
}

/** Parses JSON from model output, tolerating ```json fences or stray prose. */
export function parseJson<T = unknown>(text: string): T {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new HttpError(502, 'AI returned something that was not valid JSON. Try again.');
  }
}
