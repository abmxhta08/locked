// USDA FoodData Central helpers shared by the food search and the AI scanner.
import { getEnv } from './util.ts';

export type Nutrients = Record<string, number>;
export type SourceRef = { label: string; url?: string };
export type FoodResult = {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  source: 'usda' | 'off';
  per100g: Nutrients;
  servings: { label: string; grams: number }[];
  sources?: SourceRef[];
};

export const usdaUrl = (fdcId: string | number) => `https://fdc.nal.usda.gov/food-details/${fdcId}/nutrients`;

const USDA_MAP: Record<string, string> = {
  '203': 'protein',
  '204': 'fat',
  '205': 'carbs',
  '291': 'fiber',
  '269': 'sugar',
  '606': 'satFat',
  '601': 'cholesterol',
  '307': 'sodium',
  '306': 'potassium',
  '301': 'calcium',
  '303': 'iron',
  '304': 'magnesium',
  '320': 'vitA',
  '401': 'vitC',
  '328': 'vitD',
  '418': 'vitB12',
};

export function titleCase(s: string) {
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// deno-lint-ignore no-explicit-any
export function fromUsda(f: any): FoodResult | null {
  const n: Nutrients = {};
  let kcal: number | undefined;
  let kcalAtwater: number | undefined;
  for (const fn of f.foodNutrients || []) {
    const num = String(fn.nutrientNumber ?? fn.nutrient?.number ?? '');
    const value = Number(fn.value ?? fn.amount);
    if (!Number.isFinite(value)) continue;
    const unit = String(fn.unitName ?? fn.nutrient?.unitName ?? '').toLowerCase();
    if (num === '208') kcal = unit === 'kj' ? value / 4.184 : value;
    else if (num === '958' || num === '957') kcalAtwater ??= value;
    else if (num === '269.3' && n.sugar === undefined) n.sugar = value;
    else if (USDA_MAP[num]) n[USDA_MAP[num]] = value;
  }
  n.calories = kcal ?? kcalAtwater ?? 0;
  if (!n.calories && !n.protein && !n.carbs && !n.fat) return null;

  const servings: { label: string; grams: number }[] = [];
  const unit = String(f.servingSizeUnit || '').toLowerCase();
  if (f.servingSize && (unit === 'g' || unit === 'grm' || unit === 'ml' || unit === 'mlt')) {
    const g = Number(f.servingSize);
    const label = f.householdServingFullText ? `${f.householdServingFullText} (${Math.round(g)} ${unit.startsWith('m') ? 'ml' : 'g'})` : `1 serving (${Math.round(g)} g)`;
    servings.push({ label, grams: g });
  }
  for (const m of f.foodMeasures || []) {
    if (m.gramWeight && m.disseminationText && servings.length < 6 && !/quantity not specified/i.test(m.disseminationText)) {
      servings.push({ label: `${m.disseminationText} (${Math.round(m.gramWeight)} g)`, grams: Number(m.gramWeight) });
    }
  }
  servings.push({ label: '100 g', grams: 100 });

  return {
    id: `usda:${f.fdcId}`,
    name: titleCase(String(f.description || 'Food')),
    brand: f.brandName || f.brandOwner ? titleCase(String(f.brandName || f.brandOwner)) : undefined,
    barcode: f.gtinUpc || undefined,
    source: 'usda',
    per100g: n,
    servings,
    sources: [{ label: `USDA FoodData Central: ${titleCase(String(f.description || 'Food'))} (FDC ${f.fdcId}${f.dataType ? `, ${f.dataType}` : ''})`, url: usdaUrl(f.fdcId) }],
  };
}


export async function withTimeout(url: string, init: RequestInit = {}, ms = 6000): Promise<Response | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}


export const usdaKey = () => getEnv('USDA_API_KEY') || 'DEMO_KEY';

/** Generic (non-branded) USDA foods matching a query, best first. */
export async function searchUsdaGeneric(query: string, pageSize = 6, ms = 5000): Promise<{ foods: FoodResult[]; status: number }> {
  const r = await withTimeout(
    `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${usdaKey()}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, pageSize, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)'] }),
    },
    ms,
  );
  if (!r?.ok) return { foods: [], status: r?.status ?? 0 };
  try {
    const data = await r.json();
    // deno-lint-ignore no-explicit-any
    const foods = ((data.foods || []) as any[]).map(fromUsda).filter((f): f is FoodResult => !!f);
    return { foods, status: 200 };
  } catch {
    return { foods: [], status: 500 };
  }
}
