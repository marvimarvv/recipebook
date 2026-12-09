"use client";

import { useCallback, useMemo } from "react";
import { useStore } from "@/store/useStore";
import { NutritionSettings, UserPreferences } from "@/types";
import {
  generateDayPlan,
  generateWeekMenu,
  type GenerationOptions,
} from "@/lib/mistral";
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

export function useWeekPlanGeneration() {
  const preferences = useStore((state) => state.preferences);
  const nutritionSettings = useStore((state) => state.nutritionSettings);
  const options = useStore((state) => state.generationOptions);
  const generation = useStore((state) => state.generation);
  const startGeneration = useStore((state) => state.startGeneration);
  const setMenuDone = useStore((state) => state.setMenuDone);
  const setGenerationProgress = useStore(
    (state) => state.setGenerationProgress,
  );
  const setGenerationResult = useStore((state) => state.setGenerationResult);
  const resetGeneration = useStore((state) => state.resetGeneration);
  const addWeekPlan = useStore((state) => state.addWeekPlan);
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

      const { plan, failedDays, menuError } = await generateWeekPlan({
        nutritionSettings,
        today: new Date(),
        fetchMenu: useAI
          ? () => generateWeekMenu(preferences, nutritionSettings)
          : undefined,
        fetchDay: useAI
          ? (dayLabel, dishes) =>
              generateDayPlan(
                preferences,
                nutritionSettings,
                options,
                dayLabel,
                dishes,
              )
          : undefined,
        signal,
        onMenuDone: setMenuDone,
        onDayDone: setGenerationProgress,
      });

      const snapshot = buildGenerationSnapshot(
        preferences,
        nutritionSettings,
        options,
      );
      setGenerationResult(plan, snapshot);

      // Without the Week menu the days still came from Mistral, only with
      // less variety; that's not worth a warning of its own.
      if (menuError) console.warn("Week menu failed:", menuError);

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
          title: "Week plan ready",
          description: "Your personalized 7-day plan is ready!",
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
      setMenuDone,
      setGenerationProgress,
      setGenerationResult,
      addToast,
    ],
  );

  const saveWeekPlan = useCallback(() => {
    if (!generation.result) return;
    addWeekPlan(generation.result);
    addToast({
      title: "Week plan saved",
      description: "Your Week plan has been saved to your collection.",
      type: "success",
    });
  }, [generation.result, addWeekPlan, addToast]);

  return {
    generation,
    isStale,
    generateWeek,
    resetGeneration,
    saveWeekPlan,
  };
}
