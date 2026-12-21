import { getEnv } from './util.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const FALLBACK_MODEL = 'gemini-2.5-flash';
let cachedModel: string | null = null;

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

/** Picks the newest general-purpose "Flash" model this key can use. */
async function pickModel(): Promise<string> {
  const pinned = getEnv('GEMINI_MODEL');
  if (pinned) return pinned.replace(/^models\//, '');
  if (cachedModel) return cachedModel;
  try {
    const r = await fetch(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': apiKey() } });
    if (r.ok) {
      const data = await r.json();
      const names: string[] = (data.models || [])
        .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: { name: string }) => m.name.replace(/^models\//, ''))
        .filter((n: string) => /^gemini-[\d.]+-flash/.test(n))
        .filter((n: string) => !/(lite|image|tts|audio|live|exp|thinking|native|robotics|computer|8b)/.test(n));
      names.sort((a, b) => {
        const dv = versionOf(b) - versionOf(a);
        if (dv) return dv;
        const stable = (n: string) => (/-(preview|\d{2,})/.test(n) ? 1 : 0); // prefer stable names
        return stable(a) - stable(b) || a.length - b.length;
      });
      if (names[0]) return (cachedModel = names[0]);
    }
  } catch {
    /* fall through */
  }
  return (cachedModel = FALLBACK_MODEL);
}

async function callModel(model: string, body: unknown) {
  return fetch(`${API}/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey() },
    body: JSON.stringify(body),
  });
}

export async function generate(opts: {
  system: string;
  prompt: string;
  image?: { mimeType: string; base64: string };
  history?: ChatTurn[];
  json?: boolean;
  temperature?: number;
}): Promise<{ text: string; model: string }> {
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

  let model = await pickModel();
  let r = await callModel(model, body);
  if ((r.status === 404 || r.status === 400) && model !== FALLBACK_MODEL && !getEnv('GEMINI_MODEL')) {
    // Auto-picked model refused the request: retry once on a known-good model.
    const err = await r.text();
    if (r.status === 404 || /model/i.test(err)) {
      model = cachedModel = FALLBACK_MODEL;
      r = await callModel(model, body);
    }
  }
  if (!r.ok) {
    const err = await r.text();
    if (r.status === 429) throw new HttpError(429, 'AI is rate-limited right now (free tier). Try again in a minute.');
    throw new HttpError(502, `AI request failed (${r.status}): ${err.slice(0, 300)}`);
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
