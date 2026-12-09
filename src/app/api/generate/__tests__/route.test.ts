import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const body = {
  preferences: {
    cuisines: [],
    diets: [],
    allergies: [],
    dislikes: [],
    likes: [],
    cookingLevel: "beginner",
    mealFrequency: 3,
  },
  nutritionSettings: {
    dailyCalories: 2000,
    proteinGoal: 30,
    carbGoal: 40,
    fatGoal: 30,
    meals: {
      breakfast: true,
      lunch: true,
      dinner: true,
      snacks: false,
      snackCount: 0,
    },
  },
  options: { cookingTime: "quick", difficulty: "easy" },
  dayLabel: "Monday",
};

const RECIPE = {
  meal: "dinner",
  name: "Risotto",
  description: "",
  targetCalories: 800,
  ingredients: [],
  instructions: [],
  prepTime: 5,
  cookTime: 20,
  tags: [],
};

function request(overrides: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/generate", {
    method: "POST",
    body: JSON.stringify({ ...body, ...overrides }),
  }) as unknown as NextRequest;
}

function completion(content: unknown, finish_reason = "stop") {
  return new Response(
    JSON.stringify({ choices: [{ message: { content }, finish_reason }] }),
    { status: 200 },
  );
}

async function loadRoute() {
  vi.resetModules();
  return import("../route");
}

describe("/api/generate (Day plan)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.MISTRAL_API_KEY = "test-key";
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.MISTRAL_API_KEY;
  });

  async function sentBody(overrides: Record<string, unknown> = {}) {
    fetchMock.mockResolvedValue(
      completion(JSON.stringify({ recipes: [RECIPE] })),
    );
    const { POST } = await loadRoute();
    const res = await POST(request(overrides));
    expect(res.status).toBe(200);
    return JSON.parse(fetchMock.mock.calls[0][1].body);
  }

  it("asks pinned Small 4 for strict JSON, without reasoning", async () => {
    const sent = await sentBody();

    expect(sent.model).toBe("mistral-small-2603");
    expect(sent.reasoning_effort).toBe("none");
    expect(sent.response_format).toMatchObject({
      type: "json_schema",
      json_schema: { name: "day_plan", strict: true },
    });
    expect(sent.max_tokens).toBeGreaterThanOrEqual(4096);
  });

  it("returns the recipes", async () => {
    fetchMock.mockResolvedValue(
      completion(JSON.stringify({ recipes: [RECIPE] })),
    );
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(await res.json()).toEqual({ day: { recipes: [RECIPE] } });
  });

  describe("prompt sent to Mistral", () => {
    async function promptFor(overrides: Record<string, unknown>) {
      const sent = await sentBody(overrides);
      return sent.messages.find(
        (message: { role: string }) => message.role === "user",
      ).content as string;
    }

    it("names the allergies and the foods to avoid", async () => {
      const prompt = await promptFor({
        preferences: {
          ...body.preferences,
          allergies: ["peanuts"],
          dislikes: ["olives"],
        },
      });

      expect(prompt).toMatch(/allerg[^\n]*peanuts/i);
      expect(prompt).toMatch(/dislike[^\n]*olives/i);
    });

    it("lists only the chosen Meals and Snacks, each with its Calories per meal", async () => {
      const prompt = await promptFor({
        nutritionSettings: {
          ...body.nutritionSettings,
          meals: {
            breakfast: false,
            lunch: true,
            dinner: true,
            snacks: true,
            snackCount: 2,
          },
        },
      });

      expect(prompt.match(/^- .*$/gm)?.slice(0, 4)).toEqual([
        "- lunch: a dish of your choice, about 747 kcal",
        "- dinner: a dish of your choice, about 853 kcal",
        "- snack: a dish of your choice, about 200 kcal",
        "- snack: a dish of your choice, about 200 kcal",
      ]);
    });

    it("names the dishes of this day of the Week menu", async () => {
      const prompt = await promptFor({
        dishes: {
          day: "Monday",
          dinner: {
            name: "Beef fajitas",
            cuisine: "Mexican",
            mainIngredient: "beef",
          },
          snacks: [],
        },
      });

      expect(prompt).toContain(
        '- dinner: "Beef fajitas" (Mexican, beef), about 800 kcal',
      );
    });
  });

  it("reads the answer from the text chunk when content is chunked", async () => {
    fetchMock.mockResolvedValue(
      completion([
        { type: "thinking", thinking: [{ type: "text", text: "Hmm…" }] },
        { type: "text", text: JSON.stringify({ recipes: [RECIPE] }) },
      ]),
    );
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(200);
  });

  it("flags truncated output as retryable", async () => {
    fetchMock.mockResolvedValue(completion('{"recipes": [', "length"));
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ retryable: true });
  });

  it("passes rate limits through as 429 with Retry-After", async () => {
    fetchMock.mockResolvedValue(
      new Response('{"message":"rate limited"}', {
        status: 429,
        headers: { "retry-after": "2" },
      }),
    );
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("2");
    expect(await res.json()).toMatchObject({ retryable: true });
  });

  it("does not retry auth failures", async () => {
    fetchMock.mockResolvedValue(
      new Response('{"message":"Unauthorized"}', { status: 401 }),
    );
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      error: "Unauthorized",
      retryable: false,
    });
  });

  it("retries when Mistral's edge returns an HTML error page", async () => {
    fetchMock.mockResolvedValue(
      new Response("<!DOCTYPE html><title>520</title>", { status: 520 }),
    );
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(await res.json()).toMatchObject({ retryable: true });
  });

  it("rejects responses without recipes", async () => {
    fetchMock.mockResolvedValue(completion('{"recipes": []}'));
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ retryable: true });
  });

  it("rejects requests from before the Meals rename", async () => {
    const legacy: Record<string, unknown> = {
      ...body.nutritionSettings,
      mealPlan: body.nutritionSettings.meals,
    };
    delete legacy.meals;
    const { POST } = await loadRoute();
    const res = await POST(request({ nutritionSettings: legacy }));

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("health check uses the models endpoint and tolerates 429", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 429 }));
    const { GET } = await loadRoute();
    const res = await GET();

    expect(fetchMock.mock.calls[0][0]).toBe("https://api.mistral.ai/v1/models");
    expect(await res.json()).toMatchObject({ available: true });
  });
});
