import { authHeader } from './supabase';
import { useStore } from '../store/store';
import type { ChatTurnIn, FoodSearchResult } from './apiTypes';

async function post<T>(path: string, body: unknown, extraHeaders: Record<string, string> = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await authHeader()), ...extraHeaders },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('The server took too long to answer. Try again.');
    throw new Error(navigator.onLine ? 'Could not reach the server. Try again.' : "You're offline. Check your connection.");
  } finally {
    clearTimeout(timer);
  }
  const data = await r.json().catch(() => ({
    error: r.status === 502 || r.status === 504 ? 'The AI took too long and the server gave up. Try again.' : `Server error ${r.status}`,
  }));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data as T;
}

export type AiFoodItem = Record<string, unknown> & { name: string; serving?: string; grams?: number; calories?: number; confidence?: string };

export const ai = {
  scanFood: (image: { mimeType: string; base64: string }, text?: string) =>
    post<{ items: AiFoodItem[]; notes?: string }>('/api/ai', { action: 'scan-food', image, text }),
  scanLabel: (image: { mimeType: string; base64: string }, text?: string) =>
    post<{ items: AiFoodItem[]; notes?: string }>('/api/ai', { action: 'scan-label', image, text }),
  parseFood: (text: string) => post<{ items: AiFoodItem[]; notes?: string }>('/api/ai', { action: 'parse-food', text }),
  weeklyPlan: (dates: string[], text: string, context: unknown) =>
    post<{ plan: unknown; model: string }>('/api/ai', { action: 'weekly-plan', dates, text, context }),
  coach: (text: string, history: ChatTurnIn[], context: unknown) =>
    post<{ reply: string; model: string }>('/api/ai', { action: 'coach', text, history, context }),
};

export async function searchFoods(q: string): Promise<{ results: FoodSearchResult[]; warning?: string }> {
  const r = await fetch(`/api/food?q=${encodeURIComponent(q)}`);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Search failed');
  return data;
}

export async function lookupBarcode(code: string): Promise<FoodSearchResult | null> {
  const r = await fetch(`/api/food?barcode=${encodeURIComponent(code)}`);
  const data = await r.json().catch(() => ({}));
  return data.food || null;
}

export async function hevy<T = unknown>(method: 'GET' | 'POST' | 'PUT', path: string, query?: Record<string, string | number>, body?: unknown): Promise<T> {
  const key = useStore.getState().settings.hevyApiKey.trim();
  return post<T>('/api/hevy', { method, path, query, body }, key ? { 'x-hevy-key': key } : {});
}
