"use client";

import { ReactNode, useEffect } from "react";
import { motion } from "framer-motion";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  MAIN_MEALS,
  MAX_SNACKS,
  calorieTargets,
  canToggleOffMeal,
  countDailyMeals,
  type MainMeal,
  type MealSettings,
} from "@/lib/meals";
import { useStore } from "@/store/useStore";
import { StepHeaderAction, UserPreferences } from "@/types";

type CookingLevel = UserPreferences["cookingLevel"];

export const COOKING_LEVELS: CookingLevel[] = [
  "beginner",
  "intermediate",
  "advanced",
];

export const DEFAULT_MEALS: MealSettings = {
  breakfast: true,
  lunch: true,
  dinner: true,
  snacks: false,
  snackCount: 2,
};

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// Store actions shared by the dialog cards and the wizard's sections. Every
// change to the Meals and Snacks keeps the derived "meals per day" in sync.
export function useMealSettings() {
  const preferences = useStore((state) => state.preferences);
  const setPreferences = useStore((state) => state.setPreferences);
  const nutritionSettings = useStore((state) => state.nutritionSettings);
  const setNutritionSettings = useStore((state) => state.setNutritionSettings);

  const setMeals = (changes: Partial<MealSettings>) => {
    const meals = { ...nutritionSettings.meals, ...changes };
    setNutritionSettings((prev) => ({ ...prev, meals }));
    setPreferences((prev) => ({
      ...prev,
      mealFrequency: countDailyMeals(meals),
    }));
  };

  return {
    cookingLevel: preferences.cookingLevel,
    meals: nutritionSettings.meals,
    dailyCalories: nutritionSettings.dailyCalories,
    setCookingLevel: (cookingLevel: CookingLevel) =>
      setPreferences((prev) => ({ ...prev, cookingLevel })),
    setMeals,
    reset: () => {
      setPreferences((prev) => ({
        ...prev,
        cookingLevel: "intermediate",
        mealFrequency: countDailyMeals(DEFAULT_MEALS),
      }));
      setNutritionSettings((prev) => ({
        ...prev,
        meals: DEFAULT_MEALS,
      }));
    },
  };
}

export function CookingLevelPicker({
  value,
  onChange,
}: {
  value: CookingLevel;
  onChange: (level: CookingLevel) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {COOKING_LEVELS.map((level) => (
        <Button
          key={level}
          variant={value === level ? "default" : "outline"}
          aria-pressed={value === level}
          onClick={() => onChange(level)}
        >
          {capitalize(level)}
        </Button>
      ))}
    </div>
  );
}

// Breakfast/lunch/dinner toggles; the last active meal can't be switched off.
// `children` render as extra toggles in the same grid.
export function MealToggles({
  meals,
  onChange,
  className = "grid grid-cols-3 gap-2",
  children,
}: {
  meals: MealSettings;
  onChange: (changes: Partial<MealSettings>) => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={className}>
      {MAIN_MEALS.map((meal: MainMeal) => (
        <Button
          key={meal}
          variant={meals[meal] ? "default" : "outline"}
          disabled={!canToggleOffMeal(meals, meal)}
          aria-pressed={meals[meal]}
          onClick={() => onChange({ [meal]: !meals[meal] })}
        >
          {capitalize(meal)}
        </Button>
      ))}
      {children}
    </div>
  );
}

export function SnackStepper({
  count,
  onChange,
}: {
  count: number;
  onChange: (count: number) => void;
}) {
  const clamp = (value: number) => Math.max(0, Math.min(MAX_SNACKS, value));
  return (
    <div className="flex items-center justify-between">
      <span className="font-medium">Number of snacks</span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          aria-label="Fewer snacks"
          onClick={() => onChange(clamp(count - 1))}
          disabled={count <= 0}
        >
          -
        </Button>
        <span className="min-w-8 text-center text-lg font-medium">{count}</span>
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          aria-label="More snacks"
          onClick={() => onChange(clamp(count + 1))}
          disabled={count >= MAX_SNACKS}
        >
          +
        </Button>
      </div>
    </div>
  );
}

// The Calories per meal of each Meal that is on, and of every Snack.
export function CaloriesPerMealHint({
  dailyCalories,
  meals,
}: {
  dailyCalories: number;
  meals: MealSettings;
}) {
  const targets = calorieTargets(dailyCalories, meals);
  const items = [
    ...MAIN_MEALS.filter((meal) => targets[meal] !== undefined).map((meal) => ({
      label: capitalize(meal),
      calories: targets[meal],
      suffix: "cal",
    })),
    ...(targets.snack !== undefined
      ? [{ label: "Snacks", calories: targets.snack, suffix: "cal each" }]
      : []),
  ];

  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground tabular-nums">
      {items.map(({ label, calories, suffix }) => (
        <span key={label} className="whitespace-nowrap">
          {label} ≈{" "}
          <span className="font-medium text-foreground">{calories}</span>{" "}
          {suffix}
        </span>
      ))}
    </p>
  );
}

interface AdditionalSettingsProps {
  hideHeader?: boolean;
  compact?: boolean;
  onRegisterAction?: (action: StepHeaderAction | null) => void;
}

// Card layout used by the week plan settings dialog. The onboarding wizard's
// "Fine-tune" step uses the sectioned AdditionalSections instead.
export default function AdditionalSettings({
  hideHeader,
  compact = false,
  onRegisterAction,
}: AdditionalSettingsProps = {}) {
  const {
    cookingLevel,
    meals,
    dailyCalories,
    setCookingLevel,
    setMeals,
    reset,
  } = useMealSettings();

  useEffect(() => {
    if (!onRegisterAction) return;
    onRegisterAction({
      label: "Reset fine-tuning",
      icon: RotateCcw,
      onClick: reset,
    });
    return () => onRegisterAction(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRegisterAction]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={compact ? "flex flex-col gap-4" : "space-y-6"}
    >
      {!hideHeader && (
        <div>
          <h2 className="text-2xl font-bold">Additional Settings</h2>
          <p className="text-muted-foreground">
            Fine-tune your recipe recommendations
          </p>
        </div>
      )}

      <Card className={compact ? "shadow-none" : undefined}>
        <CardHeader className={compact ? "p-4 pb-2" : undefined}>
          <CardTitle>Cooking Level</CardTitle>
          <CardDescription>How complex your recipes should be</CardDescription>
        </CardHeader>
        <CardContent className={compact ? "p-4 pt-2" : undefined}>
          <CookingLevelPicker value={cookingLevel} onChange={setCookingLevel} />
        </CardContent>
      </Card>

      {/* Meals and Snacks */}
      <Card className={compact ? "shadow-none" : undefined}>
        <CardHeader className={compact ? "p-4 pb-2" : undefined}>
          <CardTitle>Meals</CardTitle>
          <CardDescription>
            Choose the meals and snacks of every day
          </CardDescription>
        </CardHeader>
        <CardContent className={compact ? "space-y-4 p-4 pt-2" : "space-y-4"}>
          <MealToggles
            meals={meals}
            onChange={setMeals}
            className="grid grid-cols-2 gap-4 md:grid-cols-4"
          >
            <Button
              variant={meals.snacks ? "default" : "outline"}
              aria-pressed={meals.snacks}
              onClick={() => setMeals({ snacks: !meals.snacks })}
            >
              Snacks
            </Button>
          </MealToggles>

          {meals.snacks && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              className="border-t pt-4"
            >
              <SnackStepper
                count={meals.snackCount}
                onChange={(snackCount) => setMeals({ snackCount })}
              />
            </motion.div>
          )}

          <CaloriesPerMealHint dailyCalories={dailyCalories} meals={meals} />
        </CardContent>
      </Card>
    </motion.div>
  );
}
