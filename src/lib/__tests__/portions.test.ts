import { describe, expect, it } from "vitest";
import type { GeneratedRecipe, Ingredient } from "../../types";
import { fitPortion, recipeNutrition, roundAmount } from "../portions";

function ingredient(
  amount: number | null,
  unit: Ingredient["unit"],
  name: string,
  calories: number,
): Ingredient {
  return {
    amount,
    unit,
    name,
    nutrition: {
      calories,
      protein: calories / 10,
      carbs: calories / 10,
      fat: 0,
    },
  };
}

function recipe(ingredients: Ingredient[]): GeneratedRecipe {
  return {
    id: "r1",
    name: "Chickpea Minestrone",
    description: "",
    ingredients,
    instructions: [],
    prepTime: 10,
    cookTime: 20,
    nutrition: recipeNutrition(ingredients),
    mealType: "dinner",
    tags: [],
  };
}

// 450 kcal, like the minestrone Mistral returned for a 640 kcal dinner.
const MINESTRONE = recipe([
  ingredient(80, "g", "chickpeas", 130),
  ingredient(50, "g", "ditalini pasta", 180),
  ingredient(1, "tbsp", "olive oil", 120),
  ingredient(1, "piece", "onion", 20),
  ingredient(null, null, "salt", 0),
]);

describe("recipeNutrition", () => {
  it("adds up the Ingredients", () => {
    expect(MINESTRONE.nutrition).toEqual({
      calories: 450,
      protein: 45,
      carbs: 45,
      fat: 0,
    });
  });
});

describe("roundAmount", () => {
  it("rounds to amounts a cook can measure", () => {
    expect(roundAmount(113.8, "g")).toBe(115);
    expect(roundAmount(7.4, "g")).toBe(7);
    expect(roundAmount(1.4, "piece")).toBe(1.5);
    expect(roundAmount(0.1, "piece")).toBe(0.5);
    expect(roundAmount(1.42, "tbsp")).toBe(1.5);
  });
});

describe("fitPortion", () => {
  it("scales amounts and nutrition to the target within rounding", () => {
    const { recipe: fitted, inRange } = fitPortion(MINESTRONE, 640);

    expect(inRange).toBe(true);
    expect(fitted.ingredients.map((i) => i.amount)).toEqual([
      115,
      70,
      1.5,
      1.5,
      null,
    ]);
    expect(fitted.nutrition.calories).toBeGreaterThan(600);
    expect(fitted.nutrition.calories).toBeLessThan(680);
    // Nutrition follows the rounded amounts, so the two always agree.
    expect(fitted.nutrition).toEqual(recipeNutrition(fitted.ingredients));
    // Ingredient nutrition is rounded to 0.1 without float noise.
    for (const { nutrition } of fitted.ingredients) {
      for (const value of Object.values(nutrition ?? {})) {
        expect(String(value)).toMatch(/^\d+(\.\d)?$/);
      }
    }
  });

  it("leaves a recipe that needs more than 1.5x unchanged and says so", () => {
    const fit = fitPortion(MINESTRONE, 800);

    expect(fit.inRange).toBe(false);
    expect(fit.factor).toBeCloseTo(1.78, 2);
    expect(fit.recipe).toBe(MINESTRONE);
  });

  it("scales only as far as the range allows when clamping", () => {
    const fit = fitPortion(MINESTRONE, 2000, { clamp: true });

    expect(fit.inRange).toBe(false);
    expect(fit.recipe.ingredients[0].amount).toBe(120); // 80 g × 1.5
  });

  it("can't fit a recipe without calories", () => {
    const empty = recipe([ingredient(null, null, "water", 0)]);
    expect(fitPortion(empty, 500)).toMatchObject({ inRange: false });
  });
});
