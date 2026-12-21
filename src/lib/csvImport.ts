import Papa from 'papaparse';
import type { SetType, WeightEntry, Workout, WorkoutExercise } from './types';
import { uid, KG_PER_LB, dateStr } from './utils';

// Imports Hevy exports (workouts CSV and measurements CSV) and Strong-app CSVs.
// Column names are matched loosely so small format changes don't break it.

type Row = Record<string, string>;
const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export function parseFlexibleDate(s: string): Date | null {
  if (!s) return null;
  const t = s.trim();
  // Hevy: "16 Dec 2024, 18:05"  or "Dec 16, 2024, 6:05 PM"
  let m = t.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (m) {
    let h = Number(m[4]);
    if (m[7]) h = (h % 12) + (/pm/i.test(m[7]) ? 12 : 0);
    return new Date(Number(m[3]), MONTHS[m[2].toLowerCase()] ?? 0, Number(m[1]), h, Number(m[5]), Number(m[6] || 0));
  }
  m = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (m) {
    let h = Number(m[4]);
    if (m[7]) h = (h % 12) + (/pm/i.test(m[7]) ? 12 : 0);
    return new Date(Number(m[3]), MONTHS[m[1].toLowerCase()] ?? 0, Number(m[2]), h, Number(m[5]), Number(m[6] || 0));
  }
  // ISO-ish: "2024-12-16 18:05:00"
  const iso = new Date(t.includes('T') ? t : t.replace(' ', 'T'));
  if (!Number.isNaN(+iso)) return iso;
  const d = new Date(t);
  return Number.isNaN(+d) ? null : d;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function pick(row: Row, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = row[n];
    if (v !== undefined && v !== '') return v;
  }
  return undefined;
}

const toNum = (v?: string) => {
  if (v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export type CsvResult =
  | { kind: 'workouts'; workouts: Workout[]; format: string }
  | { kind: 'measurements'; weights: WeightEntry[] }
  | { kind: 'unknown'; headers: string[] };

export function parseCsv(text: string, assumeLbs = true): CsvResult {
  const parsed = Papa.parse<Row>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: true,
    transformHeader: norm,
    delimiter: '', // auto (Strong uses ';' in some locales)
  });
  const rows = parsed.data;
  const headers = parsed.meta.fields || [];
  const has = (h: string) => headers.includes(h);

  // ----- Hevy measurements export -----
  if (!has('exercise_title') && !has('exercise_name') && has('date') && headers.some((h) => h.startsWith('weight'))) {
    const weights: WeightEntry[] = [];
    for (const r of rows) {
      const d = parseFlexibleDate(r.date);
      if (!d) continue;
      let kg = toNum(pick(r, 'weight_kg'));
      if (kg == null) {
        const lb = toNum(pick(r, 'weight_lbs', 'weight_lb'));
        if (lb != null) kg = lb * KG_PER_LB;
      }
      if (kg == null) {
        const w = toNum(pick(r, 'weight'));
        if (w != null) kg = assumeLbs ? w * KG_PER_LB : w;
      }
      if (kg == null || kg <= 0) continue;
      const bf = toNum(pick(r, 'fat_percent', 'body_fat', 'body_fat_percent'));
      const waist = toNum(pick(r, 'waist_cm'));
      weights.push({ date: dateStr(d), kg, ...(bf != null ? { bodyFat: bf } : {}), ...(waist != null ? { waistCm: waist } : {}) });
    }
    return { kind: 'measurements', weights };
  }

  const isHevy = has('exercise_title') && has('start_time');
  const isStrong = has('exercise_name') && (has('date') || has('workout_name'));
  if (!isHevy && !isStrong) return { kind: 'unknown', headers };

  const workouts = new Map<string, Workout>();
  const lastExercise = new Map<string, { ex: WorkoutExercise; lastIdx: number | null }>();

  for (const r of rows) {
    const title = pick(r, 'title', 'workout_name') || 'Workout';
    const startRaw = pick(r, 'start_time', 'date') || '';
    const start = parseFlexibleDate(startRaw);
    if (!start) continue;
    const key = `${startRaw}|${title}`;
    let w = workouts.get(key);
    if (!w) {
      let end = parseFlexibleDate(pick(r, 'end_time') || '');
      if (!end) {
        // Strong: "Duration" like "1h 5m" or seconds
        const dur = pick(r, 'duration', 'duration_sec') || '';
        const h = Number(dur.match(/(\d+)\s*h/)?.[1] || 0);
        const m = Number(dur.match(/(\d+)\s*m/)?.[1] || 0);
        const mins = h * 60 + m || (toNum(dur) ? Number(dur) / 60 : 60);
        end = new Date(+start + mins * 60000);
      }
      w = {
        id: uid(),
        title,
        start: start.toISOString(),
        end: end.toISOString(),
        notes: pick(r, 'description', 'workout_notes'),
        exercises: [],
        source: 'csv',
      };
      workouts.set(key, w);
    }

    const exName = pick(r, 'exercise_title', 'exercise_name') || 'Exercise';
    const setIdx = toNum(pick(r, 'set_index', 'set_order'));
    const prev = lastExercise.get(key);
    let ex: WorkoutExercise;
    const restarted = setIdx != null && prev?.lastIdx != null && setIdx <= prev.lastIdx;
    if (prev && prev.ex.name === exName && !restarted) {
      ex = prev.ex;
    } else {
      ex = { name: exName, notes: pick(r, 'exercise_notes', 'notes'), supersetId: toNum(pick(r, 'superset_id')), sets: [] };
      w.exercises.push(ex);
    }
    lastExercise.set(key, { ex, lastIdx: setIdx });

    let weightKg = toNum(pick(r, 'weight_kg'));
    if (weightKg == null) {
      const lbs = toNum(pick(r, 'weight_lbs', 'weight_lb'));
      if (lbs != null) weightKg = lbs * KG_PER_LB;
      else {
        const wv = toNum(pick(r, 'weight'));
        if (wv != null) weightKg = assumeLbs ? wv * KG_PER_LB : wv;
      }
    }
    let distanceM = toNum(pick(r, 'distance_meters'));
    if (distanceM == null) {
      const km = toNum(pick(r, 'distance_km'));
      const mi = toNum(pick(r, 'distance_miles', 'distance_mi'));
      const generic = toNum(pick(r, 'distance'));
      distanceM = km != null ? km * 1000 : mi != null ? mi * 1609.344 : generic != null ? generic * (assumeLbs ? 1609.344 : 1000) : null;
    }
    const rawType = (pick(r, 'set_type') || '').toLowerCase();
    const strongOrder = pick(r, 'set_order') || '';
    const type: SetType = rawType.includes('warm') || strongOrder === 'W' ? 'warmup' : rawType.includes('fail') || strongOrder === 'F' ? 'failure' : rawType.includes('drop') || strongOrder === 'D' ? 'dropset' : 'normal';

    ex.sets.push({
      type,
      weightKg,
      reps: toNum(pick(r, 'reps')),
      rpe: toNum(pick(r, 'rpe')),
      durationSec: toNum(pick(r, 'duration_seconds', 'seconds')),
      distanceM,
      done: true,
    });
  }

  return { kind: 'workouts', workouts: [...workouts.values()], format: isHevy ? 'Hevy' : 'Strong' };
}
