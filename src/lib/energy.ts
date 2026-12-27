import { differenceInCalendarDays, parseISO, subDays } from "date-fns";
import type { LogEntry, Profile, Targets, WeightEntry } from "./types";
import {
  computeTargets,
  dateStr,
  maintenanceKcal,
  round,
  sumEntries,
  tdee,
} from "./utils";

export const KCAL_PER_KG = 7700;

// ---------- targets over time ----------

/** The targets that applied on a given day. */
export function targetsOn(p: Profile, date: string): Targets {
  const h = p.targetHistory;
  if (!h?.length) return p.targets;
  let found = h[0].targets;
  for (const e of h) if (e.from <= date) found = e.targets;
  return found;
}

const sameTargets = (a: Targets, b: Targets) =>
  (Object.keys(a) as (keyof Targets)[]).every((k) => a[k] === b[k]);

/** Profile with a history entry added when its targets changed. Keeps at most one entry per day. */
export function withTargetHistory(
  prev: Profile,
  next: Profile,
  today: string,
): Profile {
  if (sameTargets(prev.targets, next.targets)) return next;
  let h = [...(next.targetHistory ?? prev.targetHistory ?? [])];
  // First change ever: remember what applied before, so earlier days keep their old goals.
  if (!h.length) h.push({ from: "0000-01-01", targets: prev.targets });
  h = h.filter((e) => e.from !== today);
  h.push({ from: today, targets: next.targets });
  h.sort((a, b) => a.from.localeCompare(b.from));
  return { ...next, targetHistory: h.slice(-120) };
}

// ---------- measured expenditure ----------

export type Expenditure =
  | {
      ok: true;
      /** Best estimate of daily maintenance calories (observed, blended with the formula while data is thin). */
      tdee: number;
      observed: number;
      formula: number;
      avgIntake: number;
      /** kg per week, negative = losing */
      weeklyChangeKg: number;
      loggedDays: number;
      weighIns: number;
      spanDays: number;
      /** 0..1, how much the estimate leans on the user's own data */
      dataWeight: number;
    }
  | {
      ok: false;
      loggedDays: number;
      weighIns: number;
      needDays: number;
      needWeighIns: number;
    };

const MIN_DAYS = 10;
const MIN_WEIGH_INS = 3;
const MIN_SPAN = 10;

/**
 * Estimate maintenance calories from the last `window` days (ending yesterday):
 * average intake on fully logged days, minus the energy in the weight change (linear trend of weigh-ins).
 */
export function estimateExpenditure(
  p: Profile,
  log: LogEntry[],
  weights: WeightEntry[],
  today: string,
  window = 28,
): Expenditure {
  const end = dateStr(subDays(parseISO(today), 1));
  const start = dateStr(subDays(parseISO(today), window));
  const byDay = new Map<string, LogEntry[]>();
  for (const e of log)
    if (e.date >= start && e.date <= end)
      byDay.set(e.date, [...(byDay.get(e.date) || []), e]);

  // Skip days that look partly logged (well under target), they'd make intake look too low.
  const intakes: number[] = [];
  for (const [d, es] of byDay) {
    const kcal = sumEntries(es).calories || 0;
    if (kcal >= Math.max(800, targetsOn(p, d).calories * 0.45))
      intakes.push(kcal);
  }
  const ws = weights.filter((w) => w.date >= start && w.date <= today);
  const span =
    ws.length >= 2
      ? differenceInCalendarDays(
          parseISO(ws[ws.length - 1].date),
          parseISO(ws[0].date),
        )
      : 0;

  if (
    intakes.length < MIN_DAYS ||
    ws.length < MIN_WEIGH_INS ||
    span < MIN_SPAN
  ) {
    return {
      ok: false,
      loggedDays: intakes.length,
      weighIns: ws.length,
      needDays: Math.max(0, MIN_DAYS - intakes.length),
      needWeighIns: Math.max(
        0,
        MIN_WEIGH_INS - ws.length,
        span < MIN_SPAN && ws.length >= MIN_WEIGH_INS ? 1 : 0,
      ),
    };
  }

  // Least-squares slope of weight over time, kg/day
  const t0 = parseISO(ws[0].date);
  const xs = ws.map((w) => differenceInCalendarDays(parseISO(w.date), t0));
  const ys = ws.map((w) => w.kg);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slope =
    sxx > 0 ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0;

  const avgIntake = intakes.reduce((a, b) => a + b, 0) / intakes.length;
  const observed = avgIntake - slope * KCAL_PER_KG;
  const formula = tdee(p);
  if (!(observed > 1000 && observed < 6000)) {
    return {
      ok: false,
      loggedDays: intakes.length,
      weighIns: ws.length,
      needDays: MIN_DAYS,
      needWeighIns: 0,
    };
  }
  // Lean on the formula while there is little data; fully on the user's data from ~3 weeks of logging over ~3 weeks of weigh-ins.
  const dataWeight = Math.min(1, intakes.length / 21) * Math.min(1, span / 21);
  const blended = dataWeight * observed + (1 - dataWeight) * formula;
  return {
    ok: true,
    tdee: Math.round(blended / 10) * 10,
    observed: Math.round(observed),
    formula: Math.round(formula),
    avgIntake: Math.round(avgIntake),
    weeklyChangeKg: round(slope * 7, 2),
    loggedDays: intakes.length,
    weighIns: ws.length,
    spanDays: span,
    dataWeight: round(dataWeight, 2),
  };
}

/** Largest change to maintenance calories in one check-in, so targets move gradually. */
export const MAX_STEP = 250;

/** What the check-in would set: new maintenance (moved at most MAX_STEP) and the targets that follow from it. */
export function suggestTargets(
  p: Profile,
  est: Extract<Expenditure, { ok: true }>,
) {
  const current = maintenanceKcal(p);
  const maintenance =
    Math.round(
      Math.min(current + MAX_STEP, Math.max(current - MAX_STEP, est.tdee)) / 10,
    ) * 10;
  const targets = computeTargets({ ...p, adaptiveTdee: maintenance });
  return {
    maintenance,
    targets,
    change: targets.calories - p.targets.calories,
  };
}

export const checkInDue = (p: { lastCheckIn?: string }, today: string) =>
  !p.lastCheckIn ||
  differenceInCalendarDays(parseISO(today), parseISO(p.lastCheckIn)) >= 7;
