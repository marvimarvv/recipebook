// Prompts, JSON schemas and response checks for the Week menu and Day plan
// calls. Pure, so the prompts can be tested without Mistral.

import { MAIN_MEALS, calorieTargets, type MealSettings } from "@/lib/meals";
import type {
  DayPlanRequest,
  RawGeneratedRecipe,
  WeekMenuRequest,
} from "@/lib/generationApi";
import {
  INGREDIENT_UNITS,
  WEEKDAY_LABELS,
  type MenuDish,
  type UserPreferences,
  type WeekMenu,
  type WeekMenuDay,
} from "@/types";

export const SYSTEM_PROMPT =
  "You are a professional nutritionist and chef who plans precise, varied meals for one person.";

// ---------------------------------------------------------------------------
// Shared

function preferenceLines(preferences: UserPreferences): string[] {
  const lines: string[] = [];
  const list = (label: string, values: string[] | undefined) => {
    if (values && values.length > 0)
      lines.push(`${label}: ${values.join(", ")}`);
  };
  list("Preferred cuisines", preferences.cuisines);
  list("Dietary preferences", preferences.diets);
  list("Allergies to avoid", preferences.allergies);
  list("Liked foods", preferences.likes);
  list("Disliked foods", preferences.dislikes);
  lines.push(`Cooking level: ${preferences.cookingLevel}`);
  return lines;
}

/** "breakfast, lunch, dinner and 2 snacks" */
export function describeMeals(meals: MealSettings): string {
  const parts: string[] = MAIN_MEALS.filter((meal) => meals[meal]);
  if (meals.snacks && meals.snackCount > 0) {
    parts.push(
      `${meals.snackCount} ${meals.snackCount === 1 ? "snack" : "snacks"}`,
    );
  }
  return parts.length > 1
    ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
    : parts.join("");
}

const snackCountOf = (meals: MealSettings) =>
  meals.snacks ? meals.snackCount : 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------------------
// Week menu

const DISH_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string" },
    cuisine: { type: "string" },
    mainIngredient: { type: "string" },
  },
  required: ["name", "cuisine", "mainIngredient"],
  additionalProperties: false,
};

/** One field per Meal that is on, so every day has exactly those Meals. */
export function weekMenuSchema(meals: MealSettings): object {
  const mainMeals = MAIN_MEALS.filter((meal) => meals[meal]);
  const snackCount = snackCountOf(meals);
  const dayProperties: Record<string, object> = {
    day: { type: "string", enum: [...WEEKDAY_LABELS] },
  };
  for (const meal of mainMeals) dayProperties[meal] = DISH_SCHEMA;
  if (snackCount > 0) {
    dayProperties.snacks = {
      type: "array",
      items: DISH_SCHEMA,
      minItems: snackCount,
      maxItems: snackCount,
    };
  }
  return {
    type: "object",
    properties: {
      days: {
        type: "array",
        items: {
          type: "object",
          properties: dayProperties,
          required: Object.keys(dayProperties),
          additionalProperties: false,
        },
        minItems: WEEKDAY_LABELS.length,
        maxItems: WEEKDAY_LABELS.length,
      },
    },
    required: ["days"],
    additionalProperties: false,
  };
}

/** "breakfast about 400 kcal, ..., each snack about 200 kcal" */
function describeTargets(dailyCalories: number, meals: MealSettings): string {
  const targets = calorieTargets(dailyCalories, meals);
  const parts = MAIN_MEALS.filter((meal) => targets[meal]).map(
    (meal) => `${meal} about ${targets[meal]} kcal`,
  );
  if (targets.snack) parts.push(`each snack about ${targets.snack} kcal`);
  return parts.join(", ");
}

export function buildWeekMenuPrompt({
  preferences,
  nutritionSettings,
}: WeekMenuRequest): string {
  const hasCuisines = preferences.cuisines?.length > 0;
  const { meals, dailyCalories } = nutritionSettings;
  return `Plan the dishes for a full week (Monday to Sunday) for one person.

${preferenceLines(preferences).join("\n")}

Every day has: ${describeMeals(meals)}.
Portion sizes: ${describeTargets(dailyCalories, meals)}. Pick dishes whose usual single portion comes close to that size, so a 400 kcal breakfast is a real breakfast, not a bowl of soup, and a snack is more than a single piece of fruit.

Variety rules (the most important part):
- No dish twice in the week.
- Each main ingredient (salmon, chicken, chickpeas, tofu, beef, eggs, ...) at most twice in the whole week, and never twice on the same day. This includes liked foods: use each liked food on 2 days at most.
- ${hasCuisines ? "Rotate the preferred cuisines so each one appears on several days" : "Vary the cuisines across the week"}, and lunch and dinner of the same day use different cuisines.
- Respect allergies, dietary preferences and disliked foods strictly, including hidden ones (no peanuts in trail mix or satay when peanuts are an allergy).
- Snacks are small dishes: yogurt with fruit, nuts and fruit, a dip with vegetables, and the like.

For each day, give one dish per Meal and per Snack, with its cuisine and main ingredient.`;
}

function parseDish(value: unknown): MenuDish | undefined {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    !value.name.trim()
  ) {
    return undefined;
  }
  return {
    name: value.name.trim(),
    cuisine: typeof value.cuisine === "string" ? value.cuisine : "",
    mainIngredient:
      typeof value.mainIngredient === "string" ? value.mainIngredient : "",
  };
}

/** The Week menu's valid days, or null when none is usable. */
export function parseWeekMenu(
  value: unknown,
  meals: MealSettings,
): WeekMenu | null {
  if (!isRecord(value) || !Array.isArray(value.days)) return null;
  const snackCount = snackCountOf(meals);
  const days: WeekMenuDay[] = [];
  for (const raw of value.days) {
    if (!isRecord(raw) || typeof raw.day !== "string") continue;
    if (!(WEEKDAY_LABELS as readonly string[]).includes(raw.day)) continue;
    if (days.some((day) => day.day === raw.day)) continue;
    const day: WeekMenuDay = { day: raw.day, snacks: [] };
    for (const meal of MAIN_MEALS) {
      const dish = meals[meal] ? parseDish(raw[meal]) : undefined;
      if (dish) day[meal] = dish;
    }
    if (Array.isArray(raw.snacks)) {
      day.snacks = raw.snacks
        .map(parseDish)
        .filter((dish): dish is MenuDish => Boolean(dish))
        .slice(0, snackCount);
    }
    days.push(day);
  }
  return days.length > 0 ? { days } : null;
}

/** Dish names that appear more than once in the Week menu. */
export function repeatedDishes(menu: WeekMenu): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const day of menu.days) {
    const dishes = [
      ...MAIN_MEALS.map((meal) => day[meal]),
      ...day.snacks,
    ].filter((dish): dish is MenuDish => Boolean(dish));
    for (const { name } of dishes) {
      const key = name.trim().toLowerCase();
      if (seen.has(key)) repeated.add(name);
      seen.add(key);
    }
  }
  return [...repeated];
}

// ---------------------------------------------------------------------------
// Day plan

export const DAY_PLAN_SCHEMA = {
  type: "object",
  properties: {
    recipes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          meal: {
            type: "string",
            enum: ["breakfast", "lunch", "dinner", "snack"],
          },
          name: { type: "string" },
          description: { type: "string" },
          targetCalories: { type: "number" },
          ingredients: {
            type: "array",
            items: {
              type: "object",
              properties: {
                amount: { type: ["number", "null"] },
                unit: {
                  type: ["string", "null"],
                  enum: [...INGREDIENT_UNITS, null],
                },
                name: { type: "string" },
                calories: { type: "number" },
                protein: { type: "number" },
                carbs: { type: "number" },
                fat: { type: "number" },
              },
              required: [
                "amount",
                "unit",
                "name",
                "calories",
                "protein",
                "carbs",
                "fat",
              ],
              additionalProperties: false,
            },
          },
          instructions: { type: "array", items: { type: "string" } },
          prepTime: { type: "integer" },
          cookTime: { type: "integer" },
          tags: { type: "array", items: { type: "string" } },
        },
        required: [
          "meal",
          "name",
          "description",
          "targetCalories",
          "ingredients",
          "instructions",
          "prepTime",
          "cookTime",
          "tags",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["recipes"],
  additionalProperties: false,
};

function dishLine(
  meal: string,
  dish: MenuDish | undefined,
  target: number | undefined,
): string {
  const what = dish
    ? `"${dish.name}"${dish.cuisine || dish.mainIngredient ? ` (${[dish.cuisine, dish.mainIngredient].filter(Boolean).join(", ")})` : ""}`
    : "a dish of your choice";
  return `- ${meal}: ${what}, about ${target ?? "?"} kcal`;
}

export function buildDayPlanPrompt({
  preferences,
  nutritionSettings,
  options,
  dayLabel,
  dishes,
}: DayPlanRequest): string {
  const { meals, dailyCalories, proteinGoal, carbGoal, fatGoal } =
    nutritionSettings;
  const targets = calorieTargets(dailyCalories, meals);
  const lines: string[] = [];
  for (const meal of MAIN_MEALS) {
    if (meals[meal]) lines.push(dishLine(meal, dishes?.[meal], targets[meal]));
  }
  for (let i = 0; i < snackCountOf(meals); i++) {
    lines.push(dishLine("snack", dishes?.snacks[i], targets.snack));
  }

  return `Write the recipes for ${dayLabel} for one person: every recipe is one portion.

${preferenceLines(preferences).join("\n")}
Daily macro split: ${proteinGoal}% protein, ${carbGoal}% carbs, ${fatGoal}% fat.
Cooking time: ${options.cookingTime}. Difficulty: ${options.difficulty}.

Recipes and their calorie targets:
${lines.join("\n")}

Rules:
- Write each recipe's calorie target into "targetCalories", then choose ingredient amounts whose calories add up to that target (within 10%). Keep a running total while listing ingredients; the main ingredients (protein, starch, fat) carry most of the calories, so size them generously enough. Portions for an adult are larger than you might think: a 640 kcal dinner is a full plate.
- For every ingredient, give the calories and grams of protein, carbs and fat of exactly that amount, from standard nutrition tables (e.g. 20 g almonds = 116 kcal). The app adds these up and rescales the portion to the target itself, so report what the amounts really contain.
- Units: g or ml for anything weighed or poured, "piece" for countables, tsp/tbsp for spices and small amounts; amount and unit null only for "to taste".
- Respect allergies, dietary preferences and disliked foods strictly.
- "description": one short sentence. At most 10 ingredients, at most 6 short steps, at most 4 tags.`;
}

/** The recipes of a Day plan response, or null when there are none. */
export function parseDayRecipes(value: unknown): RawGeneratedRecipe[] | null {
  if (!isRecord(value) || !Array.isArray(value.recipes)) return null;
  const recipes = value.recipes.filter(
    (recipe): recipe is RawGeneratedRecipe =>
      isRecord(recipe) &&
      typeof recipe.name === "string" &&
      typeof recipe.meal === "string" &&
      Array.isArray(recipe.ingredients),
  );
  return recipes.length > 0 ? recipes : null;
}
