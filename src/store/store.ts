import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type {
  ActiveWorkout,
  ChatMessage, CoachLog,
  Exercise,
  Food,
  LogEntry,
  Meal,
  Profile,
  Routine,
  SavedMeal,
  Settings,
  WeekPlan,
  WeightEntry,
  Workout,
} from '../lib/types';
import { computeTargets, uid, normName, todayStr } from '../lib/utils';
import { withTargetHistory } from '../lib/energy';

const idbStorage: StateStorage = {
  getItem: async (name) => (await idbGet<string>(name)) ?? null,
  setItem: async (name, value) => idbSet(name, value),
  removeItem: async (name) => idbDel(name),
};

export const DEFAULT_PROFILE: Profile = {
  name: '',
  sex: 'male',
  age: 25,
  heightCm: 178,
  weightKg: 80,
  activity: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.45,
  units: 'imperial',
  targets: { calories: 2200, protein: 160, carbs: 220, fat: 70, fiber: 30, waterMl: 3000, sodium: 2300 },
  manualTargets: false,
  experience: 'intermediate',
  trainingDays: 4,
  equipment: 'Full commercial gym',
  cardioPrefs: 'Incline treadmill walk, stationary bike',
  notes: '',
  onboarded: false,
};

const DEFAULT_SETTINGS: Settings = {
  hevyApiKey: '',
  pushToHevy: false,
  restTimerSec: 120,
  aiConsent: false,
};

/** Collections that are synced to the cloud (each is one row per user). */
export const SYNC_KEYS = [
  'profile',
  'settings',
  'log',
  'customFoods',
  'recentFoods',
  'savedMeals',
  'water',
  'weights',
  'workouts',
  'routines',
  'customExercises',
  'hevyTemplates',
  'plans',
  'chat',
] as const;
export type SyncKey = (typeof SYNC_KEYS)[number];

export interface DataState {
  profile: Profile;
  settings: Settings;
  log: LogEntry[];
  customFoods: Food[];
  recentFoods: Food[];
  savedMeals: SavedMeal[];
  water: Record<string, number>;
  weights: WeightEntry[];
  workouts: Workout[];
  routines: Routine[];
  customExercises: Exercise[];
  hevyTemplates: Exercise[];
  plans: Record<string, WeekPlan>;
  chat: ChatMessage[];
}

interface State extends DataState {
  meta: Partial<Record<SyncKey, number>>; // last local change per collection
  active: ActiveWorkout | null;

  setProfile: (p: Partial<Profile>) => void;
  setSettings: (s: Partial<Settings>) => void;

  addEntry: (e: Omit<LogEntry, 'id' | 'createdAt'>) => void;
  updateEntry: (id: string, patch: Partial<LogEntry>) => void;
  removeEntry: (id: string) => void;
  copyMeal: (fromDate: string, fromMeal: Meal, toDate: string, toMeal: Meal) => number;
  saveCustomFood: (f: Food) => void;
  removeCustomFood: (id: string) => void;
  saveMeal: (m: SavedMeal) => void;
  removeSavedMeal: (id: string) => void;
  setWater: (date: string, ml: number) => void;
  addWeight: (w: WeightEntry) => void;
  removeWeight: (date: string) => void;

  saveWorkout: (w: Workout) => void;
  deleteWorkout: (id: string) => void;
  mergeWorkouts: (list: Workout[]) => { added: number; updated: number };
  startWorkout: (w: ActiveWorkout) => void;
  updateActive: (fn: (w: ActiveWorkout) => ActiveWorkout) => void;
  discardActive: () => void;

  saveRoutine: (r: Routine) => void;
  deleteRoutine: (id: string) => void;
  saveCustomExercise: (e: Exercise) => void;
  setHevyTemplates: (list: Exercise[]) => void;

  setPlan: (p: WeekPlan) => void;
  toggleSession: (weekStart: string, date: string, sessionId: string) => void;
  deletePlan: (weekStart: string) => void;

  addChat: (m: Omit<ChatMessage, 'id' | 'at'>) => void;
  updateCoachLog: (messageId: string, logId: string, patch: Partial<CoachLog>) => void;
  clearChat: () => void;

  /** Replace collections (used by cloud sync and backup import) without bumping change times. */
  applyRemote: (data: Partial<DataState>, meta?: Partial<Record<SyncKey, number>>) => void;
  resetAll: () => void;
}

const sortWorkouts = (list: Workout[]) => [...list].sort((a, b) => +new Date(b.start) - +new Date(a.start));

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const touch = (...keys: SyncKey[]) => {
        const now = Date.now();
        const meta = { ...get().meta };
        for (const k of keys) meta[k] = now;
        return meta;
      };
      const pushRecent = (food: Food) => {
        const key = normName(food.name + (food.brand || ''));
        const rest = get().recentFoods.filter((f) => normName(f.name + (f.brand || '')) !== key);
        return [food, ...rest].slice(0, 80);
      };

      return {
        profile: DEFAULT_PROFILE,
        settings: DEFAULT_SETTINGS,
        log: [],
        customFoods: [],
        recentFoods: [],
        savedMeals: [],
        water: {},
        weights: [],
        workouts: [],
        routines: [],
        customExercises: [],
        hevyTemplates: [],
        plans: {},
        chat: [],
        meta: {},
        active: null,

        setProfile: (p) =>
          set((s) => {
            let profile = { ...s.profile, ...p };
            if (!profile.manualTargets && !p.targets) profile.targets = computeTargets(profile);
            if (s.profile.onboarded) profile = withTargetHistory(s.profile, profile, todayStr());
            return { profile, meta: touch('profile') };
          }),
        setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p }, meta: touch('settings') })),

        addEntry: (e) =>
          set((s) => ({
            log: [...s.log, { ...e, id: uid(), createdAt: Date.now() }],
            recentFoods: pushRecent(e.food),
            meta: touch('log', 'recentFoods'),
          })),
        updateEntry: (id, patch) =>
          set((s) => ({ log: s.log.map((e) => (e.id === id ? { ...e, ...patch } : e)), meta: touch('log') })),
        removeEntry: (id) => set((s) => ({ log: s.log.filter((e) => e.id !== id), meta: touch('log') })),
        copyMeal: (fromDate, fromMeal, toDate, toMeal) => {
          const src = get().log.filter((e) => e.date === fromDate && e.meal === fromMeal);
          if (!src.length) return 0;
          const now = Date.now();
          set((s) => ({
            log: [...s.log, ...src.map((e, i) => ({ ...e, id: uid(), date: toDate, meal: toMeal, createdAt: now + i }))],
            meta: touch('log'),
          }));
          return src.length;
        },
        saveCustomFood: (f) =>
          set((s) => ({ customFoods: [f, ...s.customFoods.filter((x) => x.id !== f.id)], meta: touch('customFoods') })),
        removeCustomFood: (id) =>
          set((s) => ({ customFoods: s.customFoods.filter((x) => x.id !== id), meta: touch('customFoods') })),
        saveMeal: (m) => set((s) => ({ savedMeals: [m, ...s.savedMeals.filter((x) => x.id !== m.id)], meta: touch('savedMeals') })),
        removeSavedMeal: (id) => set((s) => ({ savedMeals: s.savedMeals.filter((x) => x.id !== id), meta: touch('savedMeals') })),
        setWater: (date, ml) => set((s) => ({ water: { ...s.water, [date]: Math.max(0, ml) }, meta: touch('water') })),
        addWeight: (w) =>
          set((s) => {
            const weights = [...s.weights.filter((x) => x.date !== w.date), w].sort((a, b) => a.date.localeCompare(b.date));
            const latest = weights[weights.length - 1];
            let profile = { ...s.profile, weightKg: latest.kg };
            if (!profile.manualTargets) profile.targets = computeTargets(profile);
            if (s.profile.onboarded) profile = withTargetHistory(s.profile, profile, todayStr());
            return { weights, profile, meta: touch('weights', 'profile') };
          }),
        removeWeight: (date) => set((s) => ({ weights: s.weights.filter((x) => x.date !== date), meta: touch('weights') })),

        saveWorkout: (w) =>
          set((s) => ({ workouts: sortWorkouts([w, ...s.workouts.filter((x) => x.id !== w.id)]), meta: touch('workouts') })),
        deleteWorkout: (id) => set((s) => ({ workouts: s.workouts.filter((x) => x.id !== id), meta: touch('workouts') })),
        mergeWorkouts: (list) => {
          let added = 0;
          let updated = 0;
          const byKey = new Map<string, Workout>();
          const keyOf = (w: Workout) => (w.hevyId ? `h:${w.hevyId}` : `t:${new Date(w.start).toISOString().slice(0, 16)}|${normName(w.title)}`);
          const altKey = (w: Workout) => `t:${new Date(w.start).toISOString().slice(0, 16)}|${normName(w.title)}`;
          for (const w of get().workouts) {
            byKey.set(keyOf(w), w);
            byKey.set(altKey(w), w);
          }
          const result = new Map(get().workouts.map((w) => [w.id, w]));
          for (const w of list) {
            const existing = byKey.get(keyOf(w)) || byKey.get(altKey(w));
            if (existing) {
              if (existing.source !== 'local' || w.hevyId) {
                result.set(existing.id, { ...w, id: existing.id });
                updated++;
              }
            } else {
              result.set(w.id, w);
              byKey.set(keyOf(w), w);
              byKey.set(altKey(w), w);
              added++;
            }
          }
          set({ workouts: sortWorkouts([...result.values()]), meta: touch('workouts') });
          return { added, updated };
        },
        startWorkout: (w) => set({ active: w }),
        updateActive: (fn) => set((s) => (s.active ? { active: fn(s.active) } : {})),
        discardActive: () => set({ active: null }),

        saveRoutine: (r) => set((s) => ({ routines: [r, ...s.routines.filter((x) => x.id !== r.id)], meta: touch('routines') })),
        deleteRoutine: (id) => set((s) => ({ routines: s.routines.filter((x) => x.id !== id), meta: touch('routines') })),
        saveCustomExercise: (e) =>
          set((s) => ({ customExercises: [e, ...s.customExercises.filter((x) => x.id !== e.id)], meta: touch('customExercises') })),
        setHevyTemplates: (list) => set({ hevyTemplates: list, meta: touch('hevyTemplates') }),

        setPlan: (p) => set((s) => ({ plans: { ...s.plans, [p.weekStart]: p }, meta: touch('plans') })),
        toggleSession: (weekStart, date, sessionId) =>
          set((s) => {
            const plan = s.plans[weekStart];
            if (!plan) return {};
            const days = plan.days.map((d) =>
              d.date !== date ? d : { ...d, sessions: d.sessions.map((x) => (x.id === sessionId ? { ...x, done: !x.done } : x)) },
            );
            return { plans: { ...s.plans, [weekStart]: { ...plan, days } }, meta: touch('plans') };
          }),
        deletePlan: (weekStart) =>
          set((s) => {
            const plans = { ...s.plans };
            delete plans[weekStart];
            return { plans, meta: touch('plans') };
          }),

        addChat: (m) => set((s) => ({ chat: [...s.chat, { ...m, id: uid(), at: Date.now() }].slice(-200), meta: touch('chat') })),
        clearChat: () => set({ chat: [], meta: touch('chat') }),
        updateCoachLog: (messageId, logId, patch) =>
          set((s) => ({
            chat: s.chat.map((c) => (c.id === messageId ? { ...c, logs: c.logs?.map((l) => (l.id === logId ? { ...l, ...patch } : l)) } : c)),
            meta: touch('chat'),
          })),

        applyRemote: (data, meta) => set((s) => ({ ...data, meta: { ...s.meta, ...(meta || {}) } })),
        resetAll: () =>
          set({
            profile: DEFAULT_PROFILE,
            settings: DEFAULT_SETTINGS,
            log: [],
            customFoods: [],
            recentFoods: [],
            savedMeals: [],
            water: {},
            weights: [],
            workouts: [],
            routines: [],
            customExercises: [],
            hevyTemplates: [],
            plans: {},
            chat: [],
            // mark everything changed so the (empty) state is what syncs
            meta: Object.fromEntries(SYNC_KEYS.map((k) => [k, Date.now()])),
            active: null,
          }),
      };
    },
    {
      name: 'locked-store',
      version: 1,
      storage: createJSONStorage(() => idbStorage),
    },
  ),
);

export const pickData = (s: DataState): DataState => {
  const out = {} as Record<string, unknown>;
  for (const k of SYNC_KEYS) out[k] = s[k];
  return out as unknown as DataState;
};
