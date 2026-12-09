import { describe, expect, it } from "vitest";
import {
  migrateStoredMeals,
  parseLegacyIngredient,
  renameKey,
  reviveWeekPlan,
} from "../weekPlan";

describe("reviveWeekPlan", () => {
  it("turns the stored date strings back into Dates", () => {
    const nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    const stored = JSON.parse(
      JSON.stringify({
        id: "1",
        weekStartDate: new Date("2026-11-23T00:00:00Z"),
        days: [
          {
            id: "d1",
            date: new Date("2026-11-24T00:00:00Z"),
            meals: {},
            totalNutrition: nutrition,
          },
        ],
        totalNutrition: nutrition,
      }),
    );
    const plan = reviveWeekPlan(stored);
    expect(plan.weekStartDate).toEqual(new Date("2026-11-23T00:00:00Z"));
    expect(plan.days[0].date).toEqual(new Date("2026-11-24T00:00:00Z"));
    expect(plan.id).toBe("1");
  });
});

describe("parseLegacyIngredient", () => {
  it.each([
    [
      "150 g chicken breast",
      { amount: 150, unit: "g", name: "chicken breast" },
    ],
    ["150g chicken breast", { amount: 150, unit: "g", name: "chicken breast" }],
    ["200 ml milk", { amount: 200, unit: "ml", name: "milk" }],
    ["1 tbsp honey", { amount: 1, unit: "tbsp", name: "honey" }],
    ["2 teaspoons cumin", { amount: 2, unit: "tsp", name: "cumin" }],
    ["2 eggs", { amount: 2, unit: "piece", name: "eggs" }],
    ["1 medium apple", { amount: 1, unit: "piece", name: "medium apple" }],
  ])("reads %j", (text, expected) => {
    expect(parseLegacyIngredient(text)).toEqual(expected);
  });

  it.each(["1/2 cup granola", "Salt to taste", "1 cup Greek yogurt"])(
    "keeps %j in the name when it can't be converted",
    (text) => {
      expect(parseLegacyIngredient(text)).toEqual({
        amount: null,
        unit: null,
        name: text,
      });
    },
  );
});

describe("migrateStoredMeals", () => {
  it("converts free-text Ingredients and drops the servings count", () => {
    const meals = migrateStoredMeals({
      dinner: [
        { name: "Risotto", servings: 2, ingredients: ["80 g rice", "salt"] },
      ],
    });

    expect(meals.dinner?.[0]).toEqual({
      name: "Risotto",
      ingredients: [
        { amount: 80, unit: "g", name: "rice" },
        { amount: null, unit: null, name: "salt" },
      ],
    });
  });
});

describe("renameKey", () => {
  it("keeps the renamed key where the old one was", () => {
    expect(
      Object.keys(renameKey({ a: 1, mealPlan: 2, c: 3 }, "mealPlan", "meals")),
    ).toEqual(["a", "meals", "c"]);
  });
});
