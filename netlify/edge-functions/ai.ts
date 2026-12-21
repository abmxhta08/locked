import { generate, parseJson, HttpError, type ChatTurn } from '../shared/gemini.ts';
import { json, requireUser } from '../shared/util.ts';

const NUTRIENT_SPEC = `Each food item object has exactly these keys:
"name" (string, short and specific, e.g. "Grilled chicken breast"),
"serving" (string, human-readable portion, e.g. "1 breast (~170 g)"),
"grams" (number, estimated weight of the portion in grams),
"calories" (kcal), "protein" (g), "carbs" (g), "fat" (g), "fiber" (g), "sugar" (g), "satFat" (g),
"sodium" (mg), "cholesterol" (mg), "potassium" (mg), "calcium" (mg), "iron" (mg),
"confidence" ("high" | "medium" | "low").
All nutrient values are for the WHOLE portion described, as numbers (no units, no strings). Use USDA-style reference values.`;

const FOOD_SYSTEM = `You are a precise nutrition analyst for a calorie-tracking app.
Estimate portions realistically (consider plate size, utensils, typical servings). Split a meal into its separate components
(e.g. rice, chicken, sauce, drink) so the user can edit each. Include cooking oils/sauces when visible or implied.
Respond ONLY with JSON: {"items": [ ... ], "notes": "one short sentence about assumptions"}.
${NUTRIENT_SPEC}`;

const LABEL_SYSTEM = `You read Nutrition Facts labels from photos for a calorie-tracking app.
Extract the values PER ONE SERVING as printed. Respond ONLY with JSON:
{"items":[{...one item...}], "notes": "..."} where the item uses the product name if visible (else "Scanned product"),
"serving" is the printed serving size, and "grams" is the serving weight in grams if printed (else your best estimate).
Use 0 for values not on the label. Set confidence to "high" if the label was clearly readable.
${NUTRIENT_SPEC}`;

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

const COACH_SYSTEM = `You are "Coach", a friendly, direct, evidence-based personal trainer and nutrition coach inside the Locked app.
You can see the athlete's live data (profile, targets, food log, workouts, plan, weight trend) in the CONTEXT block.
Rules: be specific and practical, reference their actual numbers, keep answers short (under ~180 words unless they ask for detail),
use simple markdown (bold, bullet lists). Never invent data you can't see. For medical issues, injuries with sharp pain,
or eating-disorder signs, recommend a professional. If they want a new weekly schedule, tell them to tap "Generate week" on the Plan tab
(or describe the change and they can paste it into the plan request box).`;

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
      case 'scan-food': {
        if (!body.image) return json({ error: 'Missing image' }, 400);
        const { text, model } = await generate({
          system: FOOD_SYSTEM,
          prompt: `Identify every food and drink in this photo and estimate nutrition for each.${
            body.text ? ` Extra info from the user: "${body.text}".` : ''
          }`,
          image: body.image,
          json: true,
          temperature: 0.2,
        });
        return json({ ...(parseJson(text) as object), model });
      }
      case 'scan-label': {
        if (!body.image) return json({ error: 'Missing image' }, 400);
        const { text, model } = await generate({
          system: LABEL_SYSTEM,
          prompt: `Read this nutrition label.${body.text ? ` Product: "${body.text}".` : ''}`,
          image: body.image,
          json: true,
          temperature: 0,
        });
        return json({ ...(parseJson(text) as object), model });
      }
      case 'parse-food': {
        if (!body.text) return json({ error: 'Describe what you ate' }, 400);
        const { text, model } = await generate({
          system: FOOD_SYSTEM,
          prompt: `The user ate: "${body.text}". Split into items and estimate nutrition for the amounts stated (assume typical portions if not stated).`,
          json: true,
          temperature: 0.2,
        });
        return json({ ...(parseJson(text) as object), model });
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
