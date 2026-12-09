"use client";

import type {
  NutritionSettings,
  UserPreferences,
  WeekMenu,
  WeekMenuDay,
} from "@/types";
import type {
  DayPlanRequest,
  DayPlanResponse,
  GenerationOptions,
  RawDayPlan,
  WeekMenuRequest,
  WeekMenuResponse,
} from "@/lib/generationApi";

export type { GenerationOptions } from "@/lib/generationApi";

// Client-side helpers that call our own server-side API routes
// (src/app/api/generate) instead of talking to Mistral directly.
// This keeps the Mistral API key server-only and out of the browser bundle.

// Health check: is the AI backend configured and reachable?
export async function checkMistralAPI(): Promise<boolean> {
  try {
    const response = await fetch("/api/generate", { method: "GET" });
    if (!response.ok) return false;
    const data = await response.json();
    return Boolean(data.available);
  } catch {
    return false;
  }
}

const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 10_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Exponential backoff with jitter, honouring Retry-After (seconds) if given.
export function retryDelayMs(attempt: number, retryAfter?: string | null) {
  const retryAfterSeconds = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
    return Math.min(retryAfterSeconds * 1000, MAX_DELAY_MS);
  }
  const exponential = BASE_DELAY_MS * 2 ** (attempt - 1);
  return Math.min(exponential + Math.random() * 500, MAX_DELAY_MS);
}

// POSTs to one of our routes. Transient failures (rate limits, timeouts,
// truncated/invalid AI output, network errors) are retried a few times.
async function postWithRetry<T>(
  url: string,
  body: unknown,
  pick: (data: unknown) => T | undefined,
  maxAttempts = MAX_ATTEMPTS,
): Promise<T> {
  let lastError = "Generation failed";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      lastError = "Network error";
      if (attempt < maxAttempts) await sleep(retryDelayMs(attempt));
      continue;
    }

    const data = await response.json().catch(() => null);
    const value = response.ok ? pick(data) : undefined;
    if (value !== undefined) return value;

    lastError =
      data?.error ||
      (response.ok ? "Empty response" : `HTTP ${response.status}`);

    // Server says it's permanent (bad key, bad request, not configured).
    // Gateway errors without a JSON body (e.g. platform timeouts) have no
    // flag, so treat them as retryable.
    const retryable = data?.retryable ?? response.status >= 429;
    if (!retryable || attempt === maxAttempts) break;

    await sleep(retryDelayMs(attempt, response.headers.get("retry-after")));
  }

  throw new Error(lastError);
}

// The Week menu: every dish of the week in one call. Two attempts only: the
// Day plans can do without it.
export function generateWeekMenu(
  preferences: UserPreferences,
  nutritionSettings: NutritionSettings,
): Promise<WeekMenu> {
  const body: WeekMenuRequest = { preferences, nutritionSettings };
  return postWithRetry(
    "/api/generate/menu",
    body,
    (data) => (data as WeekMenuResponse | null)?.menu ?? undefined,
    2,
  );
}

// One Day plan, given its day of the Week menu when there is one.
export function generateDayPlan(
  preferences: UserPreferences,
  nutritionSettings: NutritionSettings,
  options: GenerationOptions,
  dayLabel: string,
  dishes?: WeekMenuDay | null,
): Promise<RawDayPlan> {
  const body: DayPlanRequest = {
    preferences,
    nutritionSettings,
    options,
    dayLabel,
    dishes,
  };
  return postWithRetry("/api/generate", body, (data) => {
    const day = (data as DayPlanResponse | null)?.day;
    return Array.isArray(day?.recipes) ? day : undefined;
  });
}
