import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format, subDays, startOfWeek, parseISO } from 'date-fns';
import { ChevronLeft } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, BarChart, Bar as RBar, ReferenceLine } from 'recharts';
import { useStore } from '../store/store';
import { dateStr, fmt, kgToDisplay, round, sumEntries, wUnit, workoutVolume } from '../lib/utils';
import { Card, IconButton, PageHeader, Segmented } from '../components/ui';
import { EnergyCard } from '../components/CheckIn';

const axis = { tick: { fill: '#8a93a3', fontSize: 11 }, tickLine: false, axisLine: false } as const;
const tip = { contentStyle: { background: '#14171c', border: '1px solid #262b33', borderRadius: 12 }, labelStyle: { color: '#8a93a3' } };

export default function Progress() {
  const [range, setRange] = useState<'30' | '90' | '365'>('90');
  const { weights, log, workouts, profile } = useStore();
  const u = profile.units;
  const days = Number(range);
  const since = dateStr(subDays(new Date(), days));

  const weightData = useMemo(() => {
    const pts = weights.filter((w) => w.date >= since);
    // 7-point moving average to smooth daily noise
    return pts.map((w, i) => {
      const win = pts.slice(Math.max(0, i - 6), i + 1);
      const avg = win.reduce((a, x) => a + x.kg, 0) / win.length;
      return { date: format(parseISO(w.date), 'MMM d'), weight: Number(kgToDisplay(w.kg, u)), trend: Number(kgToDisplay(avg, u)) };
    });
  }, [weights, since, u]);

  const calData = useMemo(() => {
    const n = Math.min(days, 60);
    return Array.from({ length: n }, (_, i) => {
      const d = dateStr(subDays(new Date(), n - 1 - i));
      const t = sumEntries(log.filter((e) => e.date === d));
      return { date: format(parseISO(d), 'MMM d'), calories: Math.round(t.calories || 0), protein: Math.round(t.protein || 0) };
    });
  }, [log, days]);
  const logged = calData.filter((d) => d.calories > 0);
  const avgCal = logged.length ? logged.reduce((a, d) => a + d.calories, 0) / logged.length : 0;
  const avgProt = logged.length ? logged.reduce((a, d) => a + d.protein, 0) / logged.length : 0;

  const weekly = useMemo(() => {
    const map = new Map<string, { volume: number; count: number }>();
    for (const w of workouts) {
      if (w.start.slice(0, 10) < since) continue;
      const k = dateStr(startOfWeek(new Date(w.start), { weekStartsOn: 1 }));
      const cur = map.get(k) || { volume: 0, count: 0 };
      cur.volume += workoutVolume(w);
      cur.count += 1;
      map.set(k, cur);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => ({ week: format(parseISO(k), 'MMM d'), volume: Math.round(Number(kgToDisplay(v.volume, u))), workouts: v.count }));
  }, [workouts, since, u]);

  const first = weightData[0];
  const last = weightData[weightData.length - 1];
  const change = first && last ? round(last.trend - first.trend, 1) : 0;

  return (
    <>
      <PageHeader
        title="Progress"
        right={
          <Link to="/">
            <IconButton aria-label="Back">
              <ChevronLeft className="size-5" />
            </IconButton>
          </Link>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: '30', label: '30 days' },
            { value: '90', label: '90 days' },
            { value: '365', label: '1 year' },
          ]}
        />
        <EnergyCard />
        <Card>
          <div className="mb-1 flex items-baseline justify-between">
            <div className="font-semibold">Body weight</div>
            {weightData.length > 1 && (
              <div className={change <= 0 ? 'text-sm text-cardio' : 'text-sm text-carbs'}>
                {change > 0 ? '+' : ''}
                {change} {wUnit(u)} trend
              </div>
            )}
          </div>
          {weightData.length > 1 ? (
            <div className="h-52">
              <ResponsiveContainer>
                <LineChart data={weightData}>
                  <CartesianGrid stroke="#262b33" vertical={false} />
                  <XAxis dataKey="date" {...axis} minTickGap={24} />
                  <YAxis {...axis} width={38} domain={['dataMin - 1', 'dataMax + 1']} />
                  <Tooltip {...tip} />
                  {profile.goalWeightKg && <ReferenceLine y={Number(kgToDisplay(profile.goalWeightKg, u))} stroke="#c8f560" strokeDasharray="4 4" />}
                  <Line dataKey="weight" stroke="#f472b6" strokeOpacity={0.5} dot={{ r: 2 }} strokeWidth={1} />
                  <Line dataKey="trend" stroke="#f472b6" dot={false} strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-muted">Log your weight a few times to see the trend.</div>
          )}
        </Card>

        <Card>
          <div className="mb-1 font-semibold">Calories</div>
          <div className="mb-2 text-sm text-muted">
            Avg {fmt(avgCal)} kcal · {fmt(avgProt)} g protein on logged days (target {profile.targets.calories} / {profile.targets.protein} g)
          </div>
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={calData}>
                <CartesianGrid stroke="#262b33" vertical={false} />
                <XAxis dataKey="date" {...axis} minTickGap={24} />
                <YAxis {...axis} width={38} />
                <Tooltip {...tip} cursor={{ fill: '#1c2027' }} />
                <ReferenceLine y={profile.targets.calories} stroke="#c8f560" strokeDasharray="4 4" />
                <RBar dataKey="calories" fill="#f5b860" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <div className="mb-1 font-semibold">Training volume per week</div>
          <div className="mb-2 text-sm text-muted">
            {weekly.reduce((a, w) => a + w.workouts, 0)} workouts in this period ({wUnit(u)} lifted, warm-ups excluded)
          </div>
          {weekly.length ? (
            <div className="h-48">
              <ResponsiveContainer>
                <BarChart data={weekly}>
                  <CartesianGrid stroke="#262b33" vertical={false} />
                  <XAxis dataKey="week" {...axis} minTickGap={16} />
                  <YAxis {...axis} width={44} />
                  <Tooltip {...tip} cursor={{ fill: '#1c2027' }} />
                  <RBar dataKey="volume" fill="#c8f560" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-muted">No workouts in this period.</div>
          )}
        </Card>
      </div>
    </>
  );
}
