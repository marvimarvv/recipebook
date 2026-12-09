# Week plans: a Week menu first, then parallel Day plans, with calorie targets enforced in code

Generating a Week plan used to ask Mistral for the seven Day plans one after another: 75.6 s for a week, with 7 repeated dish names, because no day could see the others. The nutrition numbers were whatever the model wrote.

We now make one Week menu call that plans every dish of the week, then request the seven Day plans in parallel, each given its dishes and its Calories per meal targets. Every call uses Mistral Small 4, pinned to `mistral-small-2603`, with strict `json_schema` output and no reasoning. A Week menu that repeats a dish is asked for once more, and the one with fewer repeats is kept. The model gives each Ingredient's own nutrition and code adds it up, because recipe totals written by the model just repeated the target. Code sets the calorie targets (the weighted split in the glossary) and scales each recipe's Ingredient amounts and nutrition to its target, within 0.67–1.5×. A recipe further off makes us request its Day plan once more, then clamp. If the Week menu fails, the Day plans still run without assigned dishes. If a Day plan fails, it becomes a Mock day.

## Considered options

- **Mistral Large 4.** Better recipes, but about 4–10× the cost per week, and it always reasons, which makes it slower. The budget was meant to stay near one cent per week.
- **Reasoning on the Week menu.** It gave the most varied week, but took 40–53 s, close to Netlify's 60 s limit, and the whole week took 99 s, slower than before. Without reasoning the menu takes ~9 s, and main ingredients repeat more often (salmon on 4–6 of 7 days in one test).
- **Reasoning on Day plans.** One Day plan took 91 s and ran out of tokens.
- **Sequential Day plans, each told the previous days' dishes.** Fixes repeats, but keeps the seven-round-trip wait.
- **Nutrition from a food database** (e.g. USDA FoodData Central). Truly precise, but it needs ingredient matching, which is a separate, larger project. Structured Ingredients keep that path open.

## Consequences

- The nutrition numbers are still model estimates. The scaling makes each Day plan add up to its targets; it doesn't make the per-ingredient values exact.
- Each call must finish within Netlify's 60 s synchronous function limit. The calls abort at 55 s.
- Small 4 accepts only `reasoning_effort` `none` or `high`. With `high`, the content arrives as thinking and text chunks, which `completionText` handles.
- Eight requests land at almost the same moment. Mistral rate limits (429) are retried with backoff on the client. Seven parallel Day plans took 15–31 s each, against ~14 s for one alone.
