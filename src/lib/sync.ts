import { create } from 'zustand';
import { supabase } from './supabase';
import { useStore, SYNC_KEYS, type SyncKey, type DataState } from '../store/store';

type Status = 'off' | 'syncing' | 'synced' | 'error';
export const useSync = create<{ status: Status; error?: string; last?: number }>(() => ({ status: 'off' }));

const lastPushed: Partial<Record<SyncKey, number>> = {};
let unsub: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let userId: string | null = null;

const ARRAY_ID_KEYS: Partial<Record<SyncKey, string>> = {
  log: 'id',
  workouts: 'id',
  customFoods: 'id',
  savedMeals: 'id',
  routines: 'id',
  customExercises: 'id',
  weights: 'date',
  chat: 'id',
};

function isEmpty(v: unknown) {
  if (v == null) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}

/** First sync of this account on this device: union lists so nothing logged offline is lost. */
function mergeFirst(key: SyncKey, local: unknown, remote: unknown): unknown {
  const idKey = ARRAY_ID_KEYS[key];
  if (idKey && Array.isArray(local) && Array.isArray(remote)) {
    const map = new Map<string, unknown>();
    for (const x of remote as Record<string, unknown>[]) map.set(String(x[idKey]), x);
    for (const x of local as Record<string, unknown>[]) if (!map.has(String(x[idKey]))) map.set(String(x[idKey]), x);
    return [...map.values()];
  }
  if ((key === 'water' || key === 'plans') && local && remote && typeof local === 'object') {
    return { ...(local as object), ...(remote as object) };
  }
  return remote;
}

async function pull(firstTime: boolean) {
  if (!supabase || !userId) return;
  const { data, error } = await supabase.from('user_data').select('key, data, updated_at').eq('user_id', userId);
  if (error) throw error;
  const state = useStore.getState();
  const patch: Partial<DataState> = {};
  const metaPatch: Partial<Record<SyncKey, number>> = {};
  const remoteKeys = new Set<string>();

  for (const row of data || []) {
    const key = row.key as SyncKey;
    if (!SYNC_KEYS.includes(key)) continue;
    remoteKeys.add(key);
    const remoteAt = Number(row.updated_at);
    const localAt = state.meta[key] || 0;
    if (firstTime && localAt && !isEmpty(state[key]) && remoteAt !== localAt) {
      (patch as Record<string, unknown>)[key] = mergeFirst(key, state[key], row.data);
      metaPatch[key] = Date.now(); // merged result must be pushed back
    } else if (remoteAt > localAt) {
      (patch as Record<string, unknown>)[key] = row.data;
      metaPatch[key] = remoteAt;
      lastPushed[key] = remoteAt;
    } else {
      lastPushed[key] = Math.min(lastPushed[key] ?? remoteAt, remoteAt);
    }
  }
  if (Object.keys(patch).length) useStore.getState().applyRemote(patch, metaPatch);
  // Collections never uploaded before:
  for (const k of SYNC_KEYS) if (!remoteKeys.has(k) && !lastPushed[k]) lastPushed[k] = 0;
}

async function push() {
  if (!supabase || !userId) return;
  const state = useStore.getState();
  const rows = SYNC_KEYS.filter((k) => (state.meta[k] || 0) > (lastPushed[k] || 0)).map((k) => ({
    user_id: userId!,
    key: k,
    data: state[k],
    updated_at: state.meta[k]!,
  }));
  if (!rows.length) return;
  useSync.setState({ status: 'syncing' });
  const { error } = await supabase.from('user_data').upsert(rows, { onConflict: 'user_id,key' });
  if (error) throw error;
  for (const r of rows) lastPushed[r.key] = r.updated_at;
  useSync.setState({ status: 'synced', last: Date.now(), error: undefined });
}

function schedulePush(delay = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    push().catch((e) => useSync.setState({ status: 'error', error: friendly(e) }));
  }, delay);
}

function friendly(e: unknown) {
  const msg = e instanceof Error ? e.message : (e as { message?: string })?.message || String(e);
  if (/relation .*user_data.* does not exist|Could not find the table/i.test(msg))
    return 'Cloud table missing: run supabase/schema.sql in your Supabase SQL editor.';
  if (/failed to fetch|networkerror|load failed/i.test(msg))
    return navigator.onLine ? "Can't reach Supabase right now. Changes are saved on this device and will sync later." : 'Offline. Changes are saved on this device and will sync when you are back online.';
  if (/JWT|session|refresh token/i.test(msg)) return 'Your session expired. Sign out and back in.';
  return msg;
}

const onVisible = () => {
  if (document.visibilityState === 'visible' && userId) {
    pull(false)
      .then(() => schedulePush(200))
      .catch((e) => useSync.setState({ status: 'error', error: friendly(e) }));
  }
};

export async function startSync(uid: string) {
  if (!supabase) return;
  if (userId === uid && unsub) return;
  stopSync();
  userId = uid;
  useSync.setState({ status: 'syncing' });
  const flag = `locked-synced-${uid}`;
  const firstTime = !localStorage.getItem(flag);
  try {
    await pull(firstTime);
    localStorage.setItem(flag, '1');
    await push();
    useSync.setState({ status: 'synced', last: Date.now(), error: undefined });
  } catch (e) {
    useSync.setState({ status: 'error', error: friendly(e) });
  }
  unsub = useStore.subscribe((s, prev) => {
    if (s.meta !== prev.meta) schedulePush();
  });
  document.addEventListener('visibilitychange', onVisible);
}

export function stopSync() {
  unsub?.();
  unsub = null;
  userId = null;
  if (timer) clearTimeout(timer);
  document.removeEventListener('visibilitychange', onVisible);
  for (const k of Object.keys(lastPushed)) delete lastPushed[k as SyncKey];
  useSync.setState({ status: 'off' });
}

export function syncNow() {
  onVisible();
}
