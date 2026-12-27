import { useState } from 'react';
import { Droplets, ChevronRight } from 'lucide-react';
import { useStore } from '../store/store';
import { fmt, cn } from '../lib/utils';
import { Button, Card, Field, NumInput, Sheet, Bar, toast } from './ui';
import { dayLabel } from './DayPicker';

const OZ = 29.5735; // ml per US fl oz

/** Water tracker for one day: +/- buttons with an adjustable amount, plus a sheet for custom amounts. */
export function WaterCard({ date }: { date: string }) {
  const units = useStore((s) => s.profile.units);
  const targetMl = useStore((s) => s.profile.targets.waterMl);
  const water = useStore((s) => s.water[date] || 0);
  const setWater = useStore((s) => s.setWater);
  const stepSetting = useStore((s) => s.settings.waterStepMl);
  const [open, setOpen] = useState(false);

  const imperial = units === 'imperial';
  const unit = imperial ? 'oz' : 'ml';
  const toDisp = (ml: number) => (imperial ? Math.round((ml / OZ) * 10) / 10 : Math.round(ml));
  const toMl = (v: number) => (imperial ? v * OZ : v);
  const stepMl = stepSetting ?? (imperial ? 8 * OZ : 250);
  const stepLabel = `${fmt(toDisp(stepMl))} ${unit}`;

  return (
    <>
      <Card>
        <button type="button" onClick={() => setOpen(true)} className="block w-full text-left" aria-label="Edit water">
          <div className="mb-2 flex items-center gap-2 font-semibold">
            <Droplets className="size-4 text-protein" /> Water
            <ChevronRight className="ml-auto size-4 text-muted" />
          </div>
          <div className="text-2xl font-bold tabular-nums">
            {fmt(toDisp(water))}
            <span className="text-sm font-normal text-muted">
              {' '}
              / {fmt(toDisp(targetMl))} {unit}
            </span>
          </div>
        </button>
        <Bar value={water} max={targetMl} color="var(--color-protein)" className="my-2" />
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" className="flex-1 px-1 tabular-nums" onClick={() => setWater(date, water - stepMl)} aria-label={`Remove ${stepLabel} of water`}>
            −{stepLabel}
          </Button>
          <Button variant="secondary" size="sm" className="flex-1 px-1 tabular-nums" onClick={() => setWater(date, water + stepMl)} aria-label={`Add ${stepLabel} of water`}>
            +{stepLabel}
          </Button>
        </div>
      </Card>
      <WaterSheet
        open={open}
        onClose={() => setOpen(false)}
        date={date}
        water={water}
        unit={unit}
        toDisp={toDisp}
        toMl={toMl}
        stepMl={stepMl}
        imperial={imperial}
      />
    </>
  );
}

function WaterSheet(props: {
  open: boolean;
  onClose: () => void;
  date: string;
  water: number;
  unit: string;
  toDisp: (ml: number) => number;
  toMl: (v: number) => number;
  stepMl: number;
  imperial: boolean;
}) {
  const { open, onClose, date, water, unit, toDisp, toMl, stepMl, imperial } = props;
  const setWater = useStore((s) => s.setWater);
  const setSettings = useStore((s) => s.setSettings);
  const [amount, setAmount] = useState<number | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [step, setStep] = useState<number | null>(null);

  const quick = imperial ? [4, 8, 12, 16, 20, 32] : [100, 250, 330, 500, 750, 1000];
  const stepPresets = imperial ? [4, 8, 9, 12, 16] : [100, 200, 250, 330, 500];

  function add(v: number) {
    setWater(date, water + toMl(v));
    toast(`${v > 0 ? 'Added' : 'Removed'} ${fmt(Math.abs(v))} ${unit}`, 'success');
  }

  return (
    <Sheet open={open} onClose={onClose} title="Water">
      <div className="flex flex-col gap-5">
        <div className="text-center">
          <div className="text-4xl font-black tabular-nums">
            {fmt(toDisp(water))} <span className="text-lg font-semibold text-muted">{unit}</span>
          </div>
          <div className="text-sm text-muted">{dayLabel(date)}</div>
        </div>

        <div>
          <div className="mb-2 text-sm font-semibold text-muted">Quick add</div>
          <div className="grid grid-cols-3 gap-2">
            {quick.map((v) => (
              <Button key={v} variant="secondary" size="sm" onClick={() => add(v)}>
                +{v} {unit}
              </Button>
            ))}
          </div>
        </div>

        <Field label={`Custom amount (${unit})`}>
          <div className="flex gap-2">
            <NumInput value={amount} onChange={setAmount} placeholder={imperial ? 'e.g. 9' : 'e.g. 400'} className="flex-1" />
            <Button variant="secondary" disabled={!amount} onClick={() => amount && (add(-amount), setAmount(null))}>
              Remove
            </Button>
            <Button disabled={!amount} onClick={() => amount && (add(amount), setAmount(null))}>
              Add
            </Button>
          </div>
        </Field>

        <Field label={`Set today's total (${unit})`}>
          <div className="flex gap-2">
            <NumInput value={total} onChange={setTotal} placeholder={String(fmt(toDisp(water)))} className="flex-1" />
            <Button
              variant="secondary"
              disabled={total == null}
              onClick={() => {
                if (total == null) return;
                setWater(date, toMl(total));
                setTotal(null);
                toast('Water updated', 'success');
              }}
            >
              Set
            </Button>
          </div>
        </Field>

        <div>
          <div className="mb-2 text-sm font-semibold text-muted">+ / − button amount</div>
          <div className="mb-2 flex flex-wrap gap-2">
            {stepPresets.map((v) => {
              const active = Math.abs(toDisp(stepMl) - v) < 0.05;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => setSettings({ waterStepMl: toMl(v) })}
                  className={cn('min-h-9 rounded-full border px-3 text-sm font-medium', active ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface-2')}
                >
                  {v} {unit}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <NumInput value={step} onChange={setStep} placeholder={`Other (${unit})`} className="flex-1" />
            <Button
              variant="secondary"
              disabled={!step || step <= 0}
              onClick={() => {
                if (!step || step <= 0) return;
                setSettings({ waterStepMl: toMl(step) });
                setStep(null);
                toast(`Buttons now add ${fmt(step)} ${unit}`, 'success');
              }}
            >
              Use
            </Button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
