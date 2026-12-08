// Builds a week of meal plans, one day at a time. Each day comes from Mistral
// when `fetchDay` is given and falls back to mock data when that day fails.
// Kept free of React and the store so it can be unit tested in isolation;
// useMealPlanGeneration wires it to the store and the toasts.

import {
  WEEKDAY_LABELS,
  type GeneratedRecipe,
  type MealPlan,
  type NutritionSettings,
  type WeekMealPlan,
} from "../types";
import { caloriesPerMeal } from "./mealPlan";
import type { RawDayMealPlan, RawGeneratedRecipe } from "./mistral";

export interface FailedDay {
  day: string;
  error: string;
}

export interface WeekGeneration {
  plan: WeekMealPlan;
  // Days that used mock data because Mistral failed for them.
  failedDays: FailedDay[];
}

type Nutrition = MealPlan["totalNutrition"];

export const DAYS_PER_WEEK = 7;

export async function generateWeekPlan({
  nutritionSettings,
  today,
  fetchDay,
  signal,
  onDayDone,
}: {
  nutritionSettings: NutritionSettings;
  today: Date;
  // Asks Mistral for one day. Leave it out to build every day from mock data.
  fetchDay?: (dayLabel: string) => Promise<RawDayMealPlan | null>;
  signal?: AbortSignal;
  // Called with the number of finished days after each day.
  onDayDone?: (daysDone: number) => void;
}): Promise<WeekGeneration> {
  const weekStartDate = startOfWeek(today);
  const days: MealPlan[] = [];
  const failedDays: FailedDay[] = [];

  for (let i = 0; i < DAYS_PER_WEEK; i++) {
    signal?.throwIfAborted();
    const dayDate = addDays(weekStartDate, i);
    const dayLabel = WEEKDAY_LABELS[i];
    let mealsByType: Record<string, RawGeneratedRecipe[]> | undefined;

    if (fetchDay) {
      try {
        const day = await fetchDay(dayLabel);
        mealsByType = day?.meals;
        if (!mealsByType) throw new Error("Empty response");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failedDays.push({ day: dayLabel, error: message });
        mealsByType = undefined;
      }
    }

    const meals = mealsByType
      ? toGeneratedRecipes(mealsByType)
      : buildMockDay(nutritionSettings, i);

    days.push({
      id: `${dayDate.getTime()}`,
      date: dayDate,
      meals,
      totalNutrition: sumNutrition(
        Object.values(meals).flatMap((recipes) =>
          (recipes ?? []).map((recipe) => recipe.nutrition),
        ),
      ),
    });

    signal?.throwIfAborted();
    onDayDone?.(i + 1);
  }

  return {
    plan: {
      id: Date.now().toString(),
      weekStartDate,
      days,
      totalNutrition: sumNutrition(days.map((day) => day.totalNutrition)),
    },
    failedDays,
  };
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

function sumNutrition(items: Nutrition[]): Nutrition {
  return items.reduce(
    (total, item) => ({
      calories: total.calories + item.calories,
      protein: total.protein + item.protein,
      carbs: total.carbs + item.carbs,
      fat: total.fat + item.fat,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

function toGeneratedRecipes(
  mealsByType: Record<string, RawGeneratedRecipe[]>,
): MealPlan["meals"] {
  const meals: MealPlan["meals"] = {};

  Object.entries(mealsByType).forEach(([key, mealRecipes]) => {
    if (!Array.isArray(mealRecipes)) return;
    // The prompt asks for "snacks"; accept the singular too.
    const mealType = (
      key === "snacks" ? "snack" : key
    ) as GeneratedRecipe["mealType"];
    const recipes: GeneratedRecipe[] = mealRecipes.map((recipe) => ({
      id: `${mealType}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
      name: recipe.name || "Untitled Recipe",
      description: recipe.description || "",
      ingredients: recipe.ingredients || [],
      instructions: recipe.instructions || [],
      prepTime: recipe.prepTime || 0,
      cookTime: recipe.cookTime || 0,
      servings: recipe.servings || 1,
      nutrition: {
        calories: recipe.nutrition?.calories || 0,
        protein: recipe.nutrition?.protein || 0,
        carbs: recipe.nutrition?.carbs || 0,
        fat: recipe.nutrition?.fat || 0,
      },
      mealType,
      tags: recipe.tags || [],
    }));

    meals[mealType === "snack" ? "snacks" : mealType] = recipes;
  });

  return meals;
}

const MOCK_MEALS: Record<
  GeneratedRecipe["mealType"],
  Omit<GeneratedRecipe, "id" | "nutrition">
> = {
  breakfast: {
    name: "Greek Yogurt Parfait",
    description:
      "A protein-packed breakfast with layers of yogurt, granola, and fresh berries",
    ingredients: [
      "1 cup Greek yogurt",
      "1/2 cup granola",
      "1/2 cup mixed berries",
      "1 tbsp honey",
    ],
    instructions: [
      "Layer yogurt, granola, and berries in a bowl",
      "Drizzle with honey",
      "Serve immediately",
    ],
    prepTime: 5,
    cookTime: 0,
    servings: 1,
    mealType: "breakfast",
    tags: ["healthy", "quick", "high-protein"],
  },
  lunch: {
    name: "Grilled Chicken Quinoa Bowl",
    description:
      "A balanced lunch with grilled chicken, quinoa, and fresh vegetables",
    ingredients: [
      "1 chicken breast",
      "1/2 cup cooked quinoa",
      "1/2 cup mixed greens",
      "1/4 avocado",
    ],
    instructions: [
      "Grill chicken breast",
      "Cook quinoa",
      "Assemble bowl with all ingredients",
    ],
    prepTime: 15,
    cookTime: 20,
    servings: 1,
    mealType: "lunch",
    tags: ["high-protein", "balanced", "healthy"],
  },
  dinner: {
    name: "Baked Salmon with Sweet Potato",
    description:
      "A nutritious dinner with omega-3 rich salmon and fiber-packed sweet potato",
    ingredients: [
      "1 salmon fillet",
      "1 medium sweet potato",
      "1 cup broccoli",
      "1 tbsp olive oil",
    ],
    instructions: [
      "Preheat oven to 400°F",
      "Bake salmon and sweet potato for 20 minutes",
      "Steam broccoli and serve together",
    ],
    prepTime: 10,
    cookTime: 25,
    servings: 1,
    mealType: "dinner",
    tags: ["omega-3", "nutritious", "baked"],
  },
  snack: {
    name: "Apple with Almond Butter",
    description: "A simple and healthy snack option",
    ingredients: ["1 medium apple", "2 tbsp almond butter"],
    instructions: ["Slice apple", "Spread almond butter on apple slices"],
    prepTime: 2,
    cookTime: 0,
    servings: 1,
    mealType: "snack",
    tags: ["quick", "healthy", "vegetarian"],
  },
};

// Deterministic stand-in for a day Mistral couldn't deliver. Every Meal and
// Snack gets the same Calories per meal, split into the Macros.
function buildMockDay(
  nutritionSettings: NutritionSettings,
  dayIndex: number,
): MealPlan["meals"] {
  const { mealPlan, dailyCalories, proteinGoal, carbGoal, fatGoal } =
    nutritionSettings;
  const calories = caloriesPerMeal(dailyCalories, mealPlan);
  const nutrition: Nutrition = {
    calories,
    protein: Math.round((calories * (proteinGoal / 100)) / 4),
    carbs: Math.round((calories * (carbGoal / 100)) / 4),
    fat: Math.round((calories * (fatGoal / 100)) / 9),
  };
  const mock = (
    mealType: GeneratedRecipe["mealType"],
    suffix = "",
  ): GeneratedRecipe => ({
    ...MOCK_MEALS[mealType],
    id: `${mealType}-${dayIndex}${suffix}-${Date.now()}`,
    nutrition,
  });

  const meals: MealPlan["meals"] = {};
  if (mealPlan.breakfast) meals.breakfast = [mock("breakfast")];
  if (mealPlan.lunch) meals.lunch = [mock("lunch")];
  if (mealPlan.dinner) meals.dinner = [mock("dinner")];
  if (mealPlan.snacks) {
    meals.snacks = Array.from({ length: mealPlan.snackCount }, (_, i) =>
      mock("snack", `-${i}`),
    );
  }
  return meals;
}
