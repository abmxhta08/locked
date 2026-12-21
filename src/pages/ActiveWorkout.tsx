import { useEffect, useMemo, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { create } from 'zustand';
import { Check, Plus, MoreVertical, Timer, Trophy, X, ArrowUp, ArrowDown, Trash2, StickyNote } from 'lucide-react';
import { useStore } from '../store/store';
import type { ExerciseType, SetType, WorkoutExercise, WorkoutSet, Workout } from '../lib/types';
import { findExercise, findPRs, newExerciseEntry, previousSets } from '../lib/workout';
import { pushWorkoutToHevy } from '../lib/hevy';
import { cn, displayToKg, fmt, formatDuration, kgToDisplay, round, todayStr, weekStartStr, workoutVolume, wUnit, normName } from '../lib/utils';
import { Button, IconButton, NumInput, Sheet, toast, errMsg } from '../components/ui';
import { ExerciseDetail, ExercisePicker, setLabel } from '../components/TrainSheets';

const useRest = create<{ endsAt: number | null; total: number }>(() => ({ endsAt: null, total: 0 }));

function beep() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    [0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.2, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.18);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch {
    /* no audio */
  }
}

function useTick(ms = 1000) {
  const [, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

const TYPE_CYCLE: SetType[] = ['normal', 'warmup', 'failure', 'dropset'];

function exType(ex: WorkoutExercise): ExerciseType {
  const t = findExercise(ex.name)?.type;
  if (t) return t;
  if (ex.sets.some((s) => s.durationSec || s.distanceM)) return ex.sets.some((s) => s.distanceM) ? 'distance_duration' : 'duration';
  return 'weight_reps';
}

export default function ActiveWorkoutPage() {
  const nav = useNavigate();
  const active = useStore((s) => s.active);
  const units = useStore((s) => s.profile.units);
  const update = useStore((s) => s.updateActive);
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState<number | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [showRpe, setShowRpe] = useState(false);
  const [summary, setSummary] = useState<{ w: Workout; prs: ReturnType<typeof findPRs> } | null>(null);
  useTick();

  if (summary) return <Summary {...summary} onClose={() => nav('/train')} />;
  if (!active) return <Navigate to="/train" replace />;

  const elapsed = (Date.now() - +new Date(active.start)) / 1000;
  const setEx = (i: number, fn: (e: WorkoutExercise) => WorkoutExercise) => update((w) => ({ ...w, exercises: w.exercises.map((e, j) => (j === i ? fn(e) : e)) }));
  const setSet = (i: number, k: number, patch: Partial<WorkoutSet>) => setEx(i, (e) => ({ ...e, sets: e.sets.map((s, j) => (j === k ? { ...s, ...patch } : s)) }));
  const doneSets = active.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);

  async function finish() {
    const s = useStore.getState();
    const w = s.active!;
    const exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length);
    if (!exercises.length) {
      if (confirm('No sets are checked off. Discard this workout?')) {
        s.discardActive();
        nav('/train');
      }
      return;
    }
    const finished: Workout = { id: w.id, title: w.title || 'Workout', start: w.start, end: new Date().toISOString(), notes: w.notes, exercises, source: 'local' };
    const prs = findPRs(finished);
    // Show the summary in the same render batch that clears the active workout
    setSummary({ w: finished, prs });
    s.saveWorkout(finished);
    s.discardActive();
    useRest.setState({ endsAt: null });

    // Tick off today's matching plan session
    const plan = s.plans[weekStartStr()];
    const day = plan?.days.find((d) => d.date === todayStr());
    const match = day?.sessions.find((x) => !x.done && (normName(x.title) === normName(finished.title) || (x.kind === 'cardio' && exercises.length === 1 && normName(x.cardio?.modality || '') === normName(exercises[0].name))));
    if (plan && day && match) s.toggleSession(plan.weekStart, day.date, match.id);

    if (s.settings.pushToHevy && s.settings.hevyApiKey) {
      try {
        const r = await pushWorkoutToHevy(finished);
        useStore.getState().saveWorkout({ ...finished, hevyId: r.hevyId });
        toast(r.skipped.length ? `Saved to Hevy (skipped ${r.skipped.join(', ')})` : 'Saved to Hevy too', 'success');
      } catch (e) {
        toast(`Saved here, but Hevy failed: ${errMsg(e)}`, 'error');
      }
    }
  }

  return (
    <>
      <div className="pt-safe sticky top-0 z-30 border-b border-line/60 bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-2 px-4 py-2">
          <div className="min-w-0 flex-1">
            <input value={active.title} onChange={(e) => update((w) => ({ ...w, title: e.target.value }))} className="w-full bg-transparent text-lg font-bold outline-none" />
            <div className="flex items-center gap-1 text-sm text-muted tabular-nums">
              <Timer className="size-3.5" /> {formatDuration(elapsed)} · {doneSets} sets done
            </div>
          </div>
          <Button size="sm" onClick={finish}>
            Finish
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-4 px-4 pt-4 pb-28">
        {active.exercises.map((ex, i) => {
          const type = exType(ex);
          const prev = previousSets(ex.name, active.id).filter((s) => s.type !== 'warmup');
          const cols = type === 'distance_duration' ? ['dist', 'time'] : type === 'duration' ? ['time'] : type === 'reps_only' ? ['reps'] : ['weight', 'reps'];
          if (showRpe && cols.includes('reps')) cols.push('rpe');
          const grid = `2.2rem 1fr ${cols.map(() => '4.2rem').join(' ')} 2.75rem`;
          let workIdx = 0;
          return (
            <div key={i} className="rounded-2xl border border-line bg-surface p-3">
              <div className="mb-2 flex items-center gap-1">
                <button className="min-w-0 flex-1 truncate text-left font-semibold text-accent" onClick={() => setDetail(ex.name)}>
                  {ex.name}
                </button>
                <IconButton onClick={() => setMenu(i)} aria-label="Exercise options" className="size-9">
                  <MoreVertical className="size-5" />
                </IconButton>
              </div>
              {ex.notes !== undefined && (
                <input
                  value={ex.notes}
                  onChange={(e) => setEx(i, (x) => ({ ...x, notes: e.target.value }))}
                  placeholder="Notes"
                  className="mb-2 w-full rounded-lg bg-surface-2 px-2 py-1.5 text-sm outline-none"
                />
              )}
              <div className="grid items-center gap-1.5 text-[11px] font-medium text-muted uppercase" style={{ gridTemplateColumns: grid }}>
                <span className="text-center">Set</span>
                <span>Previous</span>
                {cols.map((c) => (
                  <span key={c} className="text-center">
                    {c === 'weight' ? (type === 'weighted_bodyweight' ? `+${wUnit(units)}` : wUnit(units)) : c === 'dist' ? (units === 'imperial' ? 'mi' : 'km') : c === 'time' ? 'min' : c}
                  </span>
                ))}
                <span />
              </div>
              {ex.sets.map((s, k) => {
                const label = s.type === 'warmup' ? 'W' : s.type === 'failure' ? 'F' : s.type === 'dropset' ? 'D' : String(++workIdx);
                const p = s.type === 'warmup' ? undefined : prev[workIdx - 1];
                return (
                  <div key={k} className={cn('mt-1.5 grid items-center gap-1.5 rounded-lg', s.done && 'bg-accent/10')} style={{ gridTemplateColumns: grid }}>
                    <button
                      onClick={() => setSet(i, k, { type: TYPE_CYCLE[(TYPE_CYCLE.indexOf(s.type) + 1) % TYPE_CYCLE.length] })}
                      className={cn('h-9 rounded-md text-center text-sm font-bold', s.type === 'warmup' ? 'text-carbs' : s.type === 'failure' ? 'text-danger' : s.type === 'dropset' ? 'text-protein' : '')}
                    >
                      {label}
                    </button>
                    <button
                      className="truncate text-left text-xs text-muted"
                      onClick={() => p && setSet(i, k, { weightKg: p.weightKg, reps: p.reps, durationSec: p.durationSec, distanceM: p.distanceM })}
                    >
                      {p ? setLabel({ ...p, rpe: null }, units) : '–'}
                    </button>
                    {cols.map((c) => (
                      <NumInput
                        key={c}
                        className="min-h-9 px-1 text-center"
                        value={
                          c === 'weight'
                            ? s.weightKg == null
                              ? null
                              : Number(kgToDisplay(s.weightKg, units))
                            : c === 'reps'
                              ? (s.reps ?? null)
                              : c === 'rpe'
                                ? (s.rpe ?? null)
                                : c === 'time'
                                  ? s.durationSec == null
                                    ? null
                                    : round(s.durationSec / 60, 1)
                                  : s.distanceM == null
                                    ? null
                                    : round(s.distanceM / (units === 'imperial' ? 1609.344 : 1000), 2)
                        }
                        placeholder={c === 'weight' && p?.weightKg != null ? String(kgToDisplay(p.weightKg, units)) : c === 'reps' && p?.reps != null ? String(p.reps) : ''}
                        onChange={(v) =>
                          setSet(
                            i,
                            k,
                            c === 'weight'
                              ? { weightKg: v == null ? null : displayToKg(v, units) }
                              : c === 'reps'
                                ? { reps: v }
                                : c === 'rpe'
                                  ? { rpe: v }
                                  : c === 'time'
                                    ? { durationSec: v == null ? null : Math.round(v * 60) }
                                    : { distanceM: v == null ? null : v * (units === 'imperial' ? 1609.344 : 1000) },
                          )
                        }
                      />
                    ))}
                    <button
                      aria-label="Complete set"
                      onClick={() => {
                        const done = !s.done;
                        const patch: Partial<WorkoutSet> = { done };
                        // Fill empty fields from placeholders (previous) when checking off
                        if (done && p) {
                          if (s.weightKg == null && p.weightKg != null && cols.includes('weight')) patch.weightKg = p.weightKg;
                          if (s.reps == null && p.reps != null && cols.includes('reps')) patch.reps = p.reps;
                        }
                        setSet(i, k, patch);
                        if (done && (ex.restSec ?? 0) > 0 && s.type !== 'warmup') {
                          useRest.setState({ endsAt: Date.now() + (ex.restSec || 90) * 1000, total: ex.restSec || 90 });
                        }
                        if (done) navigator.vibrate?.(30);
                      }}
                      className={cn('flex h-9 items-center justify-center rounded-md', s.done ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-muted')}
                    >
                      <Check className="size-5" />
                    </button>
                  </div>
                );
              })}
              <div className="mt-2 flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1"
                  onClick={() =>
                    setEx(i, (e) => {
                      const last = e.sets[e.sets.length - 1];
                      return { ...e, sets: [...e.sets, { type: 'normal', weightKg: last?.weightKg ?? null, reps: last?.reps ?? null, durationSec: last?.durationSec ?? null, distanceM: last?.distanceM ?? null, done: false }] };
                    })
                  }
                >
                  <Plus className="size-4" /> Add set
                </Button>
                {ex.sets.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => setEx(i, (e) => ({ ...e, sets: e.sets.slice(0, -1) }))}>
                    Remove set
                  </Button>
                )}
              </div>
            </div>
          );
        })}

        <Button size="lg" variant="secondary" onClick={() => setPicker(true)}>
          <Plus className="size-5" /> Add exercises
        </Button>
        <div className="flex items-center justify-between text-sm">
          <button className="text-muted" onClick={() => setShowRpe(!showRpe)}>
            {showRpe ? 'Hide' : 'Show'} RPE column
          </button>
          <button
            className="text-danger"
            onClick={() => {
              if (!confirm('Discard this workout? Nothing will be saved.')) return;
              useStore.getState().discardActive();
              useRest.setState({ endsAt: null });
              nav('/train');
            }}
          >
            Discard workout
          </button>
        </div>
      </div>

      <RestTimer />
      <ExercisePicker open={picker} onClose={() => setPicker(false)} onPick={(list) => update((w) => ({ ...w, exercises: [...w.exercises, ...list.map((e) => newExerciseEntry(e.name))] }))} />
      {detail && <ExerciseDetail name={detail} onClose={() => setDetail(null)} />}
      <Sheet open={menu !== null} onClose={() => setMenu(null)} title={menu !== null ? active.exercises[menu]?.name : ''}>
        {menu !== null && active.exercises[menu] && (
          <div className="flex flex-col gap-2">
            <div className="text-sm text-muted">Rest timer</div>
            <div className="grid grid-cols-5 gap-1.5">
              {[0, 60, 90, 120, 180].map((sec) => (
                <button
                  key={sec}
                  onClick={() => setEx(menu, (e) => ({ ...e, restSec: sec }))}
                  className={cn('min-h-10 rounded-lg border text-sm', (active.exercises[menu].restSec ?? 0) === sec ? 'border-accent text-accent' : 'border-line')}
                >
                  {sec ? `${sec / 60}m` : 'Off'}
                </button>
              ))}
            </div>
            <Button variant="secondary" onClick={() => { setEx(menu, (e) => ({ ...e, notes: e.notes ?? '' })); setMenu(null); }}>
              <StickyNote className="size-4" /> Add note
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  update((w) => {
                    const ex = [...w.exercises];
                    if (menu > 0) [ex[menu - 1], ex[menu]] = [ex[menu], ex[menu - 1]];
                    return { ...w, exercises: ex };
                  });
                  setMenu(null);
                }}
              >
                <ArrowUp className="size-4" /> Move up
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  update((w) => {
                    const ex = [...w.exercises];
                    if (menu < ex.length - 1) [ex[menu + 1], ex[menu]] = [ex[menu], ex[menu + 1]];
                    return { ...w, exercises: ex };
                  });
                  setMenu(null);
                }}
              >
                <ArrowDown className="size-4" /> Move down
              </Button>
            </div>
            <Button
              variant="danger"
              onClick={() => {
                update((w) => ({ ...w, exercises: w.exercises.filter((_, j) => j !== menu) }));
                setMenu(null);
              }}
            >
              <Trash2 className="size-4" /> Remove exercise
            </Button>
          </div>
        )}
      </Sheet>
    </>
  );
}

function RestTimer() {
  const { endsAt, total } = useRest();
  useTick(250);
  const left = endsAt ? Math.ceil((endsAt - Date.now()) / 1000) : 0;
  useEffect(() => {
    if (endsAt && left <= 0) {
      useRest.setState({ endsAt: null });
      navigator.vibrate?.([200, 100, 200]);
      beep();
    }
  }, [left, endsAt]);
  if (!endsAt || left <= 0) return null;
  const pct = total ? (left / total) * 100 : 0;
  return (
    <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-lg px-4">
      <div className="overflow-hidden rounded-2xl border border-accent/40 bg-surface-2 shadow-xl">
        <div className="h-1 bg-accent transition-all" style={{ width: `${pct}%` }} />
        <div className="flex items-center gap-2 px-3 py-2">
          <Timer className="size-5 text-accent" />
          <div className="flex-1 text-xl font-bold tabular-nums">{formatDuration(left)}</div>
          <Button size="sm" variant="secondary" onClick={() => useRest.setState({ endsAt: endsAt - 15000 })}>
            −15
          </Button>
          <Button size="sm" variant="secondary" onClick={() => useRest.setState({ endsAt: endsAt + 15000, total: total + 15 })}>
            +15
          </Button>
          <IconButton onClick={() => useRest.setState({ endsAt: null })} aria-label="Skip rest" className="size-9">
            <X className="size-5" />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

function Summary({ w, prs, onClose }: { w: Workout; prs: ReturnType<typeof findPRs>; onClose: () => void }) {
  const units = useStore((s) => s.profile.units);
  const mins = Math.round((+new Date(w.end) - +new Date(w.start)) / 60000);
  const sets = useMemo(() => w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.type !== 'warmup').length, 0), [w]);
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6 text-center">
      <Trophy className="mx-auto size-14 text-accent" />
      <div>
        <h1 className="text-3xl font-black">Workout done!</h1>
        <p className="mt-1 text-muted">{w.title}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-surface p-3">
          <div className="text-xl font-bold">{mins}</div>
          <div className="text-xs text-muted">minutes</div>
        </div>
        <div className="rounded-xl bg-surface p-3">
          <div className="text-xl font-bold">{sets}</div>
          <div className="text-xs text-muted">sets</div>
        </div>
        <div className="rounded-xl bg-surface p-3">
          <div className="text-xl font-bold">{fmt(Number(kgToDisplay(workoutVolume(w), units)))}</div>
          <div className="text-xs text-muted">{wUnit(units)} volume</div>
        </div>
      </div>
      {prs.length > 0 && (
        <div className="rounded-2xl border border-accent/40 bg-accent/10 p-4 text-left">
          <div className="mb-2 font-semibold text-accent">New personal records 🎉</div>
          {prs.map((p, i) => (
            <div key={i} className="text-sm">
              <b>{p.name}</b> — {p.kind}: {fmt(Number(kgToDisplay(p.kg, units)))} {wUnit(units)}
            </div>
          ))}
        </div>
      )}
      <Button size="lg" onClick={onClose}>
        Done
      </Button>
    </div>
  );
}
