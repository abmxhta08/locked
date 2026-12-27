import { useMemo, useState } from 'react';
import { Trash2, Star, Pencil, Check, ExternalLink } from 'lucide-react';
import type { Food, Meal, NutrientKey, Serving } from '../lib/types';
import { MEALS, NUTRIENTS } from '../lib/types';
import { amountText, convertQty, fmt, foodSources, foodNutrients, cn, round, setNutrientAt, todayStr, withWeightUnits } from '../lib/utils';
import { useStore } from '../store/store';
import { Button, Field, Input, NumInput, Select, Sheet, toast } from './ui';
import { dayLabel, isDateStr } from './DayPicker';
import { format, parseISO } from 'date-fns';

export const SOURCE_LABEL: Record<string, string> = {
  usda: 'USDA',
  off: 'Open Food Facts',
  ai: 'AI estimate',
  custom: 'My food',
  quick: 'Quick add',
  recipe: 'Meal',
};

/** Short "where from" label: scanned foods matched to USDA say so instead of "AI estimate". */
export function sourceLabel(food: Food): string {
  if (food.source === 'ai' && food.sources?.[0]?.label.startsWith('USDA')) return 'USDA data';
  return SOURCE_LABEL[food.source];
}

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

const EDITED_NOTE = 'Numbers edited by you';

function Sources({ food, edited }: { food: Food; edited: boolean }) {
  const list = foodSources(food).filter((x) => !(edited && x.label === EDITED_NOTE));
  if (!list.length && !edited) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-sm font-medium">Sources</div>
      {list.map((s, i) =>
        s.url ? (
          <a key={i} href={s.url} target="_blank" rel="noreferrer" className="flex items-start gap-1.5 text-sm text-accent">
            <span>{s.label}</span>
            <ExternalLink className="mt-0.5 size-3.5 shrink-0" />
          </a>
        ) : (
          <div key={i} className="text-sm text-muted">
            {s.label}
          </div>
        ),
      )}
      {edited && <div className="text-sm text-muted">{EDITED_NOTE}</div>}
    </div>
  );
}

export type FoodAmount = { food: Food; servingIdx: number; qty: number };

export function FoodDetailSheet(props: {
  open: boolean;
  onClose: () => void;
  food: Food | null;
  date: string;
  meal: Meal;
  /** when editing an existing log entry */
  entry?: { id: string; servingIdx: number; qty: number; meal: Meal };
  /** starting amount when not editing an entry */
  initial?: { servingIdx: number; qty: number };
  onLogged?: () => void;
  /** when set, the sheet edits the food and amount and hands them back instead of logging */
  onApply?: (r: FoodAmount) => void;
}) {
  const title = props.onApply ? 'Adjust food' : props.entry ? 'Edit entry' : 'Add food';
  return (
    <Sheet open={props.open && !!props.food} onClose={props.onClose} title={title}>
      {props.food && <FoodDetailBody key={props.food.id + (props.entry?.id || '')} {...props} food={props.food} />}
    </Sheet>
  );
}

const defaultQty = (s?: Serving) => (s?.unit === 'g' ? 100 : s?.unit === 'oz' ? 4 : 1);
const PRESETS = { g: [50, 100, 150, 200], oz: [1, 2, 4, 8], serving: [0.5, 1, 1.5, 2] };

function FoodDetailBody({
  food: initialFood,
  date,
  meal: initialMeal,
  entry,
  initial,
  onClose,
  onLogged,
  onApply,
}: {
  food: Food;
  date: string;
  meal: Meal;
  entry?: { id: string; servingIdx: number; qty: number; meal: Meal };
  initial?: { servingIdx: number; qty: number };
  onClose: () => void;
  onLogged?: () => void;
  onApply?: (r: FoodAmount) => void;
}) {
  const { addEntry, updateEntry, removeEntry, saveCustomFood, customFoods } = useStore();
  const [food, setFood] = useState(() => withWeightUnits(initialFood));
  const [servingIdx, setServingIdx] = useState(entry?.servingIdx ?? initial?.servingIdx ?? 0);
  const [qty, setQty] = useState<number | null>(entry?.qty ?? initial?.qty ?? 1);
  const [meal, setMeal] = useState<Meal>(entry?.meal ?? initialMeal);
  const [day, setDay] = useState(date);
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState(false);
  const [edited, setEdited] = useState(false);
  const n = useMemo(() => foodNutrients(food, servingIdx, qty || 0), [food, servingIdx, qty]);
  const isSaved = customFoods.some((f) => f.id === food.id);
  const serving = food.servings[servingIdx] ?? food.servings[0];
  const unit = serving?.unit;
  const presets = PRESETS[unit ?? 'serving'];

  const changeServing = (idx: number) => {
    setQty(qty ? convertQty(food, servingIdx, idx, qty) : defaultQty(food.servings[idx]));
    setServingIdx(idx);
  };
  const setNutrient = (key: NutrientKey, v: number | null) => {
    if (!qty) return;
    setFood((f) => setNutrientAt(f, servingIdx, qty, key, v));
    setEdited(true);
  };
  /** The food to store: notes in its sources when the numbers were changed here. */
  const finalFood = (): Food => {
    if (!edited) return food;
    const list = foodSources(food).filter((x) => x.label !== EDITED_NOTE);
    return { ...food, sources: [...list, { label: EDITED_NOTE }] };
  };
  /** Keep a saved copy in My Foods in step with edits made here. */
  const syncSaved = () => {
    if (edited && isSaved) saveCustomFood(finalFood());
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {editing ? (
            <Input
              value={food.name}
              onChange={(e) => {
                setFood({ ...food, name: e.target.value });
                setEdited(true);
              }}
              aria-label="Food name"
            />
          ) : (
            <div className="text-lg leading-tight font-semibold">{food.name}</div>
          )}
          <div className="mt-0.5 text-sm text-muted">
            {[food.brand, sourceLabel(food), edited && 'edited'].filter(Boolean).join(' · ')}
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setEditing(!editing)} aria-pressed={editing}>
          {editing ? <Check className="size-4" /> : <Pencil className="size-4" />}
          {editing ? 'Done' : 'Edit'}
        </Button>
      </div>

      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Serving">
          <Select value={servingIdx} onChange={(e) => changeServing(Number(e.target.value))}>
            {food.servings.map((s, i) => (
              <option key={i} value={i}>
                {s.unit === 'g' ? 'Grams (g)' : s.unit === 'oz' ? 'Ounces (oz)' : s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={unit ? `Amount (${unit})` : 'Amount'}>
          <NumInput value={qty} onChange={setQty} />
        </Field>
      </div>
      <div className="flex gap-2">
        {presets.map((q) => (
          <button key={q} onClick={() => setQty(q)} className={cn('min-h-9 flex-1 rounded-lg border text-sm', qty === q ? 'border-accent text-accent' : 'border-line text-muted')}>
            {unit ? `${q} ${unit}` : `${q}×`}
          </button>
        ))}
      </div>

      {editing ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-accent/40 p-3">
          <div className="text-sm text-muted">
            Nutrition for <b className="text-text">{qty ? amountText(food, servingIdx, qty) : 'this amount'}</b>
            {!qty && <span className="text-carbs"> · enter an amount first</span>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {NUTRIENTS.filter((m) => showAll || m.group === 'macro').map((m) => (
              <Field key={m.key} label={`${m.label} (${m.unit})`}>
                <NumInput value={n[m.key] == null ? null : round(n[m.key]!, m.unit === 'g' || m.unit === 'µg' ? 1 : 0)} onChange={(v) => setNutrient(m.key, v)} disabled={!qty} />
              </Field>
            ))}
          </div>
          <button className="text-left text-sm text-accent" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Fewer' : 'More'} nutrients
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              ['Calories', n.calories, 'var(--color-accent)', ''],
              ['Protein', n.protein, 'var(--color-protein)', 'g'],
              ['Carbs', n.carbs, 'var(--color-carbs)', 'g'],
              ['Fat', n.fat, 'var(--color-fat)', 'g'],
            ].map(([label, v, color, u]) => (
              <button key={label as string} onClick={() => setEditing(true)} className="rounded-xl bg-surface-2 py-2" aria-label={`Edit ${label}`}>
                <div className="text-lg font-bold tabular-nums" style={{ color: color as string }}>
                  {fmt(v as number)}
                  {u}
                </div>
                <div className="text-[11px] text-muted">{label as string}</div>
              </button>
            ))}
          </div>
          <div>
            <button className="mb-2 text-sm text-accent" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Hide' : 'Show'} all nutrients
            </button>
            <NutritionTable n={n} showAll={showAll} />
          </div>
          <Sources food={food} edited={edited} />
        </>
      )}

      {!onApply && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Meal">
            <Select value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
              {MEALS.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Day">
            <Input type="date" value={day} onChange={(e) => isDateStr(e.target.value) && setDay(e.target.value)} aria-label="Day" />
          </Field>
        </div>
      )}

      <div className="flex gap-2">
        {onApply ? (
          <Button
            className="flex-1"
            onClick={() => {
              if (!qty) return;
              syncSaved();
              onApply({ food: finalFood(), servingIdx, qty });
              onClose();
            }}
          >
            Save changes
          </Button>
        ) : entry ? (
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
                syncSaved();
                updateEntry(entry.id, { food: finalFood(), servingIdx, qty, meal, date: day });
                if (day !== date) toast(`Moved to ${dayLabel(day)}`, 'success');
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
                  saveCustomFood({ ...finalFood(), source: food.source === 'quick' ? 'custom' : food.source });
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
                syncSaved();
                addEntry({ date: day, meal, food: finalFood(), servingIdx, qty });
                toast(`Added ${food.name}${day !== todayStr() ? ` to ${dayLabel(day)}` : ''}`, 'success');
                onLogged?.();
                onClose();
              }}
            >
              Add to {MEALS.find((m) => m.key === meal)?.label}
              {day !== todayStr() && ` · ${format(parseISO(day), 'MMM d')}`}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
