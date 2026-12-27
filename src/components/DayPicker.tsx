import { useMemo, useState } from "react";
import { addDays, format, parseISO, subDays } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { LogEntry, Targets } from "../lib/types";
import {
  cn,
  dateStr,
  fmt,
  sumEntries,
  todayStr,
  weekDates,
  weekStartStr,
} from "../lib/utils";
import { Bar, Button, IconButton, Ring, Sheet } from "./ui";

export const isDateStr = (s: string | null): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseISO(s).getTime());

export function dayLabel(date: string, long = false) {
  const today = todayStr();
  if (date === today) return "Today";
  if (date === dateStr(subDays(new Date(), 1))) return "Yesterday";
  return format(parseISO(date), long ? "EEEE, MMM d" : "EEE, MMM d");
}

/** Calories per date for every logged day. */
export function useDailyCalories(log: LogEntry[]) {
  return useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of log)
      m[e.date] = (m[e.date] || 0) + (sumEntries([e]).calories || 0);
    return m;
  }, [log]);
}

/** Prev / next arrows around a date label that opens the phone's date picker. */
export function DateNav({
  date,
  onChange,
}: {
  date: string;
  onChange: (d: string) => void;
}) {
  return (
    <div className="flex items-center">
      <IconButton
        onClick={() => onChange(dateStr(subDays(parseISO(date), 1)))}
        aria-label="Previous day"
      >
        <ChevronLeft className="size-5" />
      </IconButton>
      <label className="relative min-w-24 cursor-pointer text-center text-sm font-medium">
        <span className={cn(date !== todayStr() && "text-accent")}>
          {dayLabel(date)}
        </span>
        <input
          type="date"
          aria-label="Pick a day"
          value={date}
          onChange={(e) =>
            isDateStr(e.target.value) && onChange(e.target.value)
          }
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      <IconButton
        onClick={() => onChange(dateStr(addDays(parseISO(date), 1)))}
        aria-label="Next day"
      >
        <ChevronRight className="size-5" />
      </IconButton>
    </div>
  );
}

/** Mon–Sun strip for the week containing `date`, with a calorie ring per day. */
export function WeekStrip({
  date,
  onChange,
  calories,
  targetFor,
}: {
  date: string;
  onChange: (d: string) => void;
  calories: Record<string, number>;
  targetFor: (d: string) => number;
}) {
  const days = weekDates(weekStartStr(parseISO(date)));
  const today = todayStr();
  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map((d) => {
        const kcal = calories[d] || 0;
        const sel = d === date;
        const future = d > today;
        return (
          <button
            key={d}
            onClick={() => onChange(d)}
            aria-label={`${format(parseISO(d), "EEEE, MMM d")}${kcal ? `, ${Math.round(kcal)} kcal` : ""}`}
            aria-current={sel ? "date" : undefined}
            className={cn(
              "flex flex-col items-center gap-1 rounded-xl py-1.5",
              sel
                ? "bg-surface-2 ring-1 ring-accent/60"
                : "active:bg-surface-2",
              future && "opacity-40",
            )}
          >
            <span
              className={cn(
                "text-[11px]",
                d === today ? "font-semibold text-accent" : "text-muted",
              )}
            >
              {format(parseISO(d), "EEEEE")}
            </span>
            <Ring value={kcal} max={targetFor(d)} size={34} stroke={3.5}>
              <span className={cn("text-xs tabular-nums", sel && "font-bold")}>
                {format(parseISO(d), "d")}
              </span>
            </Ring>
          </button>
        );
      })}
    </div>
  );
}

/** Every logged day, newest first, with totals against targets. */
export function HistorySheet({
  open,
  onClose,
  log,
  water,
  targetsFor,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  log: LogEntry[];
  water: Record<string, number>;
  targetsFor: (d: string) => Targets;
  onPick: (d: string) => void;
}) {
  const targets = targetsFor(todayStr());
  const [limit, setLimit] = useState(30);
  const days = useMemo(() => {
    const byDate = new Map<string, LogEntry[]>();
    for (const e of log) byDate.set(e.date, [...(byDate.get(e.date) || []), e]);
    for (const [d, ml] of Object.entries(water))
      if (ml > 0 && !byDate.has(d)) byDate.set(d, []);
    return [...byDate.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([d, es]) => ({ date: d, n: sumEntries(es), count: es.length }));
  }, [log, water]);
  const logged = days.filter((d) => d.count > 0);
  const last7 = logged.filter(
    (d) => d.date > dateStr(subDays(new Date(), 7)) && d.date <= todayStr(),
  );
  const avg = (k: "calories" | "protein") =>
    last7.length
      ? last7.reduce((a, d) => a + (d.n[k] || 0), 0) / last7.length
      : 0;

  return (
    <Sheet open={open} onClose={onClose} title="Nutrition history" full>
      <div className="flex flex-col gap-3">
        {last7.length > 0 && (
          <div className="rounded-xl bg-surface-2 p-3 text-sm">
            <div className="text-muted">
              Last 7 days average ({last7.length} logged)
            </div>
            <div className="mt-0.5 font-semibold tabular-nums">
              {fmt(avg("calories"))} kcal · {fmt(avg("protein"))} g protein
              <span className="font-normal text-muted">
                {" "}
                / {targets.calories} · {targets.protein} g
              </span>
            </div>
          </div>
        )}
        {!days.length && (
          <div className="py-10 text-center text-sm text-muted">
            No logged days yet.
          </div>
        )}
        {days.slice(0, limit).map(({ date: d, n, count }) => {
          const t = targetsFor(d);
          return (
            <button
              key={d}
              onClick={() => {
                onPick(d);
                onClose();
              }}
              className="flex flex-col gap-1.5 border-b border-line/60 pb-3 text-left"
            >
              <div className="flex items-baseline justify-between">
                <span className="font-medium">{dayLabel(d, true)}</span>
                <span className="text-sm tabular-nums">
                  <b>{fmt(n.calories || 0)}</b>{" "}
                  <span className="text-muted">/ {t.calories} kcal</span>
                </span>
              </div>
              <Bar value={n.calories || 0} max={t.calories} />
              <div className="flex justify-between text-xs text-muted tabular-nums">
                <span>
                  P {fmt(n.protein || 0)}/{t.protein} · C {fmt(n.carbs || 0)}/
                  {t.carbs} · F {fmt(n.fat || 0)}/{t.fat}
                </span>
                <span>
                  {count} item{count === 1 ? "" : "s"}
                  {water[d] ? " · water" : ""}
                </span>
              </div>
            </button>
          );
        })}
        {days.length > limit && (
          <Button variant="secondary" onClick={() => setLimit(limit + 60)}>
            Show older days
          </Button>
        )}
      </div>
    </Sheet>
  );
}
