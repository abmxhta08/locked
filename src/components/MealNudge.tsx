import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import type { LogEntry, Meal } from '../lib/types';
import { MEALS } from '../lib/types';
import { useStore } from '../store/store';
import { Button, Card } from './ui';

/** Hour (local, decimal) after which a meal counts as missed. */
export const MEAL_DUE: Partial<Record<Meal, number>> = { breakfast: 10.5, lunch: 14.5, dinner: 20.5 };

/** The latest meal that's past due today and has nothing logged, if any. */
export function missedMeal(log: LogEntry[], today: string, now = new Date()): Meal | null {
  const h = now.getHours() + now.getMinutes() / 60;
  const logged = new Set(log.filter((e) => e.date === today).map((e) => e.meal));
  const due = (Object.keys(MEAL_DUE) as Meal[]).filter((m) => h >= MEAL_DUE[m]! && !logged.has(m));
  // Once a later meal is logged, an earlier gap was probably skipped on purpose.
  const laterLogged = (m: Meal) => MEALS.findIndex((x) => x.key === m) < Math.max(-1, ...[...logged].map((l) => MEALS.findIndex((x) => x.key === l)));
  const open = due.filter((m) => !laterLogged(m));
  return open.length ? open[open.length - 1] : null;
}

const dismissKey = (today: string, meal: Meal) => `nudge-dismissed:${today}:${meal}`;

export function MealNudge({ today }: { today: string }) {
  const nav = useNavigate();
  const log = useStore((s) => s.log);
  const enabled = useStore((s) => s.settings.mealNudges ?? true);
  const [, rerender] = useState(0);
  const meal = enabled && log.length > 0 ? missedMeal(log, today) : null;
  if (!meal || localStorage.getItem(dismissKey(today, meal))) return null;
  const label = MEALS.find((m) => m.key === meal)!.label;
  return (
    <Card className="flex items-center gap-3 py-3">
      <Bell className="size-5 shrink-0 text-carbs" />
      <div className="flex-1 font-medium">{label} not logged yet</div>
      <Button size="sm" onClick={() => nav(`/food?add=home&meal=${meal}`)}>
        Log {label.toLowerCase()}
      </Button>
      <button
        className="-m-1 p-1 text-muted"
        aria-label="Dismiss"
        onClick={() => {
          localStorage.setItem(dismissKey(today, meal), '1');
          rerender((n) => n + 1);
        }}
      >
        <X className="size-4" />
      </button>
    </Card>
  );
}
