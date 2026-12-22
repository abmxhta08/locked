import { getEnv, json } from '../shared/util.ts';

// Food database proxy:
//   GET /api/food?barcode=0123456789  -> Open Food Facts product
//   GET /api/food?q=chicken breast     -> USDA FoodData Central (+ Open Food Facts) search
// Results are normalised to nutrients per 100 g plus a list of serving sizes.

type Nutrients = Record<string, number>;
type FoodResult = {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  source: 'usda' | 'off';
  per100g: Nutrients;
  servings: { label: string; grams: number }[];
};

const UA = 'Platebar/1.0 (personal fitness web app)';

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

function titleCase(s: string) {
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// deno-lint-ignore no-explicit-any
function fromUsda(f: any): FoodResult | null {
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
  };
}

// deno-lint-ignore no-explicit-any
function fromOff(p: any): FoodResult | null {
  const nm = p.nutriments || {};
  const num = (k: string) => {
    const v = Number(nm[`${k}_100g`]);
    return Number.isFinite(v) ? v : undefined;
  };
  const mg = (k: string) => {
    const v = num(k);
    return v === undefined ? undefined : v * 1000;
  };
  const ug = (k: string) => {
    const v = num(k);
    return v === undefined ? undefined : v * 1e6;
  };
  let kcal = num('energy-kcal');
  if (kcal === undefined && num('energy') !== undefined) kcal = (num('energy') as number) / 4.184;
  const n: Nutrients = {
    calories: kcal ?? 0,
    protein: num('proteins') ?? 0,
    carbs: num('carbohydrates') ?? 0,
    fat: num('fat') ?? 0,
  };
  const extra: [string, number | undefined][] = [
    ['fiber', num('fiber')],
    ['sugar', num('sugars')],
    ['satFat', num('saturated-fat')],
    ['sodium', mg('sodium')],
    ['cholesterol', mg('cholesterol')],
    ['potassium', mg('potassium')],
    ['calcium', mg('calcium')],
    ['iron', mg('iron')],
    ['magnesium', mg('magnesium')],
    ['vitC', mg('vitamin-c')],
    ['vitD', ug('vitamin-d')],
    ['vitA', ug('vitamin-a')],
    ['vitB12', ug('vitamin-b12')],
  ];
  for (const [k, v] of extra) if (v !== undefined) n[k] = v;
  if (!n.calories && !n.protein && !n.carbs && !n.fat) return null;
  const name = textOf(p.product_name_en) || textOf(p.product_name) || textOf(p.generic_name);
  if (!name) return null;

  const servings: { label: string; grams: number }[] = [];
  const sq = Number(p.serving_quantity);
  if (Number.isFinite(sq) && sq > 0) servings.push({ label: p.serving_size ? `1 serving (${p.serving_size})` : `1 serving (${sq} g)`, grams: sq });
  servings.push({ label: '100 g', grams: 100 });
  return {
    id: `off:${p.code || p._id || name}`,
    name: String(name).trim(),
    brand: brandOf(p.brands),
    barcode: p.code || undefined,
    source: 'off',
    per100g: n,
    servings,
  };
}

// deno-lint-ignore no-explicit-any
function textOf(v: any): string | undefined {
  if (!v) return undefined;
  if (typeof v === 'string') return v.trim() || undefined;
  if (Array.isArray(v)) return textOf(v[0]);
  if (typeof v === 'object') return textOf(v.en ?? v.main ?? Object.values(v)[0]);
  return undefined;
}

// deno-lint-ignore no-explicit-any
function brandOf(v: any): string | undefined {
  const first = Array.isArray(v) ? v[0] : typeof v === 'string' ? v.split(',')[0] : undefined;
  if (!first) return undefined;
  const clean = String(first).replace(/^[a-z]{2}:/, '').trim();
  // search API returns slugs like "butcher-s-speciality"
  if (!/^[a-z0-9-]+$/.test(clean)) return clean;
  return clean
    .replace(/-s-/g, "'s ")
    .replace(/-/g, ' ')
    .replace(/(^|\s)\w/g, (c) => c.toUpperCase());
}

async function withTimeout(url: string, init: RequestInit = {}, ms = 6000): Promise<Response | null> {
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

const OFF_FIELDS = 'code,product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,nutriments';

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const barcode = url.searchParams.get('barcode')?.replace(/\D/g, '');
  const q = url.searchParams.get('q')?.trim();

  if (barcode) {
    const r = await withTimeout(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=${OFF_FIELDS}`, {
      headers: { 'user-agent': UA },
    });
    if (r?.ok) {
      const data = await r.json();
      const food = data.status === 1 ? fromOff(data.product) : null;
      if (food) return json({ food });
    }
    // Fall back to USDA branded foods (they store UPC codes too)
    const key = getEnv('USDA_API_KEY') || 'DEMO_KEY';
    const u = await withTimeout(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: barcode, dataType: ['Branded'], pageSize: 5 }),
    });
    if (u?.ok) {
      const data = await u.json();
      // deno-lint-ignore no-explicit-any
      const match = (data.foods || []).find((f: any) => String(f.gtinUpc || '').replace(/^0+/, '') === barcode.replace(/^0+/, ''));
      const food = match ? fromUsda(match) : null;
      if (food) return json({ food });
    }
    return json({ food: null, error: 'Product not found. Try searching by name, scanning the label, or snapping a photo.' }, 404);
  }

  if (q) {
    const usdaKey = getEnv('USDA_API_KEY') || 'DEMO_KEY';
    const [usda, off] = await Promise.all([
      withTimeout(
        `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${usdaKey}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: q, pageSize: 25, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded'] }),
        },
        5000,
      ),
      withTimeout(
        `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=24&langs=en&fields=${OFF_FIELDS}`,
        { headers: { 'user-agent': UA } },
        5000,
      ),
    ]);
    const results: FoodResult[] = [];
    let warning: string | undefined;
    if (usda?.ok) {
      try {
        const data = await usda.json();
        // Generic foods first (they're what people usually mean), branded after.
        // deno-lint-ignore no-explicit-any
        const foods = (data.foods || []) as any[];
        for (const f of [...foods.filter((f) => f.dataType !== 'Branded'), ...foods.filter((f) => f.dataType === 'Branded')]) {
          const r = fromUsda(f);
          if (r) results.push(r);
        }
      } catch {
        /* ignore */
      }
    } else if (usda && getEnv('USDA_API_KEY')) {
      warning = usda.status === 429 ? 'USDA rate limit reached — showing Open Food Facts only.' : `USDA search unavailable (${usda.status}).`;
    }
    if (off?.ok) {
      try {
        const data = await off.json();
        for (const p of data.hits || data.products || []) {
          const r = fromOff(p);
          if (r) results.push(r);
        }
      } catch {
        /* OFF sometimes returns HTML when overloaded */
      }
    }
    return json({ results, warning });
  }

  return json({ error: 'Pass ?q= or ?barcode=' }, 400);
};

export const config = { path: '/api/food' };
