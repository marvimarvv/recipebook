// Pure helpers for the Meals and Snacks of a Day plan: which are on, and the
// Calories per meal of each.

import type { NutritionSettings } from "../types";

export type MealSettings = NutritionSettings["meals"];
export type MainMeal = "breakfast" | "lunch" | "dinner";

export const MAIN_MEALS: readonly MainMeal[] = ["breakfast", "lunch", "dinner"];
export const MAX_SNACKS = 5;

// Calories per meal: each Snack gets SNACK_SHARE of Daily calories, and the
// Meals that are on share the rest in these proportions.
export const SNACK_SHARE = 0.1;
export const MEAL_WEIGHTS: Record<MainMeal, number> = {
  breakfast: 25,
  lunch: 35,
  dinner: 40,
};

/** Main meals plus snacks (when enabled) - what "meals per day" derives from. */
export function countDailyMeals(meals: MealSettings): number {
  const mainMeals = MAIN_MEALS.filter((meal) => meals[meal]).length;
  return mainMeals + (meals.snacks ? meals.snackCount : 0);
}

/** The Calories per meal of each Meal that is on, and of every Snack. */
export interface CalorieTargets {
  breakfast?: number;
  lunch?: number;
  dinner?: number;
  /** Per Snack; only set while Snacks are on. */
  snack?: number;
}

export function calorieTargets(
  dailyCalories: number,
  meals: MealSettings,
): CalorieTargets {
  const snackCount = meals.snacks ? meals.snackCount : 0;
  const mainMeals = MAIN_MEALS.filter((meal) => meals[meal]);
  const targets: CalorieTargets = {};

  if (mainMeals.length === 0) {
    // Can't happen through the UI (one Meal always stays on); split evenly.
    if (snackCount > 0) targets.snack = Math.round(dailyCalories / snackCount);
    return targets;
  }

  const snackCalories = dailyCalories * SNACK_SHARE;
  const mealCalories = dailyCalories - snackCalories * snackCount;
  const weightSum = mainMeals.reduce(
    (sum, meal) => sum + MEAL_WEIGHTS[meal],
    0,
  );
  for (const meal of mainMeals) {
    targets[meal] = Math.round((mealCalories * MEAL_WEIGHTS[meal]) / weightSum);
  }
  if (snackCount > 0) targets.snack = Math.round(snackCalories);
  return targets;
}

/** At least one main meal must stay on, so the last active one is locked. */
export function canToggleOffMeal(meals: MealSettings, meal: MainMeal): boolean {
  return !meals[meal] || MAIN_MEALS.some((m) => m !== meal && meals[m]);
}
