import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { LogoMark } from '../components/Logo';
import { useStore } from '../store/store';
import type { Profile } from '../lib/types';
import { computeTargets, todayStr } from '../lib/utils';
import { ProfileSection } from '../components/ProfileForm';
import { Button } from '../components/ui';

const STEPS = [
  { key: 'body', title: 'About you', sub: 'Used to estimate how many calories you burn.' },
  { key: 'goal', title: 'Your goal', sub: 'Sets your calorie and protein targets.' },
  { key: 'training', title: 'Training', sub: 'Lets Coach build workouts and cardio you can actually do.' },
  { key: 'targets', title: 'Your daily targets', sub: 'Change any of these now or later in Settings.' },
] as const;

export default function Onboarding() {
  const stored = useStore((s) => s.profile);
  const [p, setP] = useState<Profile>(() => ({ ...stored, targets: computeTargets(stored) }));
  const [step, setStep] = useState(-1);

  const set = (patch: Partial<Profile>) =>
    setP((cur) => {
      const next = { ...cur, ...patch };
      if (!next.manualTargets && !patch.targets) next.targets = computeTargets(next);
      return next;
    });

  function finish() {
    const s = useStore.getState();
    s.setProfile({ ...p, onboarded: true });
    s.addWeight({ date: todayStr(), kg: p.weightKg });
  }

  if (step < 0) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-6 text-center">
        <div className="mx-auto flex size-20 items-center justify-center rounded-3xl bg-accent text-accent-ink">
          <LogoMark className="w-14" />
        </div>
        <div>
          <h1 className="text-4xl font-black tracking-tight">Fill the plate. Load the bar.</h1>
          <p className="mt-3 text-muted">
            Track food with AI photo and barcode scanning, log workouts (or sync Hevy), and let your AI coach plan each week of
            training, cardio and nutrition.
          </p>
        </div>
        <Button size="lg" onClick={() => setStep(0)}>
          Set up my plan
        </Button>
      </div>
    );
  }

  const cur = STEPS[step];
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col px-5 pt-[max(env(safe-area-inset-top),1rem)]">
      <div className="flex items-center gap-2">
        <button onClick={() => setStep(step - 1)} className="-ml-2 p-2 text-muted" aria-label="Back">
          <ChevronLeft className="size-6" />
        </button>
        <div className="flex flex-1 gap-1.5">
          {STEPS.map((s, i) => (
            <div key={s.key} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-accent' : 'bg-line'}`} />
          ))}
        </div>
      </div>
      <h2 className="mt-6 text-2xl font-bold">{cur.title}</h2>
      <p className="mb-6 text-muted">{cur.sub}</p>
      <div className="flex-1">
        <ProfileSection p={p} set={set} section={cur.key} />
      </div>
      <div className="pb-safe sticky bottom-0 bg-bg py-4">
        <Button size="lg" className="w-full" onClick={() => (step === STEPS.length - 1 ? finish() : setStep(step + 1))}>
          {step === STEPS.length - 1 ? "Let's go" : 'Continue'}
        </Button>
      </div>
    </div>
  );
}
