"use client";

import { useCallback, useMemo } from "react";
import { useStore } from "@/store/useStore";
import { NutritionSettings, UserPreferences } from "@/types";
import { generateDayMealPlan, GenerationOptions } from "@/lib/mistral";
import { DAYS_PER_WEEK, generateWeekPlan } from "@/lib/weekGeneration";

// Builds a snapshot string of everything that influences the generated plan,
// so we can detect when the displayed plan is stale relative to current settings.
export function buildGenerationSnapshot(
  preferences: UserPreferences,
  nutritionSettings: NutritionSettings,
  options: GenerationOptions,
): string {
  return JSON.stringify({ preferences, nutritionSettings, options });
}

export function useMealPlanGeneration() {
  const preferences = useStore((state) => state.preferences);
  const nutritionSettings = useStore((state) => state.nutritionSettings);
  const options = useStore((state) => state.generationOptions);
  const generation = useStore((state) => state.generation);
  const startGeneration = useStore((state) => state.startGeneration);
  const setGenerationProgress = useStore(
    (state) => state.setGenerationProgress,
  );
  const setGenerationResult = useStore((state) => state.setGenerationResult);
  const resetGeneration = useStore((state) => state.resetGeneration);
  const addWeekMealPlan = useStore((state) => state.addWeekMealPlan);
  const addToast = useStore((state) => state.addToast);

  const isStale = useMemo(() => {
    if (!generation.result || !generation.snapshot) return false;
    return (
      generation.snapshot !==
      buildGenerationSnapshot(preferences, nutritionSettings, options)
    );
  }, [
    generation.result,
    generation.snapshot,
    preferences,
    nutritionSettings,
    options,
  ]);

  const generateWeek = useCallback(
    async (useAI: boolean, signal?: AbortSignal) => {
      startGeneration(DAYS_PER_WEEK);

      const { plan, failedDays } = await generateWeekPlan({
        nutritionSettings,
        today: new Date(),
        fetchDay: useAI
          ? (dayLabel) =>
              generateDayMealPlan(
                preferences,
                nutritionSettings,
                options,
                dayLabel,
              )
          : undefined,
        signal,
        onDayDone: setGenerationProgress,
      });

      const snapshot = buildGenerationSnapshot(
        preferences,
        nutritionSettings,
        options,
      );
      setGenerationResult(plan, snapshot);

      if (failedDays.length > 0) {
        failedDays.forEach(({ day, error }) =>
          console.warn(`AI generation failed for ${day}:`, error),
        );
        const reasons = [...new Set(failedDays.map((f) => f.error))].join("; ");
        addToast({
          title:
            failedDays.length === DAYS_PER_WEEK
              ? "AI generation failed - using mock data"
              : "Some days used mock data",
          description: `${failedDays.map((f) => f.day).join(", ")}: ${reasons}`,
          type: "warning",
        });
      } else {
        addToast({
          title: "Weekly Meal Plan Generated",
          description: "Your personalized 7-day meal plan is ready!",
          type: "success",
        });
      }

      return plan;
    },
    [
      preferences,
      nutritionSettings,
      options,
      startGeneration,
      setGenerationProgress,
      setGenerationResult,
      addToast,
    ],
  );

  const saveWeekMealPlan = useCallback(() => {
    if (!generation.result) return;
    addWeekMealPlan(generation.result);
    addToast({
      title: "Meal Plan Saved",
      description: "Your weekly meal plan has been saved to your collection.",
      type: "success",
    });
  }, [generation.result, addWeekMealPlan, addToast]);

  return {
    generation,
    isStale,
    generateWeek,
    resetGeneration,
    saveWeekMealPlan,
  };
}
