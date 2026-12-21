import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format, isThisWeek } from 'date-fns';
import { Play, Plus, RefreshCw, ChevronRight, Dumbbell, Search, Sparkles } from 'lucide-react';
import { useStore } from '../store/store';
import type { Routine, Workout } from '../lib/types';
import { blankWorkout, workoutFromRoutine, workoutFromSession, allExercises } from '../lib/workout';
import { fullHevySync } from '../lib/hevy';
import { durationMin, fmt, kgToDisplay, todayStr, uid, weekStartStr, workoutVolume, wUnit, workoutSets } from '../lib/utils';
import { Button, Card, Empty, IconButton, Input, PageHeader, Segmented, toast, errMsg } from '../components/ui';
import { ExerciseDetail, RoutineEditor, WorkoutDetail } from '../components/TrainSheets';

export default function Train() {
  const nav = useNavigate();
  const [tab, setTab] = useState<'start' | 'history' | 'routines' | 'exercises'>('start');
  const { workouts, routines, active, startWorkout, settings, profile } = useStore();
  const plan = useStore((s) => s.plans[weekStartStr()]);
  const [detail, setDetail] = useState<Workout | null>(null);
  const [editRoutine, setEditRoutine] = useState<Routine | null>(null);
  const [exercise, setExercise] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const units = profile.units;

  const begin = (w: ReturnType<typeof blankWorkout>) => {
    if (active) {
      nav('/workout');
      return toast('You already have a workout in progress', 'info');
    }
    startWorkout(w);
    nav('/workout');
  };

  async function sync() {
    setSyncMsg('Connecting…');
    try {
      const r = await fullHevySync(setSyncMsg);
      toast(`Hevy synced: ${r.added} new, ${r.updated} updated${r.deleted ? `, ${r.deleted} removed` : ''}`, 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setSyncMsg(null);
    }
  }

  const thisWeek = workouts.filter((w) => isThisWeek(new Date(w.start), { weekStartsOn: 1 }));
  const todaySessions = plan?.days.find((d) => d.date === todayStr())?.sessions.filter((s) => (s.kind === 'strength' || s.kind === 'cardio') && !s.done) || [];

  const exercises = useMemo(() => {
    if (tab !== 'exercises') return [];
    const used = new Map<string, number>();
    for (const w of workouts) for (const e of w.exercises) used.set(e.name, (used.get(e.name) || 0) + 1);
    const names = new Set([...used.keys(), ...allExercises().map((e) => e.name)]);
    return [...names]
      .filter((n) => n.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => (used.get(b) || 0) - (used.get(a) || 0) || a.localeCompare(b))
      .map((n) => ({ name: n, count: used.get(n) || 0 }));
  }, [tab, workouts, q]);

  return (
    <>
      <PageHeader
        title="Train"
        subtitle={`${thisWeek.length} workout${thisWeek.length === 1 ? '' : 's'} this week`}
        right={
          settings.hevyApiKey ? (
            <Button variant="secondary" size="sm" onClick={sync} loading={!!syncMsg}>
              {!syncMsg && <RefreshCw className="size-4" />} Hevy
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        {syncMsg && <div className="text-center text-sm text-muted">{syncMsg}</div>}
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'start', label: 'Start' },
            { value: 'history', label: 'History' },
            { value: 'routines', label: 'Routines' },
            { value: 'exercises', label: 'Exercises' },
          ]}
        />

        {tab === 'start' && (
          <>
            {active && (
              <Card onClick={() => nav('/workout')} className="border-accent/50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-accent">In progress</div>
                    <div className="font-semibold">{active.title}</div>
                  </div>
                  <ChevronRight className="text-accent" />
                </div>
              </Card>
            )}
            {todaySessions.map((s) => (
              <Card key={s.id}>
                <div className="mb-1 flex items-center gap-2 text-sm text-accent">
                  <Sparkles className="size-4" /> Today's plan
                </div>
                <div className="font-semibold">{s.title}</div>
                <div className="mb-3 text-sm text-muted">
                  {s.kind === 'strength' ? `${s.exercises?.length || 0} exercises` : [s.cardio?.modality, s.durationMin && `${s.durationMin} min`, s.cardio?.zone].filter(Boolean).join(' · ')}
                </div>
                <Button className="w-full" onClick={() => begin(workoutFromSession(s))}>
                  <Play className="size-4" /> Start
                </Button>
              </Card>
            ))}
            <Button size="lg" onClick={() => begin(blankWorkout('Workout'))}>
              <Plus className="size-5" /> Start empty workout
            </Button>
            <div className="mt-2 flex items-center justify-between">
              <div className="font-semibold">My routines</div>
              <button className="text-sm text-accent" onClick={() => setEditRoutine({ id: uid(), name: '', exercises: [] })}>
                + New
              </button>
            </div>
            {routines.length === 0 && <div className="text-sm text-muted">Create a routine, sync from Hevy, or let Coach plan your week.</div>}
            {routines.map((r) => (
              <Card key={r.id}>
                <div className="flex items-center gap-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEditRoutine(r)}>
                    <div className="truncate font-semibold">{r.name}</div>
                    <div className="truncate text-sm text-muted">{r.exercises.map((e) => e.name.replace(/\s*\(.*\)/, '')).join(', ')}</div>
                  </button>
                  <IconButton className="bg-accent text-accent-ink" onClick={() => begin(workoutFromRoutine(r))} aria-label="Start routine">
                    <Play className="size-5" />
                  </IconButton>
                </div>
              </Card>
            ))}
            {!settings.hevyApiKey && (
              <div className="rounded-xl border border-dashed border-line p-3 text-sm text-muted">
                Use Hevy? Add your Hevy API key in <button className="text-accent" onClick={() => nav('/settings')}>Settings</button> to sync workouts and routines both ways, or import your Hevy CSV export.
              </div>
            )}
          </>
        )}

        {tab === 'history' &&
          (workouts.length === 0 ? (
            <Empty icon={<Dumbbell className="size-10" />} title="No workouts yet">
              Finish a workout here, sync Hevy, or import a CSV in Settings.
            </Empty>
          ) : (
            workouts.slice(0, 150).map((w) => (
              <Card key={w.id} onClick={() => setDetail(w)}>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="truncate font-semibold">{w.title}</div>
                  <div className="shrink-0 text-xs text-muted">{format(new Date(w.start), 'EEE, MMM d')}</div>
                </div>
                <div className="mt-0.5 text-sm text-muted">
                  {durationMin(w)} min · {workoutSets(w)} sets · {fmt(Number(kgToDisplay(workoutVolume(w), units)))} {wUnit(units)}
                  {w.source === 'hevy' && ' · Hevy'}
                </div>
                <div className="mt-1 truncate text-xs text-muted">{w.exercises.map((e) => e.name.replace(/\s*\(.*\)/, '')).join(' · ')}</div>
              </Card>
            ))
          ))}

        {tab === 'routines' && (
          <>
            <Button variant="secondary" onClick={() => setEditRoutine({ id: uid(), name: '', exercises: [] })}>
              <Plus className="size-4" /> New routine
            </Button>
            {routines.map((r) => (
              <Card key={r.id} onClick={() => setEditRoutine(r)}>
                <div className="font-semibold">{r.name}</div>
                <div className="text-sm text-muted">
                  {r.exercises.length} exercises{r.hevyId ? ' · from Hevy' : ''}
                </div>
              </Card>
            ))}
          </>
        )}

        {tab === 'exercises' && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted" />
              <Input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
            </div>
            <div>
              {exercises.slice(0, 200).map((e) => (
                <button key={e.name} onClick={() => setExercise(e.name)} className="flex w-full items-center justify-between border-b border-line/60 py-2.5 text-left">
                  <span className="truncate">{e.name}</span>
                  <span className="text-xs text-muted">{e.count ? `${e.count}×` : ''}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {detail && <WorkoutDetail workout={detail} onClose={() => setDetail(null)} />}
      <RoutineEditor routine={editRoutine} onClose={() => setEditRoutine(null)} />
      {exercise && <ExerciseDetail name={exercise} onClose={() => setExercise(null)} />}
    </>
  );
}
