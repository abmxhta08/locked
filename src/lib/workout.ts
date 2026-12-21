import type { ActiveWorkout, Exercise, PlanSession, Routine, WorkoutExercise, WorkoutSet } from './types';
import { useStore } from '../store/store';
import { BUILTIN_EXERCISES } from '../data/exercises';
import { e1rm, normName, uid } from './utils';

export function allExercises(): Exercise[] {
  const s = useStore.getState();
  const seen = new Set<string>();
  const out: Exercise[] = [];
  for (const e of [...s.customExercises, ...s.hevyTemplates, ...BUILTIN_EXERCISES]) {
    const k = normName(e.name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function findExercise(name: string): Exercise | undefined {
  const n = normName(name);
  return allExercises().find((e) => normName(e.name) === n);
}

/** Sets from the most recent workout that contained this exercise. */
export function previousSets(name: string, excludeWorkoutId?: string): WorkoutSet[] {
  const n = normName(name);
  for (const w of useStore.getState().workouts) {
    if (w.id === excludeWorkoutId) continue;
    const ex = w.exercises.find((x) => normName(x.name) === n);
    if (ex) return ex.sets;
  }
  return [];
}

export function exerciseHistory(name: string) {
  const n = normName(name);
  const out: { date: string; workoutTitle: string; sets: WorkoutSet[]; best1rm: number; topWeight: number; volume: number }[] = [];
  for (const w of useStore.getState().workouts) {
    for (const ex of w.exercises) {
      if (normName(ex.name) !== n) continue;
      const work = ex.sets.filter((s) => s.type !== 'warmup');
      out.push({
        date: w.start,
        workoutTitle: w.title,
        sets: ex.sets,
        best1rm: Math.max(0, ...work.map((s) => e1rm(s.weightKg || 0, s.reps || 0))),
        topWeight: Math.max(0, ...work.map((s) => s.weightKg || 0)),
        volume: work.reduce((a, s) => a + (s.weightKg || 0) * (s.reps || 0), 0),
      });
    }
  }
  return out;
}

function makeSets(n: number, reps: string, name: string): WorkoutSet[] {
  const prev = previousSets(name).filter((s) => s.type !== 'warmup');
  const target = parseInt(reps, 10);
  return Array.from({ length: Math.max(1, n) }, (_, i) => ({
    type: 'normal' as const,
    weightKg: prev[i]?.weightKg ?? prev[prev.length - 1]?.weightKg ?? null,
    reps: Number.isFinite(target) ? target : prev[i]?.reps ?? null,
    done: false,
  }));
}

export function newExerciseEntry(name: string, sets = 3, reps = '8-12', restSec?: number, notes?: string): WorkoutExercise {
  const ex = findExercise(name);
  return {
    name: ex?.name || name,
    exerciseId: ex?.id,
    hevyTemplateId: ex?.hevyTemplateId,
    notes,
    restSec: restSec ?? useStore.getState().settings.restTimerSec,
    sets: makeSets(sets, reps, ex?.name || name),
  };
}

export function blankWorkout(title = 'Workout'): ActiveWorkout {
  const now = new Date().toISOString();
  return { id: uid(), title, start: now, end: now, exercises: [], source: 'local' };
}

export function workoutFromRoutine(r: Routine): ActiveWorkout {
  return {
    ...blankWorkout(r.name),
    routineId: r.id,
    exercises: r.exercises.map((e) => {
      const entry = newExerciseEntry(e.name, e.sets, e.reps, e.restSec, e.notes);
      if (e.hevyTemplateId) entry.hevyTemplateId = e.hevyTemplateId;
      return entry;
    }),
  };
}

export function workoutFromSession(s: PlanSession): ActiveWorkout {
  const w = blankWorkout(s.title);
  if (s.kind === 'cardio') {
    const name = s.cardio?.modality || s.title;
    const ex = findExercise(name);
    w.exercises = [
      {
        name: ex?.name || name,
        exerciseId: ex?.id,
        notes: [s.cardio?.zone, s.cardio?.targetHr, s.details].filter(Boolean).join(' · '),
        sets: [{ type: 'normal', durationSec: (s.durationMin || 30) * 60, distanceM: null, done: false }],
      },
    ];
    return w;
  }
  w.exercises = (s.exercises || []).map((e) => newExerciseEntry(e.name, e.sets, e.reps, e.restSec, e.notes));
  return w;
}

export function routineFromSession(s: PlanSession): Routine {
  return {
    id: uid(),
    name: s.title,
    exercises: (s.exercises || []).map((e) => ({
      name: findExercise(e.name)?.name || e.name,
      hevyTemplateId: findExercise(e.name)?.hevyTemplateId,
      sets: e.sets,
      reps: e.reps,
      restSec: e.restSec || 90,
      notes: e.notes,
    })),
  };
}

/** Personal records hit in a workout compared to all earlier history. */
export function findPRs(w: { id: string; start: string; exercises: WorkoutExercise[] }) {
  const prs: { name: string; kind: string; kg: number }[] = [];
  const before = useStore.getState().workouts.filter((x) => x.id !== w.id && new Date(x.start) < new Date(w.start));
  for (const ex of w.exercises) {
    const n = normName(ex.name);
    const work = ex.sets.filter((s) => s.type !== 'warmup' && s.done !== false && (s.weightKg || 0) > 0 && (s.reps || 0) > 0);
    if (!work.length) continue;
    let prevBest1rm = 0;
    let prevTop = 0;
    for (const pw of before)
      for (const pe of pw.exercises)
        if (normName(pe.name) === n)
          for (const s of pe.sets) {
            if (s.type === 'warmup') continue;
            prevBest1rm = Math.max(prevBest1rm, e1rm(s.weightKg || 0, s.reps || 0));
            prevTop = Math.max(prevTop, s.weightKg || 0);
          }
    if (!prevBest1rm) continue; // first time doing it isn't a "PR"
    const best = Math.max(...work.map((s) => e1rm(s.weightKg!, s.reps!)));
    const top = Math.max(...work.map((s) => s.weightKg!));
    if (top > prevTop) prs.push({ name: ex.name, kind: 'Heaviest weight', kg: top });
    else if (best > prevBest1rm * 1.001) prs.push({ name: ex.name, kind: 'Best est. 1RM', kg: best });
  }
  return prs;
}
