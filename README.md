# Momentum Coach

A personal fitness and food tracker: a web app (PWA) added to the iPhone home screen, served from this repository by
GitHub Pages at https://pshingadia.github.io/Momentum/. It works offline: data is kept on the phone and synced to the
user's own Supabase project. Its sister app is Milestone (walk and ride planner), which sends logged walks and rides
into the Exercise tab.

It is built for any user, not one person: targets, chart scales and coaching come from each user's own readings,
units and goal (Lose weight, Maintain, Build muscle & stay lean, Build muscle / gain, General fitness).

## Files

| File | What it does |
| --- | --- |
| `index.html` | Every screen's markup, and the script load order at the bottom. |
| `styles.css` | All styling (dark theme, cards, forms, charts). |
| `sw.js` | Service worker: opens without signal, fetches updates. **Bump `SHELL` on every change**; list new files in `CORE`. `LIBRARY` is the Supabase library: same address as in `index.html`, change both together. |
| `manifest.webmanifest`, `*.png` | Home-screen name and icons. |
| `config.js` | The Supabase project address and public key (data is protected by sign-in and row security). |
| `db.js` | Data layer: a local copy on the phone, synced to Supabase table `docs` (user_id, col, id, data); writes queue offline, one queue per account; the change history behind Undo. |
| `foodsearch.js` | Open Food Facts search and barcode scanning. |
| `commonfoods.js` | Everyday UK foods with typical portions. |
| `js/errors.js` | Catches anything that breaks and keeps it for ⚙ › App problems (loaded first). |
| `js/core.js` | Shared state and helpers; the calorie balance for a period (`calBalance`, used by This week so far, the to-do and the coach); routine (sessions, automatic meals, skips, away dates); targets and totals; tabs. |
| `js/today.js` | Hero card (goal bar with milestone ticks and the next one), Today screen, the coaching engine (flags and wins for each goal: training this week against the routine, the plateau detector), the Saturday overload question (`checkins`), skipping and moving sessions. |
| `js/calendar.js` | The calendar that drops down from the day (Food, Weigh in) or the week (Exercise): month and year picker, a dot per day for how it went against the calorie target, for a session, or for a weigh-in. |
| `js/food.js` | Food tab: the day's log by meal (each header shows the meal's kcal, protein, carbs and fat, and Move… to put all of it in another meal; tap to edit, delete, add again, copy a day) and the Add food form (servings, macros, favourites). |
| `js/gestures.js` | Phone gestures across the app: swipe cards for the previous or next day or week, pull to refresh, drag sheets closed, swipe rows for Delete, Skip, Move or Add again. |
| `js/findfood.js` | Add food › Find a food (suggestions as you type: your foods, favourites, trip foods, everyday UK foods, Open Food Facts) and Paste a list. |
| `js/meals.js` | Saved meals: the cards (Log or Skip today, Edit), the editor (Repeats schedule, items picked from food search with an amount, Delete meal), Save as a meal from a day's log. |
| `js/exercise.js` | Exercise log, sets, calories burned. |
| `js/progress.js` | Progress › Body & weight: weigh-ins and body readings, verdict, charts (personal scales), waist graph, All readings. |
| `js/insights.js` | Progress › Food Insights: daily averages, Each day vs target, target vs actual, macro split, by meal, by food type, where macros came from. |
| `js/goals.js` | Goals and suggested targets, away dates and trip foods, account, and how full the phone's storage is (`phoneStore`; Today flags it at half full). |
| `js/assess.js` | The assessment the coach uses: food for the week, last 7 and 28 days and month (finished days only), weight, training, what each conclusion rests on, and what changed since the last one. Versioned (`ASSESS_VERSION`), same data = same id. |
| `js/coach.js` | The AI coach (via the Supabase function `coach`): its summary, check-in, chat, photos, suggested actions, the Coach tab. The conversation sheet is built once and updated in place (`renderCoachSheet`); only its messages scroll, and only its header drags it closed. |
| `js/voice.js` | Coach replies read aloud and talk mode (the phone's own speech features). |
| `js/fold.js` | Folds any card to one line and remembers it on the phone (`data-fold-sum` sets the folded line); a card stays open while you edit in it. |
| `js/tips.js` | One-time tips for easy-to-miss things, one at a time per tab, in a bar above the tab bar (add a tip in `TIPS`). |
| `js/main.js` | Renders everything, the morning check, the sign-in gate, start-up (loaded last). |

The scripts are plain JavaScript sharing one global scope, with no build step.

## Where to look, by what's on screen

- **Coach tab:** `js/coach.js` (check-in, chat), `js/assess.js` (the figures and conclusions it's given), `js/voice.js` (Listen, Talk), `js/main.js` (Good morning panel).
- **Today tab:** `js/today.js` (hero, checklist, coaching flags, This week / month / year so far).
- **Food tab:** `js/food.js` (log and form), `js/findfood.js` (Find a food, paste a list), `js/gestures.js` (swipes),
  `js/calendar.js` (tap the day for a calendar); Saved meals in `js/meals.js`. Schedules and their history are in `js/core.js` (`foodOn`, `mealOn`, `runsOn`).
- **Exercise tab:** `js/exercise.js`; tap the week for the calendar (`js/calendar.js`).
- **Progress tab:** `js/progress.js` (Body & weight; the weigh-in's day bar and calendar are `setWeighDay`). Chart scales are in `SCALE_BANDS`, the waist graph in
  `buildWaistCard`. Food Insights: `js/insights.js` (`renderInsights`, `insVsTarget`).
- **⚙ Goals & settings:** `js/goals.js`.

## How some things work

- **Saved meals and Repeats:** a saved meal can log itself every day, on weekdays, once a week (on a chosen day) or
  monthly (on a date; the 29th–31st fall on the last day of shorter months). Its `auto` holds the schedule. Changing a
  meal's items or schedule applies from that day on: what it had before is kept in the meal's `history` as
  `{until, items, auto}`, so past days never change. Items are added by picking a food (your foods, everyday foods,
  branded products) and an amount; numbers only need typing for something not listed, or the coach can estimate them.
- **Chart scales:** each chart is centred on the user's first five readings, with a band suited to the measure
  (weight ±3% and stretched to the goal, waist ±10%, body fat ±4 points, muscle ±3, visceral ±3, resting HR ±10 bpm),
  widened if a reading falls outside. Charts start at the first reading and grow to their full length.
- **Milestones and plateaus:** `weightMilestones()` in core.js gives a step every 1 kg (2 lb) to the goal weight,
  reached ones dated and the rest at the current pace (the hero shows the next one, Progress lists them). Each Saturday
  the briefing asks once whether you added weight or reps last week (collection `checkins`, one doc per week). The
  plateau detector (`analyzeWeek` in today.js): weight flat 3 weeks and waist not down → one fix, sleep first (under
  7 h), then training (no overload 2 weeks running), then calories.
- **Coaching by goal:** calorie warnings for Lose, Maintain and General fitness; carb and under-eating nudges and the
  Saturday waist check for the two build goals; the weekly verdict compares the 2-week weight trend with the goal.
- **Safety net:** `db.js` keeps what was there before every add, change or delete for 30 days (collection
  `changes`; writes within 1.5 s are one action). Any pop-up after a change offers Undo, ⚙ › Undo & restore (top of Goals & settings) lists
  them with Undo, and `confirmDialog()` (in `js/core.js`) asks "Are you sure?" before anything is deleted or replaced.
  New delete or overwrite buttons must use `confirmDialog()`.
- **The coach function** is shared with Milestone. Its only copy is in the Milestone repository
  (`supabase/functions/coach/index.ts`).

## Checking a change

Run the checks: `CHROME_PATH=/usr/bin/google-chrome NODE_PATH=$(npm root -g) npm test` (about a minute). They open the
real app in a headless browser at phone size with a stand-in Supabase and made-up data (`tests/fakes.js`, never a
real account), check `db.js` alone with two made-up accounts (`tests/sync.js`), and check what a person would see and
do: every tab for all five goals, adding, editing, moving and
deleting food (with Undo), saved meals, goals for all five types, the coach (a stand-in reply), folding, All
readings, Food Insights totals, exercise, the calendar, tips, a 320 px phone, and battery use (no endless
animations, no polling, nothing at all while the app is hidden, every repeating timer pauses when hidden).
`npm test -- insights` runs only matching tests. Add a check for anything new.

The `tests/` folder and `package.json` are for checking only: the app never loads them and phones never download them.

Code style: `npm run format` (Prettier, the same settings as Milestone: `.prettierrc.json`; here it is at
`/opt/node-tools/node_modules/prettier/bin/prettier.cjs`). Long lines are only text and HTML strings.

Then bump `SHELL` in `sw.js`, commit and push to `main`. Phones pick up the new version when the app is closed and
reopened.
