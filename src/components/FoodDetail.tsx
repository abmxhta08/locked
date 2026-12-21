import { useMemo, useState } from 'react';
import { Trash2, Star } from 'lucide-react';
import type { Food, Meal } from '../lib/types';
import { MEALS, NUTRIENTS } from '../lib/types';
import { fmt, foodNutrients, cn } from '../lib/utils';
import { useStore } from '../store/store';
import { Button, Field, NumInput, Select, Sheet, toast } from './ui';

export const SOURCE_LABEL: Record<string, string> = {
  usda: 'USDA',
  off: 'Open Food Facts',
  ai: 'AI estimate',
  custom: 'My food',
  quick: 'Quick add',
  recipe: 'Meal',
};

export function NutritionTable({ n, showAll }: { n: ReturnType<typeof foodNutrients>; showAll?: boolean }) {
  const rows = NUTRIENTS.filter((m) => m.group !== 'macro' && (showAll || n[m.key] != null));
  if (!rows.length) return null;
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
      {rows.map((m) => (
        <div key={m.key} className="flex justify-between border-b border-line/50 py-1">
          <span className="text-muted">{m.label}</span>
          <span className="tabular-nums">
            {n[m.key] == null ? '–' : fmt(n[m.key], m.unit === 'g' ? 1 : 0)} {m.unit}
          </span>
        </div>
      ))}
    </div>
  );
}

export function FoodDetailSheet(props: {
  open: boolean;
  onClose: () => void;
  food: Food | null;
  date: string;
  meal: Meal;
  /** when editing an existing log entry */
  entry?: { id: string; servingIdx: number; qty: number; meal: Meal };
  onLogged?: () => void;
}) {
  return (
    <Sheet open={props.open && !!props.food} onClose={props.onClose} title={props.entry ? 'Edit entry' : 'Add food'}>
      {props.food && <FoodDetailBody key={props.food.id + (props.entry?.id || '')} {...props} food={props.food} />}
    </Sheet>
  );
}

function FoodDetailBody({
  food,
  date,
  meal: initialMeal,
  entry,
  onClose,
  onLogged,
}: {
  food: Food;
  date: string;
  meal: Meal;
  entry?: { id: string; servingIdx: number; qty: number; meal: Meal };
  onClose: () => void;
  onLogged?: () => void;
}) {
  const { addEntry, updateEntry, removeEntry, saveCustomFood, customFoods } = useStore();
  const [servingIdx, setServingIdx] = useState(entry?.servingIdx ?? 0);
  const [qty, setQty] = useState<number | null>(entry?.qty ?? 1);
  const [meal, setMeal] = useState<Meal>(entry?.meal ?? initialMeal);
  const [showAll, setShowAll] = useState(false);
  const n = useMemo(() => foodNutrients(food, servingIdx, qty || 0), [food, servingIdx, qty]);
  const isSaved = customFoods.some((f) => f.id === food.id);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="text-lg leading-tight font-semibold">{food.name}</div>
        <div className="text-sm text-muted">
          {[food.brand, SOURCE_LABEL[food.source]].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ['Calories', n.calories, 'var(--color-accent)', ''],
          ['Protein', n.protein, 'var(--color-protein)', 'g'],
          ['Carbs', n.carbs, 'var(--color-carbs)', 'g'],
          ['Fat', n.fat, 'var(--color-fat)', 'g'],
        ].map(([label, v, color, unit]) => (
          <div key={label as string} className="rounded-xl bg-surface-2 py-2">
            <div className="text-lg font-bold tabular-nums" style={{ color: color as string }}>
              {fmt(v as number)}
              {unit}
            </div>
            <div className="text-[11px] text-muted">{label as string}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <Field label="Serving">
          <Select value={servingIdx} onChange={(e) => setServingIdx(Number(e.target.value))}>
            {food.servings.map((s, i) => (
              <option key={i} value={i}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount">
          <NumInput value={qty} onChange={setQty} />
        </Field>
      </div>
      <div className="flex gap-2">
        {[0.5, 1, 1.5, 2].map((q) => (
          <button key={q} onClick={() => setQty(q)} className={cn('min-h-9 flex-1 rounded-lg border text-sm', qty === q ? 'border-accent text-accent' : 'border-line text-muted')}>
            {q}×
          </button>
        ))}
      </div>
      <Field label="Meal">
        <Select value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
          {MEALS.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <button className="mb-2 text-sm text-accent" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Hide' : 'Show'} all nutrients
        </button>
        <NutritionTable n={n} showAll={showAll} />
      </div>
      <div className="flex gap-2">
        {entry ? (
          <>
            <Button
              variant="danger"
              onClick={() => {
                removeEntry(entry.id);
                onClose();
              }}
            >
              <Trash2 className="size-4" />
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                if (!qty) return;
                updateEntry(entry.id, { servingIdx, qty, meal });
                onClose();
              }}
            >
              Save
            </Button>
          </>
        ) : (
          <>
            {food.source !== 'custom' && (
              <Button
                variant="secondary"
                aria-label="Save to my foods"
                onClick={() => {
                  saveCustomFood({ ...food, source: food.source === 'quick' ? 'custom' : food.source });
                  toast(isSaved ? 'Updated in My Foods' : 'Saved to My Foods', 'success');
                }}
              >
                <Star className={cn('size-4', isSaved && 'fill-accent text-accent')} />
              </Button>
            )}
            <Button
              className="flex-1"
              onClick={() => {
                if (!qty) return;
                addEntry({ date, meal, food, servingIdx, qty });
                toast(`Added ${food.name}`, 'success');
                onLogged?.();
                onClose();
              }}
            >
              Add to {MEALS.find((m) => m.key === meal)?.label}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
