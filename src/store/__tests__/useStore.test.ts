import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekMealPlan } from "../../types";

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

const WEEK: WeekMealPlan = {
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
