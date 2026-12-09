"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  UserPreferences,
  NutritionSettings,
  DayPlan,
  WeekPlan,
  ToastMessage,
  DEFAULT_MACRO_SPLIT,
} from "@/types";
import type { GenerationOptions } from "@/lib/generationApi";
import { nextRecapPhase, type RecapEvent, type RecapPhase } from "@/lib/recap";
import {
  migrateStoredMeals,
  renameKey,
  reviveWeekPlan,
  type StoredWeekPlan,
} from "@/lib/weekPlan";

export type GenerationStatus = "idle" | "generating" | "success" | "error";
// A Week plan is generated in two stages: the Week menu, then the Day plans.
export type GenerationStage = "menu" | "days";

export interface GenerationState {
  status: GenerationStatus;
  stage: GenerationStage;
  currentDay: number; // number of Day plans finished so far (0-7)
  totalDays: number;
  result: WeekPlan | null;
  error: string | null;
  // JSON snapshot of the preferences/nutrition/options used to produce `result`,
  // used to detect when the displayed plan is stale relative to current settings.
  snapshot: string | null;
}

// The most recently generated week, kept in localStorage so it survives a
// reload. Each new generation replaces it.
export interface LastGeneratedPlan {
  result: WeekPlan;
  snapshot: string;
}

const defaultGenerationState: GenerationState = {
  status: "idle",
  stage: "menu",
  currentDay: 0,
  totalDays: 7,
  result: null,
  error: null,
  snapshot: null,
};

interface AppState {
  // Onboarding
  hasCompletedOnboarding: boolean;
  completeOnboarding: () => void;
  restartOnboarding: () => void;

  // User Preferences
  preferences: UserPreferences;
  setPreferences: (
    preferences: UserPreferences | ((prev: UserPreferences) => UserPreferences),
  ) => void;

  // Nutrition Settings
  nutritionSettings: NutritionSettings;
  setNutritionSettings: (
    settings:
      NutritionSettings | ((prev: NutritionSettings) => NutritionSettings),
  ) => void;

  // Generation Options
  generationOptions: GenerationOptions;
  setGenerationOptions: (options: GenerationOptions) => void;

  // Day plans (legacy single days, kept for backwards compatibility)
  dayPlans: DayPlan[];
  addDayPlan: (dayPlan: DayPlan) => void;
  updateDayPlan: (id: string, dayPlan: Partial<DayPlan>) => void;
  deleteDayPlan: (id: string) => void;

  // Saved Week plans
  weekPlans: WeekPlan[];
  addWeekPlan: (weekPlan: WeekPlan) => void;
  deleteWeekPlan: (id: string) => void;

  // Week plan generation (shared between the onboarding wizard and the
  // Generate tab so progress/results survive the wizard handoff)
  generation: GenerationState;
  lastGeneratedPlan: LastGeneratedPlan | null;
  startGeneration: (totalDays: number) => void;
  setMenuDone: () => void;
  setGenerationProgress: (currentDay: number) => void;
  setGenerationResult: (result: WeekPlan, snapshot: string) => void;
  setGenerationError: (error: string) => void;
  resetGeneration: () => void;

  // Recap (the overview the week is generated from at the end of the
  // wizard). Read by the background shapes too, which rise into it.
  recapPhase: RecapPhase;
  dispatchRecap: (event: RecapEvent) => void;

  // Toast Messages
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, "id">) => void;
  removeToast: (id: string) => void;

  // Reset
  reset: () => void;
}

const defaultPreferences: UserPreferences = {
  cuisines: [],
  diets: [],
  allergies: [],
  dislikes: [],
  likes: [],
  cookingLevel: "intermediate",
  mealFrequency: 3,
};

const defaultNutritionSettings: NutritionSettings = {
  dailyCalories: 2000,
  ...DEFAULT_MACRO_SPLIT,
  meals: {
    breakfast: true,
    lunch: true,
    dinner: true,
    snacks: false,
    snackCount: 2,
  },
};

const defaultGenerationOptions: GenerationOptions = {
  cookingTime: "medium",
  difficulty: "medium",
};

// Shapes of persisted data as it comes back out of localStorage: zustand's
// persist middleware round-trips state through JSON, so Date fields are
// deserialized as strings (or may be absent entirely on very old versions).
type PersistedDayPlan = Omit<DayPlan, "date"> & { date?: string | Date };
type PersistedWeekPlan = Omit<WeekPlan, "weekStartDate" | "days"> & {
  weekStartDate?: string | Date;
  days?: PersistedDayPlan[];
};
interface PersistedAppState {
  hasCompletedOnboarding?: boolean;
  preferences?: UserPreferences;
  nutritionSettings?: NutritionSettings;
  dayPlans?: PersistedDayPlan[];
  weekPlans?: PersistedWeekPlan[];
  lastGeneratedPlan?: { result: StoredWeekPlan; snapshot: string } | null;
}
// The names storage versions 0 and 1 used, before the Week plan rename.
interface LegacyPersistedState {
  mealPlans?: PersistedDayPlan[];
  weekMealPlans?: PersistedWeekPlan[];
}

// The snapshot is the JSON of the settings a Week plan was generated with;
// rename the Meals key in it too, so the restored plan isn't shown as stale.
function migrateSnapshot(snapshot: string): string {
  try {
    const parsed = JSON.parse(snapshot);
    if (parsed?.nutritionSettings) {
      parsed.nutritionSettings = renameKey(
        parsed.nutritionSettings,
        "mealPlan",
        "meals",
      );
    }
    return JSON.stringify(parsed);
  } catch {
    return snapshot;
  }
}

const migrateDay = <T extends { meals?: unknown }>(day: T): T => ({
  ...day,
  meals: migrateStoredMeals(day.meals),
});

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Onboarding
      hasCompletedOnboarding: false,
      completeOnboarding: () => set({ hasCompletedOnboarding: true }),
      restartOnboarding: () =>
        set({
          hasCompletedOnboarding: false,
          generation: defaultGenerationState,
        }),

      // User Preferences
      preferences: defaultPreferences,
      setPreferences: (
        preferences:
          UserPreferences | ((prev: UserPreferences) => UserPreferences),
      ) =>
        set({
          preferences:
            typeof preferences === "function"
              ? preferences(get().preferences)
              : preferences,
        }),

      // Nutrition Settings
      nutritionSettings: defaultNutritionSettings,
      setNutritionSettings: (
        settings:
          NutritionSettings | ((prev: NutritionSettings) => NutritionSettings),
      ) =>
        set({
          nutritionSettings:
            typeof settings === "function"
              ? settings(get().nutritionSettings)
              : settings,
        }),

      // Generation Options
      generationOptions: defaultGenerationOptions,
      setGenerationOptions: (options: GenerationOptions) =>
        set({ generationOptions: options }),

      // Day plans
      dayPlans: [] as DayPlan[],
      addDayPlan: (dayPlan: DayPlan) =>
        set((state) => ({ dayPlans: [...state.dayPlans, dayPlan] })),
      updateDayPlan: (id: string, updates: Partial<DayPlan>) =>
        set((state) => ({
          dayPlans: state.dayPlans.map((dayPlan) =>
            dayPlan.id === id ? { ...dayPlan, ...updates } : dayPlan,
          ),
        })),
      deleteDayPlan: (id: string) =>
        set((state) => ({
          dayPlans: state.dayPlans.filter((dayPlan) => dayPlan.id !== id),
        })),

      // Saved Week plans
      weekPlans: [] as WeekPlan[],
      addWeekPlan: (weekPlan: WeekPlan) =>
        set((state) => ({ weekPlans: [...state.weekPlans, weekPlan] })),
      deleteWeekPlan: (id: string) =>
        set((state) => ({
          weekPlans: state.weekPlans.filter((weekPlan) => weekPlan.id !== id),
        })),

      // Week plan generation. Only the last finished plan is persisted
      // (lastGeneratedPlan); progress and errors reset each session.
      generation: defaultGenerationState,
      lastGeneratedPlan: null,
      startGeneration: (totalDays: number) =>
        set({
          generation: {
            ...defaultGenerationState,
            status: "generating",
            totalDays,
          },
        }),
      setMenuDone: () =>
        set((state) => ({
          generation: { ...state.generation, stage: "days" },
        })),
      setGenerationProgress: (currentDay: number) =>
        set((state) => ({
          generation: { ...state.generation, currentDay },
        })),
      setGenerationResult: (result: WeekPlan, snapshot: string) =>
        set((state) => ({
          lastGeneratedPlan: { result, snapshot },
          generation: {
            ...state.generation,
            status: "success",
            stage: "days",
            result,
            snapshot,
            error: null,
            currentDay: state.generation.totalDays,
          },
        })),
      setGenerationError: (error: string) =>
        set((state) => ({
          generation: { ...state.generation, status: "error", error },
        })),
      resetGeneration: () => set({ generation: defaultGenerationState }),

      // Recap (not persisted - always starts closed)
      recapPhase: "closed",
      dispatchRecap: (event: RecapEvent) =>
        set((state) => ({
          recapPhase: nextRecapPhase(state.recapPhase, event),
        })),

      // Toast Messages
      toasts: [] as ToastMessage[],
      addToast: (toast: Omit<ToastMessage, "id">) =>
        set((state) => ({
          toasts: [...state.toasts, { ...toast, id: Date.now().toString() }],
        })),
      removeToast: (id: string) =>
        set((state) => ({
          toasts: state.toasts.filter((toast) => toast.id !== id),
        })),

      // Reset
      reset: () =>
        set({
          hasCompletedOnboarding: false,
          preferences: defaultPreferences,
          nutritionSettings: defaultNutritionSettings,
          generationOptions: defaultGenerationOptions,
          dayPlans: [] as DayPlan[],
          weekPlans: [] as WeekPlan[],
          generation: defaultGenerationState,
          lastGeneratedPlan: null,
          recapPhase: "closed",
          toasts: [] as ToastMessage[],
        }),
    }),
    {
      name: "recipebook-storage",
      version: 2,
      partialize: (state) => ({
        hasCompletedOnboarding: state.hasCompletedOnboarding,
        preferences: state.preferences,
        nutritionSettings: state.nutritionSettings,
        generationOptions: state.generationOptions,
        dayPlans: state.dayPlans,
        weekPlans: state.weekPlans,
        lastGeneratedPlan: state.lastGeneratedPlan,
      }),
      // Show the last generated plan again after a reload. merge runs on
      // every rehydration (migrate only on version changes), so the plan's
      // Date fields are revived here.
      merge: (persistedState, currentState) => {
        const { lastGeneratedPlan, ...rest } = (persistedState ??
          {}) as PersistedAppState;
        const merged = { ...currentState, ...rest } as AppState;
        if (!lastGeneratedPlan?.result) return merged;
        const plan = {
          result: reviveWeekPlan(lastGeneratedPlan.result),
          snapshot: lastGeneratedPlan.snapshot,
        };
        return {
          ...merged,
          lastGeneratedPlan: plan,
          generation: {
            ...defaultGenerationState,
            status: "success",
            stage: "days",
            currentDay: defaultGenerationState.totalDays,
            ...plan,
          },
        };
      },
      // Bring older storage up to date: v2 renamed "meal plan" to Day plan /
      // Week plan / meals and gave Ingredients an amount and a unit. Also
      // revive Date fields (zustand persist round-trips through JSON, so
      // Dates come back as strings) and mark pre-existing users as already
      // onboarded so they aren't forced through the setup wizard.
      migrate: (persistedState, version) => {
        const state = (persistedState ?? {}) as PersistedAppState &
          LegacyPersistedState;

        if (version < 2) {
          if (state.mealPlans) state.dayPlans = state.mealPlans;
          if (state.weekMealPlans) state.weekPlans = state.weekMealPlans;
          delete state.mealPlans;
          delete state.weekMealPlans;
          if (state.nutritionSettings) {
            state.nutritionSettings = renameKey(
              state.nutritionSettings,
              "mealPlan",
              "meals",
            );
          }
          if (state.lastGeneratedPlan?.result) {
            state.lastGeneratedPlan = {
              result: {
                ...state.lastGeneratedPlan.result,
                days: (state.lastGeneratedPlan.result.days ?? []).map(
                  migrateDay,
                ),
              },
              snapshot: migrateSnapshot(state.lastGeneratedPlan.snapshot),
            };
          }
        }

        if (Array.isArray(state.dayPlans)) {
          state.dayPlans = state.dayPlans.map((dayPlan) => ({
            ...(version < 2 ? migrateDay(dayPlan) : dayPlan),
            date: dayPlan.date ? new Date(dayPlan.date) : new Date(),
          }));
        }
        if (Array.isArray(state.weekPlans)) {
          state.weekPlans = state.weekPlans.map((weekPlan) => ({
            ...weekPlan,
            weekStartDate: weekPlan.weekStartDate
              ? new Date(weekPlan.weekStartDate)
              : new Date(),
            days: Array.isArray(weekPlan.days)
              ? weekPlan.days.map((day) => ({
                  ...(version < 2 ? migrateDay(day) : day),
                  date: day.date ? new Date(day.date) : new Date(),
                }))
              : [],
          }));
        }

        if (version < 1 && state.hasCompletedOnboarding === undefined) {
          const hasExistingData =
            (Array.isArray(state.dayPlans) && state.dayPlans.length > 0) ||
            (Array.isArray(state.weekPlans) && state.weekPlans.length > 0) ||
            (state.preferences &&
              [
                ...(state.preferences.cuisines ?? []),
                ...(state.preferences.diets ?? []),
                ...(state.preferences.allergies ?? []),
              ].length > 0);
          state.hasCompletedOnboarding = Boolean(hasExistingData);
        }

        // Fields still missing (e.g. generationOptions) come from the
        // defaults when merge spreads this over the current state.
        return state as unknown as AppState;
      },
    },
  ),
);

// Selectors for better performance
export const usePreferences = () => useStore((state) => state.preferences);
export const useNutritionSettings = () =>
  useStore((state) => state.nutritionSettings);
export const useDayPlans = () => useStore((state) => state.dayPlans);
export const useWeekPlans = () => useStore((state) => state.weekPlans);
export const useToasts = () => useStore((state) => state.toasts);

export const useAddToast = () => useStore((state) => state.addToast);
export const useRemoveToast = () => useStore((state) => state.removeToast);
