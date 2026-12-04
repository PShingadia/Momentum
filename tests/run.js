/* Momentum tests: opens the real app in a headless browser at phone size, with a stand-in Supabase and made-up data
   (tests/fakes.js), and checks what a person would see and do. Nothing here touches a real account.

   npm test                 run everything
   npm test -- insights     run only tests whose name contains "insights"

   Set CHROME_PATH to use an installed Chrome instead of Playwright's own browser. */
'use strict';
const path = require('path');
const {chromium} = require('playwright');
const {useFakes} = require('./fakes');

const APP = 'file://' + path.resolve(__dirname, '..', 'index.html');
const TODAY = '2026-12-04'; // a Friday; the clock is fixed at midday so dates never drift
const NOW = new Date(TODAY + 'T12:00:00Z');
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
  const ctx = await browser.newContext({viewport: {width: opts.width || 390, height: 844}, hasTouch: true, isMobile: true,
    timezoneId: 'Europe/London', locale: 'en-GB'});
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(([tips, store]) => {
    try {
      if (!sessionStorage.getItem('test-started')) {
        sessionStorage.setItem('test-started', '1');
        localStorage.clear();
        if (!tips) localStorage.setItem('momentum-tips', JSON.stringify({insights: 1, fold: 1, edit: 1, readings: 1}));
        Object.keys(store || {}).forEach(k => localStorage.setItem(k, store[k]));
      }
    } catch (e) {}
  }, [!!opts.tips, opts.store]);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const rows = await useFakes(page, {goalType: opts.goal || 'recomp', today: TODAY});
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
    check(Object.values(seen).every(Boolean), `${goal}: Today, Food, Exercise, Progress, Food Insights and Coach all show`, seen);
    check(!errors.length, `${goal}: no errors`, errors);
    await ctx.close();
  }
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
    const g = [...document.querySelectorAll('#food-list .meal-group')].find(x => /Snack/.test(x.querySelector('h3').textContent));
    return {inSnack: !!g && /Test banana/.test(g.textContent), total: document.querySelector('#food-day-total b').textContent,
      cloud: window.__cloud.upserts.some(u => u.col === 'food' && u.data && u.data.description === 'Test banana')};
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
  const open = await page.evaluate(() => ({folded: $('add-food-card').classList.contains('folded'), btn: $('food-submit').textContent, meal: $('food-meal').value}));
  check(folded && !open.folded, 'tapping an entry opens the folded Add food card', {folded, open});
  check(open.btn === 'Save changes' && open.meal === 'breakfast', 'the form holds that entry, ready to save', open);
  await page.selectOption('#food-meal', 'snack');
  await page.fill('#food-protein', '99');
  await page.click('#food-submit');
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => {
    const g = [...document.querySelectorAll('#food-list .meal-group')].map(x => ({h: x.querySelector('h3').textContent, t: x.textContent}));
    return {snack: g.some(x => /Snack/.test(x.h) && /Breakfast plate/.test(x.t) && /99g P/.test(x.t)),
      breakfastLeft: g.some(x => /Breakfast/.test(x.h)), folded: $('add-food-card').classList.contains('folded')};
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
  const info = () => card().evaluate(c => ({rows: c.querySelectorAll('tbody tr[data-rl], tbody tr[data-rl-open]').length,
    first: (c.querySelector('tbody tr td') || {}).textContent, fits: c.querySelector('.rl-wrap').scrollWidth <= c.querySelector('.rl-wrap').clientWidth}));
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
    const s = startOfWeek(todayStr()), days = [];
    for (let d = s; d < todayStr(); d = addDays(d, 1)) days.push(d);
    return {days, target: days.reduce((a, d) => a + dayTargetsFor(d).p, 0), sum: document.querySelector('.vt-sum').textContent,
      bars: document.querySelectorAll('.vt-col .vt-bar').length, faded: document.querySelectorAll('.vt-bar.sofar').length};
  });
  const ate = rows.filter(x => x.col === 'food' && r.days.includes(x.data.date)).reduce((a, x) => a + x.data.protein, 0);
  const want = `This week: ${ate.toLocaleString('en-GB')}g of ${r.target.toLocaleString('en-GB')}g target`;
  check(r.sum.startsWith(want), 'the week total is protein eaten on finished days vs their targets', {want, got: r.sum});
  check(r.faded === 1, 'today shows faded and is not counted yet', r);
  await page.locator('.vt-col[data-ins-day]').first().click();
  await page.waitForTimeout(400);
  const lbl = await page.evaluate(() => ({active: document.querySelector('#ins-periods .active').dataset.period, label: $('ins-label').textContent}));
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

test('food insights: extra protein counts as on target when building, but as over when losing weight', async browser => {
  for (const [goal, want] of [['recomp', 'ok'], ['lose', 'over']]) {
    const {page, ctx, tab} = await openApp(browser, {goal});
    await tab('insights');
    const cls = await page.evaluate(() => [...document.querySelectorAll('.ins-tile')].find(t => /Protein/.test(t.textContent)).className);
    check(cls.includes(want), `${goal}: the protein tile is "${want}"`, cls);
    await ctx.close();
  }
});

/* ---------- exercise ---------- */
test('exercise: logging a session adds it to the week', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser);
  await tab('exercise');
  const n0 = await page.evaluate(() => document.querySelectorAll('#exercise-list [data-edit-ex]').length);
  await page.evaluate(() => { const s = $('ex-type-sel'); s.value = s.options[1].value; s.dispatchEvent(new Event('change')); });
  await page.fill('#ex-duration', '45');
  await page.click('#exercise-form button[type=submit]');
  await page.waitForTimeout(500);
  const n1 = await page.evaluate(() => document.querySelectorAll('#exercise-list [data-edit-ex]').length);
  check(n1 === n0 + 1, 'the session is listed', {n0, n1});
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

/* ---------- one-time tips ---------- */
test('tips: show once per screen, go away with Got it, and stay away after reopening', async browser => {
  const {page, ctx, errors, tab} = await openApp(browser, {tips: true});
  await tab('today');
  const tip = () => page.evaluate(() => { const b = $('tip-bar'); return b && !b.hidden ? b.dataset.tip : null; });
  check((await tip()) === 'insights', 'Today first suggests Food Insights', await tip());
  const covers = await page.evaluate(() => { const t = $('tip-bar').getBoundingClientRect(), n = $('tabbar').getBoundingClientRect(); return t.bottom <= n.top; });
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
  check(Object.values(wide).every(x => x <= 0), 'no tab is wider than the screen', wide);
  check(!errors.length, 'no errors', errors);
  await ctx.close();
});

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});
  const t0 = Date.now();
  for (const t of tests) {
    if (ONLY.length && !ONLY.some(o => t.name.toLowerCase().includes(o.toLowerCase()))) continue;
    console.log('\n' + t.name);
    try {
      await t.fn(browser);
    } catch (e) {
      check(false, 'ran to the end', e.message.split('\n')[0]);
    }
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed · ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(failed ? 1 : 0);
})();
