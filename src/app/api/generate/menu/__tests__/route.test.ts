import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const body = {
  preferences: {
    cuisines: ["Italian", "Japanese"],
    diets: [],
    allergies: ["peanuts"],
    dislikes: [],
    likes: ["salmon"],
    cookingLevel: "intermediate",
    mealFrequency: 4,
  },
  nutritionSettings: {
    dailyCalories: 2000,
    proteinGoal: 30,
    carbGoal: 40,
    fatGoal: 30,
    meals: {
      breakfast: false,
      lunch: true,
      dinner: true,
      snacks: true,
      snackCount: 2,
    },
  },
};

const dish = (name: string) => ({
  name,
  cuisine: "Italian",
  mainIngredient: "pasta",
});

function request() {
  return new Request("http://localhost/api/generate/menu", {
    method: "POST",
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function completion(content: unknown) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: "stop" }],
    }),
    { status: 200 },
  );
}

async function loadRoute() {
  vi.resetModules();
  return import("../route");
}

describe("/api/generate/menu (Week menu)", () => {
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

  it("asks without reasoning for one dish per chosen Meal and Snack", async () => {
    fetchMock.mockResolvedValue(completion('{"days": []}'));
    const { POST } = await loadRoute();
    await POST(request());

    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.reasoning_effort).toBe("none");
    const day = sent.response_format.json_schema.schema.properties.days.items;
    expect(day.required).toEqual(["day", "lunch", "dinner", "snacks"]);
    expect(day.properties.snacks).toMatchObject({ minItems: 2, maxItems: 2 });

    const prompt = sent.messages[1].content as string;
    expect(prompt).toContain("Every day has: lunch, dinner and 2 snacks.");
    expect(prompt).toContain(
      "Portion sizes: lunch about 747 kcal, dinner about 853 kcal, each snack about 200 kcal.",
    );
    expect(prompt).toMatch(/Allergies to avoid: peanuts/);
    expect(prompt).toMatch(/use each liked food on 2 days at most/);
  });

  it("returns the Week menu from the reasoning model's text chunk", async () => {
    const days = [
      {
        day: "Monday",
        lunch: dish("Pasta al pomodoro"),
        dinner: dish("Risotto"),
        snacks: [dish("Apple"), dish("Almonds")],
      },
    ];
    fetchMock.mockResolvedValue(
      completion([
        { type: "thinking", thinking: [] },
        { type: "text", text: JSON.stringify({ days }) },
      ]),
    );
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ menu: { days } });
  });

  it("drops unknown days, repeats and Meals that are off", async () => {
    fetchMock.mockResolvedValue(
      completion(
        JSON.stringify({
          days: [
            { day: "Funday", dinner: dish("Cake"), snacks: [] },
            {
              day: "Monday",
              breakfast: dish("Porridge"),
              dinner: dish("Risotto"),
              snacks: [dish("A"), dish("B"), dish("C")],
            },
            { day: "Monday", dinner: dish("Again"), snacks: [] },
          ],
        }),
      ),
    );
    const { POST } = await loadRoute();
    const { menu } = await (await POST(request())).json();

    expect(menu.days).toEqual([
      {
        day: "Monday",
        dinner: dish("Risotto"),
        snacks: [dish("A"), dish("B")],
      },
    ]);
  });

  describe("repeated dishes", () => {
    const menuWith = (...dinners: string[]) =>
      completion(
        JSON.stringify({
          days: dinners.map((name, i) => ({
            day: ["Monday", "Tuesday", "Wednesday"][i],
            lunch: dish(`Lunch ${i}`),
            dinner: dish(name),
            snacks: [dish(`Snack ${i}a`), dish(`Snack ${i}b`)],
          })),
        }),
      );

    it("asks once more when a dish repeats", async () => {
      fetchMock
        .mockResolvedValueOnce(menuWith("Risotto", "risotto ", "Ramen"))
        .mockResolvedValueOnce(menuWith("Risotto", "Tacos", "Ramen"));
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { POST } = await loadRoute();
      const { menu } = await (await POST(request())).json();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(
        menu.days.map((d: { dinner: { name: string } }) => d.dinner.name),
      ).toEqual(["Risotto", "Tacos", "Ramen"]);
    });

    it("keeps the menu with fewer repeats when both repeat", async () => {
      fetchMock
        .mockResolvedValueOnce(menuWith("Risotto", "Tacos", "Risotto"))
        .mockResolvedValueOnce(menuWith("Ramen", "Ramen", "Ramen"));
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { POST } = await loadRoute();
      const { menu } = await (await POST(request())).json();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(menu.days[1].dinner.name).toBe("Tacos");
    });

    it("keeps the first menu when the second ask fails", async () => {
      fetchMock
        .mockResolvedValueOnce(menuWith("Risotto", "Risotto", "Ramen"))
        .mockResolvedValueOnce(new Response("", { status: 500 }));
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { POST } = await loadRoute();
      const res = await POST(request());

      expect(res.status).toBe(200);
      expect((await res.json()).menu.days).toHaveLength(3);
    });
  });

  it("fails retryably when no day is usable", async () => {
    fetchMock.mockResolvedValue(completion('{"days": []}'));
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ retryable: true });
  });

  it("refuses without an API key", async () => {
    delete process.env.MISTRAL_API_KEY;
    const { POST } = await loadRoute();
    const res = await POST(request());

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ retryable: false });
  });
});
