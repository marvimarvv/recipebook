# Glossary

## Onboarding wizard

**Step**
One main page of the onboarding wizard (Food preferences, Nutrition goals, Fine-tune). Progress is counted in Steps.
_Avoid_: page, screen

**Section**
One part of a Step that the user works through in order. Shown as a tab on desktop and an accordion section on mobile. The Next button walks through a Step's Sections before moving to the next Step.
_Avoid_: card, tab, accordion

**Next button**
The forward button in the wizard footer. It walks through a Step's Sections in order, then moves on to the next Step. In the last Step, "Generate My Week" takes its place once the Step's Sections are done.
_Avoid_: footer button, primary button

**Preference category**
A Section of the Food preferences Step, e.g. Cuisines or Foods to avoid.
_Avoid_: substep (in user-facing copy)

**Core section**
A Section every user is guided through: Cuisines, Foods you love, Foods to avoid, Daily calories, Cooking level, Meals. The Next button walks through these in order.
_Avoid_: core category

**Optional section**
A Section that is offered but never forced: Diet & allergies, Macros, Snacks. The footer walks to it last, but it opens on an Opt-in prompt asking whether it applies.
_Avoid_: skipped section, optional category

**Active section**
The one Section currently open for editing. Exactly one is active at a time.
_Avoid_: selected section, current tab

**Opt-in prompt**
The question shown first inside an Optional section, with Yes and a No that moves on to the next Step ("No, go to step 2" in Food preferences, "No, go to last step" in Nutrition goals). In the last Step there is no next Step, so No ("No snacks") opens the Recap instead. While the prompt is showing, the footer offers only Back. Yes reveals the Section's choices; it stays hidden once answered Yes or once the Section holds a non-default value.
_Avoid_: gate

**Recap**
The full-screen overview shown at the end of the wizard: every choice, grouped by Step, with each Section editable in place. The week is generated only from the Recap, and it stays on screen until the week is ready.
_Avoid_: summary overlay, review screen

## Nutrition goals

**Daily calories**
The user's target calorie intake per day.
_Avoid_: calorie goal, kcal

**Macros**
The split of daily calories between protein, carbs and fat, each as a percentage. The three must add up to exactly 100% before the user can leave the Nutrition goals Step.
_Avoid_: macronutrient distribution, macro goals

**Balanced default**
The Macros split every user starts with: 30% protein, 40% carbs, 30% fat. Answering No on the Macros Opt-in prompt keeps it.
_Avoid_: standard split

## Fine-tune

**Cooking level**
How complex the generated recipes should be: Beginner, Intermediate or Advanced.
_Avoid_: skill, difficulty

**Meals**
The main meals included in each day of the plan: Breakfast, Lunch, Dinner. At least one is always included.
_Avoid_: meal plan settings, meal types

**Snacks**
Optional small meals between the Meals, 0–5 per day. Off unless the user opts in.

**Meals per day**
The total number of Meals plus Snacks in a day. Derived from those choices, never picked directly.
_Avoid_: meal frequency (in user-facing copy)

**Calories per meal**
The calorie target of one Meal or Snack. Each Snack gets 10% of Daily calories; the Meals share the rest as breakfast 25 : lunch 35 : dinner 40, counting only the Meals that are on.
_Avoid_: even split, calories per serving

**Ingredient**
One line of a recipe: an amount, a unit (g, ml, piece, tsp or tbsp), a name, and the calories, protein, carbs and fat of that amount. A recipe's nutrition is the sum of its Ingredients. Only "to taste" items such as salt have no amount.

## Week plan

**Week plan**
The seven Day plans, Monday to Sunday, generated together from the Recap.
_Avoid_: weekly meal plan, meal plan, week meal plan

**Day plan**
One day of a Week plan: a recipe for each of its Meals and Snacks, each one Portion and sized to its Calories per meal.
_Avoid_: meal plan, daily plan

**Week menu**
The dish for every Meal and Snack of the whole week, planned before the Day plans so that dishes don't repeat. Each Day plan turns its day's dishes into recipes.
_Avoid_: menu plan, dish list

**Mock day**
A Day plan filled with fixed sample recipes because generating that day failed.
_Avoid_: fallback day, placeholder day
