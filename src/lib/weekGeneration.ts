// Builds a Week plan: first the Week menu (every dish of the week, planned
// together so none repeat), then the seven Day plans in parallel, each given
// its day of the menu. Every recipe's Portion is fitted to its Calories per
// meal; a Day plan with a recipe too far off, or a Meal missing, is asked for
// once more. A day that still fails becomes a Mock day.
// Kept free of React and the store so it can be unit tested in isolation;
// useWeekPlanGeneration wires it to the store and the toasts.
// See docs/adr/0001-week-menu-then-parallel-day-plans.md.

import {
  INGREDIENT_UNITS,
  WEEKDAY_LABELS,
  type DayPlan,
  type GeneratedRecipe,
  type Ingredient,
  type IngredientUnit,
  type Nutrition,
  type NutritionSettings,
  type WeekMenu,
  type WeekMenuDay,
  type WeekPlan,
} from "../types";
import type { RawDayPlan, RawGeneratedRecipe } from "./generationApi";
import {
  MAIN_MEALS,
  calorieTargets,
  type CalorieTargets,
  type MealSettings,
} from "./meals";
import {
  fitPortion,
  recipeNutrition,
  roundNutrition,
  sumNutrition,
} from "./portions";

export interface FailedDay {
  day: string;
  error: string;
}

export interface WeekGeneration {
  plan: WeekPlan;
  // Days that became Mock days because Mistral failed for them.
  failedDays: FailedDay[];
  // Why the Week menu failed, if it did; the days then ran without it.
  menuError?: string;
}

type Meals = DayPlan["meals"];
type MealType = GeneratedRecipe["mealType"];

export const DAYS_PER_WEEK = 7;

export async function generateWeekPlan({
  nutritionSettings,
  today,
  fetchMenu,
  fetchDay,
  signal,
  onMenuDone,
  onDayDone,
}: {
  nutritionSettings: NutritionSettings;
  today: Date;
  // Asks Mistral for the Week menu. Only used together with fetchDay.
  fetchMenu?: () => Promise<WeekMenu>;
  // Asks Mistral for one Day plan. Leave it out to build Mock days only.
  fetchDay?: (
    dayLabel: string,
    dishes: WeekMenuDay | null,
  ) => Promise<RawDayPlan>;
  signal?: AbortSignal;
  // Called once the Week menu is done (or skipped).
  onMenuDone?: () => void;
  // Called with the number of finished days after each day, in any order.
  onDayDone?: (daysDone: number) => void;
}): Promise<WeekGeneration> {
  signal?.throwIfAborted();
  const weekStartDate = startOfWeek(today);
  const { meals: mealSettings, dailyCalories } = nutritionSettings;
  const targets = calorieTargets(dailyCalories, mealSettings);

  let menu: WeekMenu | null = null;
  let menuError: string | undefined;
  if (fetchDay && fetchMenu) {
    try {
      menu = await fetchMenu();
    } catch (error) {
      menuError = errorMessage(error);
    }
  }
  signal?.throwIfAborted();
  onMenuDone?.();

  const failedDays: FailedDay[] = [];
  let daysDone = 0;

  const days = await Promise.all(
    WEEKDAY_LABELS.map(async (dayLabel, index): Promise<DayPlan> => {
      let meals: Meals;
      if (fetchDay) {
        const dishes = menu?.days.find((day) => day.day === dayLabel) ?? null;
        try {
          meals = await fetchFittedDay(
            () => fetchDay(dayLabel, dishes),
            mealSettings,
            targets,
          );
        } catch (error) {
          failedDays.push({ day: dayLabel, error: errorMessage(error) });
          meals = buildMockDay(nutritionSettings, index);
        }
      } else {
        meals = buildMockDay(nutritionSettings, index);
      }

      if (!signal?.aborted) onDayDone?.(++daysDone);

      const dayDate = addDays(weekStartDate, index);
      return {
        id: `${dayDate.getTime()}`,
        date: dayDate,
        meals,
        totalNutrition: roundNutrition(
          sumNutrition(
            Object.values(meals).flatMap((recipes) =>
              (recipes ?? []).map((recipe) => recipe.nutrition),
            ),
          ),
        ),
      };
    }),
  );
  signal?.throwIfAborted();

  const weekdayIndex = (day: string) =>
    (WEEKDAY_LABELS as readonly string[]).indexOf(day);
  failedDays.sort((a, b) => weekdayIndex(a.day) - weekdayIndex(b.day));

  return {
    plan: {
      id: Date.now().toString(),
      weekStartDate,
      days,
      totalNutrition: roundNutrition(
        sumNutrition(days.map((day) => day.totalNutrition)),
      ),
    },
    failedDays,
    menuError,
  };
}

// Fetches a Day plan and fits every recipe to its target. If a Meal is
// missing or a recipe is out of range, asks once more and keeps the better
// answer, scaled as far as the range allows.
async function fetchFittedDay(
  fetchOnce: () => Promise<RawDayPlan>,
  mealSettings: MealSettings,
  targets: CalorieTargets,
): Promise<Meals> {
  const first = toDayMeals(await fetchOnce(), mealSettings);
  const firstFit = fitDay(first.meals, targets);
  if (first.complete && firstFit.allInRange) return firstFit.meals;

  let best = first;
  try {
    const second = toDayMeals(await fetchOnce(), mealSettings);
    const secondFit = fitDay(second.meals, targets);
    if (second.complete && secondFit.allInRange) return secondFit.meals;
    if (second.complete || !first.complete) best = second;
  } catch {
    // Keep the first answer.
  }
  if (Object.keys(best.meals).length === 0) {
    throw new Error("AI response has none of the Meals");
  }
  return fitDay(best.meals, targets, { clamp: true }).meals;
}

function fitDay(
  meals: Meals,
  targets: CalorieTargets,
  options?: { clamp?: boolean },
): { meals: Meals; allInRange: boolean } {
  let allInRange = true;
  const fitted: Meals = {};
  for (const [key, recipes] of Object.entries(meals) as [
    keyof Meals,
    GeneratedRecipe[] | undefined,
  ][]) {
    if (!recipes) continue;
    fitted[key] = recipes.map((recipe) => {
      const target = targets[recipe.mealType];
      if (!target) return recipe;
      const fit = fitPortion(recipe, target, options);
      allInRange &&= fit.inRange;
      return fit.recipe;
    });
  }
  return { meals: fitted, allInRange };
}

// Sorts the recipes of a Day plan into its Meals and Snacks. Extra recipes
// are dropped; `complete` says whether every Meal and Snack got one.
function toDayMeals(
  day: RawDayPlan,
  mealSettings: MealSettings,
): { meals: Meals; complete: boolean } {
  const recipes = Array.isArray(day?.recipes) ? day.recipes : [];
  const meals: Meals = {};
  let complete = true;

  for (const meal of MAIN_MEALS) {
    if (!mealSettings[meal]) continue;
    const recipe = recipes.find((r) => r.meal === meal);
    if (recipe) meals[meal] = [toGeneratedRecipe(recipe, meal)];
    else complete = false;
  }

  const snackCount = mealSettings.snacks ? mealSettings.snackCount : 0;
  if (snackCount > 0) {
    const snacks = recipes
      .filter((r) => r.meal === "snack")
      .slice(0, snackCount)
      .map((recipe) => toGeneratedRecipe(recipe, "snack"));
    if (snacks.length > 0) meals.snacks = snacks;
    if (snacks.length < snackCount) complete = false;
  }

  return { meals, complete };
}

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

function toIngredient(
  raw: RawGeneratedRecipe["ingredients"][number],
): Ingredient {
  const amount =
    typeof raw?.amount === "number" && raw.amount > 0 ? raw.amount : null;
  const unit = (INGREDIENT_UNITS as readonly string[]).includes(raw?.unit ?? "")
    ? (raw.unit as IngredientUnit)
    : null;
  return {
    amount,
    // A count without a unit ("2 eggs") is pieces; no amount, no unit.
    unit: amount === null ? null : (unit ?? "piece"),
    name: raw?.name ?? "",
    nutrition: {
      calories: toNumber(raw?.calories),
      protein: toNumber(raw?.protein),
      carbs: toNumber(raw?.carbs),
      fat: toNumber(raw?.fat),
    },
  };
}

function toGeneratedRecipe(
  recipe: RawGeneratedRecipe,
  mealType: MealType,
): GeneratedRecipe {
  const ingredients = (recipe.ingredients ?? []).map(toIngredient);
  return {
    id: `${mealType}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    name: recipe.name || "Untitled Recipe",
    description: recipe.description || "",
    ingredients,
    instructions: recipe.instructions || [],
    prepTime: toNumber(recipe.prepTime),
    cookTime: toNumber(recipe.cookTime),
    nutrition: recipeNutrition(ingredients),
    mealType,
    tags: recipe.tags || [],
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function startOfWeek(date: Date): Date {
  const result = new Date(date);
  const day = result.getDay(); // 0 = Sunday
  const diffToMonday = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diffToMonday);
  result.setHours(0, 0, 0, 0);
  return result;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

const MOCK_MEALS: Record<
  MealType,
  Omit<GeneratedRecipe, "id" | "nutrition">
> = {
  breakfast: {
    name: "Greek Yogurt Parfait",
    description:
      "A protein-packed breakfast with layers of yogurt, granola, and fresh berries",
    ingredients: [
      { amount: 200, unit: "g", name: "Greek yogurt" },
      { amount: 60, unit: "g", name: "granola" },
      { amount: 75, unit: "g", name: "mixed berries" },
      { amount: 1, unit: "tbsp", name: "honey" },
    ],
    instructions: [
      "Layer yogurt, granola, and berries in a bowl",
      "Drizzle with honey",
      "Serve immediately",
    ],
    prepTime: 5,
    cookTime: 0,
    mealType: "breakfast",
    tags: ["healthy", "quick", "high-protein"],
  },
  lunch: {
    name: "Grilled Chicken Quinoa Bowl",
    description:
      "A balanced lunch with grilled chicken, quinoa, and fresh vegetables",
    ingredients: [
      { amount: 150, unit: "g", name: "chicken breast" },
      { amount: 90, unit: "g", name: "cooked quinoa" },
      { amount: 30, unit: "g", name: "mixed greens" },
      { amount: 50, unit: "g", name: "avocado" },
    ],
    instructions: [
      "Grill chicken breast",
      "Cook quinoa",
      "Assemble bowl with all ingredients",
    ],
    prepTime: 15,
    cookTime: 20,
    mealType: "lunch",
    tags: ["high-protein", "balanced", "healthy"],
  },
  dinner: {
    name: "Baked Salmon with Sweet Potato",
    description:
      "A nutritious dinner with omega-3 rich salmon and fiber-packed sweet potato",
    ingredients: [
      { amount: 150, unit: "g", name: "salmon fillet" },
      { amount: 200, unit: "g", name: "sweet potato" },
      { amount: 90, unit: "g", name: "broccoli" },
      { amount: 1, unit: "tbsp", name: "olive oil" },
    ],
    instructions: [
      "Preheat the oven to 200 °C",
      "Bake salmon and sweet potato for 20 minutes",
      "Steam broccoli and serve together",
    ],
    prepTime: 10,
    cookTime: 25,
    mealType: "dinner",
    tags: ["omega-3", "nutritious", "baked"],
  },
  snack: {
    name: "Apple with Almond Butter",
    description: "A simple and healthy snack option",
    ingredients: [
      { amount: 1, unit: "piece", name: "apple" },
      { amount: 2, unit: "tbsp", name: "almond butter" },
    ],
    instructions: ["Slice apple", "Spread almond butter on apple slices"],
    prepTime: 2,
    cookTime: 0,
    mealType: "snack",
    tags: ["quick", "healthy", "vegetarian"],
  },
};

// Deterministic stand-in for a day Mistral couldn't deliver (a Mock day).
// Every Meal and Snack gets its Calories per meal, split into the Macros.
function buildMockDay(
  nutritionSettings: NutritionSettings,
  dayIndex: number,
): Meals {
  const {
    meals: mealSettings,
    dailyCalories,
    proteinGoal,
    carbGoal,
    fatGoal,
  } = nutritionSettings;
  const targets = calorieTargets(dailyCalories, mealSettings);
  const mock = (mealType: MealType, suffix = ""): GeneratedRecipe => {
    const calories = targets[mealType] ?? 0;
    const nutrition: Nutrition = {
      calories,
      protein: Math.round((calories * (proteinGoal / 100)) / 4),
      carbs: Math.round((calories * (carbGoal / 100)) / 4),
      fat: Math.round((calories * (fatGoal / 100)) / 9),
    };
    return {
      ...MOCK_MEALS[mealType],
      id: `${mealType}-${dayIndex}${suffix}-${Date.now()}`,
      nutrition,
    };
  };

  const meals: Meals = {};
  for (const meal of MAIN_MEALS) {
    if (mealSettings[meal]) meals[meal] = [mock(meal)];
  }
  if (mealSettings.snacks) {
    meals.snacks = Array.from({ length: mealSettings.snackCount }, (_, i) =>
      mock("snack", `-${i}`),
    );
  }
  return meals;
}
