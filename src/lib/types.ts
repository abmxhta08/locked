export const NUTRIENTS = [
  { key: 'calories', label: 'Calories', unit: 'kcal', group: 'macro' },
  { key: 'protein', label: 'Protein', unit: 'g', group: 'macro' },
  { key: 'carbs', label: 'Carbs', unit: 'g', group: 'macro' },
  { key: 'fat', label: 'Fat', unit: 'g', group: 'macro' },
  { key: 'fiber', label: 'Fiber', unit: 'g', group: 'carb' },
  { key: 'sugar', label: 'Sugar', unit: 'g', group: 'carb' },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', group: 'fat' },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg', group: 'fat' },
  { key: 'sodium', label: 'Sodium', unit: 'mg', group: 'mineral' },
  { key: 'potassium', label: 'Potassium', unit: 'mg', group: 'mineral' },
  { key: 'calcium', label: 'Calcium', unit: 'mg', group: 'mineral' },
  { key: 'iron', label: 'Iron', unit: 'mg', group: 'mineral' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', group: 'mineral' },
  { key: 'vitA', label: 'Vitamin A', unit: 'µg', group: 'vitamin' },
  { key: 'vitC', label: 'Vitamin C', unit: 'mg', group: 'vitamin' },
  { key: 'vitD', label: 'Vitamin D', unit: 'µg', group: 'vitamin' },
  { key: 'vitB12', label: 'Vitamin B12', unit: 'µg', group: 'vitamin' },
] as const;

export type NutrientKey = (typeof NUTRIENTS)[number]['key'];
export type Nutrients = Partial<Record<NutrientKey, number>>;

/** unit is set on the built-in weight servings ("g" / "oz"), where qty is a weight. */
export type Serving = { label: string; grams: number; unit?: 'g' | 'oz' };

/** Where a food's numbers came from, shown to the user. */
export type SourceRef = { label: string; url?: string };

export type FoodSource = 'usda' | 'off' | 'ai' | 'custom' | 'quick' | 'recipe';

/** A food definition. Nutrients are per 100 g when per100g is set, otherwise per one "serving". */
export interface Food {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  source: FoodSource;
  per100g?: Nutrients;
  perServing?: Nutrients;
  servings: Serving[];
  sources?: SourceRef[];
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export const MEALS: { key: Meal; label: string }[] = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'snacks', label: 'Snacks' },
];

export interface LogEntry {
  id: string;
  date: string; // yyyy-MM-dd
  meal: Meal;
  food: Food;
  servingIdx: number;
  qty: number;
  createdAt: number;
}

export interface SavedMeal {
  id: string;
  name: string;
  items: { food: Food; servingIdx: number; qty: number }[];
}

export type Sex = 'male' | 'female';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type Goal = 'lose' | 'maintain' | 'gain' | 'recomp';
export type Units = 'imperial' | 'metric';

export interface Targets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  waterMl: number;
  sodium: number;
}

export interface Profile {
  name: string;
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  goalWeightKg?: number;
  activity: Activity;
  goal: Goal;
  rateKgPerWeek: number; // for lose/gain
  units: Units;
  targets: Targets;
  manualTargets: boolean;
  experience: 'beginner' | 'intermediate' | 'advanced';
  trainingDays: number;
  equipment: string; // free text, e.g. "Full gym", "Dumbbells at home"
  cardioPrefs: string; // e.g. "Incline walk, cycling"
  notes: string; // injuries, schedule, food preferences
  onboarded: boolean;
}

export type SetType = 'warmup' | 'normal' | 'failure' | 'dropset';

export interface WorkoutSet {
  type: SetType;
  weightKg?: number | null;
  reps?: number | null;
  rpe?: number | null;
  durationSec?: number | null;
  distanceM?: number | null;
  done?: boolean;
}

export interface WorkoutExercise {
  name: string;
  exerciseId?: string;
  hevyTemplateId?: string;
  notes?: string;
  supersetId?: number | null;
  restSec?: number;
  sets: WorkoutSet[];
}

export interface Workout {
  id: string;
  title: string;
  start: string; // ISO
  end: string; // ISO
  notes?: string;
  exercises: WorkoutExercise[];
  source: 'local' | 'hevy' | 'csv';
  hevyId?: string;
}

export interface ActiveWorkout extends Workout {
  routineId?: string;
}

export interface RoutineExercise {
  name: string;
  exerciseId?: string;
  hevyTemplateId?: string;
  sets: number;
  reps: string; // "8-10"
  restSec: number;
  notes?: string;
}

export interface Routine {
  id: string;
  name: string;
  exercises: RoutineExercise[];
  hevyId?: string;
}

export type ExerciseType = 'weight_reps' | 'reps_only' | 'duration' | 'distance_duration' | 'weighted_bodyweight';

export interface Exercise {
  id: string;
  name: string;
  muscle: string;
  equipment: string;
  type: ExerciseType;
  hevyTemplateId?: string;
  custom?: boolean;
}

export type SessionKind = 'strength' | 'cardio' | 'mobility' | 'rest' | 'sport';

export interface PlanSession {
  id: string;
  kind: SessionKind;
  title: string;
  durationMin?: number;
  time?: string;
  intensity?: string;
  details?: string;
  cardio?: { modality?: string; zone?: string; targetHr?: string };
  exercises?: { name: string; sets: number; reps: string; restSec?: number; notes?: string }[];
  done?: boolean;
}

export interface PlanDay {
  date: string;
  focus: string;
  sessions: PlanSession[];
}

export interface WeekPlan {
  weekStart: string;
  createdAt: number;
  summary: string;
  request?: string;
  nutrition?: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber?: number;
    waterMl?: number;
    notes?: string;
    sampleDay?: { meal: string; idea: string; calories?: number; protein?: number }[];
  };
  days: PlanDay[];
}

export interface WeightEntry {
  date: string;
  kg: number;
  bodyFat?: number;
  waistCm?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  at: number;
}

export interface Settings {
  hevyApiKey: string;
  hevyLastSync?: number;
  pushToHevy: boolean;
  restTimerSec: number;
  aiConsent: boolean;
  /** Amount the water +/- buttons add, in ml. Default 250 ml (8 oz in imperial). */
  waterStepMl?: number;
}
