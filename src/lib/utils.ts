import { format, startOfWeek, addDays, parseISO } from 'date-fns';
import type { Activity, Food, LogEntry, Nutrients, Profile, Recipe, Serving, SourceRef, Targets, Units, Workout, WorkoutSet } from './types';
import { NUTRIENTS } from './types';

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

export const todayStr = () => format(new Date(), 'yyyy-MM-dd');
export const dateStr = (d: Date) => format(d, 'yyyy-MM-dd');
export const weekStartStr = (d = new Date()) => dateStr(startOfWeek(d, { weekStartsOn: 1 }));
export const weekDates = (weekStart: string) => Array.from({ length: 7 }, (_, i) => dateStr(addDays(parseISO(weekStart), i)));
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------- units ----------
export const KG_PER_LB = 0.45359237;
export const kgToDisplay = (kg: number | null | undefined, units: Units) =>
  kg == null ? '' : units === 'imperial' ? round(kg / KG_PER_LB, 1) : round(kg, 1);
export const displayToKg = (v: number, units: Units) => (units === 'imperial' ? v * KG_PER_LB : v);
export const wUnit = (units: Units) => (units === 'imperial' ? 'lb' : 'kg');
export const cmToFtIn = (cm: number) => {
  const totalIn = cm / 2.54;
  return { ft: Math.floor(totalIn / 12), in: Math.round(totalIn % 12) };
};
export const round = (n: number, d = 0) => {
  const p = 10 ** d;
  return Math.round(n * p) / p;
};
export const fmt = (n: number | undefined, d = 0) => (n == null || !Number.isFinite(n) ? '–' : round(n, d).toLocaleString());

// ---------- nutrition ----------
export function scaleNutrients(n: Nutrients | undefined, factor: number): Nutrients {
  const out: Nutrients = {};
  if (!n) return out;
  for (const k of Object.keys(n) as (keyof Nutrients)[]) {
    const v = n[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v * factor;
  }
  return out;
}

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  const out: Nutrients = { ...a };
  for (const k of Object.keys(b) as (keyof Nutrients)[]) out[k] = (out[k] || 0) + (b[k] || 0);
  return out;
}

export function foodNutrients(food: Food, servingIdx: number, qty: number): Nutrients {
  const s = food.servings[servingIdx] ?? food.servings[0];
  if (food.per100g && s && s.grams > 0) return scaleNutrients(food.per100g, (s.grams * qty) / 100);
  if (food.perServing) return scaleNutrients(food.perServing, qty);
  if (food.per100g) return scaleNutrients(food.per100g, qty);
  return {};
}

/** The food's sources, or ones worked out from where it was found. */
export function foodSources(food: Food): SourceRef[] {
  if (food.sources?.length) return food.sources;
  const [kind, ref] = [food.id.split(':')[0], food.id.slice(food.id.indexOf(':') + 1)];
  if (kind === 'usda' && /^\d+$/.test(ref)) return [{ label: `USDA FoodData Central (FDC ${ref})`, url: `https://fdc.nal.usda.gov/food-details/${ref}/nutrients` }];
  if (kind === 'off' && /^\d+$/.test(ref)) return [{ label: `Open Food Facts (barcode ${ref})`, url: `https://world.openfoodfacts.org/product/${ref}` }];
  if (food.source === 'ai') return [{ label: 'AI estimate' }];
  if (food.source === 'custom') return [{ label: 'Entered by you' }];
  if (food.source === 'quick') return [{ label: 'Quick add, entered by you' }];
  return [];
}

/** Grams in a logged amount, or 0 when the food has no weight. */
export function amountGrams(food: Food, servingIdx: number, qty: number): number {
  const s = food.servings[servingIdx] ?? food.servings[0];
  return s && s.grams > 0 ? s.grams * qty : 0;
}

/**
 * Turn a recipe into a loggable food. With weights for every ingredient (or a cooked weight),
 * it's per 100 g with "1 serving" and "whole recipe" sizes; otherwise per serving.
 */
export function recipeToFood(id: string, name: string, recipe: Recipe): Food {
  const servings = recipe.servings > 0 ? recipe.servings : 1;
  const total = recipe.items.reduce((acc, it) => addNutrients(acc, foodNutrients(it.food, it.servingIdx, it.qty)), {} as Nutrients);
  const weights = recipe.items.map((it) => amountGrams(it.food, it.servingIdx, it.qty));
  const grams = recipe.cookedGrams && recipe.cookedGrams > 0 ? recipe.cookedGrams : weights.every((g) => g > 0) ? weights.reduce((a, b) => a + b, 0) : 0;
  const sources = [{ label: `Your recipe: ${recipe.items.length} ingredient${recipe.items.length === 1 ? '' : 's'}, ${servings} serving${servings === 1 ? '' : 's'}` }];
  const base = { id, name: name.trim() || 'Recipe', source: 'recipe' as const, recipe, sources };
  if (grams > 0) {
    const per = grams / servings;
    return {
      ...base,
      per100g: scaleNutrients(total, 100 / grams),
      servings: [
        { label: `1 serving (${Math.round(per)} g)`, grams: per },
        { label: `Whole recipe (${Math.round(grams)} g)`, grams },
      ],
    };
  }
  return { ...base, perServing: scaleNutrients(total, 1 / servings), servings: [{ label: '1 serving', grams: 0 }] };
}

export const G_PER_OZ = 28.349523125;

/** Whether a food's nutrition can be scaled by weight. */
export function canWeigh(food: Food): boolean {
  if (food.per100g) return food.servings.some((s) => s.grams > 0);
  return !!food.perServing && food.servings.length > 0 && food.servings.every((s) => s.grams > 0);
}

/**
 * The food with "g" and "oz" servings added, so an amount can be entered by weight.
 * A per-serving food with known serving weights is converted to per-100 g first.
 * Foods with no weight information come back unchanged.
 */
export function withWeightUnits(food: Food): Food {
  if (!canWeigh(food) || food.servings.some((s) => s.unit)) return food;
  let f = food;
  if (!f.per100g && f.perServing) {
    const g = f.servings[0].grams;
    f = { ...f, per100g: scaleNutrients(f.perServing, 100 / g), perServing: undefined };
  }
  return {
    ...f,
    servings: [...f.servings, { label: 'grams', grams: 1, unit: 'g' }, { label: 'ounces', grams: G_PER_OZ, unit: 'oz' }],
  };
}

/** Text for an amount, e.g. "150 g", "1.5 × 1 cup (240 g)" or "1 serving". */
export function amountText(food: Food, servingIdx: number, qty: number): string {
  const s = food.servings[servingIdx] ?? food.servings[0];
  if (!s) return '';
  if (s.unit) return `${round(qty, 1)} ${s.unit}`;
  return `${qty !== 1 ? `${round(qty, 2)} × ` : ''}${s.label}`;
}

/** Convert an amount from one serving to another so the total weight stays the same. */
export function convertQty(food: Food, fromIdx: number, toIdx: number, qty: number): number {
  const a = food.servings[fromIdx];
  const b = food.servings[toIdx];
  if (!a || !b || !(a.grams > 0) || !(b.grams > 0)) return b?.unit ? (b.unit === 'g' ? 100 : 4) : 1;
  const v = (qty * a.grams) / b.grams;
  return b.unit === 'g' ? Math.round(v) : b.unit === 'oz' ? round(v, 1) : round(v, 2);
}

/**
 * Change one nutrient so that the given amount (serving × qty) has the given value.
 * value null removes the nutrient.
 */
export function setNutrientAt(food: Food, servingIdx: number, qty: number, key: keyof Nutrients, value: number | null): Food {
  const s = food.servings[servingIdx] ?? food.servings[0];
  const factor = food.per100g && s && s.grams > 0 ? (s.grams * qty) / 100 : qty;
  if (!(factor > 0)) return food;
  const field = food.per100g ? 'per100g' : 'perServing';
  const base = { ...(food[field] || {}) };
  if (value == null) delete base[key];
  else base[key] = value / factor;
  return { ...food, [field]: base };
}

export const entryNutrients = (e: LogEntry) => foodNutrients(e.food, e.servingIdx, e.qty);
export const sumEntries = (entries: LogEntry[]) => entries.reduce((acc, e) => addNutrients(acc, entryNutrients(e)), {} as Nutrients);

export const nutrientMeta = (key: string) => NUTRIENTS.find((n) => n.key === key);

/** Convert an AI-estimated item (nutrients for a whole portion) into a Food. */
export function aiItemToFood(item: Record<string, unknown>): Food {
  const grams = Number(item.grams) || 0;
  const n: Nutrients = {};
  for (const meta of NUTRIENTS) {
    const v = Number(item[meta.key]);
    if (Number.isFinite(v)) n[meta.key] = v;
  }
  const label = String(item.serving || (grams ? `${Math.round(grams)} g` : '1 serving'));
  const sources = Array.isArray(item.sources)
    ? (item.sources as SourceRef[]).filter((s) => s && typeof s.label === 'string').map((s) => ({ label: s.label, ...(typeof s.url === 'string' && /^https:\/\//.test(s.url) ? { url: s.url } : {}) }))
    : undefined;
  if (grams > 0) {
    const extra = Array.isArray(item.servings)
      ? (item.servings as Serving[]).filter((s) => s && typeof s.label === 'string' && Number(s.grams) > 0).slice(0, 5).map((s) => ({ label: s.label, grams: Number(s.grams) }))
      : [];
    return {
      id: uid(),
      name: String(item.name || 'Food'),
      source: 'ai',
      per100g: scaleNutrients(n, 100 / grams),
      servings: [{ label: /\d\s*g\b/.test(label) ? label : `${label} (${Math.round(grams)} g)`, grams }, ...extra, { label: '100 g', grams: 100 }],
      sources,
    };
  }
  return { id: uid(), name: String(item.name || 'Food'), source: 'ai', perServing: n, servings: [{ label, grams: 0 }], sources };
}

// ---------- energy & targets ----------
const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};
export const ACTIVITY_LABEL: Record<Activity, string> = {
  sedentary: 'Sedentary (desk job, little exercise)',
  light: 'Light (1–3 workouts/week)',
  moderate: 'Moderate (3–5 workouts/week)',
  active: 'Active (6–7 workouts/week)',
  very_active: 'Very active (physical job + training)',
};

/** Mifflin–St Jeor BMR */
export const bmr = (p: Pick<Profile, 'sex' | 'weightKg' | 'heightCm' | 'age'>) =>
  10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);

export const tdee = (p: Profile) => bmr(p) * ACTIVITY_FACTOR[p.activity];

/** Maintenance calories: measured from the user's data when available, otherwise the formula. */
export const maintenanceKcal = (p: Profile) => (p.adaptiveTdee && p.adaptiveTdee > 0 ? p.adaptiveTdee : tdee(p));

export function computeTargets(p: Profile): Targets {
  const maintenance = maintenanceKcal(p);
  // 1 kg of body mass change ≈ 7700 kcal
  let calories = maintenance;
  if (p.goal === 'lose') calories = maintenance - (p.rateKgPerWeek * 7700) / 7;
  if (p.goal === 'gain') calories = maintenance + (p.rateKgPerWeek * 7700) / 7;
  if (p.goal === 'recomp') calories = maintenance - 150;
  const floor = p.sex === 'male' ? 1500 : 1200;
  calories = Math.max(floor, Math.round(calories / 10) * 10);

  const proteinPerKg = p.goal === 'lose' || p.goal === 'recomp' ? 2.0 : 1.8;
  const protein = Math.round(p.weightKg * proteinPerKg);
  const fat = Math.round(Math.max((calories * 0.25) / 9, p.weightKg * 0.6));
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
  const fiber = Math.round((calories / 1000) * 14);
  const waterMl = Math.round((p.weightKg * 35) / 250) * 250;
  return { calories, protein, carbs, fat, fiber, waterMl, sodium: 2300 };
}

// ---------- training ----------
/** Epley estimated one-rep max */
export const e1rm = (kg: number, reps: number) => (reps <= 0 ? 0 : reps === 1 ? kg : kg * (1 + reps / 30));

export const setVolume = (s: WorkoutSet) => (s.weightKg || 0) * (s.reps || 0);
export const workoutVolume = (w: Workout) =>
  w.exercises.reduce((a, ex) => a + ex.sets.filter((s) => s.type !== 'warmup').reduce((b, s) => b + setVolume(s), 0), 0);
export const workoutSets = (w: Workout) => w.exercises.reduce((a, ex) => a + ex.sets.filter((s) => s.type !== 'warmup').length, 0);
export const durationMin = (w: Workout) => Math.max(0, Math.round((+new Date(w.end) - +new Date(w.start)) / 60000));

export const normName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function formatDuration(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function downloadFile(name: string, content: string, type = 'application/json') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Resize an image file to a JPEG data (base64) suitable for the AI. */
export async function imageToBase64(file: File | Blob, maxSide = 1280, quality = 0.82): Promise<{ mimeType: string; base64: string; dataUrl: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return { mimeType: 'image/jpeg', base64: dataUrl.split(',')[1], dataUrl };
}
