import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekPlan } from "../../types";
import { buildGenerationSnapshot } from "../../hooks/useWeekPlanGeneration";

// The browser's localStorage, shared by every "session" of one test.
let storage: Map<string, string>;

// A fresh page load: a new store that rehydrates from `storage`.
async function openApp() {
  vi.resetModules();
  const { useStore } = await import("../useStore");
  await useStore.persist.rehydrate();
  return useStore;
}

const NO_NUTRITION = { calories: 0, protein: 0, carbs: 0, fat: 0 };

const WEEK: WeekPlan = {
  id: "week-1",
  weekStartDate: new Date(2026, 11, 7),
  days: [
    {
      id: "day-1",
      date: new Date(2026, 11, 7),
      meals: {},
      totalNutrition: NO_NUTRITION,
    },
  ],
  totalNutrition: NO_NUTRITION,
};

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("after a reload", () => {
  it("shows the last generated week again, with real dates", async () => {
    const before = await openApp();
    before.getState().setGenerationResult(WEEK, "snapshot");

    const { generation } = (await openApp()).getState();

    expect(generation).toMatchObject({
      status: "success",
      snapshot: "snapshot",
    });
    expect(generation.result?.weekStartDate).toEqual(new Date(2026, 11, 7));
    expect(generation.result?.days[0].date).toEqual(new Date(2026, 11, 7));
  });

  it("opens with the Recap closed and no generation running", async () => {
    const before = await openApp();
    before.getState().dispatchRecap("open");
    before.getState().startGeneration(7);

    const { recapPhase, generation } = (await openApp()).getState();

    expect(recapPhase).toBe("closed");
    expect(generation.status).toBe("idle");
  });
});

describe("users from before the onboarding wizard (storage version 0)", () => {
  // State saved by an old app version, which had no hasCompletedOnboarding.
  function saveOldState(preferences: { cuisines: string[] }) {
    storage.set(
      "recipebook-storage",
      JSON.stringify({
        state: {
          preferences: {
            diets: [],
            allergies: [],
            dislikes: [],
            likes: [],
            cookingLevel: "intermediate",
            mealFrequency: 3,
            ...preferences,
          },
        },
        version: 0,
      }),
    );
  }

  it("skip the wizard when they had already chosen something", async () => {
    saveOldState({ cuisines: ["Italian"] });

    const { hasCompletedOnboarding } = (await openApp()).getState();

    expect(hasCompletedOnboarding).toBe(true);
  });

  it("go through the wizard when they had chosen nothing", async () => {
    saveOldState({ cuisines: [] });

    const { hasCompletedOnboarding } = (await openApp()).getState();

    expect(hasCompletedOnboarding).toBe(false);
  });
});

describe("users from before the Week plan rename (storage version 1)", () => {
  const MEALS = {
    breakfast: true,
    lunch: true,
    dinner: false,
    snacks: true,
    snackCount: 1,
  };
  const NUTRITION_V1 = {
    dailyCalories: 1800,
    proteinGoal: 30,
    carbGoal: 40,
    fatGoal: 30,
    mealPlan: MEALS,
  };
  const PREFERENCES = {
    cuisines: ["Italian"],
    diets: [],
    allergies: [],
    dislikes: [],
    likes: [],
    cookingLevel: "intermediate",
    mealFrequency: 3,
  };
  const OPTIONS = { cookingTime: "medium", difficulty: "medium" };
  const DAY_V1 = {
    id: "day-1",
    date: "2026-12-07T00:00:00.000Z",
    meals: {
      lunch: [
        {
          id: "r1",
          name: "Grilled Chicken Quinoa Bowl",
          servings: 1,
          ingredients: ["150 g chicken breast", "1/2 cup cooked quinoa"],
          nutrition: NO_NUTRITION,
          mealType: "lunch",
        },
      ],
    },
    totalNutrition: NO_NUTRITION,
  };
  const WEEK_V1 = {
    id: "week-1",
    weekStartDate: "2026-12-07T00:00:00.000Z",
    days: [DAY_V1],
    totalNutrition: NO_NUTRITION,
  };

  beforeEach(() => {
    storage.set(
      "recipebook-storage",
      JSON.stringify({
        state: {
          hasCompletedOnboarding: true,
          preferences: PREFERENCES,
          nutritionSettings: NUTRITION_V1,
          generationOptions: OPTIONS,
          mealPlans: [],
          weekMealPlans: [WEEK_V1],
          lastGeneratedPlan: {
            result: WEEK_V1,
            snapshot: JSON.stringify({
              preferences: PREFERENCES,
              nutritionSettings: NUTRITION_V1,
              options: OPTIONS,
            }),
          },
        },
        version: 1,
      }),
    );
  });

  it("keep their Meals and Snacks under the new name", async () => {
    const { nutritionSettings } = (await openApp()).getState();

    expect(nutritionSettings.meals).toEqual(MEALS);
    expect(nutritionSettings).not.toHaveProperty("mealPlan");
  });

  it("keep their saved Week plans, with structured Ingredients", async () => {
    const { weekPlans } = (await openApp()).getState();

    expect(weekPlans).toHaveLength(1);
    const recipe = weekPlans[0].days[0].meals.lunch![0];
    expect(recipe.ingredients).toEqual([
      { amount: 150, unit: "g", name: "chicken breast" },
      { amount: null, unit: null, name: "1/2 cup cooked quinoa" },
    ]);
    expect(recipe).not.toHaveProperty("servings");
  });

  it("see their last generated week as up to date, not stale", async () => {
    const state = (await openApp()).getState();

    expect(state.generation.status).toBe("success");
    expect(
      state.generation.result?.days[0].meals.lunch![0].ingredients[0],
    ).toEqual({ amount: 150, unit: "g", name: "chicken breast" });
    expect(state.generation.snapshot).toBe(
      buildGenerationSnapshot(
        state.preferences,
        state.nutritionSettings,
        state.generationOptions,
      ),
    );
  });
});
