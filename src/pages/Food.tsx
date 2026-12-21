import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus, MoreHorizontal, Copy, Bookmark } from 'lucide-react';
import { useStore } from '../store/store';
import type { LogEntry, Meal, Nutrients, Profile } from '../lib/types';
import { MEALS, NUTRIENTS } from '../lib/types';
import { dateStr, entryNutrients, fmt, sumEntries, todayStr, uid } from '../lib/utils';
import { AddFoodSheet, type AddMode } from '../components/AddFood';
import { FoodDetailSheet } from '../components/FoodDetail';
import { MacroSummary } from '../components/MacroSummary';
import { Bar, Button, Card, IconButton, Input, PageHeader, Sheet, toast } from '../components/ui';

/** Reference daily values (adult) used for the micronutrient view. */
export function microTargets(p: Profile): Partial<Record<keyof Nutrients, { v: number; max?: boolean }>> {
  const m = p.sex === 'male';
  return {
    fiber: { v: p.targets.fiber },
    sugar: { v: Math.round((p.targets.calories * 0.1) / 4), max: true },
    satFat: { v: Math.round((p.targets.calories * 0.1) / 9), max: true },
    cholesterol: { v: 300, max: true },
    sodium: { v: p.targets.sodium || 2300, max: true },
    potassium: { v: m ? 3400 : 2600 },
    calcium: { v: 1000 },
    iron: { v: m ? 8 : 18 },
    magnesium: { v: m ? 420 : 320 },
    vitA: { v: m ? 900 : 700 },
    vitC: { v: m ? 90 : 75 },
    vitD: { v: 15 },
    vitB12: { v: 2.4 },
  };
}

export default function Food() {
  const [params, setParams] = useSearchParams();
  const [date, setDate] = useState(todayStr());
  const profile = useStore((s) => s.profile);
  const log = useStore((s) => s.log);
  const [add, setAdd] = useState<{ meal: Meal; mode: AddMode } | null>(null);
  const [edit, setEdit] = useState<LogEntry | null>(null);
  const [menu, setMenu] = useState<Meal | null>(null);
  const [showMicros, setShowMicros] = useState(false);

  // Deep links from Today: /food?add=photo|barcode|text
  useEffect(() => {
    const mode = params.get('add') as AddMode | null;
    if (mode) {
      const h = new Date().getHours();
      const meal: Meal = h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks';
      setAdd({ meal, mode });
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const dayEntries = useMemo(() => log.filter((e) => e.date === date).sort((a, b) => a.createdAt - b.createdAt), [log, date]);
  const totals = useMemo(() => sumEntries(dayEntries), [dayEntries]);
  const isToday = date === todayStr();
  const micro = microTargets(profile);

  return (
    <>
      <PageHeader
        title="Food diary"
        right={
          <div className="flex items-center">
            <IconButton onClick={() => setDate(dateStr(subDays(parseISO(date), 1)))} aria-label="Previous day">
              <ChevronLeft className="size-5" />
            </IconButton>
            <button onClick={() => setDate(todayStr())} className="min-w-20 text-center text-sm font-medium">
              {isToday ? 'Today' : format(parseISO(date), 'EEE, MMM d')}
            </button>
            <IconButton onClick={() => setDate(dateStr(addDays(parseISO(date), 1)))} aria-label="Next day">
              <ChevronRight className="size-5" />
            </IconButton>
          </div>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <Card>
          <MacroSummary totals={totals} targets={profile.targets} size={118} />
          <button className="mt-3 text-sm text-accent" onClick={() => setShowMicros(!showMicros)}>
            {showMicros ? 'Hide' : 'Show'} fiber, vitamins & minerals
          </button>
          {showMicros && (
            <div className="mt-3 grid grid-cols-1 gap-2.5">
              {NUTRIENTS.filter((n) => n.group !== 'macro').map((n) => {
                const t = micro[n.key];
                const v = totals[n.key] || 0;
                return (
                  <div key={n.key}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span>{n.label}</span>
                      <span className="text-muted tabular-nums">
                        {fmt(v, n.unit === 'g' ? 1 : 0)} {t ? `/ ${t.max ? '≤' : ''}${t.v}` : ''} {n.unit}
                      </span>
                    </div>
                    {t && <Bar value={v} max={t.v} color={t.max ? 'var(--color-carbs)' : 'var(--color-cardio)'} />}
                  </div>
                );
              })}
              <p className="text-[11px] text-muted">Micronutrients are only counted for foods whose source reports them (USDA foods are most complete).</p>
            </div>
          )}
        </Card>

        {MEALS.map((m) => {
          const entries = dayEntries.filter((e) => e.meal === m.key);
          const mt = sumEntries(entries);
          return (
            <Card key={m.key} className="p-0">
              <div className="flex items-center justify-between px-4 pt-3 pb-1">
                <div>
                  <div className="font-semibold">{m.label}</div>
                  <div className="text-xs text-muted tabular-nums">
                    {fmt(mt.calories || 0)} kcal · P {fmt(mt.protein || 0)} · C {fmt(mt.carbs || 0)} · F {fmt(mt.fat || 0)}
                  </div>
                </div>
                <div className="flex">
                  <IconButton onClick={() => setMenu(m.key)} aria-label="Meal options">
                    <MoreHorizontal className="size-5" />
                  </IconButton>
                  <IconButton onClick={() => setAdd({ meal: m.key, mode: 'home' })} className="text-accent" aria-label={`Add to ${m.label}`}>
                    <Plus className="size-6" />
                  </IconButton>
                </div>
              </div>
              <div className="px-4 pb-2">
                {entries.map((e) => {
                  const n = entryNutrients(e);
                  const s = e.food.servings[e.servingIdx] ?? e.food.servings[0];
                  return (
                    <button key={e.id} onClick={() => setEdit(e)} className="flex w-full items-center gap-3 border-t border-line/60 py-2.5 text-left">
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{e.food.name}</div>
                        <div className="truncate text-xs text-muted">
                          {e.qty !== 1 ? `${e.qty} × ` : ''}
                          {s?.label}
                        </div>
                      </div>
                      <div className="text-sm font-medium tabular-nums">{fmt(n.calories)}</div>
                    </button>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>

      <AddFoodSheet open={!!add} onClose={() => setAdd(null)} date={date} meal={add?.meal || 'snacks'} initialMode={add?.mode} />
      <FoodDetailSheet
        open={!!edit}
        food={edit?.food || null}
        date={date}
        meal={edit?.meal || 'snacks'}
        entry={edit ? { id: edit.id, servingIdx: edit.servingIdx, qty: edit.qty, meal: edit.meal } : undefined}
        onClose={() => setEdit(null)}
      />
      <MealMenu meal={menu} date={date} entries={dayEntries.filter((e) => e.meal === menu)} onClose={() => setMenu(null)} />
    </>
  );
}

function MealMenu({ meal, date, entries, onClose }: { meal: Meal | null; date: string; entries: LogEntry[]; onClose: () => void }) {
  const [name, setName] = useState('');
  const label = MEALS.find((m) => m.key === meal)?.label;
  const yesterday = dateStr(subDays(parseISO(date), 1));
  return (
    <Sheet open={!!meal} onClose={onClose} title={label}>
      <div className="flex flex-col gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            const n = useStore.getState().copyMeal(yesterday, meal!, date, meal!);
            toast(n ? `Copied ${n} item${n > 1 ? 's' : ''} from yesterday` : `Nothing logged for ${label} yesterday`, n ? 'success' : 'info');
            onClose();
          }}
        >
          <Copy className="size-4" /> Copy {label?.toLowerCase()} from yesterday
        </Button>
        <div className="mt-2 text-sm text-muted">Save this meal to log it again in one tap</div>
        <div className="flex gap-2">
          <Input placeholder={`e.g. Usual ${label?.toLowerCase()}`} value={name} onChange={(e) => setName(e.target.value)} />
          <Button
            disabled={!entries.length || !name}
            onClick={() => {
              useStore.getState().saveMeal({ id: uid(), name, items: entries.map((e) => ({ food: e.food, servingIdx: e.servingIdx, qty: e.qty })) });
              toast('Meal saved', 'success');
              setName('');
              onClose();
            }}
          >
            <Bookmark className="size-4" />
          </Button>
        </div>
        {!entries.length && <div className="text-xs text-muted">Log some foods in this meal first.</div>}
      </div>
    </Sheet>
  );
}
