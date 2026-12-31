# Momentum: briefing for Claude

Momentum (Momentum Coach) is Pravin's personal fitness and food tracker: a web app (PWA) on his iPhone, served from
this repository (GitHub `PShingadia/Momentum`). Its sister app is Milestone (`PShingadia/Milestone`), his walk-and-ride
planner, which sends logged walks and rides into Momentum's Exercise tab. Both are worked on in one chat, "App
Development", for refinements and fixes.

## Working with Pravin
- Plain English, short answers; he reads on his phone. Lead with the answer. Screenshots are how he reports issues.
- Don't start building a larger change until he says "Go" (or clearly agrees). For anything bigger than a tweak,
  explain the idea first; offer a design mock-up (Design canvas) when it's about how a screen looks.
- Keep the code clean, small and documented so it's easy to audit and change. Remove old code rather than hide it.
  Format with Prettier before committing (`npm run format`, or `node /opt/node-tools/node_modules/prettier/bin/prettier.cjs
  --write` on the changed files): one statement per line, no packed one-liners.
- Before any big change, make a backup: note the current commit as the restore point and offer a zip of it.
- After a change: run the tests and look at it (screenshots at phone width, 320–430 px), bump the version (below), commit, push to `main`,
  and tell him to close and reopen the app to get it.

## After every update: the quality check (Pravin asked, 6 Dec 2026)
Before committing, go through the change and say in the reply that it was done:
- **Optimised:** nothing runs that doesn't need to (no polling, no work while hidden, nothing recomputed on every
  redraw that could be worked out once); no needless network calls; the battery tests pass.
- **Clean:** no duplicated logic (share a helper instead), no dead or commented-out code, no leftovers from the old
  way; names say what things are; one statement per line.
- **Documented:** each new file and function starts with a comment saying what it does and why; the README file
  table and "where to look" list, and this briefing, are up to date.
- **Checked:** the full tests pass with zero failures, a new check covers the new feature, and the screens were
  looked at at phone width (320–430 px).

## Built for anyone, not just Pravin
- Pravin may share the app, so nothing may be fixed to his numbers. Scales, ranges, targets and wording come from
  the user's own data and settings (units, goal). Chart scales are personal: `SCALE_BANDS` in `js/progress.js`
  centres each one on the user's early readings, and weight stretches to include their goal.
- Every change must work for all five goals (Lose weight, Maintain, Build muscle & stay lean, Build muscle / gain,
  General fitness). The tests open every tab for all five; never use his account.

## How it's built
- No build step: plain scripts share one global scope, loaded in the order at the bottom of `index.html`:
  `js/errors.js` first, then `config.js`, Supabase, `db.js`, `commonfoods.js`, `foodsearch.js`, then `js/core.js` …
  `js/main.js` last. Each file starts with a comment saying what it does:
  - `js/core.js` shared state, helpers, routine, targets; `js/today.js` the Today screen and coaching engine;
    `js/food.js` food log and the Add food form; `js/gestures.js` swipes and pull to refresh; `js/calendar.js` the day and week calendar;
    `js/findfood.js` Find a food and paste a list; `js/meals.js` saved meals and their schedules; `js/exercise.js` exercise log; `js/progress.js` weigh-ins, body charts, readings;
    `js/insights.js` Food Insights;
    `js/goals.js` goals, away dates, account; `js/assess.js` the coach's assessment; `js/coach.js` the AI coach; `js/voice.js` read-aloud and talk mode; `js/fold.js` folding cards (remembered on
    the phone; a card can set `data-fold-sum` for its folded line); `js/tips.js` one-time tips; `js/main.js` start-up.
  - `db.js` the data layer: a local copy on the phone synced to his Supabase project (table `docs`: user_id, col,
    id, data). `foodsearch.js` Open Food Facts search and barcodes; `commonfoods.js` everyday UK foods.
- `sw.js`: **bump `SHELL` (`momentum-shell-vNN`) on every change**, and add any new file to its `CORE` list. `LIBRARY`
  must match the Supabase address in `index.html` (tested): saved at install, so the app opens offline. It fetches app files with
  `cache: 'no-cache'` so a new page never runs with the last version's scripts (9 Dec: Weigh in's arrows did nothing).
- Tests: `CHROME_PATH=/usr/bin/google-chrome NODE_PATH=$(npm root -g) npm test` runs about 560 checks with a
  stand-in Supabase and made-up data (`tests/`, never his account; the app never loads them). Run them before every
  release and add a check for anything new; also look at screenshots at phone width.
- Battery: Pravin wants the least battery use possible. Nothing may run while the app is hidden: every `setInterval`
  checks `document.hidden` / `visibilityState` (or carries a `battery:` note saying how it stops); no polling (sync
  happens on opening the app); no endless animations at rest. The "battery" tests check all of this; keep them passing
  and extend them for anything new that repeats, animates or uses the network.
- Routine: planned sessions are the plan for today and later. From midday on the day (`ASK_FROM_HOUR`, `askNow` in
  core.js; Pravin, 9 Dec), and after, a planned session counts only
  if logged (a logged session of the same name, e.g. from Milestone, takes its place with real figures); unlogged
  ones sit in their day on Exercise with "Did you do it?" (Yes logs it, No marks it missed), and Today shows a
  one-line reminder for the last 7 days (`unconfirmedOn` in core.js, `didRowHtml` in exercise.js). Sessions done
  (`doneIn`) never include today's plan until it's logged. A day with a session waiting for "Did you do it?" is not a
  rest day (training target; the coach gets it as `planned_not_confirmed`); No makes it one. Burned calories are active calories ((MET − 1) × kg × h). A routine session's calories are always worked out
  now from its minutes and effort (`planDetails` in core.js), never a figure saved with the routine.
- Coaching (Dec 2026): training is judged on this week (Saturday to Friday) against the routine's planned days that
  have passed (`plannedDaysIn` in core.js), never the full weekly goal on a rolling 7 days. Weight milestones:
  `weightMilestones()` (hero and Progress › Milestones). Progressive overload is one tap a week, not logged sets
  (Pravin doesn't want to log sets): Saturday's briefing asks about last week (`checkins`, `overloadRun`). The plateau
  detector picks one fix: sleep, then training, then calories. Calories are judged on the week too: the to-do's calories
  item is done when today or the week so far is on target (`calBalance` in core.js, the same figures as This week so
  far), and the coach is sent `week_so_far`, `milestones` and `overload_answers`.
- Tab bar: floating (rounded, inset), but low: `--tab-bottom` in styles.css puts it 20 px up over the iPhone's home
  bar (Pravin, 6 Dec: "don't mind it floating, just right at the bottom"); page padding, tips and toasts use it too.
- Phone storage: the phone copy lives in localStorage (about 5 MB on an iPhone). ⚙ › Account & data shows how full
  it is (`phoneStore` in goals.js), and Today flags it at 50% (`STORE_WARN`): then move `db.js`'s phone copy to
  IndexedDB, as Xpense Trak does. Pravin asked to be told at 50% so it can be fixed in good time.
- Coach assessment (`js/assess.js`, issue 1): the check-in and chat share one worked-out assessment, so the coach never adds up
  days itself. Finished days only; nothing logged is unknown, not zero; past targets are worked out from current settings. A
  result that differs only because the dates moved on, or by a hair, doesn't change the conclusion (`settle`). The id covers
  the conclusions as told, not just the figures. "On track" needs every conclusion known and on plan (`overallOf`); where no
  rule says whether a difference matters (under target on Maintain), it says so and stops: Pravin's to decide. Raise
  `ASSESS_VERSION` and `COACH_ASSESS_VERSION` (coach.js) when a rule changes; without a matching assess.js the coach isn't asked
  (`loadAssess` fetches it again). What he was last told is kept in `coach/assessment`. It never changes a target.
- Coach conversation: only the messages (`#coach-list`) scroll and only the header drags it closed (`gestures.js`). The sheet is
  built once and updated in place, so a sync never takes the draft, keyboard or place; `fitCoach` keeps it above the keyboard.
- Coach food cards: "Add to" picks the meal before adding (`addFoodExtrasHtml`, `coachActionAt` in coach.js), and
  once added, Add again (asks first). On the Food tab, Move… on a meal's header moves all its logged items to another
  meal with Undo (`moveMealHtml` in food.js); automatic items stay put (Pravin, 8 Dec).
- Data safety: every delete or overwrite asks first (`confirmDialog`) and can be undone (change history in `db.js`,
  ⚙ › Undo & restore). Keep it that way for anything new.

- Accounts (v72): the queue, sends and fetches belong to one account (`account()` in `db.js`);
  each waiting change has its own stored key (`opKey`), added and removed but never rewritten, and one tab sends at a
  time (`oneTabAtATime`), so tabs can't lose each other's changes; list keys
  only with `storageKeys`, which copes with another tab changing them mid-scan. A browser without Web Locks sends
  nothing until the person confirms it's the only tab (`maySend`, Sync now);
  every request checks whose sign-in the library holds and carries that very key (`asOwner`; the coach does the same with
  `coachKey`), as another tab may have changed it before this page hears;
  an answer that arrives after a sign-in or sign-out is ignored (`session`), and a different account starts the page
  afresh (`changeAccount` in main.js). A change the phone can't store is never called saved (`unsaved()`). The old
  shared `mc-queue` is only added to an account when the person says it's theirs (`claimOldQueue`). Add a check to
  `tests/sync.js` for anything that touches this.

## Shared with Milestone
- The Supabase project and the `docs` table. Milestone writes exercise sessions (`col` `exercise`, `source`
  `milestone`) and a backup of its activity log (`col` `milestone`, id `activity`); keep those working.
- The Edge Function `coach` (Momentum's AI coach and Milestone's Ask Claude). Its **only copy** is in the Milestone
  repository: `supabase/functions/coach/index.ts`. Edit it there, then send Pravin the file to paste into Supabase ›
  Edge Functions › coach › Code › Deploy.

## Git
- Commit as `-c user.name=Claude -c user.email=noreply@anthropic.com`; push with `git -c push.negotiate=true push`.
- Tags and new branches are refused (403): use commit hashes as restore points.
- Restore points: `fc04b91` (1 Dec 2026), `909cd1c` (v27, 3 Dec), `5f62d9b` (v34, 4 Dec: goals fixes, waist graph,
  personal scales, automatic meal history), `217e32d` (v40, before the saved meals redesign),
  `405378d` (v45, before the tests, tips and tidy-up), `2eecb9b` (v46 with the full checks, before the code was
  unpacked), `c2e93a7` (v47, before Food Insights and voice got their own files), `3176c84` (v48, before food.js was split),
  `cda9229` (v49, before the day and week calendar), `7701650` (v50, before the calendar's Today button), `fdd4345` (v51 with fixed tests, before the battery checks), `b8b6e11` (v52, before the calorie fixes),
  `f8438aa` (v53, before a past planned session needed logging to count), `a5f4469` (v56, before the storage line), `1c96db7` (v57, before milestones, the overload question and the plateau detector), `84e6b9b` (v58, before macros in the meal headers), `c722bfe` (v59, before the week-aware calories item and the flat tab bar), `455bc00` (v60, before the tab bar went back to floating, lower), `771827c` (v61, before unconfirmed days stopped counting as rest days), `fc8dc8d` (v62, before "Did you do it?" from 7pm on the day), `a37c898` (v63, before routine calories by the formula), `faadf46` (v64, before the meal picker, Add again and Move…), `f5a15dc` (v65, before automatic foods were matched by meal), `5e8a724` (v66, before the weigh-in day bar), `9ce1422` (v67, before updates were checked with the server), `7dd9a6b` (v68, before "Did you do it?" moved to midday), `c359b06` (v69, before the summary table tidy-up), `a2e84e4` (v70, before one queue per account).
- `README.md` has a table of every file and where to look by what's on screen; keep it up to date.
