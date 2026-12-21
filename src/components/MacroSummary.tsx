import type { Nutrients, Targets } from '../lib/types';
import { fmt } from '../lib/utils';
import { Bar, Ring } from './ui';

export function MacroSummary({ totals, targets, size = 132 }: { totals: Nutrients; targets: Targets; size?: number }) {
  const cal = totals.calories || 0;
  const remaining = Math.round(targets.calories - cal);
  const macros = [
    { k: 'protein', label: 'Protein', color: 'var(--color-protein)', target: targets.protein },
    { k: 'carbs', label: 'Carbs', color: 'var(--color-carbs)', target: targets.carbs },
    { k: 'fat', label: 'Fat', color: 'var(--color-fat)', target: targets.fat },
  ] as const;
  return (
    <div className="flex items-center gap-5">
      <Ring value={cal} max={targets.calories} size={size} stroke={11}>
        <div className="text-2xl font-black tabular-nums">{fmt(Math.abs(remaining))}</div>
        <div className="text-[11px] tracking-wide text-muted uppercase">{remaining >= 0 ? 'kcal left' : 'kcal over'}</div>
      </Ring>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="text-sm text-muted">
          <span className="font-semibold text-text tabular-nums">{fmt(cal)}</span> / {fmt(targets.calories)} kcal
        </div>
        {macros.map((m) => (
          <div key={m.k}>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-medium" style={{ color: m.color }}>
                {m.label}
              </span>
              <span className="text-muted tabular-nums">
                {fmt(totals[m.k] || 0)} / {m.target} g
              </span>
            </div>
            <Bar value={totals[m.k] || 0} max={m.target} color={m.color} />
          </div>
        ))}
      </div>
    </div>
  );
}
