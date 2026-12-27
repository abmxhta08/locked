import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import type { Food, Recipe } from '../lib/types';
import { searchFoods } from '../lib/api';
import { amountText, fmt, foodNutrients, recipeToFood, todayStr, uid } from '../lib/utils';
import { useStore } from '../store/store';
import { FoodDetailSheet } from './FoodDetail';
import { Button, Field, Input, NumInput, Sheet, Spinner, toast, errMsg } from './ui';

type Item = Recipe['items'][number];

/** Build or edit a recipe from ingredients; saves it to My Foods as a loggable food. */
export function RecipeBuilder({ initial, onSaved }: { initial?: Food; onSaved: (f: Food) => void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [servings, setServings] = useState<number | null>(initial?.recipe?.servings ?? 4);
  const [cooked, setCooked] = useState<number | null>(initial?.recipe?.cookedGrams ?? null);
  const [items, setItems] = useState<Item[]>(initial?.recipe?.items ?? []);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState<Food | null>(null);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const idRef = useRef(initial?.id ?? uid());

  const recipe: Recipe = { servings: servings && servings > 0 ? servings : 1, cookedGrams: cooked && cooked > 0 ? cooked : undefined, items };
  const preview = useMemo(() => recipeToFood(idRef.current, name, recipe), [name, servings, cooked, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const per = foodNutrients(preview, 0, 1);
  const editing = editIdx == null ? null : items[editIdx];

  return (
    <div className="flex flex-col gap-3">
      <Field label="Recipe name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Turkey chili" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Servings">
          <NumInput value={servings} onChange={setServings} />
        </Field>
        <Field label="Cooked weight (g, optional)">
          <NumInput value={cooked} onChange={setCooked} placeholder="Whole dish" />
        </Field>
      </div>

      <div className="mt-1 flex items-center justify-between">
        <div className="font-semibold">Ingredients{items.length ? ` (${items.length})` : ''}</div>
        <button className="flex items-center gap-1 text-sm text-accent" onClick={() => setPicking(true)}>
          <Plus className="size-4" /> Add
        </button>
      </div>
      {items.map((it, i) => {
        const n = foodNutrients(it.food, it.servingIdx, it.qty);
        return (
          <div key={i} className="flex items-center gap-2 border-b border-line/60 py-2">
            <button className="min-w-0 flex-1 text-left" onClick={() => setEditIdx(i)}>
              <div className="truncate font-medium">{it.food.name}</div>
              <div className="truncate text-xs text-muted">{amountText(it.food, it.servingIdx, it.qty)}</div>
            </button>
            <div className="text-sm tabular-nums">{fmt(n.calories)}</div>
            <button onClick={() => setItems(items.filter((_, j) => j !== i))} className="p-2 text-muted" aria-label={`Remove ${it.food.name}`}>
              <Trash2 className="size-4" />
            </button>
          </div>
        );
      })}
      {!items.length && (
        <Button variant="secondary" onClick={() => setPicking(true)}>
          <Plus className="size-4" /> Add ingredient
        </Button>
      )}

      {items.length > 0 && (
        <div className="rounded-xl bg-surface-2 p-3 text-sm">
          <div className="text-muted">Per serving{preview.servings[0].grams > 0 ? ` (${Math.round(preview.servings[0].grams)} g)` : ''}</div>
          <div className="mt-0.5 font-semibold tabular-nums">
            {fmt(per.calories)} kcal · P {fmt(per.protein)} · C {fmt(per.carbs)} · F {fmt(per.fat)}
          </div>
        </div>
      )}

      <Button
        size="lg"
        disabled={!name.trim() || !items.length}
        onClick={() => {
          const food = recipeToFood(idRef.current, name, recipe);
          useStore.getState().saveCustomFood(food);
          toast(initial ? 'Recipe updated' : 'Recipe saved to My Foods', 'success');
          onSaved(food);
        }}
      >
        Save recipe
      </Button>

      <IngredientPicker
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(f) => {
          setPicking(false);
          setAdding(f);
        }}
      />
      <FoodDetailSheet
        open={!!adding}
        food={adding}
        date={todayStr()}
        meal="lunch"
        onClose={() => setAdding(null)}
        onApply={(v) => setItems((xs) => [...xs, v])}
      />
      <FoodDetailSheet
        open={editing != null}
        food={editing?.food ?? null}
        initial={editing ? { servingIdx: editing.servingIdx, qty: editing.qty } : undefined}
        date={todayStr()}
        meal="lunch"
        onClose={() => setEditIdx(null)}
        onApply={(v) => editIdx != null && setItems((xs) => xs.map((x, j) => (j === editIdx ? v : x)))}
      />
    </div>
  );
}

function IngredientPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (f: Food) => void }) {
  const { customFoods, recentFoods } = useStore();
  const [q, setQ] = useState('');
  const [remote, setRemote] = useState<Food[]>([]);
  const [loading, setLoading] = useState(false);
  const req = useRef(0);
  const term = q.trim().toLowerCase();
  const local = useMemo(() => {
    const seen = new Set<string>();
    return [...customFoods, ...recentFoods].filter((f) => {
      if (seen.has(f.id) || (term && !(f.name + ' ' + (f.brand || '')).toLowerCase().includes(term))) return false;
      seen.add(f.id);
      return true;
    });
  }, [customFoods, recentFoods, term]);

  useEffect(() => {
    if (term.length < 2) {
      setRemote([]);
      return;
    }
    const id = ++req.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await searchFoods(term);
        if (id === req.current) setRemote(r.results as Food[]);
      } catch (e) {
        if (id === req.current) toast(errMsg(e), 'error');
      } finally {
        if (id === req.current) setLoading(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [term]);

  const list = [...local, ...remote.filter((f) => !local.some((l) => l.id === f.id))].slice(0, 40);
  return (
    <Sheet open={open} onClose={onClose} title="Add ingredient" full>
      <div className="flex flex-col">
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted" />
          <Input placeholder="Search foods" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
          {loading && <Spinner className="absolute top-1/2 right-3 -translate-y-1/2" />}
        </div>
        {list.map((f) => {
          const n = foodNutrients(f, 0, 1);
          return (
            <button key={f.id} onClick={() => onPick(f)} className="flex items-center gap-2 border-b border-line/60 py-2.5 text-left">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{f.name}</div>
                <div className="truncate text-xs text-muted">{[f.brand, f.servings[0]?.label].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="text-sm tabular-nums">{fmt(n.calories)}</div>
            </button>
          );
        })}
        {!list.length && !loading && <div className="py-6 text-center text-sm text-muted">{term.length >= 2 ? 'No matches' : 'Search for an ingredient'}</div>}
      </div>
    </Sheet>
  );
}
