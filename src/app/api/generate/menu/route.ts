import { NextRequest, NextResponse } from "next/server";
import type { WeekMenuRequest } from "@/lib/generationApi";
import {
  SYSTEM_PROMPT,
  buildWeekMenuPrompt,
  parseWeekMenu,
  repeatedDishes,
  weekMenuSchema,
} from "@/lib/server/generationPrompts";
import type { WeekMenu } from "@/types";
import {
  errorResponse,
  mistralApiKey,
  requestMistralJson,
} from "@/lib/server/mistralChat";

// Netlify's synchronous function limit; each Mistral call aborts at 55 s.
export const maxDuration = 60;

// One ask, plus one more if the menu repeats a dish.
const MAX_ATTEMPTS = 2;

// Without reasoning, the Week menu measured ~1.3-1.6k output tokens.
const MAX_TOKENS = 4000;

// The Week menu: every dish of the week, planned in one call so dishes don't
// repeat. No reasoning: with it the menu took 40-53 s, close to Netlify's
// 60 s limit, and the week got slower than before. Instead, a menu that
// repeats a dish is asked for once more (~9 s), and the better one is kept.
export async function POST(request: NextRequest) {
  let body: WeekMenuRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { preferences, nutritionSettings } = body ?? {};
  if (!preferences || !nutritionSettings?.meals) {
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

  let best: { menu: WeekMenu; repeats: string[] } | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await requestMistralJson({
      label: attempt === 1 ? "Week menu" : "Week menu (again)",
      schemaName: "week_menu",
      schema: weekMenuSchema(nutritionSettings.meals),
      system: SYSTEM_PROMPT,
      prompt: buildWeekMenuPrompt(body),
      reasoning: false,
      maxTokens: MAX_TOKENS,
    });
    if (!result.ok) {
      // Keep a usable first menu rather than fail over the second ask.
      if (best) break;
      return errorResponse(result);
    }

    const menu = parseWeekMenu(result.value, nutritionSettings.meals);
    if (!menu) {
      console.error("Mistral Week menu has no usable days");
      continue;
    }
    const repeats = repeatedDishes(menu);
    if (!best || repeats.length < best.repeats.length) best = { menu, repeats };
    if (repeats.length === 0) break;
    console.warn(`Week menu repeats ${repeats.join(", ")}`);
  }

  if (!best) {
    return errorResponse({
      ok: false,
      error: "AI response is missing the Week menu",
      status: 502,
      retryable: true,
    });
  }
  return NextResponse.json({ menu: best.menu });
}
