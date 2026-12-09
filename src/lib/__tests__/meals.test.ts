import { describe, expect, it } from "vitest";
import { calorieTargets, canToggleOffMeal, countDailyMeals } from "../meals";

const DEFAULT_MEALS = {
  breakfast: true,
  lunch: true,
  dinner: true,
  snacks: false,
  snackCount: 2,
};

describe("countDailyMeals", () => {
  it("ignores the snack count while snacks are off", () => {
    expect(countDailyMeals(DEFAULT_MEALS)).toBe(3);
  });

  it("adds the snack count once snacks are on", () => {
    expect(countDailyMeals({ ...DEFAULT_MEALS, snacks: true })).toBe(5);
  });
});

describe("calorieTargets", () => {
  it("splits Daily calories 25 : 35 : 40 across breakfast, lunch and dinner", () => {
    expect(calorieTargets(2000, DEFAULT_MEALS)).toEqual({
      breakfast: 500,
      lunch: 700,
      dinner: 800,
    });
  });

  it("gives each Snack 10% and the Meals share the rest", () => {
    expect(calorieTargets(2000, { ...DEFAULT_MEALS, snacks: true })).toEqual({
      breakfast: 400,
      lunch: 560,
      dinner: 640,
      snack: 200,
    });
  });

  it("keeps Snacks at 10% each however many there are", () => {
    const targets = calorieTargets(2000, {
      ...DEFAULT_MEALS,
      snacks: true,
      snackCount: 5,
    });
    expect(targets.snack).toBe(200);
    expect(targets.breakfast! + targets.lunch! + targets.dinner!).toBe(1000);
  });

  it("renormalises the weights over the Meals that are on", () => {
    expect(
      calorieTargets(2000, { ...DEFAULT_MEALS, breakfast: false }),
    ).toEqual({ lunch: 933, dinner: 1067 });
  });

  it("ignores the snack count while Snacks are off", () => {
    expect(calorieTargets(2000, DEFAULT_MEALS).snack).toBeUndefined();
  });
});

describe("canToggleOffMeal", () => {
  it("allows switching off a meal while another main meal stays on", () => {
    expect(canToggleOffMeal(DEFAULT_MEALS, "lunch")).toBe(true);
  });

  it("locks the last active main meal", () => {
    const onlyDinner = { ...DEFAULT_MEALS, breakfast: false, lunch: false };
    expect(canToggleOffMeal(onlyDinner, "dinner")).toBe(false);
  });

  it("always allows switching a meal back on", () => {
    const onlyDinner = { ...DEFAULT_MEALS, breakfast: false, lunch: false };
    expect(canToggleOffMeal(onlyDinner, "lunch")).toBe(true);
  });
});
