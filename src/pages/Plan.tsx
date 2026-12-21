import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addWeeks, format, parseISO } from 'date-fns';
import { ChevronLeft, ChevronRight, Sparkles, Check, Plus, Play, Save, Upload, Trash2, RefreshCw, Utensils } from 'lucide-react';
import { useStore } from '../store/store';
import type { PlanDay, PlanSession, SessionKind, WeekPlan } from '../lib/types';
import { ai } from '../lib/api';
import { buildContext } from '../lib/context';
import { pushRoutineToHevy } from '../lib/hevy';
import { routineFromSession, workoutFromSession } from '../lib/workout';
import { cn, dateStr, todayStr, uid, weekDates, weekStartStr } from '../lib/utils';
import { ensureAiConsent } from '../components/AddFood';
import { SessionIcon } from '../components/SessionIcon';
import { Button, Card, Field, IconButton, Input, NumInput, PageHeader, Select, Sheet, toast, errMsg } from '../components/ui';

const CHIPS = ['Busy schedule — keep sessions under 45 min', 'Add more Zone 2 cardio', 'Deload week', 'Focus on legs', 'I can only train Mon/Wed/Fri/Sat', 'Prep for a 5K'];

function normalizePlan(raw: unknown, weekStart: string, request: string): WeekPlan {
  const r = (raw || {}) as Record<string, unknown>;
  const dates = weekDates(weekStart);
  const rawDays = Array.isArray(r.days) ? (r.days as Record<string, unknown>[]) : [];
  const days: PlanDay[] = dates.map((date, i) => {
    const d = rawDays.find((x) => x.date === date) || rawDays[i] || {};
    const sessions = (Array.isArray(d.sessions) ? (d.sessions as Record<string, unknown>[]) : []).map((s) => ({
      id: uid(),
      kind: (['strength', 'cardio', 'mobility', 'rest', 'sport'].includes(String(s.kind)) ? s.kind : 'strength') as SessionKind,
      title: String(s.title || 'Session'),
      durationMin: Number(s.durationMin) || undefined,
      time: s.time ? String(s.time) : undefined,
      intensity: s.intensity ? String(s.intensity) : undefined,
      details: s.details ? String(s.details) : undefined,
      cardio: s.cardio as PlanSession['cardio'],
      exercises: Array.isArray(s.exercises)
        ? (s.exercises as Record<string, unknown>[]).map((e) => ({
            name: String(e.name),
            sets: Number(e.sets) || 3,
            reps: String(e.reps ?? '8-12'),
            restSec: Number(e.restSec) || undefined,
            notes: e.notes ? String(e.notes) : undefined,
          }))
        : undefined,
    }));
    return { date, focus: String(d.focus || (sessions.length ? sessions[0].title : 'Rest')), sessions };
  });
  return {
    weekStart,
    createdAt: Date.now(),
    summary: String(r.summary || ''),
    request,
    nutrition: r.nutrition as WeekPlan['nutrition'],
    days,
  };
}

export default function Plan() {
  const nav = useNavigate();
  const [weekStart, setWeekStart] = useState(weekStartStr());
  const plan = useStore((s) => s.plans[weekStart]);
  const { setPlan, toggleSession, deletePlan, profile, active, startWorkout } = useStore();
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<{ day: string; s: PlanSession } | null>(null);
  const [addTo, setAddTo] = useState<string | null>(null);
  const [regen, setRegen] = useState(false);
  const today = todayStr();

  async function generate() {
    if (!ensureAiConsent()) return;
    setBusy(true);
    try {
      const r = await ai.weeklyPlan(weekDates(weekStart), request, buildContext());
      setPlan(normalizePlan(r.plan, weekStart, request));
      setRegen(false);
      toast('Your week is ready', 'success');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const blank = () => setPlan({ weekStart, createdAt: Date.now(), summary: '', days: weekDates(weekStart).map((date) => ({ date, focus: '', sessions: [] })) });
  const shift = (n: number) => setWeekStart(dateStr(addWeeks(parseISO(weekStart), n)));
  const label = weekStart === weekStartStr() ? 'This week' : weekStart === dateStr(addWeeks(parseISO(weekStartStr()), 1)) ? 'Next week' : `Week of ${format(parseISO(weekStart), 'MMM d')}`;

  const updateSessions = (date: string, fn: (s: PlanSession[]) => PlanSession[]) => {
    if (!plan) return;
    setPlan({ ...plan, days: plan.days.map((d) => (d.date === date ? { ...d, sessions: fn(d.sessions) } : d)) });
  };

  const showForm = !plan || regen;

  return (
    <>
      <PageHeader
        title="Plan"
        right={
          <div className="flex items-center">
            <IconButton onClick={() => shift(-1)} aria-label="Previous week">
              <ChevronLeft className="size-5" />
            </IconButton>
            <span className="min-w-24 text-center text-sm font-medium">{label}</span>
            <IconButton onClick={() => shift(1)} aria-label="Next week">
              <ChevronRight className="size-5" />
            </IconButton>
          </div>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        {showForm && (
          <Card>
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <Sparkles className="size-5 text-accent" /> {plan ? 'Rebuild this week' : 'Let Coach plan your week'}
            </div>
            <p className="mb-3 text-sm text-muted">
              Coach looks at your goal ({profile.goal}), last 4 weeks of training, recent eating and weight trend, then schedules lifting, cardio, rest and your nutrition targets.
            </p>
            <textarea
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              rows={3}
              placeholder="Anything specific this week? (optional)"
              className="w-full rounded-xl border border-line bg-surface-2 p-3 outline-none focus:border-accent/60"
            />
            <div className="no-scrollbar -mx-1 my-2 flex gap-2 overflow-x-auto px-1">
              {CHIPS.map((c) => (
                <button key={c} onClick={() => setRequest(request ? `${request}. ${c}` : c)} className="shrink-0 rounded-full border border-line px-3 py-1.5 text-xs text-muted">
                  {c}
                </button>
              ))}
            </div>
            <Button size="lg" className="w-full" loading={busy} onClick={generate}>
              {!busy && <Sparkles className="size-5" />} {busy ? 'Building your week… (~20s)' : 'Generate week'}
            </Button>
            {!plan ? (
              <Button variant="ghost" className="mt-1 w-full" onClick={blank}>
                Or plan it myself
              </Button>
            ) : (
              <Button variant="ghost" className="mt-1 w-full" onClick={() => setRegen(false)}>
                Cancel
              </Button>
            )}
          </Card>
        )}

        {plan && (
          <>
            {plan.summary && !regen && (
              <Card>
                <div className="mb-1 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold">
                    <Sparkles className="size-4 text-accent" /> Coach's focus
                  </div>
                  <IconButton onClick={() => setRegen(true)} aria-label="Rebuild week" className="size-9">
                    <RefreshCw className="size-4" />
                  </IconButton>
                </div>
                <p className="text-sm text-muted">{plan.summary}</p>
              </Card>
            )}

            {plan.nutrition && <NutritionCard plan={plan} />}

            {plan.days.map((d) => (
              <Card key={d.date} className={cn('p-3', d.date === today && 'border-accent/50')}>
                <div className="mb-2 flex items-center justify-between px-1">
                  <div>
                    <span className={cn('font-semibold', d.date === today && 'text-accent')}>{format(parseISO(d.date), 'EEEE')}</span>
                    <span className="ml-2 text-xs text-muted">{format(parseISO(d.date), 'MMM d')}</span>
                  </div>
                  <span className="truncate pl-2 text-xs text-muted">{d.focus}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {d.sessions.map((s) => (
                    <div key={s.id} className="flex items-center gap-3 rounded-xl bg-surface-2 p-2.5">
                      <SessionIcon kind={s.kind} />
                      <button className="min-w-0 flex-1 text-left" onClick={() => setSession({ day: d.date, s })}>
                        <div className={cn('truncate font-medium', s.done && 'text-muted line-through')}>{s.title}</div>
                        <div className="truncate text-xs text-muted">
                          {[s.time && s.time !== 'Any' ? s.time : null, s.durationMin && `${s.durationMin} min`, s.cardio?.zone, s.kind === 'strength' && s.exercises?.length ? `${s.exercises.length} exercises` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </button>
                      <IconButton onClick={() => toggleSession(plan.weekStart, d.date, s.id)} className={cn('size-9', s.done && 'text-accent')} aria-label="Mark done">
                        <Check className="size-5" />
                      </IconButton>
                    </div>
                  ))}
                  <button onClick={() => setAddTo(d.date)} className="flex items-center gap-1 px-1 text-xs text-muted">
                    <Plus className="size-3.5" /> Add session
                  </button>
                </div>
              </Card>
            ))}
            <Button
              variant="ghost"
              className="text-danger"
              onClick={() => {
                if (confirm('Delete this week’s plan?')) deletePlan(weekStart);
              }}
            >
              Delete plan
            </Button>
          </>
        )}
      </div>

      <Sheet open={!!session} onClose={() => setSession(null)} title={session?.s.title}>
        {session && (
          <SessionDetail
            s={session.s}
            onStart={() => {
              if (active) {
                nav('/workout');
                return toast('Finish your current workout first', 'info');
              }
              startWorkout(workoutFromSession(session.s));
              nav('/workout');
            }}
            onDelete={() => {
              updateSessions(session.day, (list) => list.filter((x) => x.id !== session.s.id));
              setSession(null);
            }}
          />
        )}
      </Sheet>
      <Sheet open={!!addTo} onClose={() => setAddTo(null)} title="Add session">
        {addTo && (
          <AddSession
            onAdd={(s) => {
              updateSessions(addTo, (list) => [...list, s]);
              setAddTo(null);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function NutritionCard({ plan }: { plan: WeekPlan }) {
  const n = plan.nutrition!;
  const { profile, setProfile } = useStore();
  const t = profile.targets;
  const differs = Math.abs(t.calories - n.calories) > 20 || Math.abs(t.protein - n.protein) > 5;
  return (
    <Card>
      <div className="mb-2 flex items-center gap-2 font-semibold">
        <Utensils className="size-4 text-carbs" /> Nutrition this week
      </div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ['kcal', n.calories, 'var(--color-accent)'],
          ['protein', n.protein, 'var(--color-protein)'],
          ['carbs', n.carbs, 'var(--color-carbs)'],
          ['fat', n.fat, 'var(--color-fat)'],
        ].map(([l, v, c]) => (
          <div key={l as string} className="rounded-xl bg-surface-2 py-2">
            <div className="font-bold tabular-nums" style={{ color: c as string }}>
              {Math.round(Number(v) || 0)}
              {l !== 'kcal' && 'g'}
            </div>
            <div className="text-[11px] text-muted">{l as string}</div>
          </div>
        ))}
      </div>
      {n.notes && <p className="mt-2 text-sm text-muted">{n.notes}</p>}
      {n.sampleDay?.length ? (
        <div className="mt-3 flex flex-col gap-1.5">
          <div className="text-xs font-medium text-muted uppercase">Sample day</div>
          {n.sampleDay.map((m, i) => (
            <div key={i} className="text-sm">
              <b>{m.meal}:</b> {m.idea}
              {m.calories ? <span className="text-muted"> · {Math.round(m.calories)} kcal{m.protein ? `, ${Math.round(m.protein)}g P` : ''}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {differs && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3 w-full"
          onClick={() => {
            setProfile({
              manualTargets: true,
              targets: { ...t, calories: Math.round(n.calories), protein: Math.round(n.protein), carbs: Math.round(n.carbs), fat: Math.round(n.fat), ...(n.fiber ? { fiber: Math.round(n.fiber) } : {}), ...(n.waterMl ? { waterMl: Math.round(n.waterMl) } : {}) },
            });
            toast('Daily targets updated', 'success');
          }}
        >
          Use these as my daily targets
        </Button>
      )}
    </Card>
  );
}

function SessionDetail({ s, onStart, onDelete }: { s: PlanSession; onStart: () => void; onDelete: () => void }) {
  const hasHevy = useStore((st) => !!st.settings.hevyApiKey);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <SessionIcon kind={s.kind} />
        <div className="text-sm text-muted">{[s.kind, s.durationMin && `${s.durationMin} min`, s.intensity, s.time].filter(Boolean).join(' · ')}</div>
      </div>
      {s.details && <p className="text-sm">{s.details}</p>}
      {s.cardio && (
        <div className="grid grid-cols-3 gap-2 text-center text-sm">
          {[
            ['Type', s.cardio.modality],
            ['Zone', s.cardio.zone],
            ['Heart rate', s.cardio.targetHr],
          ].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-surface-2 p-2">
              <div className="font-semibold">{v || '–'}</div>
              <div className="text-[11px] text-muted">{l}</div>
            </div>
          ))}
        </div>
      )}
      {s.exercises?.map((e, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 text-sm">
          <div className="min-w-0">
            <div className="font-medium">{e.name}</div>
            {e.notes && <div className="text-xs text-muted">{e.notes}</div>}
          </div>
          <div className="shrink-0 text-muted tabular-nums">
            {e.sets} × {e.reps}
            {e.restSec ? ` · ${e.restSec}s` : ''}
          </div>
        </div>
      ))}
      {(s.kind === 'strength' || s.kind === 'cardio') && (
        <Button size="lg" onClick={onStart}>
          <Play className="size-5" /> Start now
        </Button>
      )}
      {s.kind === 'strength' && !!s.exercises?.length && (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              useStore.getState().saveRoutine(routineFromSession(s));
              toast('Saved to routines', 'success');
            }}
          >
            <Save className="size-4" /> Save routine
          </Button>
          {hasHevy && (
            <Button
              variant="secondary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await pushRoutineToHevy(routineFromSession(s));
                  toast(r.skipped.length ? `Created in Hevy (skipped: ${r.skipped.join(', ')})` : 'Routine created in Hevy', 'success');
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
        </div>
      )}
      <Button variant="danger" onClick={onDelete}>
        <Trash2 className="size-4" /> Remove from plan
      </Button>
    </div>
  );
}

function AddSession({ onAdd }: { onAdd: (s: PlanSession) => void }) {
  const [kind, setKind] = useState<SessionKind>('cardio');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState<number | null>(30);
  const [zone, setZone] = useState('Zone 2');
  const routines = useStore((s) => s.routines);
  const [routineId, setRoutineId] = useState('');
  return (
    <div className="flex flex-col gap-3">
      <Field label="Type">
        <Select value={kind} onChange={(e) => setKind(e.target.value as SessionKind)}>
          <option value="cardio">Cardio</option>
          <option value="strength">Strength</option>
          <option value="mobility">Mobility</option>
          <option value="sport">Sport</option>
          <option value="rest">Rest</option>
        </Select>
      </Field>
      {kind === 'strength' && routines.length > 0 && (
        <Field label="From routine (optional)">
          <Select value={routineId} onChange={(e) => setRoutineId(e.target.value)}>
            <option value="">—</option>
            {routines.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label={kind === 'cardio' ? 'Activity' : 'Title'}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'cardio' ? 'Incline walk' : 'Upper body'} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Minutes">
          <NumInput value={minutes} onChange={setMinutes} />
        </Field>
        {kind === 'cardio' && (
          <Field label="Intensity">
            <Select value={zone} onChange={(e) => setZone(e.target.value)}>
              {['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Zone 5', 'Intervals'].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <Button
        disabled={!title && !routineId && kind !== 'rest'}
        onClick={() => {
          const r = routines.find((x) => x.id === routineId);
          onAdd({
            id: uid(),
            kind,
            title: title || r?.name || 'Rest day',
            durationMin: minutes || undefined,
            ...(kind === 'cardio' ? { cardio: { modality: title, zone } } : {}),
            ...(r ? { exercises: r.exercises.map((e) => ({ name: e.name, sets: e.sets, reps: e.reps, restSec: e.restSec, notes: e.notes })) } : {}),
          });
        }}
      >
        Add
      </Button>
    </div>
  );
}
