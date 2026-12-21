import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { subDays, format } from 'date-fns';
import { Settings as Gear, TrendingUp, Camera, ScanBarcode, Dumbbell, Scale, Droplets, Plus, Minus, Check, Flame, Sparkles, Play, ChevronRight } from 'lucide-react';
import { useStore } from '../store/store';
import { useSync } from '../lib/sync';
import { supabase } from '../lib/supabase';
import { dateStr, displayToKg, fmt, kgToDisplay, sumEntries, todayStr, weekStartStr, wUnit, cn } from '../lib/utils';
import { workoutFromSession, blankWorkout } from '../lib/workout';
import { Button, Card, IconButton, NumInput, PageHeader, Sheet, Bar, toast } from '../components/ui';
import { MacroSummary } from '../components/MacroSummary';
import { SessionIcon } from '../components/SessionIcon';

export default function Today() {
  const nav = useNavigate();
  const today = todayStr();
  const profile = useStore((s) => s.profile);
  const log = useStore((s) => s.log);
  const water = useStore((s) => s.water[today] || 0);
  const setWater = useStore((s) => s.setWater);
  const plan = useStore((s) => s.plans[weekStartStr()]);
  const toggleSession = useStore((s) => s.toggleSession);
  const weights = useStore((s) => s.weights);
  const active = useStore((s) => s.active);
  const startWorkout = useStore((s) => s.startWorkout);
  const sync = useSync();
  const [weightOpen, setWeightOpen] = useState(false);

  const totals = useMemo(() => sumEntries(log.filter((e) => e.date === today)), [log, today]);
  const todayPlan = plan?.days.find((d) => d.date === today);
  const streak = useMemo(() => {
    const days = new Set(log.map((e) => e.date));
    let n = 0;
    let d = new Date();
    if (!days.has(dateStr(d))) d = subDays(d, 1);
    while (days.has(dateStr(d))) {
      n++;
      d = subDays(d, 1);
    }
    return n;
  }, [log]);
  const latest = weights[weights.length - 1];
  const u = profile.units;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHeader
        title={`${greet}${profile.name ? `, ${profile.name}` : ''}`}
        subtitle={format(new Date(), 'EEEE, MMM d')}
        right={
          <>
            {supabase && (
              <span
                title={sync.error || sync.status}
                className={cn('mr-1 size-2 rounded-full', sync.status === 'synced' ? 'bg-accent' : sync.status === 'error' ? 'bg-danger' : 'bg-muted animate-pulse')}
              />
            )}
            <Link to="/progress">
              <IconButton aria-label="Progress">
                <TrendingUp className="size-5" />
              </IconButton>
            </Link>
            <Link to="/settings">
              <IconButton aria-label="Settings">
                <Gear className="size-5" />
              </IconButton>
            </Link>
          </>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        {sync.status === 'error' && (
          <Card className="border-danger/40 text-sm text-red-200">Cloud sync problem: {sync.error}</Card>
        )}

        <Card onClick={() => nav('/food')}>
          <div className="mb-3 flex items-center justify-between">
            <div className="font-semibold">Nutrition</div>
            {streak > 0 && (
              <div className="flex items-center gap-1 text-sm text-carbs">
                <Flame className="size-4" /> {streak}-day streak
              </div>
            )}
          </div>
          <MacroSummary totals={totals} targets={profile.targets} />
        </Card>

        <div className="grid grid-cols-4 gap-2">
          {[
            { icon: Camera, label: 'Snap meal', to: '/food?add=photo' },
            { icon: ScanBarcode, label: 'Barcode', to: '/food?add=barcode' },
            { icon: Sparkles, label: 'Describe', to: '/food?add=text' },
            { icon: Dumbbell, label: active ? 'Resume' : 'Workout', to: active ? '/workout' : '/train' },
          ].map((a) => (
            <button key={a.label} onClick={() => nav(a.to)} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-surface py-3 text-xs font-medium active:bg-surface-2">
              <a.icon className="size-6 text-accent" />
              {a.label}
            </button>
          ))}
        </div>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <div className="font-semibold">Today's plan</div>
            <Link to="/plan" className="flex items-center text-sm text-muted">
              Week <ChevronRight className="size-4" />
            </Link>
          </div>
          {!todayPlan ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted">No plan for this week yet. Let Coach build your training, cardio and nutrition week.</p>
              <Button size="sm" onClick={() => nav('/plan')}>
                <Sparkles className="size-4" /> Plan
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="text-sm text-muted">{todayPlan.focus}</div>
              {todayPlan.sessions.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-xl bg-surface-2 p-3">
                  <SessionIcon kind={s.kind} />
                  <div className="min-w-0 flex-1">
                    <div className={cn('truncate font-medium', s.done && 'text-muted line-through')}>{s.title}</div>
                    <div className="truncate text-xs text-muted">
                      {[s.durationMin && `${s.durationMin} min`, s.cardio?.zone, s.intensity].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {(s.kind === 'strength' || s.kind === 'cardio') && !s.done && (
                    <IconButton
                      aria-label="Start"
                      className="text-accent"
                      onClick={() => {
                        if (active) return nav('/workout');
                        startWorkout(workoutFromSession(s));
                        nav('/workout');
                      }}
                    >
                      <Play className="size-5" />
                    </IconButton>
                  )}
                  <IconButton aria-label="Mark done" onClick={() => toggleSession(plan!.weekStart, today, s.id)} className={s.done ? 'text-accent' : ''}>
                    <Check className="size-5" />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-2 gap-4">
          <Card>
            <div className="mb-2 flex items-center gap-2 font-semibold">
              <Droplets className="size-4 text-protein" /> Water
            </div>
            <div className="text-2xl font-bold tabular-nums">
              {u === 'imperial' ? fmt(water / 29.5735) : fmt(water)}
              <span className="text-sm font-normal text-muted"> / {u === 'imperial' ? fmt(profile.targets.waterMl / 29.5735) + ' oz' : profile.targets.waterMl + ' ml'}</span>
            </div>
            <Bar value={water} max={profile.targets.waterMl} color="var(--color-protein)" className="my-2" />
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" className="flex-1" onClick={() => setWater(today, water - 250)} aria-label="Less water">
                <Minus className="size-4" />
              </Button>
              <Button variant="secondary" size="sm" className="flex-1" onClick={() => setWater(today, water + 250)} aria-label="More water">
                <Plus className="size-4" />
              </Button>
            </div>
          </Card>
          <Card>
            <div className="mb-2 flex items-center gap-2 font-semibold">
              <Scale className="size-4 text-fat" /> Weight
            </div>
            <div className="text-2xl font-bold tabular-nums">
              {latest ? kgToDisplay(latest.kg, u) : '–'}
              <span className="text-sm font-normal text-muted"> {wUnit(u)}</span>
            </div>
            <div className="my-2 text-xs text-muted">{latest ? (latest.date === today ? 'Logged today' : `Last: ${format(new Date(latest.date + 'T12:00'), 'MMM d')}`) : 'No entries'}</div>
            <Button variant="secondary" size="sm" className="w-full" onClick={() => setWeightOpen(true)}>
              Log weight
            </Button>
          </Card>
        </div>

        {!active && (
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              startWorkout(blankWorkout('Workout'));
              nav('/workout');
            }}
          >
            <Dumbbell className="size-5" /> Start empty workout
          </Button>
        )}
      </div>
      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} />
    </>
  );
}

function WeightSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const u = useStore((s) => s.profile.units);
  const latest = useStore((s) => s.weights[s.weights.length - 1]);
  const addWeight = useStore((s) => s.addWeight);
  const [v, setV] = useState<number | null>(latest ? Number(kgToDisplay(latest.kg, u)) : null);
  const [bf, setBf] = useState<number | null>(null);
  const [date, setDate] = useState(todayStr());
  return (
    <Sheet open={open} onClose={onClose} title="Log weight">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm text-muted">
            Weight ({wUnit(u)})
            <NumInput value={v} onChange={setV} autoFocus />
          </label>
          <label className="text-sm text-muted">
            Body fat % (optional)
            <NumInput value={bf} onChange={setBf} />
          </label>
        </div>
        <label className="text-sm text-muted">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-surface-2 px-3" />
        </label>
        <Button
          onClick={() => {
            if (!v) return;
            addWeight({ date, kg: displayToKg(v, u), ...(bf ? { bodyFat: bf } : {}) });
            toast('Weight saved', 'success');
            onClose();
          }}
        >
          Save
        </Button>
      </div>
    </Sheet>
  );
}
