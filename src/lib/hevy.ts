import { hevy } from './api';
import type { Exercise, ExerciseType, Routine, SetType, Workout, WorkoutSet } from './types';
import { uid, normName } from './utils';
import { useStore } from '../store/store';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

const SET_TYPES: SetType[] = ['warmup', 'normal', 'failure', 'dropset'];
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function mapHevyWorkout(w: Any): Workout {
  return {
    id: uid(),
    hevyId: String(w.id),
    title: w.title || 'Workout',
    start: w.start_time || w.created_at,
    end: w.end_time || w.start_time || w.created_at,
    notes: w.description || undefined,
    source: 'hevy',
    exercises: (w.exercises || []).map((e: Any) => ({
      name: e.title || e.exercise_title || 'Exercise',
      hevyTemplateId: e.exercise_template_id || undefined,
      notes: e.notes || undefined,
      supersetId: e.superset_id ?? e.supersets_id ?? null,
      sets: (e.sets || []).map(
        (s: Any): WorkoutSet => ({
          type: SET_TYPES.includes(s.type) ? s.type : 'normal',
          weightKg: num(s.weight_kg),
          reps: num(s.reps),
          rpe: num(s.rpe),
          durationSec: num(s.duration_seconds),
          distanceM: num(s.distance_meters),
          done: true,
        }),
      ),
    })),
  };
}

const HEVY_TYPE: Record<string, ExerciseType> = {
  weight_reps: 'weight_reps',
  reps_only: 'reps_only',
  bodyweight_reps: 'weighted_bodyweight',
  bodyweight_weighted: 'weighted_bodyweight',
  bodyweight_assisted_reps: 'weighted_bodyweight',
  duration: 'duration',
  distance_duration: 'distance_duration',
  short_distance_weight: 'weight_reps',
  weight_duration: 'weight_reps',
  floors_duration: 'duration',
  steps_duration: 'duration',
};

/** Test the key and return the total number of workouts. */
export async function hevyCount(): Promise<number> {
  const r = await hevy<Any>('GET', '/v1/workouts/count');
  return Number(r.workout_count ?? r.count ?? 0);
}

export async function syncHevyWorkouts(onProgress?: (done: number, total: number) => void): Promise<{ added: number; updated: number; deleted: number }> {
  const store = useStore.getState();
  const since = store.settings.hevyLastSync;
  const startedAt = Date.now();
  let deleted = 0;
  const collected: Workout[] = [];

  let usedEvents = false;
  if (since && store.workouts.some((w) => w.source === 'hevy')) {
    try {
      let page = 1;
      let pageCount = 1;
      const deletedIds: string[] = [];
      do {
        const r = await hevy<Any>('GET', '/v1/workouts/events', { page, pageSize: 10, since: new Date(since - 60_000).toISOString() });
        pageCount = Number(r.page_count || 1);
        for (const ev of r.events || []) {
          if (ev.type === 'deleted') deletedIds.push(String(ev.id ?? ev.workout?.id));
          else if (ev.workout) collected.push(mapHevyWorkout(ev.workout));
        }
        onProgress?.(page, pageCount);
        page++;
      } while (page <= pageCount);
      if (deletedIds.length) {
        const s = useStore.getState();
        const keep = s.workouts.filter((w) => !(w.hevyId && deletedIds.includes(w.hevyId)));
        deleted = s.workouts.length - keep.length;
        if (deleted) s.applyRemote({ workouts: keep }, { workouts: Date.now() });
      }
      usedEvents = true;
    } catch {
      collected.length = 0; // fall back to a full sync
    }
  }

  if (!usedEvents) {
    let page = 1;
    let pageCount = 1;
    do {
      const r = await hevy<Any>('GET', '/v1/workouts', { page, pageSize: 10 });
      pageCount = Number(r.page_count || 1);
      for (const w of r.workouts || []) collected.push(mapHevyWorkout(w));
      onProgress?.(page, pageCount);
      page++;
    } while (page <= pageCount);
  }

  const res = useStore.getState().mergeWorkouts(collected);
  useStore.getState().setSettings({ hevyLastSync: startedAt });
  return { ...res, deleted };
}

export async function syncHevyTemplates(): Promise<number> {
  const list: Exercise[] = [];
  let page = 1;
  let pageCount = 1;
  do {
    const r = await hevy<Any>('GET', '/v1/exercise_templates', { page, pageSize: 100 });
    pageCount = Number(r.page_count || 1);
    for (const t of r.exercise_templates || []) {
      list.push({
        id: `h:${t.id}`,
        name: t.title,
        muscle: titleCase(t.primary_muscle_group || 'Other'),
        equipment: titleCase(t.equipment || 'Other'),
        type: HEVY_TYPE[t.type] || 'weight_reps',
        hevyTemplateId: String(t.id),
        custom: !!t.is_custom,
      });
    }
    page++;
  } while (page <= pageCount && page < 30);
  useStore.getState().setHevyTemplates(list);
  return list.length;
}

export async function syncHevyRoutines(): Promise<number> {
  const routines: Routine[] = [];
  let page = 1;
  let pageCount = 1;
  do {
    const r = await hevy<Any>('GET', '/v1/routines', { page, pageSize: 10 });
    pageCount = Number(r.page_count || 1);
    for (const rt of r.routines || []) {
      routines.push({
        id: `hr:${rt.id}`,
        hevyId: String(rt.id),
        name: rt.title || 'Routine',
        exercises: (rt.exercises || []).map((e: Any) => {
          const sets = (e.sets || []).filter((s: Any) => s.type !== 'warmup');
          const first = sets[0] || {};
          const reps = first.rep_range ? `${first.rep_range.start}-${first.rep_range.end}` : first.reps ? String(first.reps) : '8-12';
          return {
            name: e.title,
            hevyTemplateId: e.exercise_template_id,
            sets: Math.max(1, sets.length),
            reps,
            restSec: Number(e.rest_seconds) || 90,
            notes: e.notes || undefined,
          };
        }),
      });
    }
    page++;
  } while (page <= pageCount && page < 20);
  const s = useStore.getState();
  for (const r of routines) s.saveRoutine(r);
  return routines.length;
}

function titleCase(s: string) {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Find the Hevy exercise template id for an exercise by id or (fuzzy) name. */
export function resolveTemplateId(name: string, templateId?: string): string | undefined {
  if (templateId) return templateId;
  const templates = useStore.getState().hevyTemplates;
  const n = normName(name);
  const exact = templates.find((t) => normName(t.name) === n);
  if (exact) return exact.hevyTemplateId;
  const loose = templates.find((t) => normName(t.name).startsWith(n) || n.startsWith(normName(t.name)));
  return loose?.hevyTemplateId;
}

const HEVY_RPE = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const snapRpe = (r?: number | null) => (r == null ? null : HEVY_RPE.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a)));

/** Save a finished workout to Hevy. Exercises that can't be matched to a Hevy template are skipped. */
export async function pushWorkoutToHevy(w: Workout): Promise<{ hevyId?: string; skipped: string[] }> {
  if (!useStore.getState().hevyTemplates.length) await syncHevyTemplates();
  const skipped: string[] = [];
  const exercises = w.exercises
    .map((ex) => {
      const id = resolveTemplateId(ex.name, ex.hevyTemplateId);
      const sets = ex.sets.filter((s) => s.done !== false);
      if (!id || !sets.length) {
        if (!id) skipped.push(ex.name);
        return null;
      }
      return {
        exercise_template_id: id,
        superset_id: ex.supersetId ?? null,
        notes: ex.notes || '',
        sets: sets.map((s) => ({
          type: s.type,
          weight_kg: s.weightKg ?? null,
          reps: s.reps ?? null,
          distance_meters: s.distanceM ?? null,
          duration_seconds: s.durationSec ?? null,
          rpe: snapRpe(s.rpe),
        })),
      };
    })
    .filter(Boolean);
  if (!exercises.length) throw new Error('None of these exercises match a Hevy exercise, so nothing was sent.');
  const r = await hevy<Any>('POST', '/v1/workouts', undefined, {
    workout: {
      title: w.title,
      description: w.notes || '',
      start_time: new Date(w.start).toISOString(),
      end_time: new Date(w.end).toISOString(),
      is_private: false,
      exercises,
    },
  });
  const created = Array.isArray(r.workout) ? r.workout[0] : r.workout || r;
  return { hevyId: created?.id ? String(created.id) : undefined, skipped };
}

/** Create a routine in Hevy (shows up in the Hevy app ready to start). */
export async function pushRoutineToHevy(r: Routine): Promise<{ skipped: string[] }> {
  if (!useStore.getState().hevyTemplates.length) await syncHevyTemplates();
  const skipped: string[] = [];
  const exercises = r.exercises
    .map((ex) => {
      const id = resolveTemplateId(ex.name, ex.hevyTemplateId);
      if (!id) {
        skipped.push(ex.name);
        return null;
      }
      const [lo, hi] = ex.reps.split(/[-–]/).map((x) => parseInt(x, 10));
      const set: Any = { type: 'normal', weight_kg: null, reps: Number.isFinite(lo) ? lo : null };
      if (Number.isFinite(lo) && Number.isFinite(hi)) set.rep_range = { start: lo, end: hi };
      return {
        exercise_template_id: id,
        superset_id: null,
        rest_seconds: ex.restSec || 90,
        notes: ex.notes || '',
        sets: Array.from({ length: Math.max(1, ex.sets) }, () => ({ ...set })),
      };
    })
    .filter(Boolean);
  if (!exercises.length) throw new Error('None of these exercises match a Hevy exercise.');
  await hevy('POST', '/v1/routines', undefined, { routine: { title: r.name, folder_id: null, notes: '', exercises } });
  return { skipped };
}

export async function fullHevySync(setMsg?: (m: string) => void) {
  setMsg?.('Syncing exercises…');
  await syncHevyTemplates();
  setMsg?.('Syncing routines…');
  await syncHevyRoutines();
  setMsg?.('Syncing workouts…');
  return syncHevyWorkouts((p, t) => setMsg?.(`Syncing workouts… page ${p}/${t}`));
}
