import { NextRequest, NextResponse } from "next/server";
import type { DayPlanRequest } from "@/lib/generationApi";
import {
  DAY_PLAN_SCHEMA,
  SYSTEM_PROMPT,
  buildDayPlanPrompt,
  parseDayRecipes,
} from "@/lib/server/generationPrompts";
import {
  MISTRAL_MODELS_URL,
  errorResponse,
  mistralApiKey,
  requestMistralJson,
} from "@/lib/server/mistralChat";

// Netlify's synchronous function limit; the Mistral call aborts at 55 s.
export const maxDuration = 60;

// A Day plan (3-8 recipes with per-ingredient nutrition) measured ~2.3-2.8k
// output tokens without reasoning; this cap only guards against runaways.
const MAX_TOKENS = Number(process.env.MISTRAL_MAX_TOKENS) || 6000;

// Health check: does the server have a Mistral key configured and reachable?
// Uses the cheap models-list endpoint instead of a chat completion, so it
// doesn't burn completion quota or count against the chat rate limit.
export async function GET() {
  const key = mistralApiKey();
  if (!key) {
    return NextResponse.json({ available: false, reason: "missing_key" });
  }

  try {
    const response = await fetch(MISTRAL_MODELS_URL, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(5_000),
    });
    // A 429 still proves the key is valid; generation retries on rate limits,
    // so don't throw away the whole week to Mock days because of it.
    const available = response.ok || response.status === 429;
    if (!available) {
      console.error(`Mistral health check failed: HTTP ${response.status}`);
    }
    return NextResponse.json({
      available,
      reason: available ? undefined : `http_${response.status}`,
    });
  } catch (error) {
    console.error("Mistral health check error:", error);
    return NextResponse.json({ available: false, reason: "unreachable" });
  }
}

// One Day plan. The client asks for all seven in parallel, each with its day
// of the Week menu, so one failed day can't take down the whole Week plan.
export async function POST(request: NextRequest) {
  let body: DayPlanRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { preferences, nutritionSettings, options, dayLabel } = body ?? {};
  if (
    !preferences ||
    !nutritionSettings?.meals ||
    !options ||
    typeof dayLabel !== "string"
  ) {
    return NextResponse.json(
      { error: "Missing required fields" },
      { status: 400 },
    );
  }

  if (!mistralApiKey()) {
    return errorResponse({
      ok: false,
      error: "Mistral API is not configured on the server",
      status: 503,
      retryable: false,
    });
  }

  const result = await requestMistralJson({
    label: dayLabel,
    schemaName: "day_plan",
    schema: DAY_PLAN_SCHEMA,
    system: SYSTEM_PROMPT,
    prompt: buildDayPlanPrompt(body),
    // Reasoning made a Day plan take 91 s and run out of tokens.
    reasoning: false,
    maxTokens: MAX_TOKENS,
  });
  if (!result.ok) return errorResponse(result);

  const recipes = parseDayRecipes(result.value);
  if (!recipes) {
    console.error(`Mistral response for ${dayLabel} has no recipes`);
    return errorResponse({
      ok: false,
      error: "AI response is missing recipes",
      status: 502,
      retryable: true,
    });
  }

  return NextResponse.json({ day: { recipes } });
}
