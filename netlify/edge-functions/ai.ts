import { generate, parseJson, HttpError, type ChatTurn } from '../shared/llm.ts';
import { json, requireUser } from '../shared/util.ts';
import { searchUsdaGeneric } from '../shared/usda.ts';

const NUTRIENT_KEYS = ['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium', 'cholesterol', 'potassium', 'calcium', 'iron'];

const NUTRIENT_SPEC = `"calories" (kcal), "protein" (g), "carbs" (g), "fat" (g), "fiber" (g), "sugar" (g), "satFat" (g),
"sodium" (mg), "cholesterol" (mg), "potassium" (mg), "calcium" (mg), "iron" (mg).
All nutrient values are numbers (no units, no strings).`;

const FOOD_SYSTEM = `You are an expert dietitian estimating what someone ate, for a calorie-tracking app. Accuracy matters more than speed.
Method:
1. Identify every separate component (e.g. rice, chicken, sauce, oil, drink) so each can be edited. Include cooking fat, butter,
   dressings and sauces when visible or typical for the dish.
2. Estimate each portion's weight AS SERVED. For photos, use reference objects for scale (dinner plate ~26 cm, fork ~19 cm,
   can 355 ml, hand, cup), food depth and density. For text, use the amounts given; otherwise a typical single portion.
3. Give a USDA FoodData Central search phrase describing the food in its eaten state, in USDA wording
   (e.g. "chicken breast meat only cooked roasted", "rice white long-grain cooked", "olive oil").
4. Estimate nutrients for the whole portion from USDA reference values.
Respond ONLY with JSON: {"items": [ ... ]}. Each item has exactly these keys:
"name" (short, specific, e.g. "Grilled chicken breast"),
"serving" (portion in words, e.g. "1 breast"),
"grams" (number, weight of the portion),
"portionBasis" (under 12 words: how you judged the amount, e.g. "about palm-sized, ~2 cm thick" or "you said 2 slices"),
"usdaQuery" (string),
${NUTRIENT_SPEC}
Nutrients are for the WHOLE portion.`;

const LABEL_SYSTEM = `You read Nutrition Facts labels from photos for a calorie-tracking app. Read every number exactly as printed.
Extract the values PER ONE SERVING. Respond ONLY with JSON: {"items":[{...one item...}]} where the item has
"name" (product name if visible, else "Scanned product"), "serving" (printed serving size),
"grams" (serving weight in grams if printed, else your best estimate), and
${NUTRIENT_SPEC}
Convert % Daily Value to amounts only when the amount itself is not printed. Use 0 for values not on the label.`;

const MATCH_SYSTEM = `You match foods to USDA FoodData Central entries for a calorie tracker.
For each food, pick the candidate that is the same food in the same state as eaten (cooked vs raw, skin or not, fat level,
plain vs prepared). Prefer exact preparation over a near miss. If no candidate is a close match, use -1.
Respond ONLY with JSON: {"choices": [index for food 0, index for food 1, ...]}.`;

type AiItem = Record<string, unknown> & { name?: string; grams?: number; usdaQuery?: string; portionBasis?: string; serving?: string };
type Candidate = Awaited<ReturnType<typeof searchUsdaGeneric>>['foods'][number];

const kcalPer100 = (it: AiItem) => (Number(it.grams) > 0 ? (Number(it.calories) || 0) * (100 / Number(it.grams)) : NaN);

/**
 * Replace the AI's own nutrient guesses with USDA FoodData Central values where a matching entry exists,
 * keeping the AI's portion weight. Every item comes back with a "sources" list saying where its numbers came from.
 */
async function groundInUsda(items: AiItem[], started: number, viaPhoto: boolean) {
  const lookups = await Promise.all(items.map((it) => (it.usdaQuery || it.name ? searchUsdaGeneric(String(it.usdaQuery || it.name), 6, 6000) : Promise.resolve({ foods: [], status: 0 }))));
  const cands: Candidate[][] = lookups.map((l) => l.foods);
  const rateLimited = lookups.some((l) => l.status === 429);

  // Let the model pick the right entry for each food; fall back to a calorie-plausibility check if that fails or time is short.
  let choices: number[] = cands.map(() => -1);
  let picked = false;
  if (cands.some((c) => c.length) && Date.now() - started < 24000) {
    try {
      const listing = items
        .map((it, i) => `Food ${i}: ${it.name} (${it.serving || ''}, ${it.grams} g; estimated ${Math.round(kcalPer100(it))} kcal/100 g)\n` +
          (cands[i].length ? cands[i].map((c, j) => `  ${j}: ${c.name} (${Math.round(c.per100g.calories)} kcal/100 g)`).join('\n') : '  (no candidates)'))
        .join('\n');
      const { text } = await generate({ system: MATCH_SYSTEM, prompt: listing, json: true, effort: 'low' });
      const r = parseJson(text) as { choices?: unknown[] };
      if (Array.isArray(r.choices)) {
        choices = cands.map((c, i) => {
          const v = Number(r.choices![i]);
          return Number.isInteger(v) && v >= 0 && v < c.length ? v : -1;
        });
        picked = true;
      }
    } catch {
      /* fall through to the heuristic */
    }
  }
  if (!picked) {
    choices = cands.map((c, i) => {
      const est = kcalPer100(items[i]);
      if (!Number.isFinite(est)) return -1;
      let best = -1;
      c.slice(0, 4).forEach((x, j) => {
        const d = Math.abs(x.per100g.calories - est);
        if (d <= Math.max(40, est * 0.3) && (best < 0 || d < Math.abs(c[best].per100g.calories - est))) best = j;
      });
      return best;
    });
  }

  return items.map((it, i) => {
    const grams = Number(it.grams) || 0;
    const match = choices[i] >= 0 ? cands[i][choices[i]] : undefined;
    const est = kcalPer100(it);
    // Guard against a wildly wrong pick (e.g. dry vs cooked): more than 2.5x apart means keep the estimate.
    const plausible = match && (!Number.isFinite(est) || est < 5 || (match.per100g.calories / est < 2.5 && est / Math.max(match.per100g.calories, 1) < 2.5));
    const portion = { label: `Portion: ${grams ? `~${Math.round(grams)} g, ` : ''}${it.portionBasis || (viaPhoto ? 'estimated from the photo' : 'from your description')}` };
    const base: Record<string, unknown> = { name: it.name, serving: it.serving, grams };
    if (match && plausible && grams > 0) {
      for (const [k, v] of Object.entries(match.per100g)) base[k] = (v * grams) / 100;
      base.servings = match.servings.filter((s) => s.label !== '100 g');
      base.sources = [...(match.sources || []), portion];
    } else {
      for (const k of NUTRIENT_KEYS) if (it[k] != null) base[k] = it[k];
      base.sources = [
        { label: rateLimited ? 'AI estimate from typical USDA values (the USDA database was busy, so no exact entry was checked)' : 'AI estimate from typical USDA values (no exact USDA entry matched)' },
        portion,
      ];
    }
    return base;
  });
}

const PLAN_SYSTEM = `You are an evidence-based strength & conditioning coach and sports nutritionist building a WEEKLY plan.
Use the athlete's goals, profile, training history, recent nutrition and stated availability. Principles:
- Progressive overload from their recent lifts; keep exercise names consistent with the ones they already use when possible.
- Balance weekly volume per muscle group (~10-20 hard sets for most), respect recovery, schedule cardio so it doesn't wreck leg days.
- Cardio: specify modality, duration, and intensity as a heart-rate zone (Zone 2 for base, intervals sparingly).
- Nutrition targets must be consistent with their goal (deficit for fat loss ~0.5-1% bodyweight/week, small surplus for gain),
  protein ~1.6-2.2 g/kg bodyweight.
Respond ONLY with JSON of this shape:
{
 "summary": "2-3 sentences explaining the week's focus",
 "nutrition": {"calories": n, "protein": n, "carbs": n, "fat": n, "fiber": n, "waterMl": n,
   "notes": "short guidance", "sampleDay": [{"meal": "Breakfast", "idea": "...", "calories": n, "protein": n}]},
 "days": [ // exactly 7 entries, one per date given, in order
   {"date": "YYYY-MM-DD", "focus": "e.g. Upper Strength / Zone 2 / Rest",
    "sessions": [ {
       "kind": "strength" | "cardio" | "mobility" | "rest" | "sport",
       "title": "short title", "durationMin": n, "time": "AM" | "PM" | "Any",
       "intensity": "easy" | "moderate" | "hard",
       "details": "1-2 sentences of coaching cues",
       "cardio": {"modality": "e.g. Incline walk", "zone": "Zone 2", "targetHr": "e.g. 125-140 bpm"},   // only for cardio
       "exercises": [{"name": "Bench Press", "sets": n, "reps": "6-8", "restSec": n, "notes": "RPE 8, +2.5kg from last week"}] // only for strength
    } ] }
 ]
}`;

const COACH_SYSTEM = `You are "Coach", a friendly, direct, evidence-based personal trainer and nutrition coach inside the Platebar app.
You can see the athlete's live data (profile, targets, food log, workouts, plan, weight trend) in the CONTEXT block.
Rules: be specific and practical, reference their actual numbers, keep answers short (under ~180 words unless they ask for detail),
use simple markdown (bold, bullet lists). Never invent data you can't see. For medical issues, injuries with sharp pain,
or eating-disorder signs, recommend a professional. If they want a new weekly schedule, tell them to tap "Generate week" on the Plan tab
(or describe the change and they can paste it into the plan request box).

LOGGING FOOD: when the user says they ate or drank something (now or earlier) and wants it tracked, or just reports a meal,
reply briefly (one short sentence, e.g. a quick comment on how it fits their targets) and add one block per meal, exactly:
<<<LOG {"meal":"breakfast|lunch|dinner|snacks","date":"YYYY-MM-DD","foods":"what they ate, with amounts, in plain words"}>>>
Pick the meal from what they say, else from CONTEXT.now (before 10:30 breakfast, before 15:00 lunch, before 21:00 dinner, else snacks).
Use CONTEXT.today unless they name another day ("yesterday" = the day before). Keep their amounts; don't invent foods.
Don't claim it's logged: the app shows them the foods with nutrition from USDA to confirm with one tap.
Never add a LOG block for foods they are only asking about or planning to eat.`;

type Body = {
  action: 'scan-food' | 'scan-label' | 'parse-food' | 'weekly-plan' | 'coach';
  image?: { mimeType: string; base64: string };
  text?: string;
  context?: unknown;
  history?: ChatTurn[];
  dates?: string[];
};

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const denied = await requireUser(req);
  if (denied) return denied;

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  try {
    switch (body.action) {
      case 'scan-food':
      case 'parse-food': {
        const photo = body.action === 'scan-food';
        if (photo && !body.image) return json({ error: 'Missing image' }, 400);
        if (!photo && !body.text) return json({ error: 'Describe what you ate' }, 400);
        const started = Date.now();
        const { text, model } = await generate({
          system: FOOD_SYSTEM,
          prompt: photo
            ? `Identify every food and drink in this photo and estimate each portion.${body.text ? ` Extra info from the user: "${body.text}".` : ''}`
            : `The user ate: "${body.text}". Split it into items and estimate each portion.`,
          image: photo ? body.image : undefined,
          json: true,
          effort: 'medium',
        });
        const raw = parseJson(text) as { items?: AiItem[] };
        const items = Array.isArray(raw.items) ? raw.items.filter((x) => x && typeof x === 'object') : [];
        return json({ items: await groundInUsda(items, started, photo), model });
      }
      case 'scan-label': {
        if (!body.image) return json({ error: 'Missing image' }, 400);
        const { text, model } = await generate({
          system: LABEL_SYSTEM,
          prompt: `Read this nutrition label.${body.text ? ` Product: "${body.text}".` : ''}`,
          image: body.image,
          json: true,
          effort: 'medium',
        });
        const raw = parseJson(text) as { items?: AiItem[] };
        const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 1).map((it) => ({ ...it, sources: [{ label: 'Nutrition Facts label in your photo' }] }));
        return json({ items, model });
      }
      case 'weekly-plan': {
        const dates = body.dates || [];
        const { text, model } = await generate({
          system: PLAN_SYSTEM,
          prompt: `Plan these 7 dates: ${dates.join(', ')}.
Athlete request for this week: "${body.text || 'Build my best week toward my goal.'}"
CONTEXT (JSON): ${JSON.stringify(body.context ?? {})}`,
          json: true,
          temperature: 0.5,
        });
        return json({ plan: parseJson(text), model });
      }
      case 'coach': {
        const { text, model } = await generate({
          system: `${COACH_SYSTEM}\n\nCONTEXT (JSON, current as of now): ${JSON.stringify(body.context ?? {})}`,
          prompt: body.text || 'Hi coach',
          history: (body.history || []).slice(-16),
          temperature: 0.6,
        });
        return json({ reply: text, model });
      }
      default:
        return json({ error: 'Unknown action' }, 400);
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
};

export const config = { path: '/api/ai' };
