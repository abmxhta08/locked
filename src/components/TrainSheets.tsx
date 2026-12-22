import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Search, Check, Plus, Trash2, ArrowUp, ArrowDown, Upload, Repeat, Save } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { useStore } from '../store/store';
import type { Exercise, Routine, Workout } from '../lib/types';
import { allExercises, exerciseHistory, workoutFromRoutine } from '../lib/workout';
import { pushRoutineToHevy, pushWorkoutToHevy } from '../lib/hevy';
import { MUSCLES } from '../data/exercises';
import { cn, durationMin, fmt, kgToDisplay, uid, workoutVolume, wUnit, round, formatDuration } from '../lib/utils';
import { Button, Field, Input, NumInput, Select, Sheet, toast, errMsg } from './ui';
import { useNavigate } from 'react-router-dom';

// ---------------- Exercise picker ----------------
export function ExercisePicker({ open, onClose, onPick, multi = true }: { open: boolean; onClose: () => void; onPick: (ex: Exercise[]) => void; multi?: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add exercises" full>
      {open && <PickerBody onPick={onPick} onClose={onClose} multi={multi} />}
    </Sheet>
  );
}

function PickerBody({ onPick, onClose, multi }: { onPick: (ex: Exercise[]) => void; onClose: () => void; multi: boolean }) {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  const [sel, setSel] = useState<Exercise[]>([]);
  const [creating, setCreating] = useState(false);
  const customExercises = useStore((s) => s.customExercises);
  const hevyTemplates = useStore((s) => s.hevyTemplates);
  const workouts = useStore((s) => s.workouts);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => allExercises(), [customExercises, hevyTemplates]);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of workouts.slice(0, 80)) for (const e of w.exercises) m.set(e.name.toLowerCase(), (m.get(e.name.toLowerCase()) || 0) + 1);
    return m;
  }, [workouts]);
  const muscles = useMemo(() => Array.from(new Set([...MUSCLES, ...list.map((e) => e.muscle)])).sort(), [list]);
  const filtered = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return list
      .filter((e) => (!muscle || e.muscle === muscle) && terms.every((t) => e.name.toLowerCase().includes(t)))
      .sort((a, b) => (usage.get(b.name.toLowerCase()) || 0) - (usage.get(a.name.toLowerCase()) || 0));
  }, [list, q, muscle, usage]);

  if (creating) return <CreateExercise initial={q} onDone={(e) => { setCreating(false); if (e) multi ? setSel([...sel, e]) : (onPick([e]), onClose()); }} />;

  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-0 z-10 flex flex-col gap-2 bg-bg pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted" />
          <Input placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
        </div>
        <Select value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          <option value="">All muscles</option>
          {muscles.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </Select>
      </div>
      <button onClick={() => setCreating(true)} className="flex items-center gap-2 text-sm text-accent">
        <Plus className="size-4" /> Create custom exercise
      </button>
      <div>
        {filtered.slice(0, 200).map((e) => {
          const on = sel.some((x) => x.id === e.id);
          return (
            <button
              key={e.id}
              onClick={() => (multi ? setSel(on ? sel.filter((x) => x.id !== e.id) : [...sel, e]) : (onPick([e]), onClose()))}
              className="flex w-full items-center gap-3 border-b border-line/60 py-2.5 text-left"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{e.name}</div>
                <div className="text-xs text-muted">
                  {e.muscle} · {e.equipment}
                  {usage.get(e.name.toLowerCase()) ? ` · used ${usage.get(e.name.toLowerCase())}×` : ''}
                </div>
              </div>
              {on && <Check className="size-5 text-accent" />}
            </button>
          );
        })}
      </div>
      {multi && sel.length > 0 && (
        <div className="pb-safe sticky bottom-0 bg-bg pt-2">
          <Button
            size="lg"
            className="w-full"
            onClick={() => {
              onPick(sel);
              onClose();
            }}
          >
            Add {sel.length} exercise{sel.length > 1 ? 's' : ''}
          </Button>
        </div>
      )}
    </div>
  );
}

function CreateExercise({ initial, onDone }: { initial: string; onDone: (e?: Exercise) => void }) {
  const [name, setName] = useState(initial);
  const [muscle, setMuscle] = useState('Chest');
  const [equipment, setEquipment] = useState('Barbell');
  const [type, setType] = useState<Exercise['type']>('weight_reps');
  return (
    <div className="flex flex-col gap-3">
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <Field label="Primary muscle">
        <Select value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          {MUSCLES.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </Select>
      </Field>
      <Field label="Equipment">
        <Select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
          {['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Kettlebell', 'Bodyweight', 'Band', 'Other', 'None'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </Select>
      </Field>
      <Field label="Tracking">
        <Select value={type} onChange={(e) => setType(e.target.value as Exercise['type'])}>
          <option value="weight_reps">Weight & reps</option>
          <option value="reps_only">Reps only</option>
          <option value="weighted_bodyweight">Bodyweight (+ optional weight)</option>
          <option value="duration">Time</option>
          <option value="distance_duration">Distance & time (cardio)</option>
        </Select>
      </Field>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => onDone()}>
          Cancel
        </Button>
        <Button
          className="flex-1"
          disabled={!name.trim()}
          onClick={() => {
            const e: Exercise = { id: 'c:' + uid(), name: name.trim(), muscle, equipment, type, custom: true };
            useStore.getState().saveCustomExercise(e);
            onDone(e);
          }}
        >
          Create
        </Button>
      </div>
    </div>
  );
}

// ---------------- Workout detail ----------------
export function WorkoutDetail({ workout, onClose }: { workout: Workout | null; onClose: () => void }) {
  const nav = useNavigate();
  const units = useStore((s) => s.profile.units);
  const hasHevy = useStore((s) => !!s.settings.hevyApiKey);
  const [busy, setBusy] = useState(false);
  if (!workout) return null;
  const w = workout;
  const rerun = () => {
    const s = useStore.getState();
    if (s.active) return toast('Finish your current workout first', 'error');
    const r: Routine = {
      id: uid(),
      name: w.title,
      exercises: w.exercises.map((e) => ({ name: e.name, hevyTemplateId: e.hevyTemplateId, sets: e.sets.filter((x) => x.type !== 'warmup').length || 1, reps: String(e.sets.find((x) => x.type !== 'warmup')?.reps ?? 10), restSec: e.restSec || s.settings.restTimerSec })),
    };
    s.startWorkout(workoutFromRoutine(r));
    nav('/workout');
  };
  return (
    <Sheet open onClose={onClose} title={w.title} full>
      <div className="flex flex-col gap-4">
        <div className="text-sm text-muted">
          {format(new Date(w.start), 'EEEE, MMM d yyyy · h:mm a')} · {w.source === 'hevy' ? 'from Hevy' : w.source === 'csv' ? 'imported' : 'logged here'}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat label="Duration" value={`${durationMin(w)} min`} />
          <Stat label="Volume" value={`${fmt(Number(kgToDisplay(workoutVolume(w), units)))} ${wUnit(units)}`} />
          <Stat label="Exercises" value={String(w.exercises.length)} />
        </div>
        {w.notes && <div className="rounded-xl bg-surface-2 p-3 text-sm">{w.notes}</div>}
        {w.exercises.map((ex, i) => (
          <div key={i} className="rounded-xl border border-line p-3">
            <div className="font-semibold">{ex.name}</div>
            {ex.notes && <div className="text-xs text-muted">{ex.notes}</div>}
            <div className="mt-2 flex flex-col gap-1 text-sm">
              {ex.sets.map((s, j) => (
                <div key={j} className="flex gap-3 tabular-nums">
                  <span className={cn('w-6 font-semibold', s.type === 'warmup' ? 'text-carbs' : s.type === 'failure' ? 'text-danger' : s.type === 'dropset' ? 'text-protein' : 'text-muted')}>
                    {s.type === 'warmup' ? 'W' : s.type === 'failure' ? 'F' : s.type === 'dropset' ? 'D' : j + 1 - ex.sets.slice(0, j).filter((x) => x.type === 'warmup').length}
                  </span>
                  <span>{setLabel(s, units)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={rerun}>
            <Repeat className="size-4" /> Do again
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              useStore.getState().saveRoutine({
                id: uid(),
                name: w.title,
                exercises: w.exercises.map((e) => ({ name: e.name, hevyTemplateId: e.hevyTemplateId, sets: e.sets.filter((x) => x.type !== 'warmup').length || 1, reps: String(e.sets.find((x) => x.type !== 'warmup')?.reps ?? 10), restSec: e.restSec || 90 })),
              });
              toast('Saved as routine', 'success');
            }}
          >
            <Save className="size-4" /> Save routine
          </Button>
          {hasHevy && w.source !== 'hevy' && !w.hevyId && (
            <Button
              variant="secondary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await pushWorkoutToHevy(w);
                  useStore.getState().saveWorkout({ ...w, hevyId: r.hevyId });
                  toast(r.skipped.length ? `Sent to Hevy (skipped: ${r.skipped.join(', ')})` : 'Sent to Hevy', 'success');
                } catch (e) {
                  toast(errMsg(e), 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Upload className="size-4" /> Send to Hevy
            </Button>
          )}
          <Button
            variant="danger"
            onClick={() => {
              if (!confirm('Delete this workout from Platebar?' + (w.source === 'hevy' ? ' (It stays in Hevy and may come back on the next full sync.)' : ''))) return;
              useStore.getState().deleteWorkout(w.id);
              onClose();
            }}
          >
            <Trash2 className="size-4" /> Delete
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function setLabel(s: Workout['exercises'][number]['sets'][number], units: 'imperial' | 'metric') {
  const parts: string[] = [];
  if (s.weightKg != null && s.weightKg > 0) parts.push(`${kgToDisplay(s.weightKg, units)} ${wUnit(units)}`);
  if (s.reps != null) parts.push(parts.length ? `× ${s.reps}` : `${s.reps} reps`);
  if (s.durationSec) parts.push(formatDuration(s.durationSec));
  if (s.distanceM) parts.push(units === 'imperial' ? `${round(s.distanceM / 1609.344, 2)} mi` : `${round(s.distanceM / 1000, 2)} km`);
  if (s.rpe) parts.push(`@${s.rpe}`);
  return parts.join(' ') || '–';
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 py-2">
      <div className="font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted">{label}</div>
    </div>
  );
}

// ---------------- Routine editor ----------------
export function RoutineEditor({ routine, onClose }: { routine: Routine | null; onClose: () => void }) {
  return (
    <Sheet open={!!routine} onClose={onClose} title={routine?.name ? 'Edit routine' : 'New routine'} full>
      {routine && <RoutineBody key={routine.id} initial={routine} onClose={onClose} />}
    </Sheet>
  );
}

function RoutineBody({ initial, onClose }: { initial: Routine; onClose: () => void }) {
  const [r, setR] = useState<Routine>(initial);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasHevy = useStore((s) => !!s.settings.hevyApiKey);
  const upd = (i: number, patch: Partial<Routine['exercises'][number]>) => setR({ ...r, exercises: r.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const move = (i: number, d: number) => {
    const ex = [...r.exercises];
    const j = i + d;
    if (j < 0 || j >= ex.length) return;
    [ex[i], ex[j]] = [ex[j], ex[i]];
    setR({ ...r, exercises: ex });
  };
  return (
    <div className="flex flex-col gap-3">
      <Field label="Routine name">
        <Input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Push A" />
      </Field>
      {r.exercises.map((e, i) => (
        <div key={i} className="rounded-xl border border-line p-3">
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1 truncate font-medium">{e.name}</div>
            <button className="p-1.5 text-muted" onClick={() => move(i, -1)} aria-label="Move up">
              <ArrowUp className="size-4" />
            </button>
            <button className="p-1.5 text-muted" onClick={() => move(i, 1)} aria-label="Move down">
              <ArrowDown className="size-4" />
            </button>
            <button className="p-1.5 text-muted" onClick={() => setR({ ...r, exercises: r.exercises.filter((_, j) => j !== i) })} aria-label="Remove">
              <Trash2 className="size-4" />
            </button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Field label="Sets">
              <NumInput value={e.sets} onChange={(v) => upd(i, { sets: v || 1 })} />
            </Field>
            <Field label="Reps">
              <Input value={e.reps} onChange={(ev) => upd(i, { reps: ev.target.value })} />
            </Field>
            <Field label="Rest (s)">
              <NumInput value={e.restSec} onChange={(v) => upd(i, { restSec: v || 0 })} />
            </Field>
          </div>
        </div>
      ))}
      <Button variant="secondary" onClick={() => setPicker(true)}>
        <Plus className="size-4" /> Add exercises
      </Button>
      <div className="grid grid-cols-2 gap-2">
        {initial.name && (
          <Button
            variant="danger"
            onClick={() => {
              if (!confirm('Delete this routine?')) return;
              useStore.getState().deleteRoutine(r.id);
              onClose();
            }}
          >
            Delete
          </Button>
        )}
        {hasHevy && (
          <Button
            variant="secondary"
            loading={busy}
            disabled={!r.exercises.length}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await pushRoutineToHevy(r);
                toast(res.skipped.length ? `Created in Hevy (skipped: ${res.skipped.join(', ')})` : 'Routine created in Hevy', 'success');
              } catch (e) {
                toast(errMsg(e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            <Upload className="size-4" /> Send to Hevy
          </Button>
        )}
        <Button
          className={cn(!initial.name && !hasHevy && 'col-span-2')}
          disabled={!r.name.trim() || !r.exercises.length}
          onClick={() => {
            useStore.getState().saveRoutine(r);
            toast('Routine saved', 'success');
            onClose();
          }}
        >
          Save
        </Button>
      </div>
      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(list) => setR({ ...r, exercises: [...r.exercises, ...list.map((x) => ({ name: x.name, hevyTemplateId: x.hevyTemplateId, sets: 3, reps: '8-12', restSec: 90 }))] })}
      />
    </div>
  );
}

// ---------------- Exercise detail ----------------
export function ExerciseDetail({ name, onClose }: { name: string | null; onClose: () => void }) {
  const units = useStore((s) => s.profile.units);
  const workouts = useStore((s) => s.workouts);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hist = useMemo(() => (name ? exerciseHistory(name) : []), [name, workouts]);
  if (!name) return null;
  const chart = [...hist]
    .reverse()
    .filter((h) => h.best1rm > 0)
    .map((h) => ({ date: format(new Date(h.date), 'MMM d'), e1rm: Number(kgToDisplay(h.best1rm, units)), top: Number(kgToDisplay(h.topWeight, units)) }));
  const best = hist.reduce((a, h) => Math.max(a, h.best1rm), 0);
  const heaviest = hist.reduce((a, h) => Math.max(a, h.topWeight), 0);
  return (
    <Sheet open onClose={onClose} title={name} full>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat label="Sessions" value={String(hist.length)} />
          <Stat label="Heaviest" value={heaviest ? `${kgToDisplay(heaviest, units)} ${wUnit(units)}` : '–'} />
          <Stat label="Best e1RM" value={best ? `${fmt(Number(kgToDisplay(best, units)))} ${wUnit(units)}` : '–'} />
        </div>
        {chart.length > 1 && (
          <div className="h-52 rounded-xl border border-line p-2">
            <ResponsiveContainer>
              <LineChart data={chart}>
                <CartesianGrid stroke="#262b33" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#8a93a3', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={20} />
                <YAxis tick={{ fill: '#8a93a3', fontSize: 11 }} tickLine={false} axisLine={false} width={36} domain={['auto', 'auto']} />
                <Tooltip contentStyle={{ background: '#14171c', border: '1px solid #262b33', borderRadius: 12 }} />
                <Line type="monotone" dataKey="e1rm" name="Est. 1RM" stroke="#c8f560" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="top" name="Top set" stroke="#60a5fa" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {hist.slice(0, 30).map((h, i) => (
          <div key={i} className="rounded-xl border border-line p-3 text-sm">
            <div className="mb-1 flex justify-between">
              <span className="font-medium">{format(new Date(h.date), 'MMM d, yyyy')}</span>
              <span className="text-muted">{h.workoutTitle}</span>
            </div>
            <div className="text-muted tabular-nums">{h.sets.map((s) => setLabel(s, units)).join(' · ')}</div>
          </div>
        ))}
        {!hist.length && <div className="py-8 text-center text-sm text-muted">No history yet for this exercise.</div>}
      </div>
    </Sheet>
  );
}
