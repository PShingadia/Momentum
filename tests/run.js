/* Momentum tests: opens the real app in a headless browser at phone size, with a stand-in Supabase and made-up data
   (tests/fakes.js), and checks what a person would see and do. Nothing here touches a real account.

   npm test                 run everything
   npm test -- insights     run only tests whose name contains "insights"

   Set CHROME_PATH to use an installed Chrome instead of Playwright's own browser. */
'use strict';
const path = require('path');
const fs = require('fs');
const {chromium} = require('playwright');
const {useFakes, seedRows, fakeLibrary, SITE, APP, unfaked} = require('./fakes');

const TODAY = '2026-12-04'; // a Friday; the clock is fixed at 11am (late morning, so dates never drift and today's plan is still the plan)
const NOW = new Date(TODAY + 'T11:00:00Z');
const GOALS = ['lose', 'maintain', 'recomp', 'gain', 'fitness'];
const ONLY = process.argv.slice(2).filter(a => !a.startsWith('--'));

let failed = 0,
  passed = 0;
const check = (ok, what, detail) => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? '✓' : '✗'} ${what}${ok || detail === undefined ? '' : '  →  ' + JSON.stringify(detail)}`);
};

/* A fresh app at phone size, signed in as the stand-in person. Tips are marked as seen unless opts.tips. */
async function openApp(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: {width: opts.width || 390, height: 844},
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block', // the tests answer every request themselves
    timezoneId: 'Europe/London',
    locale: 'en-GB'
  });
  const page = await ctx.newPage();
  // a fixed clock, or with liveClock one the test can wind forward (page.clock.runFor) to fire the app's timers
  // opts.today: another day for the clock and the made-up data (default the Friday TODAY)
  const now = opts.at ? new Date(opts.at) : opts.today ? new Date(opts.today + 'T11:00:00Z') : NOW;
  if (opts.liveClock) await page.clock.install({time: now});
  else await page.clock.setFixedTime(now);
  // each test has its own new browser context, so the phone's storage starts empty; this fills in the starting
  // values only where nothing is stored yet, so reopening the app (page.reload) keeps what the app saved
  await page.addInitScript(
    ([tips, store]) => {
      const seed = (k, v) => localStorage.getItem(k) === null && localStorage.setItem(k, v);
      try {
        if (!tips) seed('momentum-tips', JSON.stringify({insights: 1, fold: 1, edit: 1, readings: 1}));
        Object.keys(store || {}).forEach(k => seed(k, store[k]));
      } catch (e) {}
    },
    [!!opts.tips, opts.store]
  );
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const rows = await useFakes(page, {
    goalType: opts.goal || 'recomp',
    today: opts.today || (opts.at && opts.at.slice(0, 10)) || TODAY
  });
  await page.goto(APP);
  await page.waitForFunction(() => window.state && state.ready, null, {timeout: 10000});
  await page.waitForTimeout(400);
  const run = async (fn, arg, wait = 250) => {
    const r = await page.evaluate(fn, arg);
    await page.waitForTimeout(wait);
    return r;
  };
  const tab = name => run(n => window.__mc.goToTab(n), name, 400);
  return {page, ctx, errors, run, tab, rows};
}

const tests = [];
const test = (name, fn) => tests.push({name, fn});

/* ---------- start-up and every screen, for all five goals ---------- */
test('every tab opens without errors, for each goal', async browser => {
  for (const goal of GOALS) {
    const {page, ctx, errors, tab} = await openApp(browser, {goal});
    const seen = {};
    for (const t of ['today', 'food', 'exercise', 'progress', 'insights', 'coach']) {
      await tab(t);
      seen[t] = await page.evaluate(t => {
        const v = document.getElementById('view-' + t);
        return !!v && v.classList.contains('active') && v.innerText.trim().length > 40;
      }, t);
    }
    check(
      Object.values(seen).every(Boolean),
      `${goal}: Today, Food, Exercise, Progress, Food Insights and Coach all show`,
      seen
    );
    check(!errors.length, `${goal}: no errors`, errors);
    await ctx.close();
  }
});

/* ---------- coaching: training this week, milestones, overload and plateau ---------- */
test('training: judged on this week’s planned days so far, so a new week isn’t “behind”', async browser => {
  const routine = {mon: ['Push'], tue: ['Pull'], wed: ['Legs'], thu: ['Push'], fri: [], sat: ['Pull'], sun: ['Legs']};
  const flagOf = () => analyzeWeek().flags.find(f => /^Training/.test(f.title)) || null;
  // Sunday 6 Dec: Saturday and Sunday done, nothing logged last week
  let {page, ctx, errors, run} = await openApp(browser, {today: '2026-12-06'});
  await run(
    r => {
      DB.doc('plan/weekly').set(Object.assign({startDate: '2026-10-01'}, r));
      DB.collection('exercise').add({date: '2026-12-05', type: 'Pull', durationMin: 60, intensity: 'moderate'});
      DB.collection('exercise').add({date: '2026-12-06', type: 'Legs', durationMin: 60, intensity: 'moderate'});
    },
    routine,
    600
  );
  const sun = await page.evaluate(flagOf);
  check(sun === null, 'Sunday, two done of two planned: not behind', sun);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
  // Friday 4 Dec: 2 of the 6 planned days so far done
  ({page, ctx, errors, run} = await openApp(browser));
  await run(
    r => {
      DB.doc('plan/weekly').set(Object.assign({startDate: '2026-10-01'}, r));
      DB.collection('exercise').add({date: '2026-11-28', type: 'Pull', durationMin: 60, intensity: 'moderate'});
      DB.collection('exercise').add({date: '2026-12-01', type: 'Pull', durationMin: 60, intensity: 'moderate'});
    },
    routine,
    600
  );
  const fri = await page.evaluate(flagOf);
  check(
    fri &&
      fri.title === 'Training is behind this week' &&
      /^2 of 6 planned sessions done so far this week/.test(fri.evidence),
    'Friday, 2 of 6 planned done: behind, with the count',
    fri
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('milestones: a step every kg on whole numbers, reached ones dated, the next on Today', async browser => {
  const {page, ctx, errors, run, tab} = await openApp(browser);
  const ms = await page.evaluate(() => weightMilestones().items.map(m => +m.kg.toFixed(2)));
  check(JSON.stringify(ms) === '[72,73,74,75]', 'from 71 to 75 kg: 72, 73, 74 and the goal', ms);
  await tab('progress');
  const card = await page.evaluate(() => {
    const c = [...document.querySelectorAll('#view-progress .card')].find(x => /^Milestones/.test(x.textContent));
    return (
      c && {
        rows: c.querySelectorAll('.road-row').length,
        next: (c.querySelector('.road-row.next') || {}).textContent,
        goal: /75 kg · goal/.test(c.textContent)
      }
    );
  });
  check(
    card && card.rows === 4 && /^72 kg/.test(card.next) && card.goal,
    'Progress: the Milestones card, 72 kg next',
    card
  );
  await tab('today');
  const hero = await page.evaluate(() => ({
    next: ($('hero-goal').querySelector('.hero-next') || {}).textContent,
    ticks: $('hero-goal').querySelectorAll('.hero-bar i').length
  }));
  check(/^Next: 72 kg/.test(hero.next) && hero.ticks === 3, 'Today: the next milestone and a tick for each', hero);
  // started lower: the ones passed are ticked with the day the 7-day average got there
  await run(() => DB.doc('goals/current').update({startWeight: 68.5}), null, 500);
  const done = await page.evaluate(() =>
    weightMilestones()
      .items.filter(m => m.reached)
      .map(m => [m.kg, m.since])
  );
  check(
    done.length >= 2 && done.every(d => /^\d{4}-\d\d-\d\d$/.test(d[1])),
    'reached milestones carry the date they were reached',
    done
  );
  // pounds: a step every 2 lb
  await run(() => DB.doc('goals/current').update({units: 'lb', startWeight: 71}), null, 500);
  const lb = await page.evaluate(() => weightMilestones().items.map(m => Math.round(wDisp(m.kg) * 10) / 10));
  check(lb.slice(0, -1).every(v => v % 2 === 0) && lb[0] === 158, 'in pounds: every 2 lb (158, 160, …)', lb);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('overload and plateau: Saturday’s one-tap question, and the plateau picks one fix', async browser => {
  const {page, ctx, errors, run, tab} = await openApp(browser, {today: '2026-12-05'});
  await tab('coach');
  const ask = await page.evaluate(() => (document.querySelector('.ov-ask p') || {}).textContent);
  check(ask === 'Did you add weight or reps last week?', 'Saturday: the briefing asks about last week', ask);
  await page.evaluate(() => document.querySelector('[data-ov="y"]').click());
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => ({
    c: state.checkins['2026-11-28'],
    undo: getComputedStyle($('toast-undo')).display !== 'none',
    report: state.reportText
  }));
  check(saved.c && saved.c.overload === true && saved.undo, 'Yes is saved for that week, with Undo', saved);
  check(/Overload: added weight or reps/.test(saved.report), 'the weekly report says so', saved.report);
  // three flat weeks: weight 71.5 every day
  await run(
    () => {
      for (let i = 0; i < 30; i++) {
        const d = addDays(todayStr(), -i);
        DB.collection('weighins').doc(d).set({date: d, weightKg: 71.5});
      }
    },
    null,
    800
  );
  const pick = async (setup, goal) =>
    page.evaluate(
      ([s, g]) => {
        state.checkins = s.checkins;
        Object.keys(state.weighins).forEach(d => (state.weighins[d].sleepHours = s.sleep || 0));
        state.goals.goalType = g;
        const a = analyzeWeek(),
          f = a.flags.find(x => /^Plateau|^Lifts/.test(x.title));
        return {title: f && f.title, fix: f && f.fix, wins: a.wins};
      },
      [setup, goal || 'recomp']
    );
  let r = await pick({checkins: {}});
  check(
    r.title === 'Plateau: weight flat for 3 weeks' && /150 kcal/.test(r.fix),
    'flat, sleep and lifts unknown: calories',
    r
  );
  const no2 = {'2026-11-28': {overload: false}, '2026-11-21': {overload: false}};
  r = await pick({checkins: no2});
  check(/2\.5 kg/.test(r.fix), 'flat, no overload 2 weeks: training', r);
  r = await pick({checkins: no2, sleep: 6});
  check(/7\+ hours/.test(r.fix), 'flat and short of sleep: sleep first', r);
  r = await pick({checkins: no2}, 'maintain');
  check(r.title === 'Lifts not progressing', 'Maintain: no plateau on weight, but lifts not progressing is flagged', r);
  r = await pick({checkins: {'2026-11-28': {overload: true}, '2026-11-21': {overload: true}}}, 'maintain');
  check(r.wins.includes('Progressive overload 2 weeks running.'), 'two weeks of overload: a win', r.wins);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('meal headers: each meal shows its calories, protein, carbs and fat', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('food');
  const h = await page.evaluate(() => {
    const g = [...document.querySelectorAll('#food-list .meal-group')].find(x => x.querySelector('.entry'));
    const items = state.food.filter(
      f => f.date === state.foodDate && g.querySelector('h3').textContent.toLowerCase().includes(f.meal)
    );
    const tot = k => Math.round(items.reduce((s, f) => s + (+f[k] || 0), 0));
    return {
      text: g.querySelector('.totals').textContent,
      want: tot('calories') + ' kcal' + tot('protein') + 'g P · ' + tot('carbs') + 'g C · ' + tot('fat') + 'g F'
    };
  });
  check(h.text === h.want, 'the header adds up the meal’s entries', h);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('calories to-do: a day under after a day over counts as done when the week is on track', async browser => {
  const {page, ctx, errors, run, tab} = await openApp(browser, {today: '2026-12-06'});
  // Saturday 258 over, Sunday 303 under: the week is 45 under
  await run(
    () => {
      [
        ['2026-12-05', 258],
        ['2026-12-06', -303]
      ].forEach(([d, off]) => {
        const need = Math.round(dayTargetsFor(d).cal + off - dayTotalsFor(d).cal);
        DB.collection('food').add({
          date: d,
          meal: 'snack',
          description: 'Balance',
          calories: need,
          protein: 0,
          carbs: 0,
          fat: 0
        });
      });
    },
    null,
    800
  );
  await tab('today');
  const r = await page.evaluate(() => {
    const it = [...document.querySelectorAll('.check-item')].find(x =>
      /^Calories:/.test(x.querySelector('.check-label').textContent)
    );
    const wk = calBalance(startOfWeek(todayStr()), addDays(startOfWeek(todayStr()), 6), todayStr());
    return {
      done: it.classList.contains('done'),
      msg: it.querySelector('.check-msg').textContent,
      run: Math.round(wk.run),
      coach: coachSummary().week_so_far
    };
  });
  check(r.run === -45, 'the week so far is 45 under', r.run);
  check(
    r.done && /303 kcal under today, but on track for the week \(−45\)/.test(r.msg),
    'calories: done, with the week’s balance',
    r.msg
  );
  check(
    r.coach && r.coach.balance_kcal === -45 && r.coach.on_track === true,
    'the coach is told the same week',
    r.coach
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('tab bar: floats low, just above the bottom edge', async browser => {
  const {page, ctx, errors} = await openApp(browser);
  const b = await page.evaluate(() => ({
    bottom: Math.round($('tabbar').getBoundingClientRect().bottom),
    h: innerHeight
  }));
  check(b.h - b.bottom === 8, 'the bar sits 8 px above the bottom (20 px up over an iPhone home bar)', b);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('a planned session waiting for “Did you do it?” is not a rest day (targets and coach)', async browser => {
  const {page, ctx, errors, run, tab} = await openApp(browser);
  // routine: Chest on Thursdays; Thursday 3 Dec has passed with nothing logged
  await run(() => DB.doc('plan/weekly').set({startDate: '2026-10-01', thu: ['Chest & Shoulders']}), null, 600);
  const before = await page.evaluate(() => {
    const day = coachSummary().last_28_days.find(x => x.date === '2026-12-03');
    return {
      rest: dayTargetsFor('2026-12-03').rest,
      coach: day && {rest: day.rest_day, waiting: day.planned_not_confirmed}
    };
  });
  check(before.rest === false, 'unconfirmed: the day keeps its training target', before);
  check(
    before.coach && before.coach.rest === false && before.coach.waiting[0] === 'Chest & Shoulders',
    'the coach is told it’s planned, not confirmed',
    before.coach
  );
  // No: missed, so now it is a rest day
  await tab('exercise');
  await page.evaluate(() => {
    const b = document.querySelector('[data-did-no]');
    if (b) b.click();
  });
  await page.waitForTimeout(500);
  const cf = await page.$('.confirm-ov [data-cf="1"]');
  if (cf) await cf.click();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => dayTargetsFor('2026-12-03').rest);
  check(after === true, 'answered No: a rest day', after);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('coach: a long reply opens at its start, not its end', async browser => {
  const {page, ctx, errors, run} = await openApp(browser);
  await run(
    () => {
      const long = Array.from({length: 40}, (_, i) => 'Line ' + (i + 1) + ' of a long reply about your week.').join(
        '\n'
      );
      DB.doc('coach/chat').set({
        messages: [
          {role: 'user', text: 'How am I doing?'},
          {role: 'assistant', text: long}
        ]
      });
    },
    null,
    500
  );
  await page.evaluate(() => openCoach());
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const list = $('coach-list'),
      all = list.querySelectorAll('.cb-msg'),
      last = all[all.length - 1];
    return {
      gap: Math.round(last.getBoundingClientRect().top - list.getBoundingClientRect().top),
      scrolled: list.scrollTop > 0
    };
  });
  check(r.scrolled && r.gap >= 0 && r.gap <= 16, 'the newest reply’s first line is at the top of the conversation', r);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('“Did you do it?” comes up from midday on the day the session was planned', async browser => {
  const gym = () => DB.doc('plan/weekly').set({startDate: '2026-10-01', fri: ['Gym']});
  // morning: still the plan
  let {page, ctx, errors, run, tab} = await openApp(browser, {at: '2026-12-04T11:30:00Z'});
  await run(gym, null, 600);
  const noon = await page.evaluate(() => ({
    ask: unconfirmedOn(todayStr()).length,
    plan: sessionsOn(todayStr()).map(s => s.type + (s.virtual ? '?' : ''))
  }));
  check(noon.ask === 0 && noon.plan.join() === 'Gym?', 'at 11.30am it is still planned, not asked', noon);
  await ctx.close();
  // 12.30pm: asked, everywhere, and still a training day until answered
  ({page, ctx, errors, run, tab} = await openApp(browser, {at: '2026-12-04T12:30:00Z'}));
  await run(gym, null, 600);
  await tab('today');
  const eve = await page.evaluate(() => ({
    ask: unconfirmedOn(todayStr()).map(s => s.type),
    rest: dayTargetsFor(todayStr()).rest,
    nudge: ($('today-content').querySelector('.did-nudge') || {}).textContent || '',
    inNudge: unconfirmedIn(addDays(todayStr(), -ASK_DAYS), todayStr()).some(s => s.date === todayStr())
  }));
  check(eve.ask.join() === 'Gym' && eve.rest === false, '12.30pm: asked, and still a training day', eve);
  check(eve.inNudge && /planned sessions? not logged/.test(eve.nudge), 'Today’s reminder includes it', eve);
  await tab('exercise');
  const ex = await page.evaluate(() => !!document.querySelector('.exday.today .did-row'));
  check(ex, 'the Exercise tab asks in today’s card', ex);
  await tab('coach');
  const todo = await page.evaluate(() => {
    const it = [...document.querySelectorAll('.check-item')].find(x =>
      /^Gym/.test(x.querySelector('.check-label').textContent)
    );
    return it && {msg: it.querySelector('.check-msg').textContent, btns: !!it.querySelector('[data-did-yes]')};
  });
  check(todo && todo.msg === 'Did you do it?' && todo.btns, 'the to-do asks, with Yes and No', todo);
  await page.evaluate(() => document.querySelector('.check-item [data-did-yes]').click());
  await page.waitForTimeout(600);
  const logged = await page.evaluate(() => realSessionsOn(todayStr()).map(s => s.type));
  check(logged.join() === 'Gym', 'Yes logs today’s session', logged);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('routine sessions: calories always by the current formula, not a figure saved with the routine', async browser => {
  const {page, ctx, errors, run} = await openApp(browser);
  await run(
    () =>
      DB.doc('plan/weekly').set({
        startDate: '2026-10-01',
        sat: ['Run'],
        details: {Run: {durationMin: 20, intensity: 'intense', caloriesBurned: 320}}
      }),
    null,
    600
  );
  const r = await page.evaluate(() => ({
    shown: planDetails('Run').caloriesBurned,
    formula: estimateBurn('Run', 20, 'intense').kcal,
    next: sessionsOn('2026-12-05').map(s => s.caloriesBurned),
    coach: coachSummary().routine_details.Run.caloriesBurned
  }));
  check(r.shown === r.formula && r.shown < 300, 'a hard 20-minute run uses the formula (not the saved 320)', r);
  check(r.next[0] === r.formula && r.coach === r.formula, 'the same figure on the plan and for the coach', r);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('coach foods: pick the meal before adding, and Add again after deleting', async browser => {
  const {page, ctx, errors, run} = await openApp(browser);
  await run(
    () =>
      DB.doc('coach/chat').set({
        messages: [
          {role: 'user', text: 'Roast for lunch'},
          {
            role: 'assistant',
            text: 'Here it is.',
            actions: [
              {
                type: 'add_food',
                date: todayStr(),
                items: [
                  {meal: 'dinner', description: 'Roast beef', calories: 220, protein: 30, carbs: 0, fat: 10},
                  {meal: 'dinner', description: 'Roast potatoes', calories: 240, protein: 4, carbs: 36, fat: 9}
                ]
              }
            ]
          }
        ]
      }),
    null,
    500
  );
  await page.evaluate(() => openCoach());
  await page.waitForTimeout(300);
  const pre = await page.evaluate(() => document.querySelector('[data-coach-meal="m1|0"]').value);
  check(pre === 'dinner', 'the card shows the coach’s meal', pre);
  await page.selectOption('[data-coach-meal="m1|0"]', 'lunch');
  await page.click('[data-coach-act="m1|0"]');
  await page.waitForTimeout(600);
  const meals = () => page.evaluate(() => state.food.filter(f => /^Roast/.test(f.description)).map(f => f.meal));
  let m = await meals();
  check(m.length === 2 && m.every(x => x === 'lunch'), 'added to lunch, as picked', m);
  const again = await page.$('[data-coach-again="m1|0"]');
  check(!!again, 'once added, the card offers Add again', !!again);
  await again.click();
  await page.waitForTimeout(200);
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(600);
  m = await meals();
  check(m.length === 4, 'Add again asks first, then adds them again', m);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('summary table: one line per row on a phone, current row tinted, nothing clipped or scrolling', async browser => {
  for (const w of [320, 390]) {
    const {page, ctx, errors, tab} = await openApp(browser, {width: w});
    await tab('today');
    for (const per of ['week', 'month', 'year']) {
      await page.click('[data-wkp="' + per + '"]');
      const r = await page.evaluate(() => {
        const t = document.querySelector('.wk-table'),
          row = t.querySelector('.wk-row.today[aria-current]'),
          tops = row ? [...row.children].slice(1).map(s => Math.round(s.getBoundingClientRect().top)) : [];
        return {
          over: t.scrollWidth > t.clientWidth,
          soFar: /so far|\(today\)/.test(t.textContent),
          current: !!row,
          figuresOneLine: new Set(tops).size === 1
        };
      });
      check(!r.over && !r.soFar && r.current && r.figuresOneLine, w + ' px ' + per + ': fits, current row tinted', r);
    }
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  }
});

test('updates: app files are checked with the server, so a new page never runs with old scripts', async () => {
  const sw = require('fs').readFileSync(require('path').join(__dirname, '..', 'sw.js'), 'utf8');
  check(/fetch\(req, \{cache: 'no-cache'\}\)/.test(sw), 'own files are fetched with no-cache', '');
});

/* ---------- opening without signal: the real sw.js, in the browser, with made-up servers ---------- */

/* A phone with the real service worker. `net` says what the made-up servers do from now on: offline, or the library's
   server `library` 'ok', 'down' (answers 503) or 'cut off' (the connection drops), and which `worker` is published. */
async function workerPhone(browser, worker) {
  const net = {offline: false, library: 'ok', worker},
    library = fakeLibrary(seedRows('recomp', TODAY));
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'Europe/London'});
  await ctx.route(/^https?:/, r => {
    const url = r.request().url();
    if (net.offline) return r.abort();
    if (url.startsWith(SITE + 'sw.js')) return r.fulfill({contentType: 'text/javascript', body: net.worker});
    if (url.startsWith(SITE)) {
      const file = new URL(url).pathname.slice(1) || 'index.html';
      return r.fulfill({path: path.join(__dirname, '..', file)});
    }
    if (!/supabase-js/.test(url)) {
      if (!/fonts\.googleapis|fonts\.gstatic/.test(url)) unfaked.push(url);
      return r.abort();
    }
    // only the worker's own request fails: the page has its copy
    if (net.library === 'cut off' && r.request().serviceWorker()) return r.abort();
    const status = net.library === 'down' && r.request().serviceWorker() ? 503 : 200;
    return r.fulfill({
      status,
      contentType: 'text/javascript',
      headers: {'access-control-allow-origin': '*'},
      body: library
    });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  // opens the app; true if it starts and shows the person's entries
  const open = async () => {
    await page.goto(APP).catch(() => {});
    return page
      .waitForFunction(() => window.state && state.ready && state.food.length > 0, null, {timeout: 4000})
      .then(
        () => true,
        () => false
      );
  };
  // installs the published worker, waits until none is part-way through, then says what the phone has
  const settled = () =>
    page.evaluate(async () => {
      // a new address each time, as the browser's own check for a changed worker can't be answered by a test
      const reg = await navigator.serviceWorker.register('sw.js?' + performance.now());
      for (let w; (w = reg.installing || reg.waiting || (reg.active.state !== 'activated' && reg.active));)
        await new Promise(done => w.addEventListener('statechange', done, {once: true}));
      return {caches: await caches.keys(), signIn: localStorage.getItem('test-sign-in')};
    });
  return {ctx, page, net, open, settled};
}
const SW = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
// the last version's worker, which kept the library only once a page had asked for it
const OLD_SW = SW.replace(/momentum-shell-v\d+/, 'momentum-shell-v0').replace('[...CORE, LIBRARY]', 'CORE');
const SHELL = SW.match(/momentum-shell-v\d+/)[0];

test('offline MO-SW-COLD-OFFLINE: opened once, then no signal: it opens', async browser => {
  const {ctx, net, open, settled} = await workerPhone(browser, SW);
  check(await open(), 'opens with signal');
  await settled();
  net.offline = true;
  check(await open(), 'and without, though that was the first visit');
  await ctx.close();
});

test('offline MO-SW-COLD-OFFLINE: signal lost just after an update: it opens, still signed in', async browser => {
  const {ctx, page, net, open, settled} = await workerPhone(browser, OLD_SW);
  await open();
  await settled();
  await open(); // the old worker now has the library too
  await page.evaluate(() => localStorage.setItem('test-sign-in', 'kept'));
  net.worker = SW;
  const has = await settled();
  check(
    has.caches.join() === SHELL && has.signIn === 'kept',
    'updated: only the new copy is left; sign-in untouched',
    has
  );
  net.offline = true;
  check(await open(), 'opens without signal');
  await ctx.close();
});

for (const library of ['down', 'cut off'])
  test(`offline MO-SW-COLD-OFFLINE: library ${library} during an update: the old version stays whole`, async browser => {
    const {ctx, page, net, open, settled} = await workerPhone(browser, OLD_SW);
    await open();
    await settled();
    await open();
    await page.evaluate(() => localStorage.setItem('test-sign-in', 'kept'));
    Object.assign(net, {worker: SW, library});
    const has = await settled();
    check(has.caches.includes('momentum-shell-v0') && has.signIn === 'kept', 'the old copy and sign-in are kept', has);
    net.offline = true;
    check(await open(), 'opens without signal');
    Object.assign(net, {offline: false, library: 'ok'});
    await open();
    const later = await settled();
    check(later.caches.join() === SHELL, 'the update goes in once the library can be reached', later);
    net.offline = true;
    check(await open(), 'and then opens without signal');
    await ctx.close();
  });

test('offline MO-SW-COLD-OFFLINE: the worker keeps the very library the page loads', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const [url] = html.match(/https:[^"]*supabase-js@[\d.]+[^"]*/);
  check(SW.includes(`const LIBRARY = '${url}'`), 'same address and version in index.html and sw.js', url);
});

test('weigh-in: ‹ › and the calendar choose the day, and fill the form with what was saved', async browser => {
  const {page, ctx, errors, run, tab} = await openApp(browser);
  await run(
    () =>
      DB.collection('weighins')
        .doc(addDays(todayStr(), -2))
        .set({date: addDays(todayStr(), -2), weightKg: 70.4}),
    null,
    400
  );
  await tab('progress');
  const at = () =>
    page.evaluate(() => ({
      d: $('pw-date').value,
      label: $('pw-day-label').textContent,
      w: $('pw-weight').value,
      next: $('pw-next').disabled
    }));
  let s = await at();
  check(s.label === 'Today' && s.next, 'opens on today, and › can’t go past it', s);
  await page.click('#pw-prev');
  await page.click('#pw-prev');
  s = await at();
  check(s.w === '70.4' && !s.next, 'two days back shows that day’s weight', s);
  await page.click('#pw-day-label');
  const pop = await page.evaluate(() => {
    const p = $('cal-pop').getBoundingClientRect(),
      l = $('pw-day-label').getBoundingClientRect();
    return {below: p.top >= l.bottom, dots: document.querySelectorAll('#cal-pop .cal-dot.on').length};
  });
  check(pop.below && pop.dots >= 1, 'the calendar opens under the day, with a dot on weigh-in days', pop);
  await page.click('#cal-pop [data-cal-day="' + (await page.evaluate(() => todayStr())) + '"]');
  s = await at();
  const shut = await page.evaluate(() => !$('cal-pop'));
  check(s.label === 'Today' && shut, 'picking a day in the calendar goes to it', s);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('food: an automatic item stays when the same food is logged in another meal', async browser => {
  const {page, ctx, errors, run} = await openApp(browser);
  const autoEggs = () =>
    page.evaluate(() => foodOn(todayStr()).filter(f => f.auto && /^Egg whites/.test(f.description)).length);
  check((await autoEggs()) === 1, 'the automatic pre-workout item is there', await autoEggs());
  const add = meal =>
    run(
      m => DB.collection('food').add({date: todayStr(), meal: m, description: 'Egg whites (12)', calories: 192}),
      meal,
      400
    );
  await add('snack');
  check(
    (await autoEggs()) === 1,
    'the same food as a snack is a second one: the automatic one stays',
    await autoEggs()
  );
  await add('preworkout');
  check((await autoEggs()) === 0, 'logged in its own meal: the automatic one steps aside', await autoEggs());
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('food: Move… puts a whole meal in another meal, with Undo', async browser => {
  const {page, ctx, errors, run, tab} = await openApp(browser);
  await run(
    () => {
      ['Beef', 'Potatoes'].forEach(d =>
        DB.collection('food').add({
          date: todayStr(),
          meal: 'dinner',
          description: d,
          calories: 200,
          protein: 10,
          carbs: 10,
          fat: 5
        })
      );
    },
    null,
    500
  );
  await tab('food');
  await page.selectOption('[data-move-meal="dinner"]', 'lunch');
  await page.waitForTimeout(500);
  const where = () =>
    page.evaluate(() => state.food.filter(f => /^(Beef|Potatoes)$/.test(f.description)).map(f => f.meal));
  let m = await where();
  check(m.length === 2 && m.every(x => x === 'lunch'), 'both moved to lunch', m);
  await page.click('#toast-undo');
  await page.waitForTimeout(500);
  m = await where();
  check(
    m.every(x => x === 'dinner'),
    'Undo puts them back',
    m
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- phone storage ---------- */
test('storage: ⚙ shows how full the phone store is, and Today flags it at half full', async browser => {
  let {page, ctx, errors, tab} = await openApp(browser);
  await tab('goals');
  const sum = await page.textContent('#store-sum');
  check(/^(Under 0\.1|\d+\.\d) MB of about 5 MB \(\d+%\)$/.test(sum), 'Account & data shows the storage used', sum);
  await tab('today');
  check(!(await page.$('[data-action="storage"]')), 'no storage flag while under half full');
  check(!errors.length, 'no errors', errors);
  await ctx.close();
  // about 2.7 MB of other data: over half full
  ({page, ctx, errors, tab} = await openApp(browser, {store: {'test-filler': 'x'.repeat(1400000)}}));
  await tab('today');
  const flag = await page.textContent('[data-action="storage"]').catch(() => '');
  check(/Phone storage is [5-9]\d% full/.test(flag), 'over half full: Today says so', flag);
  await page.click('[data-action="storage"]');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    goals: document.getElementById('view-goals').classList.contains('active'),
    sum: document.getElementById('store-sum').textContent
  }));
  check(after.goals && /Over half full/.test(after.sum), 'tapping it opens ⚙ at the storage line', after);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- nothing logged is lost on the way to the cloud, or sent to the wrong account ---------- */
// the data layer on its own (tests/sync.js), then the same through the real screens
require('./sync')(test, check);

test('sync DL-01: a change made while phone storage is full still reaches the cloud', async browser => {
  const {page, ctx, errors} = await openApp(browser);
  const r = await page.evaluate(async () => {
    // fill what is left of the phone's storage, to the last character
    for (let fill = 'x'.repeat(1 << 20), n = 0; fill;) {
      try {
        localStorage.setItem('test-fill-' + n++, fill);
      } catch (e) {
        fill = fill.slice(0, fill.length >> 1);
      }
    }
    await DB.doc('food/dl01').set({date: '2026-12-04', meal: 'lunch', description: 'Full', calories: 1});
    await new Promise(done => setTimeout(done, 300));
    return {
      sent: window.__cloud.upserts.filter(u => u.id === 'dl01').length,
      waiting: MomentumStore.queue().length,
      status: MomentumStore.status
    };
  });
  check(r.sent === 1 && r.waiting === 0 && r.status === 'synced', 'sent once, nothing left waiting', r);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync DL-02: a change sent while the app is still fetching stays on screen', async browser => {
  const {page, ctx, errors} = await openApp(browser);
  const r = await page.evaluate(async () => {
    const S = MomentumStore,
      table = S.client.from('docs'),
      range = table.range,
      old = await range(0, 999),
      gone = old.data.find(d => d.col === 'food').id,
      answers = [];
    // two overlapping fetches, both answered with the copy from before the changes
    table.range = () => new Promise(answer => answers.push(() => answer({error: null, data: old.data.slice(0, 999)})));
    const pulls = [S.pull()];
    await DB.doc('food/dl02').set({date: '2026-12-04', meal: 'lunch', description: 'Mid-fetch', calories: 1});
    await DB.doc('food/' + gone).delete();
    await new Promise(done => setTimeout(done, 300));
    pulls.push(S.pull());
    const shown = [];
    for (const i of [0, 1]) {
      answers[i]();
      await pulls[i];
      shown.push({added: !!S.cache.food.dl02, deleted: !S.cache.food[gone]});
    }
    table.range = range;
    return {shown, sent: window.__cloud.upserts.some(u => u.id === 'dl02')};
  });
  check(
    r.sent && r.shown.every(s => s.added && s.deleted),
    'the new entry stays and the deleted one stays gone, after each fetch',
    r
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

const signInAs = async (page, email) => {
  await page.fill('#auth-email', email);
  await page.fill('#auth-pass', 'made-up');
  await page.click('#auth-submit');
};
const ready = page => page.waitForFunction(() => window.state && state.ready && MomentumStore.status === 'synced');
const goOffline = page =>
  page.evaluate(() => Object.defineProperty(navigator, 'onLine', {configurable: true, get: () => false}));

test('sync MO-DL03-CANDIDATE (screens): signed out with an unsent entry, someone else signs in, then the first person again', async browser => {
  const {page, ctx, errors} = await openApp(browser);
  await goOffline(page);
  await page.evaluate(() =>
    DB.doc('food/a1').set({date: '2026-12-04', meal: 'lunch', description: 'A only', calories: 1})
  );
  await page.evaluate(() => {
    window.__firstPage = true;
    window.__cloud.onAuth('SIGNED_OUT', null);
  });
  check(await page.isVisible('#gate-auth'), 'signed out: the sign-in screen shows');
  const refused = await page.evaluate(() =>
    DB.doc('food/late')
      .set({date: '2026-12-04'})
      .then(
        () => false,
        () => true
      )
  );
  check(refused, 'a late change while signed out is refused, not kept for the next person');
  await signInAs(page, 'user-b@example.com');
  await page.waitForFunction(() => !window.__firstPage);
  await ready(page);
  const b = await page.evaluate(() => ({
    user: MomentumStore.user.id,
    food: state.food.length,
    goals: state.goals,
    sent: window.__cloud.upserts.length,
    asked: !!document.querySelector('.confirm-ov')
  }));
  check(
    b.user === 'user-b' && b.food === 0 && !b.goals && b.sent === 0 && !b.asked,
    'B sees none of it and sends none of it',
    b
  );
  await page.evaluate(() => {
    window.__firstPage = true;
    window.__cloud.onAuth('SIGNED_OUT', null);
  });
  await signInAs(page, 'test@example.com');
  await page.waitForFunction(() => !window.__firstPage);
  await ready(page);
  const a = await page.evaluate(() => ({
    sent: window.__cloud.upserts.filter(u => u.id === 'a1').map(u => u.user_id),
    shown: state.food.some(f => f.id === 'a1')
  }));
  check(a.sent.join() === 'test-user' && a.shown, 'back as A: it shows, and is sent once, as A', a);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync DL-10: another account signing in from another tab stops this page at once, then starts it afresh', async browser => {
  const {page, ctx, errors} = await openApp(browser);
  const stopped = await page.evaluate(() => {
    const b = {id: 'user-b', email: 'user-b@example.com'};
    sessionStorage.setItem('fake-user', JSON.stringify(b));
    window.__firstPage = true;
    window.__cloud.onAuth('SIGNED_IN', {user: b});
    return MomentumStore.user === null;
  });
  check(stopped, 'nothing more is saved from this page');
  await page.waitForFunction(() => !window.__firstPage);
  await ready(page);
  const b = await page.evaluate(() => [MomentumStore.user.id, state.food.length, window.__cloud.upserts.length]);
  check(b.join() === 'user-b,0,0', 'a fresh page for B, with none of A’s data', b);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync MO-DEL-X003/X004 (screens): Sign out and Reset say what a backup can’t keep, and fit a 320 px phone', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {width: 320});
  await goOffline(page);
  await tab('goals');
  await page.evaluate(() => {
    for (let fill = 'x'.repeat(1 << 20), n = 0; fill;) {
      try {
        localStorage.setItem('test-fill-' + n++, fill);
      } catch (e) {
        fill = fill.slice(0, fill.length >> 1);
      }
    }
    DB.collection('food').doc('s0_0').delete();
    showToast('Deleted.');
  });
  await page.waitForTimeout(300);
  // the parts of a box that stick out of it, or of the screen
  const spills = box =>
    page.evaluate(box => {
      const b = document.querySelector(box).getBoundingClientRect(),
        out = r => r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1;
      return [
        ...(b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight ? ['screen'] : []),
        ...[...document.querySelectorAll(box + ' p, ' + box + ' button, ' + box + ' span')].flatMap(el => {
          const text = document.createRange();
          text.selectNodeContents(el);
          return out(el.getBoundingClientRect()) || out(text.getBoundingClientRect()) ? [el.textContent] : [];
        })
      ];
    }, box);
  const toast = await page.textContent('#toast-msg');
  check(/keeps entries, not deletions/.test(toast), 'the pop-up says it', toast);
  const spilt = await spills('#toast');
  check(!spilt.length, 'the pop-up fits', spilt);
  for (const [name, taps] of [
    ['signout-btn', 1],
    ['reset-config-btn', 2]
  ]) {
    await page.evaluate(
      ([name, taps]) => {
        $('toast').hidden = true;
        window.__config = MomentumConfig.get().key;
        for (let i = 0; i < taps; i++) $(name).click();
      },
      [name, taps]
    );
    await page.waitForSelector('.confirm-ov');
    const says = await page.textContent('.confirm-ov p'),
      out = await spills('.confirm-ov .sheet');
    check(
      /Signing out now loses it/.test(says) &&
        /added or edited/.test(says) &&
        /can’t keep deletions/.test(says) &&
        /this same account/.test(says),
      name + ': entries, deletions and whose account',
      says
    );
    check(!out.length, name + ': the question fits', out);
    await page.click('.confirm-ov [data-cf="0"]');
    const still = await page.evaluate(
      () => MomentumStore.user && MomentumStore.unsaved() === 1 && MomentumConfig.get().key === window.__config
    );
    check(still, name + ': Cancel changes nothing');
  }
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync MO-DL12-V3-NO-WEBLOCKS (screens): an old browser keeps changes until Sync now is confirmed', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await page.evaluate(() => Object.defineProperty(navigator, 'locks', {configurable: true, value: undefined}));
  await page.evaluate(() =>
    DB.doc('food/old').set({date: '2026-12-04', meal: 'lunch', description: 'Old', calories: 1})
  );
  await page.waitForTimeout(200);
  const now = () =>
    page.evaluate(() => ({
      sent: window.__cloud.upserts.some(u => u.id === 'old'),
      toast: $('toast-msg').textContent,
      pill: $('sync-text').textContent,
      account: $('acct-sync').textContent
    }));
  let r = await now();
  check(
    !r.sent &&
      r.pill === 'Sync issue' &&
      r.toast === r.account &&
      /^Stored on this phone, but not sent yet/.test(r.account),
    'not sent, and says why',
    r
  );
  await tab('goals');
  await page.click('#sync-now');
  await page.click('.confirm-ov [data-cf="0"]');
  await page.waitForTimeout(200);
  r = await now();
  check(!r.sent, 'Cancel: still kept back', r);
  await page.click('#sync-now');
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(200);
  r = await now();
  check(r.sent && r.pill === 'Saved', 'Yes: sent, and says Saved', r);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync MO-DL11-V2-SAME-ACCOUNT-TABS (browser): two real tabs logging at the same moments, offline, lose nothing', async browser => {
  const EACH = 40;
  const {page, ctx, errors} = await openApp(browser);
  const openTab = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await useFakes(p, {today: TODAY});
    await p.goto(APP);
    await p.waitForFunction(() => window.state && state.ready && MomentumStore.status === 'synced');
    return p;
  };
  const second = await openTab();
  const log = async (p, name) => {
    await goOffline(p);
    return p.evaluate(
      async ([name, n]) => {
        for (let i = 0; i < n; i++) {
          await new Promise(r => setTimeout(r, 0));
          DB.doc('food/' + name + i).set({date: '2026-12-04', description: name + i, calories: 1});
        }
      },
      [name, EACH]
    );
  };
  await Promise.all([log(page, 'one'), log(second, 'two')]);
  await page.close();
  await second.close();
  const third = await openTab();
  const got = await third.evaluate(() => {
    const mine = id => /^(one|two)\d+$/.test(id);
    return {
      shown: state.food.filter(f => mine(f.id)).length,
      sent: new Set(window.__cloud.upserts.filter(u => u.col === 'food' && mine(u.id)).map(u => u.id)).size,
      waiting: MomentumStore.queue().length
    };
  });
  check(got.shown === 2 * EACH && got.sent === 2 * EACH && !got.waiting, 'reopened: every entry shown and sent', got);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync MO-DL01-RESIDUAL-DURABILITY (screens): full and offline says “not saved”, and sign-out can’t lose it unasked', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await goOffline(page);
  await tab('food');
  await page.evaluate(() => {
    for (let fill = 'x'.repeat(1 << 20), n = 0; fill;) {
      try {
        localStorage.setItem('test-fill-' + n++, fill);
      } catch (e) {
        fill = fill.slice(0, fill.length >> 1);
      }
    }
  });
  await page.fill('#food-desc', 'Test banana');
  await page.press('#food-desc', 'Escape');
  await page.waitForTimeout(300);
  await page.fill('#food-cal', '105');
  await page.evaluate(() => $('food-form').requestSubmit());
  await page.waitForTimeout(300);
  const says = await page.evaluate(() => ({
    toast: $('toast-msg').textContent,
    pill: $('sync-text').textContent,
    account: $('acct-sync').textContent
  }));
  const NOT = /^Phone storage is full: 1 change isn’t saved yet/;
  check(
    NOT.test(says.toast) && NOT.test(says.account) && says.pill === 'Sync issue',
    'the pop-up, the pill and Account all say it isn’t saved',
    says
  );
  await page.evaluate(() => $('signout-btn').click());
  await page.waitForTimeout(200);
  const ask = await page.textContent('.confirm-ov p').catch(() => '');
  check(/Signing out now loses it/.test(ask), 'Sign out asks first', ask);
  await page.click('.confirm-ov [data-cf="0"]');
  // signed out by the server instead: someone else is turned away, and the first person gets it back
  const told = await page.evaluate(() => {
    window.__firstPage = true;
    window.__cloud.onAuth('SIGNED_OUT', null);
    const msg = $('auth-msg').textContent;
    $('auth-msg').textContent = '';
    return msg;
  });
  check(/sign in to that account again/.test(told), 'signed out by the server: says how to get it back', told);
  await signInAs(page, 'user-b@example.com');
  await page.waitForTimeout(300);
  const away = await page.evaluate(() => ({
    msg: $('auth-msg').textContent,
    user: MomentumStore.user,
    same: window.__firstPage,
    tried: sessionStorage.getItem('fake-user')
  }));
  check(
    /sign in to that account again/.test(away.msg) && !away.user && away.same && /user-b/.test(away.tried),
    'B is turned away, and told why',
    away
  );
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', {configurable: true, get: () => true}));
  await signInAs(page, 'test@example.com');
  await ready(page);
  const sent = await page.evaluate(() =>
    window.__cloud.upserts.filter(u => u.col === 'food').map(u => [u.user_id, u.data.description])
  );
  check(JSON.stringify(sent) === '[["test-user","Test banana"]]', 'back as A and online: sent, and says Saved', sent);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('sync MO-DL03-LEGACY (screens): changes left by an older version are only added when the person says yes', async browser => {
  const old = [
    {col: 'food', id: 'old1', data: {date: '2026-12-04', meal: 'lunch', description: 'Old', calories: 1}, at: 'x'}
  ];
  const {page, ctx, errors} = await openApp(browser, {store: {'mc-queue': JSON.stringify(old)}});
  const now = () =>
    page.evaluate(() => ({
      shown: state.food.some(f => f.id === 'old1'),
      sent: window.__cloud.upserts.some(u => u.id === 'old1'),
      kept: !!localStorage.getItem('mc-queue')
    }));
  const ask = await page.textContent('.confirm-ov p').catch(() => '');
  check(/^1 change made before.*test@example\.com/.test(ask), 'asks, naming the account and not the change', ask);
  await page.click('.confirm-ov [data-cf="0"]');
  await page.waitForTimeout(300);
  let r = await now();
  check(!r.shown && !r.sent && r.kept, 'Cancel: not shown, not sent, still on the phone', r);
  await page.reload();
  await page.waitForSelector('.confirm-ov');
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(500);
  r = await now();
  check(r.shown && r.sent && !r.kept, 'Yes: added and sent, and the old copy goes', r);
  await page.click('#toast-undo');
  await page.waitForTimeout(300);
  r = await now();
  check(!r.shown, 'and Undo takes it away', r);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- food log ---------- */
test('add food: a new entry shows in its meal and the day total goes up', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('food');
  const before = await page.evaluate(() => document.querySelector('#food-day-total b').textContent);
  await page.fill('#food-desc', 'Test banana');
  await page.press('#food-desc', 'Escape'); // close the suggestions, as typing a new food by hand would
  await page.waitForTimeout(300);
  await page.selectOption('#food-meal', 'snack');
  await page.fill('#food-cal', '105');
  await page.fill('#food-protein', '1');
  await page.fill('#food-carbs', '27');
  await page.fill('#food-fat', '0');
  await page.click('#food-submit');
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const g = [...document.querySelectorAll('#food-list .meal-group')].find(x =>
      /Snack/.test(x.querySelector('h3').textContent)
    );
    return {
      inSnack: !!g && /Test banana/.test(g.textContent),
      total: document.querySelector('#food-day-total b').textContent,
      cloud: window.__cloud.upserts.some(u => u.col === 'food' && u.data && u.data.description === 'Test banana')
    };
  });
  check(r.inSnack, 'the entry is listed under Snack', r);
  check(+r.total === +before + 105, 'the day total rises by 105 kcal', {before, after: r.total});
  check(r.cloud, 'it is sent to the account');
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('tap to edit: works with Add food folded, moves an entry to another meal, then folds back', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {store: {'momentum-folds': JSON.stringify({'add food': 1})}});
  await tab('food');
  const folded = await page.evaluate(() => $('add-food-card').classList.contains('folded'));
  await page.locator('#food-list [data-edit-food]').filter({hasText: 'Breakfast plate'}).first().click();
  await page.waitForTimeout(500);
  const open = await page.evaluate(() => ({
    folded: $('add-food-card').classList.contains('folded'),
    btn: $('food-submit').textContent,
    meal: $('food-meal').value
  }));
  check(folded && !open.folded, 'tapping an entry opens the folded Add food card', {folded, open});
  check(open.btn === 'Save changes' && open.meal === 'breakfast', 'the form holds that entry, ready to save', open);
  await page.selectOption('#food-meal', 'snack');
  await page.fill('#food-protein', '99');
  await page.click('#food-submit');
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => {
    const g = [...document.querySelectorAll('#food-list .meal-group')].map(x => ({
      h: x.querySelector('h3').textContent,
      t: x.textContent
    }));
    return {
      snack: g.some(x => /Snack/.test(x.h) && /Breakfast plate/.test(x.t) && /99g P/.test(x.t)),
      breakfastLeft: g.some(x => /Breakfast/.test(x.h)),
      folded: $('add-food-card').classList.contains('folded')
    };
  });
  check(after.snack && !after.breakfastLeft, 'the entry moved to Snack with the new protein', after);
  check(after.folded, 'Add food folds back after saving');
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('delete asks first and can be undone; Add again logs a copy', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('food');
  const count = () => page.evaluate(() => document.querySelectorAll('#food-list [data-edit-food]').length);
  const n0 = await count();
  await page.evaluate(() => document.querySelector('#food-list [data-again-food]').click());
  await page.waitForTimeout(400);
  check((await count()) === n0 + 1, 'Add again adds a second copy', {n0, n: await count()});
  await page.evaluate(() => document.querySelector('#food-list [data-delete-food]').click());
  await page.waitForTimeout(200);
  const asked = await page.evaluate(() => !!document.querySelector('.confirm-ov'));
  check(asked, '"Are you sure?" shows before deleting');
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(500);
  check((await count()) === n0, 'the entry is gone after Delete', {n: await count()});
  await page.click('#toast-undo');
  await page.waitForTimeout(500);
  check((await count()) === n0 + 1, 'Undo brings it back', {n: await count()});
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- folding ---------- */
test('folding: tapping a heading folds a card, and it stays folded after reopening the app', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('food');
  await page.click('#add-food-card .fold-head h2');
  await page.waitForTimeout(200);
  const f1 = await page.evaluate(() => $('add-food-card').classList.contains('folded'));
  await page.reload();
  await page.waitForFunction(() => window.state && state.ready);
  await tab('food');
  const f2 = await page.evaluate(() => $('add-food-card').classList.contains('folded'));
  check(f1 && f2, 'Add food folds, and is still folded after a reload', {f1, f2});
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- Progress › All readings ---------- */
test('all readings: Day, Month and Year views, drilling down and back', async browser => {
  const {page, ctx, errors, tab, rows} = await openApp(browser);
  await tab('progress');
  const card = () => page.locator('.card').filter({has: page.locator('h2', {hasText: 'All readings'})});
  const info = () =>
    card().evaluate(c => ({
      rows: c.querySelectorAll('tbody tr[data-rl], tbody tr[data-rl-open]').length,
      first: (c.querySelector('tbody tr td') || {}).textContent,
      fits: c.querySelector('.rl-wrap').scrollWidth <= c.querySelector('.rl-wrap').clientWidth
    }));
  const day = await info();
  check(day.rows === 14 && /Fri 4 Dec/.test(day.first), 'Day shows the latest 14 weigh-ins, newest first', day);
  check(day.fits, 'all columns fit at 390 px');
  await card().locator('[data-rl-per=month]').click();
  await page.waitForTimeout(300);
  const months = new Set(rows.filter(r => r.col === 'weighins').map(r => r.id.slice(0, 7))).size;
  const mon = await info();
  check(mon.rows === months && /Dec 2026/.test(mon.first), `Month shows one row per month (${months})`, mon);
  const dec = rows.filter(r => r.col === 'weighins' && r.id.startsWith('2026-12')).map(r => r.data.weightKg);
  const avg = (dec.reduce((a, b) => a + b, 0) / dec.length).toFixed(1);
  const shown = await card().evaluate(c => c.querySelector('tbody tr[data-rl-open] td:nth-child(2)').textContent);
  check(shown === avg, `December's weight is the average of its readings (${avg})`, shown);
  await card().locator('tr[data-rl-open]').first().click();
  await page.waitForTimeout(300);
  const drill = await info();
  check(drill.rows === dec.length, 'tapping a month shows its days', drill);
  await card().locator('[data-rl-back]').click();
  await page.waitForTimeout(300);
  await card().locator('[data-rl-per=year]').click();
  await page.waitForTimeout(300);
  const yr = await info();
  check(yr.rows === 2 && yr.first.startsWith('2026'), 'Year shows 2026 and 2025', yr);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- Food Insights ---------- */
test('food insights: each day vs target adds up, leaves today out, and taps through to a day', async browser => {
  const {page, ctx, errors, tab, rows} = await openApp(browser);
  await tab('insights');
  await page.click('[data-ins-measure=p]');
  await page.waitForTimeout(300);
  // the week runs from the app's week start to today; finished days only
  const r = await page.evaluate(() => {
    const s = startOfWeek(todayStr()),
      days = [];
    for (let d = s; d < todayStr(); d = addDays(d, 1)) days.push(d);
    // what was eaten, saved meals that log themselves included
    const ate = days.reduce((a, d) => a + foodOn(d).reduce((s, f) => s + num(f.protein), 0), 0);
    return {
      days,
      ate,
      target: days.reduce((a, d) => a + dayTargetsFor(d).p, 0),
      sum: document.querySelector('.vt-sum').textContent,
      bars: document.querySelectorAll('.vt-col .vt-bar').length,
      faded: document.querySelectorAll('.vt-bar.sofar').length
    };
  });
  const fromRows = rows
    .filter(x => x.col === 'food' && r.days.includes(x.data.date))
    .reduce((a, x) => a + x.data.protein, 0);
  check(r.ate === fromRows + r.days.length * (45 + 34), 'the days include the logged food and Usual breakfast', {
    ate: r.ate,
    fromRows
  });
  const want = `This week: ${Math.round(r.ate).toLocaleString('en-GB')}g of ${r.target.toLocaleString('en-GB')}g target`;
  check(r.sum.startsWith(want), 'the week total is protein eaten on finished days vs their targets', {
    want,
    got: r.sum
  });
  check(r.faded === 1, 'today shows faded and is not counted yet', r);
  await page.locator('.vt-col[data-ins-day]').first().click();
  await page.waitForTimeout(400);
  const lbl = await page.evaluate(() => ({
    active: document.querySelector('#ins-periods .active').dataset.period,
    label: $('ins-label').textContent
  }));
  check(lbl.active === 'day', 'tapping a bar opens that day', lbl);
  for (const per of ['month', 'year']) {
    await page.click(`#ins-periods [data-period=${per}]`);
    await page.waitForTimeout(300);
    const ok = await page.evaluate(() => !!document.querySelector('.vt-sum b'));
    check(ok, `${per} view shows a total`);
  }
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('food insights: long food names are shortened and the grams and % line up', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {width: 320});
  await tab('insights');
  await page.click('#ins-periods [data-period=day]');
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.src-r')],
      card = rows[0].closest('.card').getBoundingClientRect();
    return {
      rights: [...new Set(rows.map(x => Math.round(x.querySelector('.v').getBoundingClientRect().right)))],
      inside: rows.every(x => x.querySelector('.v').getBoundingClientRect().right <= card.right - 8),
      names: rows.map(x => x.querySelector('.nm').textContent)
    };
  });
  check(r.rights.length === 1 && r.inside, 'every gram and % ends at the same place, inside the card', r.rights);
  check(
    r.names.every(n => !/estimate|\(/.test(n)),
    'names drop "- estimate" and amounts in brackets',
    r.names
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('food insights: extra protein counts as on target when building, but as over when losing weight', async browser => {
  for (const [goal, want] of [
    ['recomp', 'ok'],
    ['lose', 'over']
  ]) {
    const {page, ctx, tab} = await openApp(browser, {goal});
    await tab('insights');
    const cls = await page.evaluate(
      () => [...document.querySelectorAll('.ins-tile')].find(t => /Protein/.test(t.textContent)).className
    );
    check(cls.includes(want), `${goal}: the protein tile is "${want}"`, cls);
    await ctx.close();
  }
});

/* ---------- exercise ---------- */
test('exercise: logging a session adds it to the week', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('exercise');
  const n0 = await page.evaluate(() => document.querySelectorAll('#exercise-list [data-edit-ex]').length);
  await page.evaluate(() => {
    const s = $('ex-type-sel');
    s.value = s.options[1].value;
    s.dispatchEvent(new Event('change'));
  });
  await page.fill('#ex-duration', '45');
  await page.click('#exercise-form button[type=submit]');
  await page.waitForTimeout(500);
  const n1 = await page.evaluate(() => document.querySelectorAll('#exercise-list [data-edit-ex]').length);
  check(n1 === n0 + 1, 'the session is listed', {n0, n1});
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- the calendar under the day and week labels ---------- */
test('calendar: tap the day to pick another, with a dot for how each day went', async browser => {
  const {page, ctx, errors, tab, run} = await openApp(browser);
  await tab('food');
  await page.click('#food-day-label');
  const r = await page.evaluate(() => {
    const pop = $('cal-pop');
    // the dots, worked out again here from each day's food and that day's own target
    const bad = [...pop.querySelectorAll('.cal-day:not(.out)')].filter(b => {
      const d = b.dataset.calDay,
        cal = foodOn(d).reduce((s, f) => s + num(f.calories), 0),
        t = dayTargetsFor(d).cal,
        want = !foodOn(d).length ? '' : cal > t * 1.1 ? 'over' : cal < t * 0.9 ? 'under' : 'on';
      return b.querySelector('.cal-dot').className.replace('cal-dot', '').trim() !== want;
    });
    return {
      title: pop.querySelector('.cal-title').textContent,
      first: pop.querySelector('.cal-wd span').textContent,
      sel: pop.querySelector('.cal-day.sel').dataset.calDay,
      dots: pop.querySelectorAll('.cal-dot.on,.cal-dot.over,.cal-dot.under').length,
      futureDots: [...pop.querySelectorAll('.cal-day')].filter(
        b => b.dataset.calDay > '2026-12-04' && b.querySelector('.cal-dot').className !== 'cal-dot '
      ).length,
      bad: bad.map(b => b.dataset.calDay),
      key: !!pop.querySelector('.cal-key'),
      expanded: $('food-day-label').getAttribute('aria-expanded')
    };
  });
  check(
    /^December 2026/.test(r.title) && r.first === 'SAT' && r.sel === '2026-12-04',
    'it opens on this month, weeks from Saturday, today chosen',
    r
  );
  check(
    r.dots > 0 && !r.bad.length && !r.futureDots && r.key,
    'each day’s dot matches its food against its target; none where nothing was recorded',
    r
  );
  check(r.expanded === 'true', 'the label says the calendar is open');
  const noToday = await page.evaluate(() => !$('cal-pop').querySelector('.cal-today'));
  check(noToday, 'no Today button while on today');
  // month and year picker, then a day
  await page.click('#cal-pop .cal-title');
  const months = await page.evaluate(() => $('cal-pop').querySelectorAll('.cal-months button').length);
  check(months === 12, 'tapping the month name shows the twelve months', months);
  await page.click('#cal-pop [data-cal="-1"]');
  await page.click('#cal-pop [data-cal-month="10"]');
  const t2 = await page.evaluate(() => $('cal-pop').querySelector('.cal-title').textContent);
  check(/^November 2025/.test(t2), 'a year back, then November', t2);
  await page.click('#cal-pop [data-cal-day="2025-11-15"]');
  await page.waitForTimeout(250);
  const p = await page.evaluate(() => ({
    open: !!$('cal-pop'),
    day: state.foodDate,
    label: $('food-day-label').textContent
  }));
  check(
    !p.open && p.day === '2025-11-15' && /15 Nov/.test(p.label),
    'tapping a day goes straight to it and closes the calendar',
    p
  );
  await page.click('#food-day-label');
  await page.click('#cal-pop [data-cal="-1"]');
  await page.click('#cal-pop .cal-today');
  await page.waitForTimeout(250);
  const back = await page.evaluate(() => ({open: !!$('cal-pop'), day: state.foodDate}));
  check(!back.open && back.day === '2026-12-04', 'Today goes straight back to today', back);
  await page.click('#food-day-label');
  await page.mouse.click(6, 420); // the page margin beside the cards
  await page.waitForTimeout(200);
  check(!(await page.evaluate(() => !!$('cal-pop'))), 'a tap outside closes it');
  // exercise: weeks
  await tab('exercise');
  await page.evaluate(() => {
    const s = $('ex-type-sel');
    s.value = s.options[1].value;
    s.dispatchEvent(new Event('change'));
  });
  await page.fill('#ex-duration', '30');
  await page.click('#exercise-form button[type=submit]');
  await page.waitForTimeout(400);
  await page.click('#ex-week-label');
  const e = await page.evaluate(() => {
    const pop = $('cal-pop'),
      w = pop.querySelector('.cal-week.sel');
    const bad = [...pop.querySelectorAll('.cal-day')].filter(b => {
      const d = b.dataset.calDay,
        want = d <= todayStr() && sessionsOn(d).length > 0;
      return b.querySelector('.cal-dot').classList.contains('dot') !== want;
    });
    return {
      sel: w && [...w.querySelectorAll('.cal-day')].map(b => b.dataset.calDay),
      dots: pop.querySelectorAll('.cal-dot.dot').length,
      bad: bad.map(b => b.dataset.calDay)
    };
  });
  check(
    e.sel && e.sel[0] === '2026-11-28' && e.sel.includes('2026-12-04'),
    'Exercise: this week (Saturday to Friday) is marked',
    e.sel
  );
  check(e.dots > 0 && !e.bad.length, 'Exercise: a dot on each day with a session (today’s, just logged)', e);
  await page.click('#cal-pop [data-cal-day="2026-12-01"]');
  await page.click('#ex-week-label');
  await page.click('#cal-pop [data-cal="-1"]');
  await page.click('#cal-pop [data-cal-day="2026-11-10"]');
  await page.waitForTimeout(250);
  const w = await page.evaluate(() => ({ws: state.exWeekStart, label: $('ex-week-label').textContent}));
  check(w.ws === '2026-11-07' && /7 Nov/.test(w.label), 'Exercise: tapping a day opens its week', w);
  await page.click('#ex-week-label');
  const tw = await page.evaluate(() => $('cal-pop').querySelector('.cal-today').textContent);
  check(tw === 'This week', 'Exercise: away from this week, the button says This week', tw);
  await page.click('#cal-pop .cal-today');
  await page.waitForTimeout(250);
  check((await page.evaluate(() => state.exWeekStart)) === '2026-11-28', 'Exercise: This week goes back to this week');
  await page.click('#ex-week-prev');
  await tab('today');
  await page.click('nav.tabbar [data-tab="exercise"]');
  await page.waitForTimeout(300);
  const reset = await page.evaluate(() => ({ws: state.exWeekStart, label: $('ex-week-label').textContent}));
  check(
    reset.ws === '2026-11-28' && reset.label === 'This week',
    'Exercise: tapping its tab opens this week, as Food opens today',
    reset
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
  // fits a narrow phone
  const n = await openApp(browser, {width: 320});
  await n.tab('food');
  await n.page.click('#food-day-label');
  const fit = await n.page.evaluate(() => {
    const b = $('cal-pop').getBoundingClientRect();
    return {left: b.left, right: b.right, w: document.documentElement.clientWidth};
  });
  check(fit.left >= 0 && fit.right <= fit.w, 'the calendar fits a 320 px phone', fit);
  await n.ctx.close();
});

/* ---------- battery ---------- */
test('battery: no endless animations, no polling, and nothing at all while the app is hidden', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {liveClock: true});
  const loops = [];
  for (const t of ['today', 'food', 'exercise', 'progress', 'coach']) {
    await tab(t);
    const n = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(a => a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity).length
    );
    if (n) loops.push(t + ': ' + n);
  }
  check(!loops.length, 'no endless animations on any tab at rest', loops);
  await tab('today');
  // network use: real requests plus calls to the stand-in cloud
  let net = 0;
  page.on('request', r => {
    if (!r.url().startsWith('file:')) net++;
  });
  const calls = async () => net + (await page.evaluate(() => window.__cloud.calls));
  const start = await calls();
  // half an hour on screen: the minute refresh redraws, but nothing goes over the network
  await page.clock.runFor(30 * 60e3);
  const onScreen = (await calls()) - start;
  check(onScreen === 0, 'half an hour on screen: no network use (no polling)', onScreen);
  // then half an hour in the background
  await page.evaluate(() => {
    window.__hidden = true;
    Object.defineProperty(document, 'hidden', {configurable: true, get: () => window.__hidden});
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (window.__hidden ? 'hidden' : 'visible')
    });
    document.dispatchEvent(new Event('visibilitychange'));
    window.__changes = 0;
    new MutationObserver(m => (window.__changes += m.length)).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true
    });
  });
  await page.clock.runFor(30 * 60e3);
  const hid = {changes: await page.evaluate(() => window.__changes), net: (await calls()) - start};
  check(hid.changes === 0 && hid.net === 0, 'half an hour hidden: no redraws and no network use', hid);
  // back on screen: it catches up once (sync and refresh), then rests again
  await page.evaluate(() => {
    window.__hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(2000);
  const sync = (await calls()) - start;
  await page.clock.runFor(10 * 60e3);
  const after = (await calls()) - start;
  check(sync > 0 && after === sync, 'back on screen: one catch-up sync, then no more network use', {sync, after});
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('battery: every repeating timer skips its work while the app is hidden', async () => {
  const root = path.resolve(__dirname, '..'),
    files = ['db.js', 'foodsearch.js'].concat(fs.readdirSync(path.join(root, 'js')).map(f => 'js/' + f)),
    bad = [];
  files
    .filter(f => f.endsWith('.js'))
    .forEach(f => {
      const lines = fs.readFileSync(path.join(root, f), 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (!/setInterval\(/.test(l)) return;
        // the next few lines must check the screen, or a "battery:" note must say how it stops
        const near = lines.slice(Math.max(0, i - 1), i + 4).join('\n');
        if (!/visibilityState|document\.hidden|battery:/.test(near)) bad.push(f + ':' + (i + 1));
      });
    });
  check(!bad.length, 'every setInterval checks the app is showing (or notes how it stops)', bad);
});

/* ---------- saved meals ---------- */
test('saved meals: an every-day meal logs itself, can be skipped for today and brought back', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('food');
  const auto = () =>
    page.evaluate(
      () => [...document.querySelectorAll('#food-list .entry')].filter(e => /Auto/.test(e.textContent)).length
    );
  check((await auto()) === 2, 'Usual breakfast shows today as two Auto items', await auto());
  await page.evaluate(() => document.querySelector('#food-list [data-skip-meal]').click());
  await page.waitForTimeout(200);
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(400);
  check((await auto()) === 0, 'Didn’t have it today takes it off today');
  await page.click('#toast-undo');
  await page.waitForTimeout(400);
  check((await auto()) === 2, 'Undo puts it back');
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('saved meals: log one by hand, edit its name, save a day as a meal, delete with Undo', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('food');
  await page.evaluate(() => showMeals(true));
  await page.waitForTimeout(200);
  const card = name => page.locator('[data-meal-card]').filter({hasText: name});
  await card('Sunday roast').locator('[data-meal-log]').click();
  await page.waitForTimeout(400);
  const logged = await page.evaluate(() => ({
    items: [...document.querySelectorAll('#food-list .entry')].filter(e => /Roast/.test(e.textContent)).length,
    btn: document.querySelector('[data-meal-card="sunday-roast"] [data-meal-log]').textContent
  }));
  check(
    logged.items === 2 && logged.btn === 'Logged ✓',
    'Log today adds both items and the button says Logged ✓',
    logged
  );
  await card('Sunday roast').locator('[data-meal-edit]').click();
  await page.waitForTimeout(300);
  await page.fill('#me-name', 'Roast dinner');
  await page.evaluate(() => $('me-name').dispatchEvent(new Event('input', {bubbles: true})));
  await page.locator('#saved-meals-list form button[type=submit]').click();
  await page.waitForTimeout(400);
  check((await card('Roast dinner').count()) === 1, 'Edit renames the meal');
  await page.click('#save-as-meal');
  await page.waitForTimeout(300);
  await page.fill('#sam-name', 'Test day');
  await page.click('[data-sam-save]');
  await page.waitForTimeout(400);
  const made = await page.evaluate(() => Object.values(state.meals).find(m => m.name === 'Test day'));
  check(
    !!made && made.items.length >= 1 && !made.auto,
    'Save as a meal makes a new meal from today’s log',
    made && made.items.length
  );
  await card('Roast dinner').locator('[data-meal-edit]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-me-delete]').click();
  await page.waitForTimeout(200);
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(400);
  check((await card('Roast dinner').count()) === 0, 'Delete meal asks first, then removes it');
  await page.click('#toast-undo');
  await page.waitForTimeout(400);
  check((await card('Roast dinner').count()) === 1, 'Undo brings the meal back');
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- goals ---------- */
test('goals: each of the five goals saves, with suggested targets, and the header follows', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  const labels = {
    lose: 'Lean Cut',
    maintain: 'Maintain',
    recomp: 'Lean Build',
    gain: 'Muscle Build',
    fitness: 'Fitness'
  };
  for (const goal of Object.keys(labels)) {
    await tab('goals');
    await page.selectOption('#g-type', goal);
    await page.evaluate(() => $('g-type').dispatchEvent(new Event('change', {bubbles: true})));
    await page.waitForTimeout(200);
    await page.click('#apply-suggested');
    await page.click('#goals-form button[type=submit]');
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => state.goals);
    await tab('today');
    const head = await page.evaluate(() => document.body.innerText);
    check(
      g.goalType === goal &&
        g.targetCalories > 1200 &&
        g.targetProtein > 0 &&
        g.targetCarbs > 0 &&
        g.targetFat > 0 &&
        head.includes(labels[goal]),
      `${goal}: saved with targets (${g.targetCalories} kcal) and the header says ${labels[goal]}`,
      {goal: g.goalType, kcal: g.targetCalories}
    );
  }
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- calories: each step worked out again here, independently ---------- */
test('calories: the suggested target counts exercise once, and says how it is worked out', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('goals');
  // the fake person: 71 kg, 185 cm, 40, male; no routine, so an assumed light activity level
  const bmr = 10 * 71 + 6.25 * 185 - 5 * 40 + 5;
  for (const goal of GOALS) {
    for (const eat of ['0', '1']) {
      await page.selectOption('#g-type', goal);
      await page.selectOption('#g-eatback', eat);
      await page.waitForTimeout(100);
      const r = await page.evaluate(() => ({
        s: calcSuggestions(),
        steps: $('suggest-box').querySelectorAll('.why-steps li').length
      }));
      const mult = eat === '1' ? 1.2 : 1.375,
        adj = {lose: -500, maintain: 0, recomp: 175, gain: 250, fitness: 0}[goal];
      const ok =
        Math.abs(r.s.maint - bmr * mult) < 0.01 && Math.abs(r.s.cal - (bmr * mult + adj)) < 0.01 && r.steps === 4;
      check(
        ok,
        `${goal}, exercise ${eat === '1' ? 'added' : 'fixed'}: maintenance × ${mult} ${adj >= 0 ? '+' : '−'} ${Math.abs(adj)}, explained in 4 steps`,
        r
      );
    }
  }
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('calories: Goals warns when exercise would be counted twice', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('goals');
  const warn = async (eat, target) => {
    await page.selectOption('#g-eatback', eat);
    await page.evaluate(t => {
      $('g-calories').value = String(
        t === 'fixed' ? Math.round(calcSuggestions(false).cal) : Math.round(calcSuggestions(true).cal)
      );
      $('g-calories').dispatchEvent(new Event('input', {bubbles: true}));
    }, target);
    await page.waitForTimeout(100);
    return page.evaluate(() => ({
      w: !!$('suggest-box').querySelector('.warn-note'),
      hint: $('suggest-box').textContent
    }));
  };
  const a = await warn('0.5', 'fixed'),
    b = await warn('0', 'fixed'),
    c = await warn('1', 'eat');
  check(a.w, 'Half with a target that already includes training: warned');
  check(!b.w && !c.w, 'No with that target, or Half with the everyday target: no warning', {b: b.w, c: c.w});
  check(
    /everyday life, with exercise added/.test(c.hint),
    'with Half or All the suggestion says it’s for everyday life',
    c.hint
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('calories: active calories, and every day’s target explained so the steps add up', async browser => {
  const {page, ctx, errors, tab, run} = await openApp(browser);
  const kg = await page.evaluate(() => currentWeight());
  const est = await page.evaluate(() => estimateBurn('Walk', 60, 'moderate').kcal);
  check(est === Math.round(((4.3 - 1) * kg) / 5) * 5, 'an hour’s brisk walk: active calories ((4.3 − 1) × kg)', {
    est,
    kg
  });
  for (const goal of GOALS) {
    // half of exercise added back, a routine with a walk planned today, and a session logged today
    await run(g => {
      state.goals.goalType = g;
      state.goals.eatBack = 0.5;
      state.plan = {mon: [], tue: [], wed: [], thu: [], fri: ['Walk'], sat: [], sun: ['Gym']};
      state.exercise = state.exercise.filter(x => x.date !== todayStr());
      state.exercise.push({
        id: 'x-' + g,
        date: todayStr(),
        type: 'Swim',
        durationMin: 45,
        intensity: 'moderate',
        caloriesBurned: 400
      });
    }, goal);
    await tab('today');
    await page.click('[data-action="target-why"]');
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const t = targetSteps(todayStr()),
        dt = dayTargetsFor(todayStr()),
        rows = [...$('food-why').querySelectorAll('li')].map(li => li.textContent);
      return {t, dt, open: $('food-why').open, tab: state.foodDate, rows, walk: estimateBurn('Walk', 90, 'light').kcal};
    });
    const t = r.t;
    const adds = t.base + t.rest + t.extra === t.cal && t.cal === r.dt.cal && t.left === t.cal - t.eaten;
    check(r.open && r.tab === TODAY, `${goal}: "kcal left" opens today’s working on Food`, {open: r.open, tab: r.tab});
    check(
      adds && t.extra === Math.round((400 + r.walk) * 0.5) && !t.rest,
      `${goal}: target ${t.base} + half of ${400 + r.walk} burned (swim 400, planned walk ${r.walk}) = ${t.cal}; eaten ${t.eaten}, ${t.left} left`,
      t
    );
    check(
      r.rows.some(x => /Walk \(planned/.test(x)) && r.rows.some(x => /half of/.test(x)),
      `${goal}: the planned walk and the half added are listed`,
      r.rows
    );
  }
  // a rest day with exercise not added: 200 less, and the panel says exercise isn't added
  await run(() => {
    state.goals.eatBack = 0;
    state.foodDate = addDays(todayStr(), -2);
    renderFood();
  });
  const rest = await page.evaluate(() => ({
    t: targetSteps(state.foodDate),
    text: $('food-why').textContent,
    dt: dayTargetsFor(state.foodDate).cal
  }));
  check(
    rest.t.rest === -200 && rest.t.cal === rest.t.base - 200 && rest.dt === rest.t.cal && /Rest day/.test(rest.text),
    'a rest day: 200 less, and it says so',
    rest.t
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('routine: a past planned session counts only if logged or confirmed; today’s plan still counts', async browser => {
  const {page, ctx, errors, tab, run} = await openApp(browser);
  // TODAY is a Friday: a walk planned on Fridays and Wednesdays, gym on Mondays; the routine started weeks ago
  await run(() => {
    state.plan = {
      mon: ['Gym'],
      tue: [],
      wed: ['Walk'],
      thu: [],
      fri: ['Walk'],
      sat: [],
      sun: [],
      startDate: '2026-10-01'
    };
    state.exercise = [];
    renderToday();
  });
  const t = await page.evaluate(() => ({
    today: sessionsOn(todayStr()).map(s => s.type + (s.virtual ? '?' : '')),
    wed: sessionsOn('2026-12-02').length,
    ask: unconfirmedIn(addDays(todayStr(), -ASK_DAYS), addDays(todayStr(), -1)).map(s => s.type + ' ' + s.date),
    wedTarget: dayTargetsFor('2026-12-02'),
    card: ($('today-content').querySelector('.did-nudge') || {}).textContent || '',
    count: $('hero-stats').textContent
  }));
  check(t.today.join() === 'Walk?', 'today’s planned walk still counts as the plan', t.today);
  check(
    t.wed === 0 && !t.wedTarget.rest,
    'Wednesday’s walk, not logged: not counted, but not a rest day until answered',
    t.wedTarget
  );
  check(
    t.ask.join() === 'Walk 2026-11-27,Gym 2026-11-30,Walk 2026-12-02',
    'Today asks about the last 7 days’ unlogged sessions',
    t.ask
  );
  check(/3 planned sessions not logged/.test(t.card), 'Today shows a one-line reminder: 3 not logged', t.card);
  // Yes: logged with the planned figures, Undo takes it away again
  // the reminder opens the week of the first one (21–27 Nov) on Exercise, with the session in its own day
  await tab('today');
  await page.click('#today-content [data-did-check]');
  await page.waitForTimeout(300);
  const wk = await page.evaluate(() => ({
    tab: document.querySelector('.view.active').id,
    ws: state.exWeekStart,
    rows: [...document.querySelectorAll('#exercise-list .did-row')].map(
      r => r.closest('section').querySelector('.exday-tot').textContent
    )
  }));
  check(
    wk.tab === 'view-exercise' && wk.ws === '2026-11-21' && wk.rows.length === 3 && /27 Nov/.test(wk.rows[2]),
    'the reminder opens that week, each unlogged session in its own day (older ones can be answered too)',
    wk
  );
  await page.click('#exercise-list [data-did-no="v|2026-11-27|walk"]');
  await page.waitForTimeout(400);
  await page.click('#ex-week-next');
  await page.waitForTimeout(200);
  await page.click('#exercise-list [data-did-yes="v|2026-12-02|walk"]');
  await page.waitForTimeout(400);
  const yes = await page.evaluate(() => ({s: sessionsOn('2026-12-02'), rest: dayTargetsFor('2026-12-02').rest}));
  check(
    yes.s.length === 1 && !yes.s[0].virtual && yes.s[0].type === 'Walk' && !yes.rest,
    'Yes: the walk is logged and counts',
    yes.s
  );
  // No: marked missed, not counted
  await page.click('#exercise-list [data-did-no="v|2026-11-30|gym"]');
  await page.waitForTimeout(400);
  const no = await page.evaluate(() => ({
    mon: sessionsOn('2026-11-30').length,
    ask: unconfirmedIn('2026-11-28', '2026-12-03').length,
    card: (renderToday(), !!$('today-content').querySelector('.did-nudge'))
  }));
  check(
    no.mon === 0 && no.ask === 0 && !no.card,
    'No: marked missed, and the reminder goes when nothing is left to ask',
    no
  );
  // a longer walk logged under the planned name replaces the plan with its own calories
  await run(() => {
    state.exercise.push({
      id: 'long',
      date: todayStr(),
      type: 'walk',
      durationMin: 134,
      intensity: 'moderate',
      caloriesBurned: 595,
      source: 'milestone'
    });
    renderToday();
  });
  const long = await page.evaluate(() => sessionsOn(todayStr()).map(s => [s.type, s.caloriesBurned, !!s.virtual]));
  check(
    long.length === 1 && long[0][1] === 595 && !long[0][2],
    'a longer walk logged today takes the plan’s place with its real calories',
    long
  );
  // the Exercise tab shows unlogged sessions in the week on screen
  await run(() => removeSkip('ex', '2026-11-30', 'gym'), null, 300);
  await tab('exercise');
  const ex = await page.evaluate(() =>
    [...document.querySelectorAll('#exercise-list .did-row .exname')].map(b => b.textContent)
  );
  check(ex.join() === 'Gym', 'the Exercise tab lists this week’s unlogged session', ex);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- the AI coach (a stand-in for the coach function) ---------- */
test('coach: the check-in and a chat reply show, and a suggested target change asks first and applies', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('coach');
  await page.evaluate(
    () =>
      (window.__coachReply = {
        kind: 'checkin',
        text: '**Yesterday** went well.\n- Carbs were short: add 80g oats.',
        actions: []
      })
  );
  await page.click('#coach-checkin');
  await page.waitForTimeout(500);
  const ci = await page.evaluate(() => ({
    text: document.querySelector('#view-coach').innerText,
    sent: window.__cloud.coach[0]
  }));
  check(
    /Yesterday went well/.test(ci.text) && /add 80g oats/.test(ci.text),
    'the check-in shows, formatted',
    ci.text.slice(0, 120)
  );
  check(
    ci.sent && ci.sent.mode === 'checkin' && ci.sent.summary && ci.sent.today === '2026-12-04',
    'it sends the day’s summary to the coach',
    ci.sent && Object.keys(ci.sent)
  );
  await page.evaluate(
    () =>
      (window.__coachReply = {
        kind: 'message',
        text: 'Try more carbs.',
        used: 2,
        limit: 10,
        actions: [{type: 'set_targets', calories: 2800, carbs: 330}]
      })
  );
  await page.locator('#view-coach [data-coach-open]').first().click();
  await page.waitForTimeout(300);
  await page.fill('#coach-input', 'How am I doing?');
  await page.evaluate(() => $('coach-form').requestSubmit());
  await page.waitForTimeout(600);
  const chat = await page.evaluate(() => [...document.querySelectorAll('.cb-msg')].map(m => m.textContent));
  check(
    chat.some(t => /How am I doing/.test(t)) && chat.some(t => /Try more carbs/.test(t)),
    'your message and the reply show in the chat',
    chat
  );
  await page.locator('[data-coach-act]').last().click();
  await page.waitForTimeout(200);
  const asked = await page.evaluate(() => !!document.querySelector('.confirm-ov'));
  check(asked, 'changing targets asks first');
  await page.click('.confirm-ov [data-cf="1"]');
  await page.waitForTimeout(400);
  const g = await page.evaluate(() => ({cal: state.goals.targetCalories, carbs: state.goals.targetCarbs}));
  check(g.cal === 2800 && g.carbs === 330, 'then the new targets apply', g);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

test('coach: sees each session in full, and asks before logging a walk Milestone already logged', async browser => {
  const {page, ctx, errors, run} = await openApp(browser);
  // today’s planned walk, already logged from Milestone with the real miles
  await run(() => {
    state.plan = {
      mon: [],
      tue: [],
      wed: [],
      thu: [],
      fri: ['4-5 mile walk'],
      sat: [],
      sun: [],
      startDate: '2026-10-01'
    };
    state.exercise.push({
      id: 'ms1',
      date: todayStr(),
      type: '4-5 mile walk',
      durationMin: 134,
      intensity: 'moderate',
      caloriesBurned: 595,
      distanceMi: 6.7,
      source: 'milestone'
    });
  });
  const sum = await page.evaluate(() => {
    const s = coachSummary();
    return {rules: s.how_sessions_count, raw: JSON.stringify(s)};
  });
  check(
    /6\.7 mi/.test(sum.raw) &&
      /logged from Milestone/.test(sum.raw) &&
      /595 active kcal/.test(sum.raw) &&
      /never log one that is already there/.test(sum.rules),
    'the coach is told the walk’s minutes, calories, miles and that Milestone logged it, and how sessions count'
  );
  // the coach suggests logging the walk again: the app asks first, and No adds nothing
  const before = await page.evaluate(() => state.exercise.length);
  await run(() =>
    applyCoachAction({
      type: 'log_session',
      date: todayStr(),
      type_name: 'Walk',
      durationMin: 130,
      intensity: 'light',
      caloriesBurned: 600
    })
  );
  const asked = await page.evaluate(() => (document.querySelector('.confirm-ov') || {}).textContent || '');
  check(/already logged/.test(asked), 'logging a second walk asks first', asked);
  await page.click('.confirm-ov [data-cf="0"]');
  await page.waitForTimeout(300);
  check((await page.evaluate(() => state.exercise.length)) === before, 'No: nothing is added');
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- one-time tips ---------- */
test('tips: show once per screen, go away with Got it, and stay away after reopening', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {tips: true});
  await tab('today');
  const tip = () =>
    page.evaluate(() => {
      const b = $('tip-bar');
      return b && !b.hidden ? b.dataset.tip : null;
    });
  check((await tip()) === 'insights', 'Today first suggests Food Insights', await tip());
  const covers = await page.evaluate(() => {
    const t = $('tip-bar').getBoundingClientRect(),
      n = $('tabbar').getBoundingClientRect();
    return t.bottom <= n.top;
  });
  check(covers, 'the tip sits above the tab bar, not over it');
  await page.click('#tip-bar [data-tip-go]');
  await page.waitForTimeout(400);
  const on = await page.evaluate(() => $('view-insights').classList.contains('active'));
  check(on, '"Show me" opens Food Insights');
  await tab('today');
  check((await tip()) === 'fold', 'then Today shows the folding tip', await tip());
  await page.click('#tip-bar [data-tip-ok]');
  await page.waitForTimeout(200);
  check((await tip()) === null, 'Got it puts it away');
  await tab('food');
  check((await tip()) === 'edit', 'Food shows the tap-to-edit tip', await tip());
  await page.reload();
  await page.waitForFunction(() => window.state && state.ready);
  await page.waitForTimeout(1000);
  await tab('today');
  check((await tip()) === null, 'seen tips stay away after reopening the app', await tip());
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- narrow phones ---------- */
test('a narrow phone (320 px): nothing spills sideways on any tab', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {width: 320});
  const wide = {};
  for (const t of ['today', 'food', 'exercise', 'progress', 'insights', 'coach']) {
    await tab(t);
    wide[t] = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  }
  check(
    Object.values(wide).every(x => x <= 0),
    'no tab is wider than the screen',
    wide
  );
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- the coach's conversation, and what it's told ---------- */
require('./coach')({test, check, openApp});

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});
  const t0 = Date.now();
  let ran = 0;
  for (const t of tests) {
    if (ONLY.length && !ONLY.some(o => t.name.toLowerCase().includes(o.toLowerCase()))) continue;
    ran++;
    console.log('\n' + t.name);
    try {
      await t.fn(browser);
    } catch (e) {
      check(false, 'ran to the end', e.message.split('\n')[0]);
    }
  }
  await browser.close();
  console.log('\nthe run itself');
  check(!unfaked.length, 'no web request got past the stand-ins', unfaked);
  check(ran > 0, 'at least one test ran', ONLY);
  console.log(`\n${passed} passed, ${failed} failed · ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(failed ? 1 : 0);
})();
