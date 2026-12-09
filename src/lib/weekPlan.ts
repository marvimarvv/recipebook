// Week plans as they come back out of localStorage, and the conversion of
// Week plans saved before Ingredients had an amount and a unit.

import type { DayPlan, Ingredient, IngredientUnit, WeekPlan } from "../types";

/** A Week plan as it comes back out of localStorage: JSON turns Dates into strings. */
export type StoredWeekPlan = Omit<WeekPlan, "weekStartDate" | "days"> & {
  weekStartDate: string | Date;
  days: (Omit<DayPlan, "date"> & { date: string | Date })[];
};

/** Turns the stored date strings of a Week plan back into Dates. */
export function reviveWeekPlan(plan: StoredWeekPlan): WeekPlan {
  return {
    ...plan,
    weekStartDate: new Date(plan.weekStartDate),
    days: plan.days.map((day) => ({ ...day, date: new Date(day.date) })),
  };
}

const UNIT_ALIASES: Record<string, IngredientUnit> = {
  g: "g",
  gram: "g",
  grams: "g",
  ml: "ml",
  tsp: "tsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
};

// Units old plans used that don't convert to ours without knowing the food.
const FOREIGN_UNITS =
  /^(cups?|oz|ounces?|lbs?|pounds?|kg|l|pinch(es)?|cloves?|slices?|cans?|handfuls?)$/i;

// "150 g chicken", "150g chicken", "1/2 cup granola", "2 eggs"
const LEADING_AMOUNT = /^(\d+(?:[.,]\d+)?|\d+\/\d+)\s*([a-zA-Z]+)?\s+(.+)$/;

function parseAmount(raw: string): number {
  if (!raw.includes("/")) return Number(raw.replace(",", "."));
  const [numerator, denominator] = raw.split("/").map(Number);
  return numerator / denominator;
}

/**
 * Turns an Ingredient saved as free text into an amount, a unit and a name.
 * A bare count ("2 eggs", "1 medium apple") becomes pieces. Text without a
 * leading number, or with a unit we don't use (cups, oz), stays in the name.
 */
export function parseLegacyIngredient(text: string): Ingredient {
  const name = text.trim();
  const match = LEADING_AMOUNT.exec(name);
  if (!match) return { amount: null, unit: null, name };

  const [, rawAmount, word, rest] = match;
  const amount = parseAmount(rawAmount);
  if (!Number.isFinite(amount)) return { amount: null, unit: null, name };
  if (!word) return { amount, unit: "piece", name: rest };

  const unit = UNIT_ALIASES[word.toLowerCase()];
  if (unit) return { amount, unit, name: rest };
  if (FOREIGN_UNITS.test(word)) return { amount: null, unit: null, name };
  return { amount, unit: "piece", name: `${word} ${rest}` };
}

/** Ingredients of a stored recipe, whichever format they were saved in. */
export function migrateIngredients(ingredients: unknown): Ingredient[] {
  if (!Array.isArray(ingredients)) return [];
  return ingredients.map((ingredient) =>
    typeof ingredient === "string"
      ? parseLegacyIngredient(ingredient)
      : (ingredient as Ingredient),
  );
}

type StoredMeals = Record<string, unknown>;

/**
 * The Meals of a Day plan saved before v2: Ingredients were free text and
 * recipes had a servings count (every recipe is one Portion now).
 */
export function migrateStoredMeals(meals: unknown): DayPlan["meals"] {
  if (typeof meals !== "object" || meals === null) return {};
  const migrated: StoredMeals = {};
  for (const [key, recipes] of Object.entries(meals as StoredMeals)) {
    if (!Array.isArray(recipes)) continue;
    migrated[key] = recipes.map((recipe) => {
      const copy = { ...(recipe as StoredMeals) };
      delete copy.servings;
      return { ...copy, ingredients: migrateIngredients(copy.ingredients) };
    });
  }
  return migrated as DayPlan["meals"];
}

/** Renames a key in place of the old one, keeping the key order. */
export function renameKey<T extends object>(
  object: T,
  from: string,
  to: string,
): T {
  if (!(from in object)) return object;
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => [
      key === from ? to : key,
      value,
    ]),
  ) as T;
}
