import type { Activity, Goal, Profile } from '../lib/types';
import { ACTIVITY_LABEL, cmToFtIn, computeTargets, displayToKg, kgToDisplay, round, wUnit, maintenanceKcal } from '../lib/utils';
import { Field, Input, NumInput, Segmented, Select } from './ui';

type Props = { p: Profile; set: (patch: Partial<Profile>) => void; section: 'body' | 'goal' | 'training' | 'targets' };

export function ProfileSection({ p, set, section }: Props) {
  const u = p.units;
  if (section === 'body') {
    const fi = cmToFtIn(p.heightCm);
    return (
      <div className="flex flex-col gap-4">
        <Field label="Units">
          <Segmented
            value={u}
            onChange={(units) => set({ units })}
            options={[
              { value: 'imperial', label: 'lb / ft / mi' },
              { value: 'metric', label: 'kg / cm / km' },
            ]}
          />
        </Field>
        <Field label="Name (optional)">
          <Input value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="What should Coach call you?" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sex (for calorie math)">
            <Segmented
              value={p.sex}
              onChange={(sex) => set({ sex })}
              options={[
                { value: 'male', label: 'Male' },
                { value: 'female', label: 'Female' },
              ]}
            />
          </Field>
          <Field label="Age">
            <NumInput value={p.age} onChange={(v) => v != null && set({ age: v })} />
          </Field>
        </div>
        {u === 'imperial' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Height (ft)">
              <NumInput value={fi.ft} onChange={(v) => v != null && set({ heightCm: (v * 12 + fi.in) * 2.54 })} />
            </Field>
            <Field label="Height (in)">
              <NumInput value={fi.in} onChange={(v) => v != null && set({ heightCm: (fi.ft * 12 + v) * 2.54 })} />
            </Field>
          </div>
        ) : (
          <Field label="Height (cm)">
            <NumInput value={round(p.heightCm)} onChange={(v) => v != null && set({ heightCm: v })} />
          </Field>
        )}
        <Field label={`Current weight (${wUnit(u)})`}>
          <NumInput value={Number(kgToDisplay(p.weightKg, u))} onChange={(v) => v != null && v > 0 && set({ weightKg: displayToKg(v, u) })} />
        </Field>
        <Field label="Daily activity (outside of planned workouts counts too)">
          <Select value={p.activity} onChange={(e) => set({ activity: e.target.value as Activity })}>
            {(Object.keys(ACTIVITY_LABEL) as Activity[]).map((a) => (
              <option key={a} value={a}>
                {ACTIVITY_LABEL[a]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    );
  }

  if (section === 'goal') {
    const rateOptions = u === 'imperial' ? [0.25, 0.5, 0.75, 1, 1.5, 2] : [0.1, 0.25, 0.5, 0.75, 1];
    const rateDisplay = u === 'imperial' ? round(p.rateKgPerWeek / 0.45359237, 2) : round(p.rateKgPerWeek, 2);
    return (
      <div className="flex flex-col gap-4">
        <Field label="Main goal">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['lose', 'Lose fat'],
                ['recomp', 'Recomp (lose fat, build muscle)'],
                ['maintain', 'Maintain'],
                ['gain', 'Build muscle (lean bulk)'],
              ] as [Goal, string][]
            ).map(([g, label]) => (
              <button
                key={g}
                onClick={() => set({ goal: g })}
                className={`min-h-14 rounded-xl border px-3 text-left text-sm font-medium ${p.goal === g ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-surface'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        {(p.goal === 'lose' || p.goal === 'gain') && (
          <Field label={`Rate per week (${wUnit(u)})`} hint={p.goal === 'lose' ? 'About 0.5–1% of body weight per week keeps muscle.' : 'Slow gains (~0.25–0.5%/week) keep fat gain low.'}>
            <Select value={String(rateDisplay)} onChange={(e) => set({ rateKgPerWeek: displayToKg(Number(e.target.value), u) })}>
              {[...new Set([...rateOptions, rateDisplay])]
                .sort((a, b) => a - b)
                .map((r) => (
                  <option key={r} value={r}>
                    {r} {wUnit(u)} / week
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Field label={`Goal weight (${wUnit(u)}, optional)`}>
          <NumInput
            value={p.goalWeightKg ? Number(kgToDisplay(p.goalWeightKg, u)) : null}
            onChange={(v) => set({ goalWeightKg: v ? displayToKg(v, u) : undefined })}
          />
        </Field>
      </div>
    );
  }

  if (section === 'training') {
    return (
      <div className="flex flex-col gap-4">
        <Field label="Training experience">
          <Segmented
            value={p.experience}
            onChange={(experience) => set({ experience })}
            options={[
              { value: 'beginner', label: 'Beginner' },
              { value: 'intermediate', label: 'Intermediate' },
              { value: 'advanced', label: 'Advanced' },
            ]}
          />
        </Field>
        <Field label="Strength days per week">
          <Segmented
            value={String(p.trainingDays)}
            onChange={(v) => set({ trainingDays: Number(v) })}
            options={['2', '3', '4', '5', '6'].map((v) => ({ value: v, label: v }))}
          />
        </Field>
        <Field label="Equipment you have">
          <Input value={p.equipment} onChange={(e) => set({ equipment: e.target.value })} placeholder="Full gym, home dumbbells…" />
        </Field>
        <Field label="Cardio you like">
          <Input value={p.cardioPrefs} onChange={(e) => set({ cardioPrefs: e.target.value })} placeholder="Incline walk, running, bike, rowing…" />
        </Field>
        <Field label="Anything Coach should know?" hint="Injuries, schedule, foods you avoid, sport you play…">
          <textarea
            value={p.notes}
            onChange={(e) => set({ notes: e.target.value })}
            rows={3}
            className="w-full rounded-xl border border-line bg-surface-2 p-3 outline-none focus:border-accent/60"
          />
        </Field>
      </div>
    );
  }

  // targets
  const auto = computeTargets(p);
  const t = p.targets;
  const setT = (k: keyof typeof t, v: number | null) => v != null && set({ manualTargets: true, targets: { ...t, [k]: v } });
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-surface-2 p-3 text-sm text-muted">
        {p.adaptiveTdee ? 'Measured' : 'Estimated'} maintenance: <b className="text-text">{round(maintenanceKcal(p))} kcal/day</b>. Suggested:{' '}
        <b className="text-text">{auto.calories} kcal</b>, {auto.protein} g protein.
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Calories (kcal)">
          <NumInput value={t.calories} onChange={(v) => setT('calories', v)} />
        </Field>
        <Field label="Protein (g)">
          <NumInput value={t.protein} onChange={(v) => setT('protein', v)} />
        </Field>
        <Field label="Carbs (g)">
          <NumInput value={t.carbs} onChange={(v) => setT('carbs', v)} />
        </Field>
        <Field label="Fat (g)">
          <NumInput value={t.fat} onChange={(v) => setT('fat', v)} />
        </Field>
        <Field label="Fiber (g)">
          <NumInput value={t.fiber} onChange={(v) => setT('fiber', v)} />
        </Field>
        <Field label="Water (ml)">
          <NumInput value={t.waterMl} onChange={(v) => setT('waterMl', v)} />
        </Field>
      </div>
      {p.manualTargets && (
        <button className="text-left text-sm text-accent" onClick={() => set({ manualTargets: false, targets: auto })}>
          Reset to suggested targets
        </button>
      )}
    </div>
  );
}
