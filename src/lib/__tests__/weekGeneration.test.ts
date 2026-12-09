import { describe, expect, it, vi } from "vitest";
import type { NutritionSettings, WeekMenu } from "../../types";
import type { RawDayPlan, RawGeneratedRecipe } from "../generationApi";
import { generateWeekPlan } from "../weekGeneration";

const SETTINGS: NutritionSettings = {
  dailyCalories: 2000,
  proteinGoal: 30,
  carbGoal: 40,
  fatGoal: 30,
  meals: {
    breakfast: false,
    lunch: false,
    dinner: true,
    snacks: false,
    snackCount: 2,
  },
};

// Wednesday, 9 December 2026, mid-afternoon.
const WEDNESDAY = new Date(2026, 11, 9, 15, 30);

// A dinner whose single Ingredient has `calories`.
function dinner(name: string, calories = 2000): RawGeneratedRecipe {
  return {
    meal: "dinner",
    name,
    description: "",
    ingredients: [
      {
        amount: 100,
        unit: "g",
        name: "rice",
        calories,
        protein: 10,
        carbs: 20,
        fat: 5,
      },
    ],
    instructions: [],
    prepTime: 5,
    cookTime: 10,
    tags: [],
  };
}

const day = (...recipes: RawGeneratedRecipe[]): RawDayPlan => ({ recipes });

describe("generateWeekPlan", () => {
  it("plans Monday to Sunday of the week that contains today", async () => {
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
    });

    expect(plan.days.map((d) => d.date)).toEqual(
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
      fetchDay: async (dayLabel) => day(dinner(`${dayLabel} risotto`)),
    });

    expect(plan.days.map((d) => d.meals.dinner?.[0].name)).toEqual([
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

  it("requests all seven Day plans at once, after the Week menu", async () => {
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));

    const week = generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchMenu: async () => {
        events.push("menu");
        return { days: [] };
      },
      fetchDay: async (dayLabel) => {
        events.push(dayLabel);
        await gate;
        return day(dinner("Risotto"));
      },
    });
    await vi.waitFor(() => expect(events).toHaveLength(8));
    release();
    await week;

    expect(events[0]).toBe("menu");
  });

  it("gives every Day plan its day of the Week menu", async () => {
    const menu: WeekMenu = {
      days: [
        {
          day: "Tuesday",
          dinner: {
            name: "Ramen",
            cuisine: "Japanese",
            mainIngredient: "pork",
          },
          snacks: [],
        },
      ],
    };
    const fetchDay = vi.fn(async () => day(dinner("Risotto")));

    await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchMenu: async () => menu,
      fetchDay,
    });

    expect(fetchDay).toHaveBeenCalledWith("Tuesday", menu.days[0]);
    expect(fetchDay).toHaveBeenCalledWith("Monday", null);
  });

  it("still plans the days when the Week menu fails", async () => {
    const fetchDay = vi.fn(async () => day(dinner("Risotto")));

    const { plan, failedDays, menuError } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchMenu: async () => {
        throw new Error("Mistral request timed out");
      },
      fetchDay,
    });

    expect(menuError).toBe("Mistral request timed out");
    expect(fetchDay).toHaveBeenCalledWith("Monday", null);
    expect(plan.days[0].meals.dinner?.[0].name).toBe("Risotto");
    expect(failedDays).toEqual([]);
  });

  it("fills in a day Mistral fails with a Mock day and reports it", async () => {
    const { plan, failedDays } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async (dayLabel) => {
        if (dayLabel === "Tuesday") throw new Error("HTTP 500");
        return day(dinner("Risotto"));
      },
    });

    expect(plan.days.map((d) => d.meals.dinner?.[0].name)).toEqual([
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

  describe("Portions", () => {
    it("scales each recipe to its Calories per meal", async () => {
      const { plan } = await generateWeekPlan({
        nutritionSettings: SETTINGS,
        today: WEDNESDAY,
        // 1500 kcal for a 2000 kcal dinner: needs 1.33x.
        fetchDay: async () => day(dinner("Risotto", 1500)),
      });

      const recipe = plan.days[0].meals.dinner![0];
      expect(recipe.ingredients[0].amount).toBe(135); // 100 g × 1.33, rounded
      expect(recipe.nutrition.calories).toBe(2025);
      expect(plan.days[0].totalNutrition.calories).toBe(2025);
    });

    it("asks again once for a day with a recipe too far off", async () => {
      const fetchDay = vi
        .fn()
        .mockResolvedValueOnce(day(dinner("Tiny risotto", 500)))
        .mockResolvedValue(day(dinner("Risotto", 1800)));

      const { plan } = await generateWeekPlan({
        nutritionSettings: { ...SETTINGS },
        today: WEDNESDAY,
        fetchDay: (dayLabel) =>
          dayLabel === "Monday"
            ? fetchDay()
            : Promise.resolve(day(dinner("Risotto"))),
      });

      expect(fetchDay).toHaveBeenCalledTimes(2);
      expect(plan.days[0].meals.dinner?.[0].name).toBe("Risotto");
      // 100 g × 1.11 rounds to 110 g, and the nutrition follows the amount.
      expect(plan.days[0].totalNutrition.calories).toBe(1980);
    });

    it("scales as far as allowed when the second answer is still off", async () => {
      const { plan } = await generateWeekPlan({
        nutritionSettings: SETTINGS,
        today: WEDNESDAY,
        fetchDay: async () => day(dinner("Tiny risotto", 500)),
      });

      const recipe = plan.days[0].meals.dinner![0];
      expect(recipe.ingredients[0].amount).toBe(150); // 100 g × 1.5
      expect(recipe.nutrition.calories).toBe(750);
    });

    it("asks again once when a Meal is missing", async () => {
      const fetchDay = vi
        .fn()
        .mockResolvedValueOnce(
          day({ ...dinner("Porridge"), meal: "breakfast" }),
        )
        .mockResolvedValue(day(dinner("Risotto")));

      const { plan } = await generateWeekPlan({
        nutritionSettings: SETTINGS,
        today: WEDNESDAY,
        fetchDay: (dayLabel) =>
          dayLabel === "Monday"
            ? fetchDay()
            : Promise.resolve(day(dinner("Risotto"))),
      });

      expect(fetchDay).toHaveBeenCalledTimes(2);
      expect(plan.days[0].meals).toEqual({
        dinner: [expect.objectContaining({ name: "Risotto" })],
      });
    });
  });

  it("makes a Mock day when neither answer has any of the Meals", async () => {
    const { plan, failedDays } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async () => day({ ...dinner("Porridge"), meal: "breakfast" }),
    });

    expect(plan.days[0].meals.dinner?.[0].name).toBe(
      "Baked Salmon with Sweet Potato",
    );
    expect(failedDays).toHaveLength(7);
    expect(failedDays[0]).toEqual({
      day: "Monday",
      error: "AI response has none of the Meals",
    });
  });

  it("sorts recipes into Meals and Snacks and drops extras", async () => {
    const snack = (name: string) => ({
      ...dinner(name, 200),
      meal: "snack" as const,
    });
    const { plan } = await generateWeekPlan({
      nutritionSettings: {
        ...SETTINGS,
        meals: { ...SETTINGS.meals, snacks: true, snackCount: 2 },
      },
      today: WEDNESDAY,
      fetchDay: async () =>
        day(
          dinner("Risotto", 1600),
          snack("Hummus"),
          snack("Apple"),
          snack("Nuts"),
        ),
    });

    expect(plan.days[0].meals.snacks?.map((r) => [r.name, r.mealType])).toEqual(
      [
        ["Hummus", "snack"],
        ["Apple", "snack"],
      ],
    );
  });

  it("gives Ingredients without a unit pieces, and none without an amount", async () => {
    const recipe = dinner("Omelette");
    recipe.ingredients = [
      { ...recipe.ingredients[0], amount: 2, unit: null, name: "eggs" },
      { ...recipe.ingredients[0], amount: null, unit: "g", name: "salt" },
    ];
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async () => day(recipe),
    });

    const [eggs, salt] = plan.days[0].meals.dinner![0].ingredients;
    expect(eggs).toMatchObject({ unit: "piece", name: "eggs" });
    expect(salt).toMatchObject({ amount: null, unit: null, name: "salt" });
  });

  it("adds up each day's and the whole week's nutrition", async () => {
    const { plan } = await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchDay: async () => day(dinner("Risotto")),
    });

    expect(plan.days[0].totalNutrition).toEqual({
      calories: 2000,
      protein: 10,
      carbs: 20,
      fat: 5,
    });
    expect(plan.totalNutrition).toEqual({
      calories: 14000,
      protein: 70,
      carbs: 140,
      fat: 35,
    });
  });

  it("reports the Week menu, then every finished day", async () => {
    const onMenuDone = vi.fn();
    const onDayDone = vi.fn();

    await generateWeekPlan({
      nutritionSettings: SETTINGS,
      today: WEDNESDAY,
      fetchMenu: async () => ({ days: [] }),
      fetchDay: async () => {
        expect(onMenuDone).toHaveBeenCalled();
        return day(dinner("Risotto"));
      },
      onMenuDone,
      onDayDone,
    });

    expect(onDayDone.mock.calls.map(([done]) => done)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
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

  describe("Mock days", () => {
    const LUNCH_DINNER_TWO_SNACKS: NutritionSettings = {
      ...SETTINGS,
      meals: {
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

    it("give every Meal and Snack its Calories per meal", async () => {
      const { plan } = await generateWeekPlan({
        nutritionSettings: LUNCH_DINNER_TWO_SNACKS,
        today: WEDNESDAY,
      });

      const { meals, totalNutrition } = plan.days[0];
      expect(meals.lunch?.[0].nutrition.calories).toBe(747);
      expect(meals.dinner?.[0].nutrition.calories).toBe(853);
      expect(meals.snacks?.map((r) => r.nutrition.calories)).toEqual([
        200, 200,
      ]);
      expect(totalNutrition.calories).toBe(2000);
    });
  });
});
