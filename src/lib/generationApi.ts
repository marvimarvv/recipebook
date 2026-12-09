// The contract between the browser and the /api/generate routes. Raw types
// are what Mistral returns, checked only for shape; weekGeneration turns them
// into GeneratedRecipes.

import type {
  GeneratedRecipe,
  IngredientUnit,
  NutritionSettings,
  UserPreferences,
  WeekMenu,
  WeekMenuDay,
} from "@/types";

export interface GenerationOptions {
  cookingTime: "quick" | "medium" | "long";
  difficulty: "easy" | "medium" | "hard";
}

export interface WeekMenuRequest {
  preferences: UserPreferences;
  nutritionSettings: NutritionSettings;
}

export interface WeekMenuResponse {
  menu: WeekMenu;
}

export interface DayPlanRequest {
  preferences: UserPreferences;
  nutritionSettings: NutritionSettings;
  options: GenerationOptions;
  dayLabel: string;
  /** This day of the Week menu; left out when the Week menu failed. */
  dishes?: WeekMenuDay | null;
}

export interface RawIngredient {
  amount: number | null;
  unit: IngredientUnit | null;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface RawGeneratedRecipe {
  meal: GeneratedRecipe["mealType"];
  name: string;
  description: string;
  targetCalories?: number;
  ingredients: RawIngredient[];
  instructions: string[];
  prepTime: number;
  cookTime: number;
  tags: string[];
}

export interface RawDayPlan {
  recipes: RawGeneratedRecipe[];
}

export interface DayPlanResponse {
  day: RawDayPlan;
}

export interface GenerationError {
  error: string;
  retryable: boolean;
}
