import { describe, expect, it } from "vitest";
import type { NutritionSettings } from "../../types";
import { generateWeekPlan } from "../weekGeneration";

const SETTINGS: NutritionSettings = {
  dailyCalories: 2000,
  proteinGoal: 30,
  carbGoal: 40,
  fatGoal: 30,
  mealPlan: {
    breakfast: true,
    lunch: true,
    dinner: true,
    snacks: false,
    snackCount: 2,
  },
};

// Wednesday, 9 December 2026, mid-afternoon.
const WEDNESDAY = new Date(2026, 11, 9, 15, 30);

describe("generateWeekPlan", () => {
  it("plans Monday to Sunday of the week that contains today", async () => {
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
    });

    expect(plan.days.map((day) => day.date)).toEqual(
      [7, 8, 9, 10, 11, 12, 13].map((d) => new Date(2026, 11, d)),
    );
  });

  it("treats Sunday as the last day of the week, not the first", async () => {
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: new Date(2026, 11, 13, 20, 0),
    });

    expect(plan.weekStartDate).toEqual(new Date(2026, 11, 7));
  });

  it("uses the recipes Mistral returns for each day", async () => {
    const { plan, failedDays } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async (dayLabel) => ({
        meals: { dinner: [{ name: `${dayLabel} risotto` }] },
      }),
    });

    expect(plan.days.map((day) => day.meals.dinner?.[0].name)).toEqual([
      "Monday risotto",
      "Tuesday risotto",
      "Wednesday risotto",
      "Thursday risotto",
      "Friday risotto",
      "Saturday risotto",
      "Sunday risotto",
    ]);
    expect(failedDays).toEqual([]);
  });

  it("fills in a day Mistral fails with mock recipes and reports it", async () => {
    const { plan, failedDays } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async (dayLabel) => {
        if (dayLabel === "Tuesday") throw new Error("HTTP 500");
        return { meals: { dinner: [{ name: "Risotto" }] } };
      },
    });

    expect(plan.days.map((day) => day.meals.dinner?.[0].name)).toEqual([
      "Risotto",
      "Baked Salmon with Sweet Potato",
      "Risotto",
      "Risotto",
      "Risotto",
      "Risotto",
      "Risotto",
    ]);
    expect(failedDays).toEqual([{ day: "Tuesday", error: "HTTP 500" }]);
  });

  it("marks recipes under the snacks key Mistral is asked for as snacks", async () => {
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async () => ({ meals: { snacks: [{ name: "Hummus" }] } }),
    });

    expect(plan.days[0].meals.snacks?.[0]).toMatchObject({
      name: "Hummus",
      mealType: "snack",
    });
  });

  it("adds up each day's and the whole week's nutrition", async () => {
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async () => ({
        meals: {
          breakfast: [
            { nutrition: { calories: 400, protein: 20, carbs: 50, fat: 10 } },
          ],
          dinner: [
            { nutrition: { calories: 600, protein: 40, carbs: 60, fat: 20 } },
          ],
        },
      }),
    });

    expect(plan.days[0].totalNutrition).toEqual({
      calories: 1000,
      protein: 60,
      carbs: 110,
      fat: 30,
    });
    expect(plan.totalNutrition).toEqual({
      calories: 7000,
      protein: 420,
      carbs: 770,
      fat: 210,
    });
  });

  it("stops planning once it is aborted", async () => {
    const controller = new AbortController();
    const week = generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      signal: controller.signal,
      onDayDone: (daysDone) => {
        if (daysDone === 2) controller.abort();
      },
    });

    await expect(week).rejects.toMatchObject({ name: "AbortError" });
  });

  describe("mock days", () => {
    const LUNCH_DINNER_TWO_SNACKS: NutritionSettings = {
      ...SETTINGS,
      mealPlan: {
        breakfast: false,
        lunch: true,
        dinner: true,
        snacks: true,
        snackCount: 2,
      },
    };

    it("include only the chosen Meals and Snacks", async () => {
      const { plan } = await generateWeekPlan({
        nutritionSettings: LUNCH_DINNER_TWO_SNACKS,
        today: WEDNESDAY,
      });

      const { meals } = plan.days[0];
      expect(Object.keys(meals).sort()).toEqual(["dinner", "lunch", "snacks"]);
      expect(meals.snacks).toHaveLength(2);
    });

    it("split Daily calories evenly across all Meals and Snacks", async () => {
      const { plan } = await generateWeekPlan({
        nutritionSettings: LUNCH_DINNER_TWO_SNACKS,
        today: WEDNESDAY,
      });

      const { meals, totalNutrition } = plan.days[0];
      const calories = Object.values(meals).flatMap((recipes) =>
        (recipes ?? []).map((recipe) => recipe.nutrition.calories),
      );
      expect(calories).toEqual([500, 500, 500, 500]);
      expect(totalNutrition.calories).toBe(2000);
    });
  });
});
