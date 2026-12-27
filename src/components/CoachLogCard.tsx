import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Check, Utensils } from 'lucide-react';
import type { CoachLog, Meal } from '../lib/types';
import { MEALS } from '../lib/types';
import { ai } from '../lib/api';
import { fmt, todayStr, uid } from '../lib/utils';
import { useStore } from '../store/store';
import { AiResults } from './AddFood';
import { dayLabel, isDateStr } from './DayPicker';
import { Button, Select, Spinner, errMsg } from './ui';

const LOG_RE = /<<<LOG\s*(\{[\s\S]*?\})\s*>>>/g;
const MEAL_KEYS = MEALS.map((m) => m.key);

function mealForNow(): Meal {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return h < 10.5 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks';
}

/** Pull the coach's log blocks out of its reply. */
export function splitCoachReply(reply: string): { text: string; logs: CoachLog[] } {
  const logs: CoachLog[] = [];
  const text = reply
    .replace(LOG_RE, (_, body: string) => {
      try {
        const o = JSON.parse(body) as { meal?: string; date?: string; foods?: string };
        const foods = String(o.foods || '').trim();
        if (foods) {
          logs.push({
            id: uid(),
            meal: MEAL_KEYS.includes(o.meal as Meal) ? (o.meal as Meal) : mealForNow(),
            date: isDateStr(o.date ?? null) && o.date! <= todayStr() ? o.date! : todayStr(),
            foods,
            status: 'pending',
          });
        }
      } catch {
        /* ignore a malformed block */
      }
      return '';
    })
    .replace(/<<<LOG[\s\S]*$/, '') // an unfinished block at the end
    .trim();
  return { text, logs };
}

const inFlight = new Set<string>();

/** Card under a coach message: looks the foods up (USDA-grounded) and logs them on one tap. */
export function CoachLogCard({ messageId, log }: { messageId: string; log: CoachLog }) {
  const update = useStore((s) => s.updateCoachLog);

  useEffect(() => {
    if (log.status !== 'pending' || inFlight.has(log.id)) return;
    inFlight.add(log.id);
    ai.parseFood(log.foods)
      .then((r) => {
        if (!r.items?.length) throw new Error("Couldn't find those foods.");
        update(messageId, log.id, { status: 'ready', items: r.items, error: undefined });
      })
      .catch((e) => update(messageId, log.id, { status: 'error', error: errMsg(e) }))
      .finally(() => inFlight.delete(log.id));
  }, [log.status, log.id, log.foods, messageId, update]);

  const mealLabel = MEALS.find((m) => m.key === log.meal)?.label;
  const dayLink = log.date === todayStr() ? '/food' : `/food?date=${log.date}`;

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-xl border border-line bg-bg p-2.5 text-sm">
      <div className="flex items-center gap-2">
        <Utensils className="size-4 shrink-0 text-accent" />
        {log.status === 'logged' ? (
          <span className="flex-1">
            Logged {fmt(log.loggedKcal)} kcal to {mealLabel}, {dayLabel(log.date).toLowerCase()}
          </span>
        ) : (
          <>
            <Select value={log.meal} onChange={(e) => update(messageId, log.id, { meal: e.target.value as Meal })} className="min-h-9 flex-1 py-1 text-sm" aria-label="Meal">
              {MEALS.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </Select>
            <span className="shrink-0 text-muted">{dayLabel(log.date)}</span>
          </>
        )}
        {log.status === 'logged' && (
          <Link to={dayLink} className="flex items-center gap-1 font-medium text-accent">
            <Check className="size-4" /> View
          </Link>
        )}
      </div>
      {log.status === 'pending' && (
        <div className="flex items-center gap-2 py-2 text-muted">
          <Spinner /> Looking up {log.foods}
        </div>
      )}
      {log.status === 'error' && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-danger">{log.error}</span>
          <Button size="sm" variant="secondary" onClick={() => update(messageId, log.id, { status: 'pending' })}>
            Retry
          </Button>
        </div>
      )}
      {log.status === 'ready' && log.items && (
        <AiResults
          compact
          result={{ items: log.items as never }}
          date={log.date}
          meal={log.meal}
          onLog={(foods) => {
            const st = useStore.getState();
            let kcal = 0;
            for (const f of foods) {
              st.addEntry({ date: log.date, meal: log.meal, food: f.food, servingIdx: f.servingIdx, qty: f.qty });
              kcal += f.kcal;
            }
            update(messageId, log.id, { status: 'logged', loggedKcal: Math.round(kcal), items: undefined });
          }}
        />
      )}
    </div>
  );
}
