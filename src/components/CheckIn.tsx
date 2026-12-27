import { useMemo } from "react";
import { Activity, X } from "lucide-react";
import { useStore } from "../store/store";
import {
  checkInDue,
  estimateExpenditure,
  suggestTargets,
  type Expenditure,
} from "../lib/energy";
import {
  fmt,
  KG_PER_LB,
  maintenanceKcal,
  round,
  tdee,
  todayStr,
} from "../lib/utils";
import { Button, Card, toast } from "./ui";

function useExpenditure(): Expenditure {
  const profile = useStore((s) => s.profile);
  const log = useStore((s) => s.log);
  const weights = useStore((s) => s.weights);
  return useMemo(
    () => estimateExpenditure(profile, log, weights, todayStr()),
    [profile, log, weights],
  );
}

const rateText = (kgPerWeek: number, imperial: boolean) => {
  const v = imperial ? kgPerWeek / KG_PER_LB : kgPerWeek;
  const unit = imperial ? "lb" : "kg";
  if (Math.abs(v) < 0.05) return `steady`;
  return `${v > 0 ? "+" : "−"}${round(Math.abs(v), 1)} ${unit}/week`;
};

const goalText = (goal: string, rate: number, imperial: boolean) => {
  const amt = `${round(imperial ? rate / KG_PER_LB : rate, 1)} ${imperial ? "lb" : "kg"}/week`;
  return goal === "lose"
    ? `lose ${amt}`
    : goal === "gain"
      ? `gain ${amt}`
      : goal === "recomp"
        ? "recomp"
        : "maintain";
};

function Stats({
  est,
  imperial,
}: {
  est: Extract<Expenditure, { ok: true }>;
  imperial: boolean;
}) {
  const rows: [string, string][] = [
    ["Average eaten", `${fmt(est.avgIntake)} kcal/day`],
    ["Weight trend", rateText(est.weeklyChangeKg, imperial)],
    ["Estimated burn", `${fmt(est.tdee)} kcal/day`],
  ];
  return (
    <div className="flex flex-col gap-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between">
          <span className="text-muted">{k}</span>
          <span className="font-medium tabular-nums">{v}</span>
        </div>
      ))}
      <div className="text-xs text-muted">
        From {est.loggedDays} logged days and {est.weighIns} weigh-ins
        {est.dataWeight < 1
          ? `, blended with the formula (${fmt(est.formula)}) until there's more data`
          : ""}
      </div>
    </div>
  );
}

function useApply() {
  const { setProfile, setSettings } = useStore();
  return (maintenance: number, calories: number) => {
    setProfile({ adaptiveTdee: maintenance, manualTargets: false });
    setSettings({ lastCheckIn: todayStr() });
    toast(`Target set to ${fmt(calories)} kcal`, "success");
  };
}

/** Weekly check-in on Today. Shows only when a week has passed and there's enough data. */
export function CheckInCard() {
  const est = useExpenditure();
  const profile = useStore((s) => s.profile);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const apply = useApply();
  if (!est.ok || !checkInDue(settings, todayStr())) return null;
  const sug = suggestTargets(profile, est);
  const imperial = profile.units === "imperial";
  const skip = () => setSettings({ lastCheckIn: todayStr() });
  return (
    <Card className="border-accent/40">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold">
          <Activity className="size-4 text-accent" /> Weekly check-in
        </div>
        <button
          onClick={skip}
          className="-m-2 p-2 text-muted"
          aria-label="Skip this week"
        >
          <X className="size-4" />
        </button>
      </div>
      <Stats est={est} imperial={imperial} />
      <div className="mt-3 rounded-xl bg-surface-2 p-3 text-sm">
        Goal: {goalText(profile.goal, profile.rateKgPerWeek, imperial)}.{" "}
        {Math.abs(sug.change) < 20 ? (
          <>
            Your target of <b>{fmt(profile.targets.calories)} kcal</b> is on
            track.
          </>
        ) : (
          <>
            Suggested target <b>{fmt(sug.targets.calories)} kcal</b> (now{" "}
            {fmt(profile.targets.calories)}).
          </>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        {Math.abs(sug.change) < 20 ? (
          <Button
            className="flex-1"
            onClick={() => apply(sug.maintenance, sug.targets.calories)}
          >
            Done
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={skip}>
              Keep
            </Button>
            <Button
              className="flex-1"
              onClick={() => apply(sug.maintenance, sug.targets.calories)}
            >
              Update to {fmt(sug.targets.calories)} kcal
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

/** Always-on energy card on Progress: estimate, or what's still needed. */
export function EnergyCard() {
  const est = useExpenditure();
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const apply = useApply();
  const imperial = profile.units === "imperial";
  return (
    <Card>
      <div className="mb-3 flex items-center gap-2 font-semibold">
        <Activity className="size-4 text-accent" /> Energy
      </div>
      {est.ok ? (
        <>
          <Stats est={est} imperial={imperial} />
          {(() => {
            const sug = suggestTargets(profile, est);
            return Math.abs(sug.change) >= 20 ? (
              <Button
                className="mt-3 w-full"
                onClick={() => apply(sug.maintenance, sug.targets.calories)}
              >
                Update target to {fmt(sug.targets.calories)} kcal
              </Button>
            ) : null;
          })()}
        </>
      ) : (
        <div className="text-sm text-muted">
          Needs{" "}
          {[
            est.needDays &&
              `${est.needDays} more fully logged day${est.needDays === 1 ? "" : "s"}`,
            est.needWeighIns &&
              `${est.needWeighIns} more weigh-in${est.needWeighIns === 1 ? "" : "s"}`,
          ]
            .filter(Boolean)
            .join(" and ") || "a bit more data"}{" "}
          over at least 10 days.
        </div>
      )}
      <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-3 text-sm">
        <span className="text-muted">Maintenance used</span>
        <span className="tabular-nums">
          {fmt(maintenanceKcal(profile))} kcal{" "}
          {profile.adaptiveTdee ? "(measured)" : "(formula)"}
        </span>
      </div>
      {profile.adaptiveTdee ? (
        <button
          className="mt-1 text-sm text-accent"
          onClick={() => setProfile({ adaptiveTdee: undefined })}
        >
          Use formula ({fmt(tdee(profile))} kcal) instead
        </button>
      ) : null}
    </Card>
  );
}
