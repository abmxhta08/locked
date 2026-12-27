import { subDays } from 'date-fns';
import { useStore } from '../store/store';
import { amountText, dateStr, e1rm, maintenanceKcal, round, sumEntries, todayStr, weekStartStr, workoutVolume, durationMin } from './utils';

/** Compact snapshot of the user's data that the AI coach and planner read. */
export function buildContext() {
  const s = useStore.getState();
  const p = s.profile;
  const today = todayStr();

  const nutrition = Array.from({ length: 7 }, (_, i) => {
    const d = dateStr(subDays(new Date(), i));
    const entries = s.log.filter((e) => e.date === d);
    const t = sumEntries(entries);
    return {
      date: d,
      logged: entries.length > 0,
      calories: round(t.calories || 0),
      protein: round(t.protein || 0),
      carbs: round(t.carbs || 0),
      fat: round(t.fat || 0),
      fiber: round(t.fiber || 0),
      waterMl: s.water[d] || 0,
      foods: i === 0 ? entries.map((e) => `${e.meal}: ${e.food.name}, ${amountText(e.food, e.servingIdx, e.qty)}`) : undefined,
    };
  });

  const cutoff = subDays(new Date(), 28);
  const recent = s.workouts.filter((w) => new Date(w.start) >= cutoff).slice(0, 16);
  const workouts = recent.map((w) => ({
    date: w.start.slice(0, 10),
    title: w.title,
    minutes: durationMin(w),
    volumeKg: round(workoutVolume(w)),
    exercises: w.exercises.map((ex) => {
      const work = ex.sets.filter((x) => x.type !== 'warmup');
      const best = work.reduce((b, x) => (e1rm(x.weightKg || 0, x.reps || 0) > e1rm(b.weightKg || 0, b.reps || 0) ? x : b), work[0] || {});
      const cardio = work.some((x) => x.durationSec || x.distanceM);
      return cardio
        ? `${ex.name}: ${work.map((x) => `${x.durationSec ? round(x.durationSec / 60) + 'min' : ''}${x.distanceM ? ' ' + round(x.distanceM / 1000, 2) + 'km' : ''}`).join(', ')}`
        : `${ex.name}: ${work.length} sets, best ${round(best?.weightKg || 0, 1)}kg x ${best?.reps ?? 0}${best?.rpe ? ' @RPE' + best.rpe : ''}`;
    }),
  }));

  // Frequently used exercise names so the AI keeps naming consistent
  const freq = new Map<string, number>();
  for (const w of s.workouts.slice(0, 60)) for (const ex of w.exercises) freq.set(ex.name, (freq.get(ex.name) || 0) + 1);
  const knownExercises = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([n]) => n);

  const weights = s.weights.slice(-12).map((w) => ({ date: w.date, kg: round(w.kg, 1), bodyFat: w.bodyFat }));
  const plan = s.plans[weekStartStr()];

  return {
    today,
    now: new Date().toTimeString().slice(0, 5),
    weekday: new Date().toLocaleDateString('en-US', { weekday: 'long' }),
    profile: {
      name: p.name || undefined,
      sex: p.sex,
      age: p.age,
      heightCm: round(p.heightCm),
      weightKg: round(p.weightKg, 1),
      goalWeightKg: p.goalWeightKg ? round(p.goalWeightKg, 1) : undefined,
      goal: p.goal,
      targetRateKgPerWeek: p.rateKgPerWeek,
      activity: p.activity,
      maintenanceKcal: round(maintenanceKcal(p)),
      maintenanceSource: p.adaptiveTdee ? 'measured from their intake and weight trend' : 'Mifflin-St Jeor formula',
      experience: p.experience,
      trainingDaysPerWeek: p.trainingDays,
      equipment: p.equipment,
      cardioPreferences: p.cardioPrefs,
      notes: p.notes,
      preferredUnits: p.units === 'imperial' ? 'lb / miles (show weights in lb too)' : 'kg / km',
    },
    dailyTargets: p.targets,
    last7DaysNutrition: nutrition,
    last4WeeksWorkouts: workouts,
    totalWorkoutsLogged: s.workouts.length,
    knownExercises,
    weightTrend: weights,
    currentWeekPlan: plan
      ? {
          summary: plan.summary,
          days: plan.days.map((d) => ({ date: d.date, focus: d.focus, sessions: d.sessions.map((x) => `${x.title}${x.done ? ' (done)' : ''}`) })),
        }
      : null,
  };
}
