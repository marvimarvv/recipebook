// Fits a recipe's Portion to its Calories per meal by scaling every
// Ingredient amount, and its nutrition with it. A recipe's nutrition is the
// sum of its Ingredients, so scaled amounts and nutrition always agree.

import type {
  GeneratedRecipe,
  Ingredient,
  IngredientUnit,
  Nutrition,
} from "../types";

// How far a recipe may be scaled before it stops being the dish the model
// wrote. Measured dinners needed ~1.45x to reach their target.
export const MIN_SCALE = 0.67;
export const MAX_SCALE = 1.5;

const ZERO: Nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0 };

export function sumNutrition(items: Nutrition[]): Nutrition {
  return items.reduce(
    (total, item) => ({
      calories: total.calories + item.calories,
      protein: total.protein + item.protein,
      carbs: total.carbs + item.carbs,
      fat: total.fat + item.fat,
    }),
    ZERO,
  );
}

function mapNutrition(
  nutrition: Nutrition,
  fn: (value: number) => number,
): Nutrition {
  return {
    calories: fn(nutrition.calories),
    protein: fn(nutrition.protein),
    carbs: fn(nutrition.carbs),
    fat: fn(nutrition.fat),
  };
}

// Rounds to a multiple of `step`; dividing by 1/step avoids float noise
// like 247.20000000000002 for steps below 1.
const roundTo = (step: number) => (value: number) =>
  step < 1
    ? Math.round(value * (1 / step)) / (1 / step)
    : Math.round(value / step) * step;

/** Whole kcal and grams, as shown on a recipe. */
export const roundNutrition = (nutrition: Nutrition) =>
  mapNutrition(nutrition, Math.round);

/** A recipe's nutrition: the sum of its Ingredients. */
export function recipeNutrition(ingredients: Ingredient[]): Nutrition {
  return roundNutrition(
    sumNutrition(ingredients.map((ingredient) => ingredient.nutrition ?? ZERO)),
  );
}

/** Amounts a cook can measure: 5 g steps (1 g below 10 g), ½ pieces, ¼ spoons. */
export function roundAmount(amount: number, unit: IngredientUnit): number {
  switch (unit) {
    case "g":
    case "ml":
      return amount < 10 ? Math.max(1, Math.round(amount)) : roundTo(5)(amount);
    case "piece":
      return Math.max(0.5, roundTo(0.5)(amount));
    case "tsp":
    case "tbsp":
      return Math.max(0.25, roundTo(0.25)(amount));
  }
}

function scaleIngredient(ingredient: Ingredient, factor: number): Ingredient {
  const { amount, unit, nutrition } = ingredient;
  if (amount === null || unit === null || amount <= 0) return ingredient;
  const scaled = roundAmount(amount * factor, unit);
  // Scale nutrition by the rounded amount, so the two stay in step.
  const ratio = scaled / amount;
  return {
    ...ingredient,
    amount: scaled,
    nutrition:
      nutrition &&
      mapNutrition(nutrition, (value) => roundTo(0.1)(value * ratio)),
  };
}

export interface PortionFit {
  recipe: GeneratedRecipe;
  /** Target calories / the recipe's calories, before clamping. */
  factor: number;
  inRange: boolean;
}

/**
 * Scales the recipe to `targetCalories` when that needs a factor within
 * MIN_SCALE–MAX_SCALE. Outside it, the recipe comes back unchanged with
 * `inRange: false`, unless `clamp` scales it as far as the range allows.
 */
export function fitPortion(
  recipe: GeneratedRecipe,
  targetCalories: number,
  { clamp = false }: { clamp?: boolean } = {},
): PortionFit {
  const calories = recipe.nutrition.calories;
  if (calories <= 0) return { recipe, factor: Infinity, inRange: false };

  const factor = targetCalories / calories;
  const inRange = factor >= MIN_SCALE && factor <= MAX_SCALE;
  if (!inRange && !clamp) return { recipe, factor, inRange };

  const applied = Math.min(MAX_SCALE, Math.max(MIN_SCALE, factor));
  const ingredients = recipe.ingredients.map((ingredient) =>
    scaleIngredient(ingredient, applied),
  );
  const hasIngredientNutrition = ingredients.some((i) => i.nutrition);
  const nutrition = hasIngredientNutrition
    ? recipeNutrition(ingredients)
    : roundNutrition(mapNutrition(recipe.nutrition, (v) => v * applied));

  return { recipe: { ...recipe, ingredients, nutrition }, factor, inRange };
}
