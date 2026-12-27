import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { subDays } from 'date-fns';
import { Camera, ScanBarcode, Search, Sparkles, Zap, PlusCircle, FileText, ImagePlus, ChevronLeft, Check, Trash2, Pencil, BookOpen, ChefHat } from 'lucide-react';
import type { Food, Meal, Nutrients } from '../lib/types';
import { MEALS, NUTRIENTS } from '../lib/types';
import { ai, lookupBarcode, searchFoods, type AiFoodItem } from '../lib/api';
import { aiItemToFood, amountText, cn, dateStr, foodSources, normName, fmt, foodNutrients, imageToBase64, round, todayStr, uid, withWeightUnits } from '../lib/utils';
import { useStore } from '../store/store';
const BarcodeScanner = lazy(() => import('./BarcodeScanner').then((m) => ({ default: m.BarcodeScanner })));
import { FoodDetailSheet, sourceLabel } from './FoodDetail';
import { dayLabel } from './DayPicker';
import { RecipeBuilder } from './RecipeBuilder';
import { Button, Field, Input, NumInput, Segmented, Sheet, Spinner, toast, errMsg, Select } from './ui';

export type AddMode = 'home' | 'barcode' | 'photo' | 'label' | 'text' | 'quick' | 'create' | 'recipe';

export function ensureAiConsent(): boolean {
  const s = useStore.getState();
  if (s.settings.aiConsent) return true;
  const ok = window.confirm(
    'AI features send your photo or text to an AI provider (Anthropic Claude or Google Gemini, whichever is set up) to estimate nutrition and build plans. Nothing is used for anything else. Continue?',
  );
  if (ok) s.setSettings({ aiConsent: true });
  return ok;
}

export function AddFoodSheet({ open, onClose, date, meal: initialMeal, initialMode = 'home' }: { open: boolean; onClose: () => void; date: string; meal: Meal; initialMode?: AddMode }) {
  return (
    <Sheet open={open} onClose={onClose} title="Log food" full>
      {open && <AddFoodBody date={date} initialMeal={initialMeal} initialMode={initialMode} onClose={onClose} />}
    </Sheet>
  );
}

function AddFoodBody({ date, initialMeal, initialMode, onClose }: { date: string; initialMeal: Meal; initialMode: AddMode; onClose: () => void }) {
  const [mode, setMode] = useState<AddMode>(initialMode);
  const [meal, setMeal] = useState<Meal>(initialMeal);
  const [detailState, setDetailState] = useState<{ food: Food; initial?: { servingIdx: number; qty: number } } | null>(null);
  const setDetail = (food: Food | null, initial?: { servingIdx: number; qty: number }) => setDetailState(food ? { food, initial } : null);
  const [aiItems, setAiItems] = useState<{ items: AiFoodItem[] } | null>(null);
  const [recipeEdit, setRecipeEdit] = useState<Food | undefined>();

  const back = () => {
    setAiItems(null);
    setRecipeEdit(undefined);
    setMode('home');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {mode !== 'home' && (
          <button onClick={back} className="-ml-1 p-1 text-muted" aria-label="Back">
            <ChevronLeft className="size-6" />
          </button>
        )}
        <Select value={meal} onChange={(e) => setMeal(e.target.value as Meal)} className="flex-1">
          {MEALS.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
            </option>
          ))}
        </Select>
      </div>
      {date !== todayStr() && <div className="-mt-2 text-sm text-accent">Logging to {dayLabel(date, true)}</div>}

      {aiItems ? (
        <AiResults
          result={aiItems}
          date={date}
          meal={meal}
          onLog={(foods) => {
            const add = useStore.getState().addEntry;
            for (const f of foods) add({ date, meal, food: f.food, servingIdx: f.servingIdx, qty: f.qty });
            toast(`Logged ${foods.length} item${foods.length === 1 ? '' : 's'}`, 'success');
            onClose();
          }}
        />
      ) : mode === 'home' ? (
        <Home
          meal={meal}
          setMode={setMode}
          onPick={setDetail}
          onEditRecipe={(f) => {
            setRecipeEdit(f);
            setMode('recipe');
          }}
          onAi={async (q) => {
            if (!ensureAiConsent()) return;
            try {
              const r = await ai.parseFood(q);
              if (!r.items?.length) throw new Error('AI could not estimate that.');
              setAiItems(r);
            } catch (e) {
              toast(errMsg(e), 'error');
            }
          }}
          onLogSaved={(id) => {
            const st = useStore.getState();
            const m = st.savedMeals.find((x) => x.id === id);
            if (!m) return;
            for (const it of m.items) st.addEntry({ date, meal, food: it.food, servingIdx: it.servingIdx, qty: it.qty });
            toast(`Logged ${m.name}`, 'success');
            onClose();
          }}
        />
      ) : mode === 'barcode' ? (
        <BarcodeMode onFound={setDetail} onLabel={() => setMode('label')} />
      ) : mode === 'photo' || mode === 'label' ? (
        <PhotoMode kind={mode} onResult={setAiItems} onLabelFood={setDetail} />
      ) : mode === 'text' ? (
        <TextMode onResult={setAiItems} />
      ) : mode === 'quick' ? (
        <QuickAdd date={date} meal={meal} onDone={onClose} />
      ) : mode === 'recipe' ? (
        <RecipeBuilder
          initial={recipeEdit}
          onSaved={(f) => {
            setRecipeEdit(undefined);
            setMode('home');
            setDetail(f);
          }}
        />
      ) : (
        <CreateFood onCreated={setDetail} />
      )}

      <FoodDetailSheet open={!!detailState} food={detailState?.food ?? null} initial={detailState?.initial} date={date} meal={meal} onClose={() => setDetail(null)} onLogged={onClose} />
    </div>
  );
}

type RecentItem = { food: Food; servingIdx?: number; qty?: number };

/** Foods from the last 60 days, the ones usually eaten at this meal first, each with the amount used last time. */
function useRecentForMeal(meal: Meal): RecentItem[] {
  const log = useStore((s) => s.log);
  const recentFoods = useStore((s) => s.recentFoods);
  return useMemo(() => {
    const cutoff = dateStr(subDays(new Date(), 60));
    const map = new Map<string, RecentItem & { inMeal: number; total: number; last: number }>();
    for (const e of log) {
      if (e.date < cutoff || e.food.source === 'quick') continue;
      const key = normName(e.food.name + (e.food.brand || ''));
      const cur = map.get(key);
      if (!cur) {
        map.set(key, { food: e.food, servingIdx: e.servingIdx, qty: e.qty, inMeal: e.meal === meal ? 1 : 0, total: 1, last: e.createdAt });
        continue;
      }
      cur.total++;
      if (e.meal === meal) cur.inMeal++;
      if (e.createdAt > cur.last) Object.assign(cur, { food: e.food, servingIdx: e.servingIdx, qty: e.qty, last: e.createdAt });
    }
    const ranked = [...map.values()].sort((a, b) => b.inMeal * 3 + b.total - (a.inMeal * 3 + a.total) || b.last - a.last);
    const rest = recentFoods.filter((f) => !map.has(normName(f.name + (f.brand || '')))).map((food) => ({ food }));
    return [...ranked, ...rest].slice(0, 50);
  }, [log, recentFoods, meal]);
}

function Home({
  meal,
  setMode,
  onPick,
  onEditRecipe,
  onLogSaved,
  onAi,
}: {
  meal: Meal;
  setMode: (m: AddMode) => void;
  onPick: (f: Food, initial?: { servingIdx: number; qty: number }) => void;
  onEditRecipe: (f?: Food) => void;
  onLogSaved: (id: string) => void;
  onAi: (q: string) => Promise<void>;
}) {
  const recent = useRecentForMeal(meal);
  const [aiBusy, setAiBusy] = useState(false);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'recent' | 'mine' | 'meals'>('recent');
  const [results, setResults] = useState<Food[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState<string>();
  const { recentFoods, customFoods } = useStore();
  const reqId = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults(null);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const local = [...customFoods, ...recentFoods].filter((f) => (f.name + ' ' + (f.brand || '')).toLowerCase().includes(term.toLowerCase()));
        const r = await searchFoods(term);
        if (id !== reqId.current) return;
        const seen = new Set(local.map((f) => f.id));
        setResults([...local, ...r.results.filter((f) => !seen.has(f.id))]);
        setWarning(r.warning);
      } catch (e) {
        if (id === reqId.current) toast(errMsg(e), 'error');
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [q, customFoods, recentFoods]);

  const actions = [
    { m: 'photo' as const, icon: Camera, label: 'Snap meal', sub: 'AI photo' },
    { m: 'barcode' as const, icon: ScanBarcode, label: 'Barcode', sub: 'Scan' },
    { m: 'text' as const, icon: Sparkles, label: 'Describe', sub: 'AI text' },
    { m: 'label' as const, icon: FileText, label: 'Label', sub: 'Read facts' },
    { m: 'quick' as const, icon: Zap, label: 'Quick add', sub: 'Calories' },
    { m: 'create' as const, icon: PlusCircle, label: 'Create', sub: 'Custom food' },
  ];

  return (
    <>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted" />
        <Input placeholder="Search foods (e.g. greek yogurt)" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" autoFocus={false} />
        {loading && <Spinner className="absolute top-1/2 right-3 -translate-y-1/2" />}
      </div>

      {results ? (
        <div className="flex flex-col">
          {warning && <div className="mb-2 text-xs text-carbs">{warning}</div>}
          {results.length === 0 && !loading && <div className="py-6 text-center text-sm text-muted">No database matches.</div>}
          {results.map((f) => (
            <FoodRow key={f.id} food={f} onClick={() => onPick(f)} />
          ))}
          {!loading && (
            <Button
              variant="secondary"
              className="mt-3"
              loading={aiBusy}
              onClick={async () => {
                setAiBusy(true);
                await onAi(q.trim());
                setAiBusy(false);
              }}
            >
              <Sparkles className="size-4" /> Not here? Estimate “{q.trim()}” with AI
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {actions.map((a) => (
              <button key={a.m} onClick={() => setMode(a.m)} className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-surface py-3 active:bg-surface-2">
                <a.icon className="size-6 text-accent" />
                <span className="text-sm font-medium">{a.label}</span>
              </button>
            ))}
          </div>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'recent', label: 'Recent' },
              { value: 'mine', label: 'My foods' },
              { value: 'meals', label: 'Saved meals' },
            ]}
          />
          {tab === 'recent' &&
            (recent.length ? (
              recent.map((r) => (
                <FoodRow
                  key={r.food.id}
                  food={r.food}
                  servingIdx={r.servingIdx}
                  qty={r.qty}
                  onClick={() => onPick(r.food, r.servingIdx != null && r.qty != null ? { servingIdx: r.servingIdx, qty: r.qty } : undefined)}
                />
              ))
            ) : (
              <Hint>No recent foods</Hint>
            ))}
          {tab === 'mine' && (
            <>
              <button onClick={() => onEditRecipe(undefined)} className="flex items-center gap-2 border-b border-line/60 py-2.5 text-left font-medium text-accent">
                <ChefHat className="size-5" /> New recipe
              </button>
              {customFoods.length ? (
                customFoods.map((f) => (
                  <FoodRow
                    key={f.id}
                    food={f}
                    onClick={() => onPick(f)}
                    onEdit={f.recipe ? () => onEditRecipe(f) : undefined}
                    onDelete={() => confirm(`Delete ${f.name}?`) && useStore.getState().removeCustomFood(f.id)}
                  />
                ))
              ) : (
                <Hint>No saved foods</Hint>
              )}
            </>
          )}
          {tab === 'meals' && <SavedMeals onLog={onLogSaved} />}
        </>
      )}
    </>
  );
}

const Hint = ({ children }: { children: React.ReactNode }) => <div className="py-6 text-center text-sm text-muted">{children}</div>;

function FoodRow({
  food,
  servingIdx,
  qty,
  onClick,
  onEdit,
  onDelete,
}: {
  food: Food;
  /** amount used last time; shown and counted instead of one serving */
  servingIdx?: number;
  qty?: number;
  onClick: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const last = servingIdx != null && qty != null;
  const n = foodNutrients(food, last ? servingIdx : 0, last ? qty : 1);
  return (
    <div className="flex items-center gap-2 border-b border-line/60 py-2.5">
      <button onClick={onClick} className="min-w-0 flex-1 text-left">
        <div className="truncate font-medium">{food.name}</div>
        <div className="truncate text-xs text-muted">
          {[food.brand, last ? amountText(food, servingIdx, qty) : food.servings[0]?.label, sourceLabel(food)].filter(Boolean).join(' · ')}
        </div>
      </button>
      <div className="text-right text-sm">
        <div className="font-semibold tabular-nums">{fmt(n.calories)}</div>
        <div className="text-[11px] text-muted">
          P{fmt(n.protein)} C{fmt(n.carbs)} F{fmt(n.fat)}
        </div>
      </div>
      {onEdit && (
        <button onClick={onEdit} className="p-2 text-muted" aria-label={`Edit ${food.name}`}>
          <Pencil className="size-4" />
        </button>
      )}
      {onDelete && (
        <button onClick={onDelete} className="p-2 text-muted" aria-label="Delete">
          <Trash2 className="size-4" />
        </button>
      )}
    </div>
  );
}

function SavedMeals({ onLog }: { onLog: (id: string) => void }) {
  const { savedMeals, removeSavedMeal } = useStore();
  if (!savedMeals.length) return <Hint>No saved meals</Hint>;
  return (
    <>
      {savedMeals.map((m) => {
        const kcal = m.items.reduce((a, it) => a + (foodNutrients(it.food, it.servingIdx, it.qty).calories || 0), 0);
        return <SavedMealRow key={m.id} name={m.name} count={m.items.length} kcal={kcal} onLog={() => onLog(m.id)} onDelete={() => confirm(`Delete ${m.name}?`) && removeSavedMeal(m.id)} />;
      })}
    </>
  );
}

function SavedMealRow({ name, count, kcal, onLog, onDelete }: { name: string; count: number; kcal: number; onLog: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-line/60 py-2.5">
      <button className="min-w-0 flex-1 text-left" onClick={onLog}>
        <div className="truncate font-medium">{name}</div>
        <div className="text-xs text-muted">
          {count} items · {fmt(kcal)} kcal
        </div>
      </button>
      <button onClick={onDelete} className="p-2 text-muted" aria-label="Delete">
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

function BarcodeMode({ onFound, onLabel }: { onFound: (f: Food) => void; onLabel: () => void }) {
  const [state, setState] = useState<'scan' | 'loading' | 'notfound'>('scan');
  const [code, setCode] = useState('');
  const customFoods = useStore((s) => s.customFoods);
  const onCode = useCallback(
    async (c: string) => {
      setCode(c);
      const mine = customFoods.find((f) => f.barcode === c);
      if (mine) return onFound(mine);
      setState('loading');
      try {
        const f = await lookupBarcode(c);
        if (f) {
          onFound({ ...f, id: f.id } as Food);
          setState('scan');
        } else setState('notfound');
      } catch {
        setState('notfound');
      }
    },
    [customFoods, onFound],
  );
  if (state === 'loading')
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-muted">
        <Spinner className="size-8" /> Looking up {code}…
      </div>
    );
  if (state === 'notfound')
    return (
      <div className="flex flex-col gap-3 py-6 text-center">
        <div className="font-semibold">Product {code} not found</div>
        <Button
          onClick={() => {
            sessionStorage.setItem('pending-barcode', code);
            onLabel();
          }}
        >
          <FileText className="size-4" /> Scan nutrition label
        </Button>
        <Button variant="secondary" onClick={() => setState('scan')}>
          Try again
        </Button>
      </div>
    );
  return (
    <Suspense fallback={<Spinner className="mx-auto my-10 size-8" />}>
      <BarcodeScanner onCode={onCode} />
    </Suspense>
  );
}

function PhotoMode({
  kind,
  onResult,
  onLabelFood,
}: {
  kind: 'photo' | 'label';
  onResult: (r: { items: AiFoodItem[] }) => void;
  onLabelFood: (f: Food) => void;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<{ mimeType: string; base64: string; dataUrl: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function onFile(f?: File) {
    if (!f) return;
    try {
      setImg(await imageToBase64(f, kind === 'label' ? 1600 : 1280));
    } catch {
      toast('Could not read that image', 'error');
    }
  }
  async function analyze() {
    if (!img || !ensureAiConsent()) return;
    setBusy(true);
    try {
      const r = kind === 'photo' ? await ai.scanFood(img, note || undefined) : await ai.scanLabel(img, note || undefined);
      if (!r.items?.length) throw new Error('AI could not find any food in that photo.');
      if (kind === 'label') {
        const bc = sessionStorage.getItem('pending-barcode');
        sessionStorage.removeItem('pending-barcode');
        const item = r.items[0];
        const food = { ...aiItemToFood(item), source: 'custom' as const, ...(bc ? { barcode: bc } : {}) };
        useStore.getState().saveCustomFood(food);
        toast('Saved to My Foods', 'success');
        onLabelFood(food);
      } else onResult(r);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <input ref={libRef} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      {img ? (
        <img src={img.dataUrl} alt="" className="max-h-72 w-full rounded-2xl object-cover" />
      ) : (
        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line text-center text-muted">
          {kind === 'photo' ? <Camera className="size-10" /> : <FileText className="size-10" />}
          <div className="max-w-60 text-sm">{kind === 'photo' ? 'Photo of your meal' : 'Photo of the Nutrition Facts panel'}</div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => camRef.current?.click()}>
          <Camera className="size-4" /> {img ? 'Retake' : 'Camera'}
        </Button>
        <Button variant="secondary" onClick={() => libRef.current?.click()}>
          <ImagePlus className="size-4" /> Library
        </Button>
      </div>
      <Input placeholder={kind === 'photo' ? 'Optional details (e.g. cooked in butter, large bowl)' : 'Product name (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button size="lg" disabled={!img} loading={busy} onClick={analyze}>
        <Sparkles className="size-5" /> {busy ? 'Analyzing…' : kind === 'photo' ? 'Analyze meal' : 'Read label'}
      </Button>
    </div>
  );
}

function TextMode({ onResult }: { onResult: (r: { items: AiFoodItem[] }) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        autoFocus
        placeholder="e.g. 3 scrambled eggs, 2 slices sourdough with butter, and a medium latte with oat milk"
        className="w-full rounded-xl border border-line bg-surface-2 p-3 outline-none focus:border-accent/60"
      />
      <Button
        size="lg"
        loading={busy}
        disabled={text.trim().length < 3}
        onClick={async () => {
          if (!ensureAiConsent()) return;
          setBusy(true);
          try {
            const r = await ai.parseFood(text.trim());
            if (!r.items?.length) throw new Error('AI could not understand that. Try adding amounts.');
            onResult(r);
          } catch (e) {
            toast(errMsg(e), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Sparkles className="size-5" /> Estimate
      </Button>
    </div>
  );
}

/** One-line summary of where a scanned item's numbers came from. */
function SourceLine({ food }: { food: Food }) {
  const main = foodSources(food)[0];
  if (!main) return null;
  const usda = main.label.startsWith('USDA');
  return (
    <div className={cn('mt-1 flex items-center gap-1 text-[11px]', usda ? 'text-protein' : 'text-carbs')}>
      <BookOpen className="size-3 shrink-0" />
      <span className="truncate">{usda ? main.label.replace(/^USDA FoodData Central: /, 'USDA: ').replace(/ \(FDC.*$/, '') : 'AI estimate'}</span>
    </div>
  );
}

type AiRow = { food: Food; servingIdx: number; qty: number; on: boolean };
const STEP = { g: 10, oz: 0.5 } as const;

export function AiResults({
  result,
  date,
  meal,
  onLog,
  compact,
}: {
  result: { items: AiFoodItem[] };
  date: string;
  meal: Meal;
  onLog: (foods: { food: Food; servingIdx: number; qty: number; kcal: number }[]) => void;
  /** smaller layout for use inside a chat message */
  compact?: boolean;
}) {
  const [rows, setRows] = useState<AiRow[]>(() => result.items.map((it) => ({ food: withWeightUnits(aiItemToFood(it)), servingIdx: 0, qty: 1, on: true })));
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const patch = (i: number, p: Partial<AiRow>) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const total = rows.filter((r) => r.on).reduce((a, r) => a + (foodNutrients(r.food, r.servingIdx, r.qty).calories || 0), 0);
  const editing = editIdx == null ? null : rows[editIdx];
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, i) => {
        const n = foodNutrients(r.food, r.servingIdx, r.qty);
        const unit = r.food.servings[r.servingIdx]?.unit;
        const step = unit ? STEP[unit] : 0.25;
        return (
          <div key={r.food.id} className={cn('rounded-xl border p-3', r.on ? 'border-line bg-surface' : 'border-line/50 opacity-50')}>
            <div className="flex items-start gap-3">
              <button
                onClick={() => patch(i, { on: !r.on })}
                className={cn('mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border', r.on ? 'border-accent bg-accent text-accent-ink' : 'border-line')}
                aria-label="Include"
              >
                {r.on && <Check className="size-4" />}
              </button>
              <button className="min-w-0 flex-1 text-left" onClick={() => setEditIdx(i)}>
                <div className="flex items-center gap-1.5 font-medium">
                  <span className="truncate">{r.food.name}</span>
                  <Pencil className="size-3.5 shrink-0 text-muted" />
                </div>
                <div className="text-xs text-muted">
                  {amountText(r.food, r.servingIdx, r.qty)}
                </div>
                <div className="mt-1 text-xs text-muted tabular-nums">
                  <b className="text-text">{fmt(n.calories)} kcal</b> · P {fmt(n.protein)} · C {fmt(n.carbs)} · F {fmt(n.fat)}
                </div>
                <SourceLine food={r.food} />
              </button>
              <div className="flex items-center gap-1">
                <button className={cn('rounded-lg bg-surface-2', compact ? 'size-7' : 'size-8')} aria-label="Less" onClick={() => patch(i, { qty: Math.max(step, round(r.qty - step, 2)) })}>
                  −
                </button>
                <span className="w-11 text-center text-sm tabular-nums">{unit ? `${round(r.qty, 1)}${unit}` : `${r.qty}×`}</span>
                <button className={cn('rounded-lg bg-surface-2', compact ? 'size-7' : 'size-8')} aria-label="More" onClick={() => patch(i, { qty: round(r.qty + step, 2) })}>
                  +
                </button>
              </div>
            </div>
          </div>
        );
      })}
      <Button
        size={compact ? 'md' : 'lg'}
        disabled={!rows.some((r) => r.on)}
        onClick={() => onLog(rows.filter((r) => r.on).map((r) => ({ food: r.food, servingIdx: r.servingIdx, qty: r.qty, kcal: foodNutrients(r.food, r.servingIdx, r.qty).calories || 0 })))}
      >
        Log {fmt(total)} kcal
      </Button>
      <FoodDetailSheet
        open={editing != null}
        food={editing?.food ?? null}
        initial={editing ? { servingIdx: editing.servingIdx, qty: editing.qty } : undefined}
        date={date}
        meal={meal}
        onClose={() => setEditIdx(null)}
        onApply={(v) => editIdx != null && patch(editIdx, { ...v, on: true })}
      />
    </div>
  );
}

function QuickAdd({ date, meal, onDone }: { date: string; meal: Meal; onDone: () => void }) {
  const [name, setName] = useState('');
  const [n, setN] = useState<Nutrients>({});
  return (
    <div className="flex flex-col gap-3">
      <Field label="Description (optional)">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Restaurant meal" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {(['calories', 'protein', 'carbs', 'fat'] as const).map((k) => (
          <Field key={k} label={`${k[0].toUpperCase() + k.slice(1)} ${k === 'calories' ? '(kcal)' : '(g)'}`}>
            <NumInput value={n[k] ?? null} onChange={(v) => setN({ ...n, [k]: v ?? undefined })} />
          </Field>
        ))}
      </div>
      <Button
        size="lg"
        disabled={!n.calories}
        onClick={() => {
          const food: Food = { id: uid(), name: name || 'Quick add', source: 'quick', perServing: n, servings: [{ label: '1 serving', grams: 0 }] };
          useStore.getState().addEntry({ date, meal, food, servingIdx: 0, qty: 1 });
          toast('Added', 'success');
          onDone();
        }}
      >
        Add
      </Button>
    </div>
  );
}

function CreateFood({ onCreated }: { onCreated: (f: Food) => void }) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [serving, setServing] = useState('1 serving');
  const [grams, setGrams] = useState<number | null>(null);
  const [n, setN] = useState<Nutrients>({});
  const [more, setMore] = useState(false);
  const shown = NUTRIENTS.filter((m) => more || m.group === 'macro');
  return (
    <div className="flex flex-col gap-3">
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mom's lasagna" />
      </Field>
      <Field label="Brand (optional)">
        <Input value={brand} onChange={(e) => setBrand(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Serving name">
          <Input value={serving} onChange={(e) => setServing(e.target.value)} />
        </Field>
        <Field label="Serving weight (g, optional)">
          <NumInput value={grams} onChange={setGrams} />
        </Field>
      </div>
      <div className="text-sm text-muted">Nutrition per serving</div>
      <div className="grid grid-cols-2 gap-3">
        {shown.map((m) => (
          <Field key={m.key} label={`${m.label} (${m.unit})`}>
            <NumInput value={n[m.key] ?? null} onChange={(v) => setN({ ...n, [m.key]: v ?? undefined })} />
          </Field>
        ))}
      </div>
      <button className="text-left text-sm text-accent" onClick={() => setMore(!more)}>
        {more ? 'Fewer' : 'More'} nutrients
      </button>
      <Button
        size="lg"
        disabled={!name || n.calories == null}
        onClick={() => {
          const food: Food =
            grams && grams > 0
              ? {
                  id: uid(),
                  name,
                  brand: brand || undefined,
                  source: 'custom',
                  per100g: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, ((v as number) * 100) / grams])) as Nutrients,
                  servings: [
                    { label: `${serving} (${grams} g)`, grams },
                    { label: '100 g', grams: 100 },
                  ],
                }
              : { id: uid(), name, brand: brand || undefined, source: 'custom', perServing: n, servings: [{ label: serving, grams: 0 }] };
          useStore.getState().saveCustomFood(food);
          toast('Saved to My Foods', 'success');
          onCreated(food);
        }}
      >
        Save food
      </Button>
    </div>
  );
}
