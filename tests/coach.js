/* Momentum tests · coach.js: the coach's conversation (scrolling, drafts, cards) and what it's told (assess.js), with
   made-up data only. Loaded by run.js, which passes in its helpers. */
'use strict';

module.exports = ({test, check, openApp}) => {
  /* A made-up conversation of `n` questions and answers, each answer `lines` lines long. */
  const talk = (n, lines) =>
    Array.from({length: n * 2}, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      text: i % 2 ? Array.from({length: lines}, (_, l) => `Answer ${i} line ${l + 1}.`).join('\n') : `Question ${i}?`,
      at: new Date(Date.UTC(2026, 11, 1, 9, i)).toISOString()
    }));

  /* Opens the coach on a conversation. */
  async function openTalk(browser, messages, opts) {
    const app = await openApp(browser, opts);
    await app.run(m => DB.doc('coach/chat').set({messages: m}), messages);
    await app.run(() => openCoach());
    return app;
  }

  /* A real finger drag (the browser scrolls by itself, unless the app stops it) from the middle of `sel`. */
  async function drag(page, sel, dy) {
    const cdp = await page.context().newCDPSession(page),
      b = await page.locator(sel).first().boundingBox(),
      x = b.x + b.width / 3,
      y = b.y + b.height / 2,
      send = (type, at) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: at == null ? [] : [{x, y: at}]});
    await send('touchStart', y);
    for (let i = 1; i <= 12; i++) await send('touchMove', y + (dy * i) / 12);
    const during = await page.evaluate(() => (document.querySelector('.coach-sheet') || {style: {}}).style.transform);
    await send('touchEnd');
    await page.waitForTimeout(450);
    return during;
  }

  /* Where the conversation is: the scroll position, how far there is to go, and the message at the top. */
  const place = page =>
    page.evaluate(() => {
      const list = $('coach-list'),
        top = list.getBoundingClientRect().top,
        all = [...list.querySelectorAll('.cb-msg')],
        first = all.find(m => m.getBoundingClientRect().bottom > top + 1),
        last = all[all.length - 1],
        jump = document.getElementById('coach-latest');
      return {
        open: !COACH.overlay.hidden,
        top: Math.round(list.scrollTop),
        end: Math.round(list.scrollHeight - list.clientHeight),
        reading: first && first.textContent.slice(0, 12),
        at: first && Math.round(first.getBoundingClientRect().top - top),
        lastAt: last && Math.round(last.getBoundingClientRect().top - top),
        jump: !!jump && !jump.hidden && jump.textContent.trim()
      };
    });

  /* Holds the coach's answer back until the test lets it go. */
  const holdReply = page =>
    page.evaluate(() => {
      Store.client.functions.invoke = () => new Promise(done => (window.__answer = r => done({error: null, data: r})));
    });
  const answer = (page, text, actions = []) =>
    page
      .evaluate(
        ([text, actions]) => window.__answer({kind: 'message', text, actions, used: 1, limit: 10}),
        [text, actions]
      )
      .then(() => page.waitForTimeout(200));
  const LONG = Array.from({length: 60}, (_, i) => `Reply line ${i + 1}.`).join('\n');

  /* ---------- the conversation ---------- */
  test('coach MCO-01: a finger scrolls the messages both ways, from last to first; it never drags the sheet', async browser => {
    for (const width of [320, 390, 430]) {
      const {page, ctx, errors} = await openTalk(browser, talk(12, 6), {width});
      const from = await place(page);
      const moved = await drag(page, '#coach-list', 250);
      const up = await place(page);
      check(up.open && !moved && up.top < from.top - 100, `${width} px: dragging down shows earlier messages`, {
        from,
        up,
        moved
      });
      for (let i = 0; i < 40 && (await place(page)).top > 0; i++) await drag(page, '#coach-list', 300);
      const first = await place(page);
      check(first.open && first.top === 0 && first.at >= 0, `${width} px: all the way to the first message`, first);
      await drag(page, '#coach-list', 300);
      check((await place(page)).open, `${width} px: pulling further at the top doesn’t close it`);
      await drag(page, '#coach-list', -250);
      check((await place(page)).top > 100, `${width} px: and back down again`);
      check(!errors.length, 'no errors', errors);
      await ctx.close();
    }
  });

  test('coach MCO-01: the header still drags the coach closed; other sheets still close from their body', async browser => {
    const {page, ctx, errors} = await openTalk(browser, talk(12, 6));
    await drag(page, '.coach-sheet .sheet-head h2', 40);
    check((await place(page)).open, 'a short drag on the header springs back');
    await drag(page, '.coach-sheet .sheet-head h2', 300);
    check(!(await place(page)).open, 'a long one closes it');
    await page.evaluate(() => {
      DB.collection('exercise').add({date: addDays(todayStr(), 1), type: 'Gym', durationMin: 60});
      const ov = document.createElement('div');
      ov.className = 'overlay';
      ov.id = 'test-sheet';
      ov.innerHTML =
        '<div class="sheet"><div class="sheet-head"><h2>Other</h2></div><p style="height:300px">Text</p></div>';
      document.body.appendChild(ov);
    });
    await drag(page, '#test-sheet p', 60);
    check(!(await page.evaluate(() => $('test-sheet').hidden)), 'another sheet: a short drag springs back');
    await drag(page, '#test-sheet p', 240);
    check(await page.evaluate(() => $('test-sheet').hidden), 'another sheet: a drag on its body closes it, as before');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-01: only the messages scroll; the header, message box and buttons stay in view', async browser => {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [430, 932],
      [390, 420] // about what an open keyboard leaves
    ]) {
      const {page, ctx, errors} = await openTalk(browser, talk(12, 6), {width});
      await page.setViewportSize({width, height});
      await page.waitForTimeout(200);
      const r = await page.evaluate(() => {
        const inView = s => {
          const b = document.querySelector(s).getBoundingClientRect();
          return b.top >= 0 && b.bottom <= innerHeight + 1 && b.left >= 0 && b.right <= innerWidth;
        };
        const sheet = document.querySelector('.coach-sheet'),
          list = $('coach-list');
        return {
          out: [
            '.sheet-head',
            '.sheet-close',
            '#coach-talk',
            '#coach-form [data-coach-photo]',
            '#coach-input',
            '#coach-form [type=submit]'
          ].filter(s => !inView('.coach-sheet ' + s)),
          scrollers: [sheet, ...sheet.querySelectorAll('*')].filter(
            el =>
              el.tagName !== 'TEXTAREA' &&
              /auto|scroll/.test(getComputedStyle(el).overflowY) &&
              el.scrollHeight > el.clientHeight + 1
          ).length,
          share: +(list.clientHeight / innerHeight).toFixed(2),
          sideways: list.scrollWidth - list.clientWidth
        };
      });
      check(!r.out.length && r.scrollers === 1 && r.sideways <= 0, `${width} × ${height}: one scrolling part`, r);
      check(r.share > (height < 500 ? 0.3 : 0.55), `${width} × ${height}: most of the screen is for messages`, r.share);
      check(!errors.length, 'no errors', errors);
      await ctx.close();
    }
  });

  test('coach MCO-01: an iPhone-style keyboard (laid over the page) leaves the header and message box in view', async browser => {
    const {page, ctx, errors} = await openTalk(browser, talk(12, 6));
    // what an iPhone reports: the page keeps its height, only the visible part shrinks and slides
    const keyboard = (height, offsetTop) =>
      page.evaluate(
        async ([height, offsetTop]) => {
          Object.defineProperty(visualViewport, 'height', {configurable: true, get: () => height});
          Object.defineProperty(visualViewport, 'offsetTop', {configurable: true, get: () => offsetTop});
          visualViewport.dispatchEvent(new Event('resize'));
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const box = s => document.querySelector('.coach-sheet ' + s).getBoundingClientRect(),
            list = $('coach-list');
          return {
            head: box('.sheet-head').top >= offsetTop,
            input: box('#coach-form').bottom <= offsetTop + height,
            end: list.scrollHeight - list.clientHeight - list.scrollTop < 4,
            height: COACH.overlay.style.height
          };
        },
        [height, offsetTop]
      );
    await page.evaluate(() => ($('coach-list').scrollTop = 1e6));
    await page.waitForTimeout(100);
    const open = await keyboard(480, 60);
    check(open.head && open.input && open.end, 'open: both in view, still at the last line', open);
    const shut = await keyboard(844, 0);
    check(shut.head && shut.input && shut.end && !shut.height, 'closed: back to full height', shut);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-01: a long reply starts at its start when following; reading earlier is left alone', async browser => {
    const {page, ctx, errors} = await openTalk(browser, talk(12, 6));
    await holdReply(page);
    const ask = async () => {
      await page.fill('#coach-input', 'And now?');
      await page.evaluate(() => $('coach-form').requestSubmit());
      await page.waitForTimeout(200);
    };
    await ask();
    const waiting = await place(page);
    check(waiting.end - waiting.top <= 1, 'your own message and the dots show at the bottom', waiting);
    await answer(page, LONG);
    const read = await place(page);
    check(read.lastAt >= 0 && read.lastAt <= 16, 'following: the reply’s first line is at the top', read);

    await ask();
    await page.evaluate(() => ($('coach-list').scrollTop = 300));
    await page.waitForTimeout(100);
    const before = await place(page);
    check(before.jump === 'Jump to latest ↓', 'reading earlier: Jump to latest shows', before.jump);
    await answer(page, LONG);
    const after = await place(page);
    check(after.reading === before.reading && after.at === before.at, 'a reply doesn’t move you', {before, after});
    check(after.jump === 'New reply ↓', 'it says there’s a new reply', after.jump);
    await page.click('#coach-latest', {timeout: 1000});
    await page.waitForTimeout(200);
    const jumped = await place(page);
    check(jumped.lastAt >= 0 && jumped.lastAt <= 16 && !jumped.jump, 'it goes to that reply’s start', jumped);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-01: a redraw or reopening keeps the place, draft, keyboard, selected text and meal choice', async browser => {
    const msgs = talk(12, 6);
    msgs[5].actions = [
      {type: 'add_food', date: '2026-12-04', items: [{meal: 'dinner', description: 'Made-up rice', calories: 200}]}
    ];
    const {page, ctx, errors} = await openTalk(browser, msgs);
    await page.evaluate(() => {
      $('coach-input').value = 'Half a mess';
      $('coach-input').focus();
      $('coach-input').setSelectionRange(4, 6);
      document.querySelector('[data-coach-meal="m5|0"]').value = 'lunch';
      $('coach-list').scrollTop = 420;
    });
    await page.waitForTimeout(100);
    const state = () =>
      page.evaluate(() => ({
        draft: $('coach-input').value,
        focus: document.activeElement.id,
        caret: $('coach-input').selectionStart,
        meal: document.querySelector('[data-coach-meal="m5|0"]').value
      }));
    const p0 = await place(page);
    await page.evaluate(() => renderAll());
    const s = await state(),
      p1 = await place(page);
    check(s.draft === 'Half a mess' && s.focus === 'coach-input' && s.caret === 4, 'draft, keyboard and caret', s);
    check(s.meal === 'lunch', 'the meal picked on a card', s.meal);
    check(p1.reading === p0.reading && p1.at === p0.at, 'the reading position', {p0, p1});
    await page.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.querySelectorAll('#coach-list .cb-msg')[7]);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    });
    await page.evaluate(() => renderAll());
    check(/^Answer 7/.test(await page.evaluate(() => String(getSelection()))), 'selected text stays selected');
    await page.click('.coach-sheet [data-close]');
    await page.evaluate(() => openCoach());
    await page.waitForTimeout(200);
    const p2 = await place(page);
    check(p2.reading === p0.reading && p2.at === p0.at, 'closed and reopened: the same place', {p0, p2});
    check((await state()).draft === 'Half a mess', 'and the draft');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-01: resting on the last line stays there on opening, and when Talk shows a message', async browser => {
    const {page, ctx, errors} = await openTalk(browser, talk(12, 3), {width: 320});
    const gap = async () => {
      const p = await place(page);
      return p.end - p.top;
    };
    check((await gap()) <= 1, 'opens on the last line', await gap());
    await page.evaluate(() =>
      setConvStatus('A long made-up message about the microphone that takes several lines here.')
    );
    await page.waitForTimeout(100);
    check((await gap()) <= 1, 'still there with a message under it', await gap());
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-01: at 40 messages the oldest goes, and your place, taps and Listen still match', async browser => {
    const msgs = talk(20, 4);
    msgs[31].actions = [{type: 'add_away', from: '2026-12-20', to: '2026-12-22', label: 'Made-up trip'}];
    const {page, ctx, errors} = await openTalk(browser, msgs);
    await holdReply(page);
    await page.fill('#coach-input', 'One more?');
    await page.evaluate(() => $('coach-form').requestSubmit());
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      window.__said = [];
      window.afterCoachReply = (text, ref) => window.__said.push([text, chatMessages()[+ref.slice(1)].text]);
      document.querySelector('[data-coach-act]').click(); // while the coach is still thinking
      $('coach-list').scrollTop = 900;
    });
    await page.waitForTimeout(100);
    const before = await place(page);
    await answer(page, 'The newest reply.');
    const after = await place(page);
    check(after.reading === before.reading && Math.abs(after.at - before.at) <= 1, 'the place is kept', {
      before,
      after
    });
    const r = await page.evaluate(() => ({
      n: chatMessages().length,
      applied: chatMessages().some(m => (m.applied || [])[0]),
      said: window.__said[0]
    }));
    check(r.n === 40 && r.applied, 'the tap made while waiting is still marked as done', r);
    check(r.said && r.said[0] === r.said[1], 'reading aloud is tied to the right message', r.said);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-01: a note is kept if its photo can’t be read or the coach is busy; End hides Reply', async browser => {
    const {page, ctx, errors} = await openTalk(browser, talk(3, 2));
    const pick = () =>
      page.evaluate(() => {
        const files = new DataTransfer();
        files.items.add(new File(['not a picture'], 'x.jpg', {type: 'image/jpeg'}));
        coachFile.files = files.files;
        coachFile.dispatchEvent(new Event('change'));
      });
    await page.fill('#coach-input', 'My lunch');
    await pick();
    await page.waitForTimeout(200);
    check((await page.inputValue('#coach-input')) === 'My lunch', 'the photo couldn’t be read: the note stays');
    await page.evaluate(() => (COACH.busy = 'chat'));
    await pick();
    await page.waitForTimeout(200);
    check((await page.inputValue('#coach-input')) === 'My lunch', 'the coach is busy: the note stays');
    await page.evaluate(() => {
      COACH.busy = false;
      CONV.on = true;
      renderCoachSheet();
    });
    check(await page.isVisible('#conv-reply'), 'talk mode shows Reply');
    await page.click('#coach-talk');
    check(!(await page.isVisible('#conv-reply')), 'End hides it');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  /* ---------- the assessment (assess.js), on made-up records ---------- */
  const day = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  /* A fully logged day of this many kcal and grams of protein: two meals. */
  const eat = (date, calories, protein = 100, carbs = 200, fat = 60) =>
    ['lunch', 'dinner'].map((meal, i) => ({
      id: date + i,
      date,
      meal,
      description: 'Made-up ' + meal,
      calories: i ? calories - 500 : 500,
      protein: protein / 2,
      carbs: carbs / 2,
      fat: fat / 2
    }));
  const GOAL = {
    goalType: 'maintain',
    units: 'kg',
    waistUnit: 'cm',
    targetCalories: 2000,
    targetProtein: 100,
    targetCarbs: 200,
    targetFat: 60,
    weeklyExerciseGoal: 0,
    eatBack: 0
  };
  /* Puts these made-up records in place of the app's, on this day, and returns the assessment. `memory`: what the
     coach was last told (as assess() gave it), or none. */
  const assessOn = (page, today, rec = {}, memory = null) =>
    page.evaluate(
      ([today, rec, memory]) => {
        window.todayStr = () => today;
        window.askNow = d => d < today; // as in the morning
        Object.assign(state, {
          goals: rec.goals,
          food: rec.food || [],
          exercise: rec.exercise || [],
          plan: rec.plan || null,
          weighins: rec.weighins || {},
          away: rec.away || {},
          meals: rec.meals || {},
          skips: {},
          checkins: {},
          coach: memory ? {assessment: memory} : {}
        });
        Store.cache.changes = rec.changes || {};
        const a = assess();
        return {m: a.result, memory: a.memory, c: a.result.conclusions};
      },
      [today, Object.assign({}, rec, {goals: Object.assign({}, GOAL, rec.goals)}), memory]
    );
  /* Weigh-ins: every day for `n` days up to `end`, from the function kg(i), i days before the end. */
  const weigh = (end, n, kg) =>
    Object.fromEntries(Array.from({length: n}, (_, i) => [day(end, -i), {weightKg: kg(i)}]));

  test('assess MCO-02: exact figures for each period; missing and part-logged days are not zero', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    // Wednesday 2 December: the week began Saturday 28 November, the month yesterday
    const food = [
      ...eat('2026-11-25', 1900),
      ...eat('2026-11-26', 2000),
      ...eat('2026-11-27', 2050),
      ...eat('2026-11-28', 2100),
      eat('2026-11-30', 900)[0], // one item: part logged
      ...eat('2026-12-01', 2300.5),
      ...eat('2026-12-02', 4000) // today isn't over
    ];
    const {m} = await assessOn(page, '2026-12-02', {food});
    const p = m.food,
      brief = x => [x.from, x.to, x.finished_days, x.fully_logged, x.partly_logged, x.not_logged, x.calories].join(' ');
    check(brief(p.week_to_date) === '2026-11-28 2026-12-01 4 2 1 1 not_enough_data', 'week to date', p.week_to_date);
    check(brief(p.last_7_days) === '2026-11-25 2026-12-01 7 5 1 1 on_target', 'last 7 days', p.last_7_days);
    check(brief(p.last_28_days) === '2026-11-04 2026-12-01 28 5 1 22 not_enough_data', 'last 28 days', p.last_28_days);
    check(brief(p.month_to_date) === '2026-12-01 2026-12-01 1 1 0 0 not_enough_data', 'month to date', p.month_to_date);
    // by hand: (1900 + 2000 + 2050 + 2100 + 2300.5) / 5 = 2070.1
    check(
      p.last_7_days.average.kcal === 2070.1 && p.last_7_days.difference.kcal === 70.1,
      'the average uses the 5 full days only, to full precision',
      p.last_7_days
    );
    const so = await page.evaluate(() => {
      const s = coachSummary();
      return {
        week: s.week_so_far,
        screen: calBalance('2026-11-28', '2026-12-04', '2026-12-02').eat,
        empty: s.last_28_days.find(d => d.date === '2026-11-29'),
        rows: s.last_28_days.length
      };
    });
    check(so.week.eaten_kcal === 8901 && so.screen === 8900.5, 'the so-far figures still match the screen', so);
    check(so.empty.nothing_logged && so.empty.kcal === undefined && so.rows === 28, 'an empty day says so', so.empty);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: week and month boundaries, days away and automatic meals', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const month = Array.from({length: 40}, (_, i) => eat(day('2026-12-05', -i), 2000)).flat();
    const sat = (await assessOn(page, '2026-12-05', {food: month})).m.food;
    check(
      sat.week_to_date.finished_days === 0 && sat.week_to_date.calories === 'not_enough_data',
      'Saturday: the new week has no finished day yet',
      sat.week_to_date
    );
    const first = (await assessOn(page, '2026-12-01', {food: month})).m.food;
    check(first.month_to_date.finished_days === 0, 'the 1st: nor has the new month', first.month_to_date);
    check(first.last_28_days.from === '2026-11-03' && first.last_28_days.fully_logged === 28, 'the 28 days cross it');
    // ten days away with nothing logged: 18 days expected, so 9 are enough
    const home = Array.from({length: 9}, (_, i) => eat(day('2026-12-01', -i), 2000)).flat();
    const away = {trip: {from: '2026-11-04', to: '2026-11-13'}};
    const p = (await assessOn(page, '2026-12-02', {food: home, away})).m.food.last_28_days;
    check(p.away === 10 && p.not_logged === 9 && p.days_needed === 9 && p.enough, 'days away aren’t missing days', p);
    const all = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const meals = {
      usual: {
        name: 'Usual',
        auto: {days: all, start: '2026-10-01'},
        items: [
          {meal: 'breakfast', description: 'Made-up oats', calories: 900},
          {meal: 'lunch', description: 'Made-up rice', calories: 1100}
        ]
      }
    };
    const auto = (await assessOn(page, '2026-12-02', {meals})).m.food.last_7_days;
    check(
      auto.fully_logged === 7 && auto.only_automatic_meals === 7,
      'days of only automatic meals are counted out',
      auto
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: each day against its own target; changing goals is named as the reason', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    // Monday planned and done (400 kcal, half added); no other day planned, so they are rest days (200 lower)
    const rec = {
      goals: {eatBack: 0.5},
      plan: {startDate: '2026-10-01', mon: ['Gym']},
      exercise: [{id: 'x', date: '2026-11-30', type: 'Gym', durationMin: 60, caloriesBurned: 400}],
      food: Array.from({length: 7}, (_, i) => eat(day('2026-12-01', -i), 2000)).flat()
    };
    const a = await assessOn(page, '2026-12-02', rec);
    // by hand: (6 × 1800 + 2200) / 7 = 1857.142857
    check(a.m.food.last_7_days.average_target.kcal === 1857.1, 'rest days and exercise', a.m.food.last_7_days);
    check(a.m.training.result === 'on_plan' && a.m.training.days_due === 1, 'training', a.m.training);
    check(
      a.c.calories.result === 'on_target' && /142.9|2000 kcal against 1857.1/.test(a.c.calories.evidence),
      'evidence',
      a.c
    );
    const changes = {
      c1: {at: '2026-12-02T10:00:00Z', col: 'goals', before: {targetCalories: 2000}, after: {targetCalories: 2500}}
    };
    const b = await assessOn(
      page,
      '2026-12-03',
      Object.assign({}, rec, {goals: {eatBack: 0.5, targetCalories: 2500}, changes}),
      a.memory
    );
    check(b.c.calories.result === 'under' && b.c.calories.change === 'changed', 'now under', b.c.calories);
    check(/goals, targets or routine changed/.test(b.c.calories.why), 'because the goals changed', b.c.calories.why);
    check(
      b.m.settings.changed_on === '2026-12-02' && /compared with the new ones/.test(b.m.past_targets),
      'and says when'
    );
    const c = await assessOn(page, '2026-12-02', Object.assign({}, rec, {exercise: []}));
    check(
      c.m.training.result === 'not_confirmed',
      'a planned session with no answer isn’t called missed',
      c.m.training
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: the goal set decides what matters, for all five goals', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const run = async (goalType, kcal, perWeek) => {
      const {m, c} = await assessOn(page, '2026-12-02', {
        goals: {goalType},
        food: Array.from({length: 7}, (_, i) => eat(day('2026-12-01', -i), kcal)).flat(),
        weighins: weigh('2026-12-02', 28, i => 80 - (i * perWeek) / 7)
      });
      return [
        m.goal.type,
        m.goal.wants_weight,
        c.calories.result,
        String(c.calories.needs_attention),
        c.weight.result,
        c.weight.needs_attention
      ].join(' ');
    };
    const want = {
      lose: ['lose down over true rising true', 'lose down under null falling false'],
      maintain: ['maintain steady over true rising true', 'maintain steady under null falling true'],
      recomp: ['recomp up over null rising false', 'recomp up under true falling true'],
      gain: ['gain up over null rising false', 'gain up under true falling true'],
      fitness: ['fitness steady over true rising true', 'fitness steady under null falling true']
    };
    for (const goal of Object.keys(want)) {
      const got = [await run(goal, 2400, 0.4), await run(goal, 1600, -0.4)];
      check(got.join('|') === want[goal].join('|'), goal, got);
    }
    check(/steady false$/.test(await run('maintain', 2000, 0.2)), 'maintain: a small drift is steady');
    check(/rising_fast true$/.test(await run('gain', 2000, 0.7)), 'gain: faster than the app’s guide is flagged');
    check(/falling_fast true$/.test(await run('lose', 2000, -1.2)), 'lose: so is losing too fast');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: too few, odd or missing readings give no result; units follow the settings', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const none = await assessOn(page, '2026-12-02', {});
    check(
      none.m.overall === 'not_enough_data' &&
        none.m.food.last_7_days.average === null &&
        none.m.weight.change_kg === null,
      'no records at all: nothing is made up',
      none.m
    );
    const two = await assessOn(page, '2026-12-02', {weighins: weigh('2026-12-02', 2, () => 80)});
    check(two.c.weight.result === 'not_enough_data', 'two readings aren’t a trend', two.c.weight);
    const w = weigh('2026-12-02', 28, () => 80);
    w['2026-11-30'] = {weightKg: 8};
    const odd = await assessOn(page, '2026-12-02', {weighins: w});
    check(
      odd.c.weight.result === 'not_enough_data' && odd.m.weight.readings_to_check.join() === '2026-11-30',
      'a slip (8 kg for 80) is pointed out, not used',
      odd.c.weight
    );
    const lb = await assessOn(page, '2026-12-02', {goals: {units: 'lb'}, weighins: weigh('2026-12-02', 28, () => 80)});
    check(
      /176\.4 lb/.test(lb.c.weight.evidence) && lb.m.weight.now.average === 80,
      'pounds are shown, kg kept',
      lb.c.weight
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: the same records give the same id; today’s logging doesn’t change it', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const rec = {
      food: Array.from({length: 30}, (_, i) => eat(day('2026-12-01', -i), 1950.1 + i * 7.3)).flat(),
      weighins: weigh('2026-12-02', 28, i => 80 + (i % 3) / 10)
    };
    const a = await assessOn(page, '2026-12-02', rec),
      b = await assessOn(page, '2026-12-02', rec, a.memory);
    check(a.m.id === b.m.id && JSON.stringify(a.c) === JSON.stringify(b.c), 'asked twice: the same, word for word', [
      a.m.id,
      b.m.id
    ]);
    const shuffled = await assessOn(page, '2026-12-02', Object.assign({}, rec, {food: rec.food.slice().reverse()}));
    check(shuffled.m.id === a.m.id, 'in any order');
    const lunch = await assessOn(
      page,
      '2026-12-02',
      Object.assign({}, rec, {food: rec.food.concat(eat('2026-12-02', 1500))})
    );
    check(lunch.m.id === a.m.id, 'after logging lunch');
    const edited = rec.food.slice();
    edited[0] = Object.assign({}, edited[0], {calories: 501});
    check(
      (await assessOn(page, '2026-12-02', Object.assign({}, rec, {food: edited}))).m.id !== a.m.id,
      'an edit to yesterday does'
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: from day to day, a conclusion changes only on new evidence', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    // over by 160 a day, on the strength of one big day that drops out tomorrow
    const base = [
      ...eat('2026-11-25', 2700),
      ...['2026-11-26', '2026-11-27', '2026-11-28'].map(d => eat(d, 1980)).flat()
    ];
    const d1 = await assessOn(page, '2026-12-02', {food: base});
    check(d1.c.calories.result === 'over' && d1.c.calories.change === 'first', 'day 1: over', d1.c.calories);
    const d2 = await assessOn(page, '2026-12-03', {food: base}, d1.memory);
    check(
      d2.c.calories.result === 'over' && d2.c.calories.change === 'kept' && d2.c.calories.measured === 'on_target',
      'day 2, nothing new: the big day dropped out, but the conclusion stands',
      d2.c.calories
    );
    check(/only the dates moved on/.test(d2.c.calories.why), 'and says why', d2.c.calories.why);
    check(d2.m.compared_with.id === d1.m.id && d2.c.calories.since === '2026-12-02', 'compared with day 1');
    const part = base.concat(eat('2026-12-02', 1500)[0]);
    const p2 = await assessOn(page, '2026-12-03', {food: part}, d1.memory);
    check(p2.c.calories.change === 'kept', 'a part-logged day isn’t new evidence', p2.c.calories);
    const d3 = await assessOn(page, '2026-12-04', {food: base.concat(eat('2026-12-03', 2000))}, d2.memory);
    check(
      d3.c.calories.result === 'on_target' &&
        d3.c.calories.change === 'changed' &&
        /New records/.test(d3.c.calories.why),
      'day 3, a new full day: now it changes, with the reason',
      d3.c.calories
    );
    // steady logging: the same every day
    const steady = Array.from({length: 12}, (_, i) => eat(day('2026-12-04', -i), 2000)).flat();
    const s1 = await assessOn(page, '2026-12-02', {food: steady}),
      s2 = await assessOn(page, '2026-12-03', {food: steady}, s1.memory);
    check(s2.c.calories.change === 'same' && s2.c.calories.since === '2026-12-02', 'a steady week: the same');
    // a hair over the 150 kcal limit
    const near = n =>
      Array.from({length: 7}, (_, i) => eat(day('2026-12-01', -i), 2145))
        .flat()
        .concat(eat('2026-12-02', n));
    const n1 = await assessOn(page, '2026-12-02', {food: near(2145)}),
      n2 = await assessOn(page, '2026-12-03', {food: near(2190)}, n1.memory);
    check(
      n2.c.calories.measured === 'over' &&
        n2.c.calories.result === 'on_target' &&
        /barely moved/.test(n2.c.calories.why),
      'crossing a limit by a hair isn’t a change',
      n2.c.calories
    );
    const n3 = await assessOn(page, '2026-12-03', {food: near(3000)}, n1.memory);
    check(
      n3.c.calories.result === 'over' && n3.c.calories.change === 'changed',
      'crossing it clearly is',
      n3.c.calories
    );
    // records deleted, and records running out
    const gone = await assessOn(page, '2026-12-03', {food: base.slice(0, 2).concat(base.slice(4))}, d1.memory);
    check(gone.c.calories.result === 'not_enough_data', 'too few records left: says so', gone.c.calories);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: a week and month that disagree are both reported', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    // Wednesday 23 December: low all month, high this week
    const food = Array.from({length: 28}, (_, i) => eat(day('2026-12-22', -i), i < 4 ? 2500 : 1600)).flat();
    const {m} = await assessOn(page, '2026-12-23', {food});
    const d = m.calories_by_period_differ;
    check(d && d.week_to_date === 'over' && d.month_to_date === 'under', 'over this week, under this month', d);
    const same = await assessOn(page, '2026-12-23', {food: food.map(f => Object.assign({}, f, {calories: 1000}))});
    check(same.m.calories_by_period_differ === null, 'nothing reported when they agree');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02: agrees with a separately written calculation on 150 made-up histories', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    let seed = 20261230;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648,
      pick = a => a[Math.floor(rnd() * a.length)],
      wd = d => new Date(d + 'T12:00:00Z').getUTCDay(), // 0 Sunday … 6 Saturday
      NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const bad = [];
    for (let n = 0; n < 150; n++) {
      const today = day('2026-11-20', Math.floor(rnd() * 60)),
        goals = {goalType: pick(['lose', 'maintain', 'recomp', 'gain', 'fitness']), eatBack: pick([0, 0.5, 1])},
        plan = rnd() < 0.5 ? {startDate: '2026-01-01', mon: ['Gym'], thu: ['Run']} : null,
        food = [],
        exercise = [],
        weighins = {},
        away = rnd() < 0.4 ? {a: {from: day(today, -12), to: day(today, -8)}} : {};
      for (let i = 0; i < 40; i++) {
        const date = day(today, -i);
        for (let k = Math.floor(rnd() * 5); k > 0; k--)
          food.push({
            id: date + k,
            date,
            meal: pick(['breakfast', 'lunch', 'dinner']),
            description: 'x' + k,
            calories: Math.round(rnd() * 11000) / 10,
            protein: Math.round(rnd() * 600) / 10,
            carbs: 1,
            fat: 1
          });
        if (rnd() < 0.3)
          exercise.push({id: 'e' + i, date, type: pick(['Gym', 'Walk']), caloriesBurned: Math.round(rnd() * 500)});
        if (rnd() < 0.6) weighins[date] = {weightKg: 79 + rnd() * 2};
      }
      // the same sums, written from the rules rather than from the app's code
      const period = (from, to) => {
        const days = [];
        for (let d = from; d <= to; d = day(d, 1)) days.push(d);
        const isOut = d => Object.values(away).some(a => a.from <= d && d <= a.to);
        const full = days.filter(d => {
          const f = food.filter(x => x.date === d);
          return f.length > 1 && new Set(f.map(x => x.meal)).size > 1;
        });
        const target = d => {
          const did = exercise.filter(x => x.date === d),
            planned = plan && !isOut(d) && plan[NAMES[wd(d)]],
            share = Math.round(did.reduce((s, x) => s + x.caloriesBurned, 0) * goals.eatBack);
          return (plan && !did.length && !planned ? 1800 : 2000) + share;
        };
        const mean = (ds, f) => ds.reduce((s, d) => s + f(d), 0) / ds.length,
          sum = (d, k) => food.filter(x => x.date === d).reduce((s, x) => s + x[k], 0);
        const need = days.length > 7 ? Math.max(3, Math.ceil(days.filter(d => !isOut(d)).length / 2)) : 3;
        if (!full.length) return {n: 0, kcal: null, target: null, result: 'not_enough_data'};
        const kcal = mean(full, d => sum(d, 'calories')),
          t = mean(full, target),
          tol = Math.max(150, 0.03 * t);
        return {
          n: full.length,
          kcal,
          target: t,
          result:
            full.length < need
              ? 'not_enough_data'
              : Math.abs(kcal - t) <= tol
                ? 'on_target'
                : kcal < t
                  ? 'under'
                  : 'over'
        };
      };
      const y = day(today, -1),
        want = {
          week_to_date: period(day(today, -((wd(today) + 1) % 7)), y),
          last_7_days: period(day(today, -7), y),
          last_28_days: period(day(today, -28), y),
          month_to_date: period(today.slice(0, 8) + '01', y)
        };
      const kg = (a, b) => {
        const v = [];
        for (let i = a; i <= b; i++) if (weighins[day(today, -i)]) v.push(weighins[day(today, -i)].weightKg);
        return v.length > 2 ? v.reduce((s, x) => s + x, 0) / v.length : null;
      };
      const {m} = await assessOn(page, today, {goals, plan, food, exercise, weighins, away});
      for (const k of Object.keys(want)) {
        const g = m.food[k],
          w = want[k],
          near = (a, b) => (a == null || b == null ? a == b : Math.abs(a - b) <= 0.0501);
        if (
          g.fully_logged !== w.n ||
          g.calories !== w.result ||
          !near(g.average && g.average.kcal, w.kcal) ||
          !near(g.average_target && g.average_target.kcal, w.target)
        )
          bad.push({n, today, k, got: g, want: w});
      }
      const now = kg(0, 6),
        then = kg(21, 27);
      if (
        (now == null || then == null) !== (m.weight.result === 'not_enough_data') ||
        (now != null && then != null && Math.abs(m.weight.change_kg - (now - then)) > 0.00501)
      )
        bad.push({n, today, weight: m.weight, now, then});
    }
    check(!bad.length, 'all four periods and the weight change agree', bad.slice(0, 2));
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-02: the check-in and chat carry one assessment, remembered privately; no target is changed', async browser => {
    const {page, ctx, errors, tab} = await openApp(browser);
    await tab('coach');
    const before = await page.evaluate(() => JSON.stringify([state.goals, state.plan]));
    await page.evaluate(() => (Store.client.functions.real = Store.client.functions.invoke));
    await page.evaluate(() => (Store.client.functions.invoke = () => Promise.resolve({error: {message: 'down'}})));
    await page.click('#coach-checkin');
    await page.waitForTimeout(300);
    check(!(await page.evaluate(() => coachDoc('assessment'))), 'no reply: nothing is remembered as told');
    check(await page.isVisible('#coach-checkin'), 'and the button comes back to try again');
    await page.evaluate(() => (Store.client.functions.invoke = Store.client.functions.real));
    await page.click('#coach-checkin');
    await page.waitForTimeout(400);
    await page.evaluate(() =>
      DB.collection('food').add({date: todayStr(), meal: 'lunch', description: 'Made-up lunch', calories: 700})
    );
    await page.evaluate(() => sendToCoach('chat', 'How am I doing?'));
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => ({
      sent: window.__cloud.coach.map(b => ({
        mode: b.mode,
        keys: Object.keys(b).sort().join(),
        id: b.summary.assessment.id,
        ci: b.summary.todays_checkin
      })),
      checkin: coachDoc('checkin').assessment,
      chat: chatMessages().slice(-1)[0].assessment,
      kept: coachDoc('assessment').latest.id,
      cols: [...new Set(window.__cloud.upserts.map(u => u.col + (u.col === 'coach' ? '/' + u.id : '')))].sort().join(),
      basis: document.querySelector('.cb-basis').textContent
    }));
    const id = r.sent[0].id;
    check(/^a2-/.test(id) && r.sent.every(s => s.id === id), 'the same id is sent both times, lunch or not', r.sent);
    check(
      r.checkin.id === id && r.chat === id && r.kept === id,
      'and kept with the check-in, the message and the memory',
      r
    );
    check(
      r.sent[1].ci && r.sent[1].ci.same_assessment_as_now && r.sent[1].ci.text,
      'the chat is told what the check-in said',
      r.sent[1].ci
    );
    check(
      r.sent[0].keys === 'limit,mode,summary,today' &&
        r.sent[1].keys === 'image,limit,messages,mode,summary,text,today',
      'the request to the shared function has the same fields as before',
      r.sent.map(s => s.keys)
    );
    check(r.basis === 'Based on 27 Nov – 3 Dec: 7 of 7 days fully logged.', 'the card says what it rests on', r.basis);
    const after = await page.evaluate(() => JSON.stringify([state.goals, state.plan]));
    check(after === before && !/goals|plan/.test(r.cols), 'goals and routine are untouched', r.cols);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-02: nothing sent is cut off unsaid', async browser => {
    const {page, ctx, errors, run} = await openApp(browser);
    await run(() =>
      DB.doc('coach/chat').set({
        messages: [
          {role: 'user', text: 'Plan it', at: '1'},
          {
            role: 'assistant',
            text: 'Made-up foods',
            at: '3',
            actions: [
              {
                type: 'add_food',
                date: '2026-12-04',
                items: Array.from({length: 60}, () => ({
                  meal: 'lunch',
                  description: 'Made-up rice with vegetables',
                  calories: 100
                }))
              }
            ],
            applied: []
          },
          {
            role: 'assistant',
            text: 'word '.repeat(900),
            at: '2',
            actions: [{type: 'add_away', from: '2026-12-20', to: '2026-12-22', label: 'Made-up trip'}],
            applied: [true]
          }
        ]
      })
    );
    await page.evaluate(() => sendToCoach('chat', 'And now?'));
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const b = window.__cloud.coach[0],
        keys = Object.keys(b.summary);
      return {
        long: b.messages[2].text,
        many: b.messages[1].text,
        keys,
        days: b.summary.last_28_days.map(d => d.date),
        rules: b.summary.assessment_rules
      };
    });
    check(
      r.long.length <= 2000 && /was left out\]/.test(r.long),
      'a long message says where it was shortened',
      r.long.length
    );
    check(
      r.many.length <= 2000 && /actions was left out\]$/.test(r.many),
      'so does a very long list of foods',
      r.many.length
    );
    check(/APPLIED/.test(r.long) && /Made-up trip/.test(r.long), 'and keeps what was applied');
    check(
      r.keys.indexOf('assessment') <= 2 && r.keys[r.keys.length - 1] === 'end',
      'the assessment goes first, an end mark last',
      r.keys
    );
    check(r.days[0] === '2026-12-04' && r.days[27] === '2026-11-07', 'long lists run from the newest day', r.days);
    check(/"end":"complete"/.test(r.rules), 'and the coach is told what a missing end mark means');
    await page.evaluate(() => window.__mc.goToTab('coach'));
    const shown = await page.evaluate(() => document.querySelector('.cb-inline .assistant').textContent);
    check(/…$/.test(shown.trim()), 'the Coach tab’s short view ends in …', shown.slice(-20));
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-02: “flat” is only said of a flat trend', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const title = async (goalType, perWeek) => {
      await assessOn(page, '2026-12-02', {
        goals: {goalType},
        weighins: weigh('2026-12-02', 28, i => 80 - (i * perWeek) / 7)
      });
      return page.evaluate(
        () => (analyzeWeek().flags.find(f => /^Plateau|over 3 weeks/.test(f.title)) || {}).title || ''
      );
    };
    const got = [await title('gain', 0), await title('gain', -0.4), await title('lose', 0), await title('lose', 0.4)];
    check(
      got.join('|') ===
        'Plateau: weight flat for 3 weeks|Weight going down, not up, over 3 weeks|Plateau: weight loss stalled for 3 weeks|Weight going up, not down, over 3 weeks',
      'flat, or which way it’s going',
      got
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  /* ---------- independent retest findings ---------- */
  test('assess MCO-02 retest: the id covers the conclusions as told, not just the figures', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const big = [
      ...eat('2026-11-26', 2700),
      ...['2026-11-27', '2026-11-28', '2026-11-29'].map(d => eat(d, 1980)).flat()
    ];
    // the same records on 3 December, told "over" the day before or not told anything
    const told = await assessOn(page, '2026-12-03', {food: big});
    const kept = await assessOn(page, '2026-12-04', {food: big}, told.memory),
      plain = await assessOn(page, '2026-12-04', {food: big});
    check(
      kept.c.calories.result === 'over' && plain.c.calories.result === 'on_target',
      'the same figures, two different conclusions',
      [kept.c.calories, plain.c.calories]
    );
    check(JSON.stringify(kept.m.food) === JSON.stringify(plain.m.food) && kept.m.id !== plain.m.id, 'so two ids', [
      kept.m.id,
      plain.m.id
    ]);
    const again = await assessOn(page, '2026-12-04', {food: big}, kept.memory);
    check(
      again.m.id === kept.m.id && JSON.stringify(again.m) === JSON.stringify(kept.m),
      'asked again: the same id and words'
    );
    // a check-in from before the earlier conclusion was known (another phone, say) isn't called the same
    const same = id =>
      page.evaluate(
        ([id, memory]) => {
          state.coach = {assessment: memory, checkin: {date: '2026-12-04', text: 'Made-up', assessment: {id}}};
          return coachSummary().todays_checkin.same_assessment_as_now;
        },
        [id, kept.memory]
      );
    check(
      (await same(kept.m.id)) === true && (await same(plain.m.id)) === false,
      'the chat is told truthfully if the check-in matches'
    );
    // any two results that differ in any way have different ids
    const differs = await page.evaluate(memory => {
      state.coach = {assessment: memory};
      const a = assess().result,
        b = JSON.parse(JSON.stringify(a)),
        id = x => {
          const y = Object.assign({}, x);
          delete y.id;
          return 'a' + ASSESS_VERSION + '-' + dataId(y);
        };
      const own = id(b) === a.id;
      b.conclusions.weight.why = 'x';
      return own && id(b) !== a.id;
    }, kept.memory);
    check(differs, 'the id is worked out from everything else in the assessment');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('assess MCO-02 retest: “on track” only when everything is known and on plan, for all five goals', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const run = async (goalType, kcal, perWeek, extra = {}) =>
      (
        await assessOn(
          page,
          '2026-12-02',
          Object.assign(
            {
              goals: {goalType},
              food: Array.from({length: 7}, (_, i) => eat(day('2026-12-01', -i), kcal)).flat(),
              weighins: weigh('2026-12-02', 28, i => 80 - (i * perWeek) / 7)
            },
            extra
          )
        )
      ).m;
    const pace = {lose: -0.4, maintain: 0, recomp: 0.2, gain: 0.2, fitness: 0};
    for (const goal of Object.keys(pace)) {
      const build = pace[goal] > 0,
        ok = await run(goal, 2000, pace[goal]),
        offPlan = await run(goal, build ? 2600 : 1400, pace[goal]),
        flagged = await run(goal, build ? 1400 : 2600, pace[goal]),
        noWeight = await run(goal, 2000, 0, {weighins: {}});
      check(ok.overall === 'on_track', goal + ': all on plan is on track', ok.overall);
      check(
        offPlan.overall === 'differs_from_plan' &&
          offPlan.overall_why.differs_from_plan.join() === 'calories' &&
          offPlan.conclusions.calories.needs_attention === null,
        goal + ': well ' + (build ? 'over' : 'under') + ' target isn’t on track, nor judged',
        [offPlan.overall, offPlan.overall_why]
      );
      check(flagged.overall === 'needs_attention', goal + ': what the app already flags still is', flagged.overall);
      check(
        noWeight.overall === 'partly_known' && noWeight.overall_why.not_enough_data.join() === 'weight',
        goal + ': too little data is said separately',
        [noWeight.overall, noWeight.overall_why]
      );
    }
    // steady logging, then the one big day drops out with nothing new: the old conclusion stands, but isn't “on track”
    const low = [
        ...eat('2026-11-25', 2700),
        ...['2026-11-26', '2026-11-27', '2026-11-28'].map(d => eat(d, 1800)).flat()
      ],
      weighins = weigh('2026-12-03', 29, () => 80);
    const d1 = await assessOn(page, '2026-12-02', {food: low, weighins}),
      d2 = await assessOn(page, '2026-12-03', {food: low, weighins}, d1.memory);
    check(d1.m.overall === 'on_track', 'day 1: on track', d1.m.overall);
    check(
      d2.c.calories.change === 'kept' &&
        d2.c.calories.measured === 'under' &&
        d2.m.overall === 'partly_known' &&
        d2.m.overall_why.earlier_conclusion_kept.join() === 'calories',
      'day 2: kept, and not called on track',
      d2.m.overall
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-02 retest: replies arriving out of order never put back an older assessment', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const r = await page.evaluate(async () => {
      const waiting = [];
      Store.client.functions.invoke = (_, o) =>
        new Promise(done => waiting.push({id: o.body.summary.assessment.id, reply: text => done({data: {text}})}));
      const latest = () => (coachDoc('assessment') || {latest: {}}).latest,
        saved = () => latest().id,
        settleDown = () => new Promise(done => setTimeout(done, 30)),
        ask = () => {
          coachCall({mode: 'chat'});
          return settleDown(); // it checks who is signed in before sending
        };
      const real = todayStr(),
        out = {};
      // same day: an edit to yesterday between two questions, answered the wrong way round
      await ask();
      await DB.collection('food').add({date: addDays(real, -1), meal: 'lunch', description: 'Made-up', calories: 900});
      await settleDown();
      await ask();
      const [a, b] = waiting.splice(0);
      b.reply('second');
      await settleDown();
      const afterB = saved();
      a.reply('first');
      await settleDown();
      out.sameDay = [a.id !== b.id, afterB === b.id, saved() === b.id];
      // across midnight: asked today, answered after tomorrow's
      await ask();
      window.todayStr = () => addDays(real, 1);
      await ask();
      const [c, d] = waiting.splice(0);
      d.reply('tomorrow');
      await settleDown();
      c.reply('today, late');
      await settleDown();
      out.midnight = [saved() === d.id, latest().as_of === addDays(real, 1)];
      // in order still saves, and an empty reply is not remembered as told
      window.todayStr = () => addDays(real, 2);
      await ask();
      const e = waiting.splice(0)[0];
      const before = JSON.stringify(coachDoc('assessment'));
      e.reply('');
      await settleDown();
      out.empty = saved() === d.id;
      out.blank = [];
      for (const text of [' ', '\n\t \r\n', '\u00a0', null, undefined]) {
        await ask();
        waiting.splice(0)[0].reply(text);
        await settleDown();
        out.blank.push(JSON.stringify(coachDoc('assessment')) === before);
      }
      // the same through the check-in button's own code: nothing shown, nothing remembered
      const shown = JSON.stringify(coachDoc('checkin'));
      getCheckin();
      await settleDown();
      waiting.splice(0)[0].reply(' \n ');
      await settleDown();
      out.checkin = [
        JSON.stringify(coachDoc('assessment')) === before,
        JSON.stringify(coachDoc('checkin')) === shown,
        !COACH.busy
      ];
      await ask();
      const f = waiting.splice(0)[0];
      f.reply('next');
      await settleDown();
      out.inOrder = saved() === f.id;
      // a record saved by a phone whose clock was years ahead doesn't block saving for ever
      const wrong = JSON.parse(JSON.stringify(coachDoc('assessment')));
      wrong.latest.as_of = '2036-01-01';
      wrong.latest.asked_at = Date.parse('2036-01-01');
      wrong.latest.id = 'wrong';
      DB.doc('coach/assessment').set(wrong);
      await settleDown();
      await ask();
      const g = waiting.splice(0)[0];
      g.reply('ok');
      await settleDown();
      out.clock = saved() === g.id;
      return out;
    });
    check(r.sameDay.every(Boolean), 'two on one day: the one asked last is kept', r.sameDay);
    check(r.midnight.every(Boolean), 'either side of midnight: the later day is kept', r.midnight);
    check(r.empty, 'an empty reply is not remembered as told');
    check(r.blank.every(Boolean), 'nor is one of only spaces or line breaks', r.blank);
    check(r.checkin.every(Boolean), 'a blank check-in: nothing shown, nothing remembered', r.checkin);
    check(r.inOrder, 'in order: saved as usual');
    check(r.clock, 'a record from a wrong clock doesn’t block new ones');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-02 retest: a blank reply in the chat is an error you can send again, never an answer', async browser => {
    const {page, ctx, errors, run} = await openApp(browser);
    const r = await page.evaluate(async () => {
      let done;
      Store.client.functions.invoke = () => new Promise(ok => (done = data => ok({error: null, data})));
      const pause = () => new Promise(ok => setTimeout(ok, 120)),
        kept = () => JSON.stringify([state.weighins, state.food.length, state.goals, coachDoc('assessment')]),
        weighIn = [{type: 'log_weighin', date: todayStr(), weightKg: 61.5}],
        blanks = ['', ' ', '\n\t \r\n', '\u00a0', null, undefined].map(text => ({text, actions: weighIn})).concat(null),
        out = [];
      for (const mode of ['chat', 'photo'])
        for (const data of blanks) {
          const before = kept(),
            n = chatMessages().length;
          $('coach-input') && ($('coach-input').value = '');
          sendToCoach(mode, 'Made-up question', mode === 'photo' ? 'made-up-image' : undefined);
          await pause(); // it checks who is signed in before sending
          done(data);
          await pause();
          const [asked, reply] = chatMessages().slice(n),
            last = [...document.querySelectorAll('#coach-list .cb-msg')].pop();
          out.push({
            mode,
            data,
            ok:
              chatMessages().length === n + 2 &&
              asked.role === 'user' &&
              asked.text === 'Made-up question' &&
              reply.error === true &&
              /came back empty/.test(reply.text) &&
              !reply.actions &&
              !reply.assessment &&
              kept() === before &&
              !COACH.busy &&
              !$('coach-input').disabled &&
              $('coach-input').value === 'Made-up question' &&
              /came back empty/.test(last.textContent) &&
              !last.querySelector('button')
          });
        }
      return out;
    });
    check(
      r.length === 14 && r.every(x => x.ok),
      'chat and photo: your message kept, an error shown, nothing applied or remembered',
      r.filter(x => !x.ok)
    );
    // Send again, and this time it answers
    await run(() => {
      Store.client.functions.invoke = (_, o) => {
        window.__again = o.body;
        return Promise.resolve({
          error: null,
          data: {text: ' Made-up answer. ', actions: [{type: 'log_weighin', date: todayStr(), weightKg: 61.5}]}
        });
      };
    });
    await page.click('#coach-form [type="submit"]');
    await page.waitForTimeout(300);
    const again = await page.evaluate(() => ({
      asked: window.__again.text,
      sentErrors: JSON.stringify(window.__again.messages).includes('came back empty'),
      reply: chatMessages().slice(-1)[0],
      kept: (coachDoc('assessment') || {latest: {}}).latest.id,
      box: $('coach-input').value,
      buttons: [...document.querySelectorAll('#coach-list .cb-msg')].pop().querySelectorAll('button').length
    }));
    check(
      again.asked === 'Made-up question' && !again.sentErrors,
      'Send again asks the same question, without the error',
      again
    );
    check(
      !again.reply.error &&
        /Made-up answer/.test(again.reply.text) &&
        again.reply.actions.length === 1 &&
        again.buttons > 0,
      'a normal reply shows as before, with its suggestion',
      again
    );
    check(again.kept === again.reply.assessment && again.box === '', 'and is remembered', again);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  /* ---------- an update that only half arrived ---------- */
  test('coach MCO-06: without a matching assess.js the coach says so, asks nothing, and recovers', async browser => {
    const {page, ctx, errors, tab} = await openApp(browser);
    /* As if assess.js never arrived ('missing') or is from another version ('other'); `signal`: whether it can be had now. */
    const setUp = (state, signal) =>
      page.evaluate(
        ([how, signal]) => {
          if (how === 'missing') window.assess = undefined;
          else ASSESS_VERSION = 1;
          window.__asked = 0;
          Store.client.functions.invoke = () => {
            window.__asked++;
            return Promise.resolve({error: null, data: {text: 'Made-up answer.'}});
          };
          // no signal: the script's address leads nowhere
          const add = Node.prototype.appendChild;
          document.head.appendChild = function (s) {
            if (!signal) s.src = 'blob:not-there';
            return add.call(this, s);
          };
          window.__before = JSON.stringify([
            state.food,
            state.weighins,
            state.goals,
            coachDoc('assessment'),
            coachDoc('checkin')
          ]);
        },
        [state, signal]
      );
    const look = () =>
      page.evaluate(() => ({
        asked: window.__asked,
        busy: !!COACH.busy,
        same:
          window.__before ===
          JSON.stringify([state.food, state.weighins, state.goals, coachDoc('assessment'), coachDoc('checkin')]),
        last: chatMessages().slice(-1)[0],
        box: $('coach-input') && $('coach-input').value,
        tab: document.getElementById('view-coach').textContent,
        scripts: document.head.querySelectorAll('script[src*="assess"], script[src*="not-there"]').length
      }));
    for (const state of ['missing', 'other']) {
      await setUp(state, false);
      await tab('coach');
      await page.evaluate(() => getCheckin());
      await page.waitForTimeout(250);
      const c = await look();
      check(
        !c.asked && !c.busy && c.same && /update hasn’t downloaded/.test(c.tab) && /Get today’s check-in/.test(c.tab),
        state + ': the check-in says why, and can be tried again',
        c
      );
      await page.evaluate(() => sendToCoach('chat', 'Made-up question'));
      await page.waitForTimeout(250);
      const m = await look();
      check(
        !m.asked && !m.busy && m.same && m.last.error && !m.last.assessment && /try again/.test(m.last.text),
        state + ': so does the chat; nothing is sent, applied or remembered',
        m
      );
      check(m.box === 'Made-up question' && !m.scripts, state + ': your words are ready to send again', m);
      await setUp(state, true);
      await page.click('#coach-form [type="submit"]');
      await page.waitForTimeout(400);
      const ok = await look();
      check(
        ok.asked === 1 && ok.last.text === 'Made-up answer.' && /^a2-/.test(ok.last.assessment),
        state + ': once it can be had, Send fetches it and gets an answer',
        ok
      );
      await page.evaluate(() => {
        DB.doc('coach/assessment').set({});
        document.querySelector('.coach-ov').hidden = true;
      });
    }
    const match = await page.evaluate(() => ASSESS_VERSION === COACH_ASSESS_VERSION);
    check(match, 'the two files are for the same version of the rules');
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-07: a stalled download gives up, ignores late answers, and an unsent question isn’t sent twice', async browser => {
    const {page, ctx, errors, tab} = await openApp(browser);
    await tab('coach');
    const r = await page.evaluate(async () => {
      const out = {},
        pause = ms => new Promise(ok => setTimeout(ok, ms)),
        real = {assess, add: document.head.appendChild},
        sent = [],
        scripts = [];
      let reply = () => ({error: null, data: {text: 'Made-up answer.'}});
      Store.client.functions.invoke = (_, o) => {
        sent.push(JSON.parse(JSON.stringify({text: o.body.text, messages: o.body.messages})));
        return Promise.resolve(reply());
      };
      const ask = async text => {
        sendToCoach('chat', text);
        await pause(60);
      };
      const inTab = () => document.getElementById('view-coach').textContent;
      out.wait = ASSESS_WAIT;
      ASSESS_WAIT = 300;
      await ask('Sent and answered');
      reply = () => ({error: {message: 'made-up failure after sending'}});
      await ask('Sent, then failed');
      reply = () => ({error: null, data: {text: 'Made-up answer.'}});

      // the file's gone, and asking for it again just hangs: neither loaded nor failed
      window.assess = undefined;
      document.head.appendChild = s => (scripts.push({s, load: s.onload, fail: s.onerror}), s);
      const count = sent.length;
      getCheckin();
      await pause(100);
      out.checkinWaiting = COACH.busy === 'checkin';
      await pause(350);
      out.checkin =
        !COACH.busy && /update hasn’t downloaded/.test(inTab()) && !!document.getElementById('coach-checkin');
      sendToCoach('chat', 'Never sent');
      await pause(100);
      out.chatWaiting = COACH.busy === 'chat';
      await pause(350);
      const at = chatMessages().length;
      out.chat =
        !COACH.busy &&
        !$('coach-input').disabled &&
        $('coach-input').value === 'Never sent' &&
        chatMessages()[at - 1].error === true &&
        chatMessages()[at - 2].text === 'Never sent' &&
        sent.length === count;

      // both answers turn up late, with a new draft in the box and then a new question waiting
      $('coach-input').value = 'New draft';
      const was = JSON.stringify([chatMessages(), coachDoc('assessment'), coachDoc('checkin')]);
      const late = async () => {
        for (const x of scripts)
          for (const f of [x.load, x.fail, x.s.onload, x.s.onerror]) if (f) f.call(x.s, new Event('load'));
        await pause(60);
      };
      await late();
      out.late =
        was === JSON.stringify([chatMessages(), coachDoc('assessment'), coachDoc('checkin')]) &&
        $('coach-input').value === 'New draft' &&
        !COACH.busy &&
        sent.length === count;
      const old = scripts.splice(0);
      $('coach-input').value = '';
      sendToCoach('chat', 'Never sent');
      await pause(60);
      const current = scripts.splice(0)[0];
      scripts.push(...old);
      window.assess = real.assess; // a late file has arrived, but this question is still waiting for its own
      await late();
      out.stillWaiting = COACH.busy === 'chat' && sent.length === count;
      current.load.call(current.s, new Event('load'));
      await pause(100);
      out.answered = !COACH.busy && sent.length === count + 1 && chatMessages().slice(-1)[0].text === 'Made-up answer.';
      await pause(350); // past its time limit too
      window.assess = undefined;
      await late(); // even if the file had gone again
      window.assess = real.assess;
      out.noError = !COACH.error;
      out.once = sent.length === count + 1 && chatMessages().slice(-1)[0].text === 'Made-up answer.';
      out.retry = sent[count];
      document.head.appendChild = real.add;

      // the next question: the answered retry is part of the history, once
      await ask('Next');
      out.next = sent[count + 1];
      // no connection to the coach at all is never sent either
      const client = Store.client;
      Store.client = null;
      await ask('No client');
      Store.client = client;
      await ask('Last');
      out.last = sent[count + 2];
      out.shown = [...document.querySelectorAll('#coach-list .cb-msg.user')].map(b => b.textContent);
      return out;
    });
    const asked = b => b.messages.filter(m => m.role === 'user').map(m => m.text);
    check(r.wait === 15000, 'it waits 15 seconds', r.wait);
    check(r.checkinWaiting && r.checkin, 'check-in: stops waiting, says why, and can be tried again', r);
    check(r.chatWaiting && r.chat, 'chat: the same, with your words back in the box and nothing sent', r);
    check(r.late, 'late answers change nothing: not the conversation, the draft or what’s remembered');
    check(
      r.stillWaiting && r.answered && r.once && r.noError,
      'nor do they answer for a newer question, which is sent once',
      r
    );
    check(
      r.retry.text === 'Never sent' && asked(r.retry).join('|') === 'Sent and answered|Sent, then failed',
      'trying again sends the question once; questions that were sent stay in the history',
      r.retry
    );
    check(
      asked(r.next).join('|') === 'Sent and answered|Sent, then failed|Never sent' &&
        r.next.messages.filter(m => m.role === 'assistant').length === 2,
      'afterwards it is in the history once, with its answer',
      r.next
    );
    check(
      asked(r.last).join('|') === 'Sent and answered|Sent, then failed|Never sent|Next',
      'nor is one asked with no connection',
      r.last
    );
    check(r.shown.filter(t => /Never sent/.test(t)).length === 2, 'both tries still show in the conversation', r.shown);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  /* ---------- another account signs in while the coach is busy ---------- */
  test('coach MCO-08: a question and its answer stay with the account that asked', async browser => {
    const {page, ctx, errors, tab} = await openApp(browser);
    await tab('coach');
    const r = await page.evaluate(async () => {
      const A = {id: 'test-user', email: 'test@example.com'},
        B = {id: 'made-up-b', email: 'b@example.com'},
        out = {},
        pause = ms => new Promise(ok => setTimeout(ok, ms || 40)),
        real = {assess, add: document.head.appendChild, set: DB.doc},
        auth = Store.client.auth,
        spoken = [];
      let holder = A, // whose sign-in the library holds
        sent = [],
        scripts = [],
        answer,
        writes = [];
      auth.getSession = () =>
        Promise.resolve({data: {session: holder && {user: holder, access_token: 'key-' + holder.id}}});
      Store.client.functions.invoke = (_, o) => {
        // as the real library does: the caller's key if given, otherwise whoever is signed in by now
        sent.push({key: (o.headers || {}).Authorization || 'Bearer key-' + holder.id, mode: o.body.mode});
        return new Promise(done => (answer = done));
      };
      document.head.appendChild = s => (scripts.push(s), s);
      DB.doc = p => {
        const d = real.set.call(DB, p),
          set = d.set;
        d.set = v => (writes.push(p + ' as ' + (Store.user ? Store.user.id : 'nobody')), set.call(d, v));
        return d;
      };
      window.speak = (t, ref) => spoken.push(t);
      window.coachSpeakOn = () => true;
      const good = {
        error: null,
        data: {
          text: 'Made-up answer.',
          kind: 'message',
          used: 9,
          limit: 10,
          actions: [{type: 'log_weighin', date: todayStr(), weightKg: 61.5}]
        }
      };
      const ask = mode =>
        mode === 'checkin' ? getCheckin() : sendToCoach(mode, 'A only', mode === 'photo' ? 'made-up' : undefined);
      const fresh = async () => {
        holder = A;
        Store.user = A;
        window.assess = real.assess;
        await pause();
        DB.doc('coach/chat').set({messages: []});
        COACH.error = COACH.usage = null;
        $('coach-input') && ($('coach-input').value = '');
        sent = [];
        scripts = [];
        writes = [];
        spoken.length = 0;
        answer = null;
      };
      const weighs = () => JSON.stringify(state.weighins[todayStr()] || null);
      const quiet = w =>
        !COACH.busy &&
        !writes.length &&
        !spoken.length &&
        !COACH.error &&
        !COACH.usage &&
        weighs() === w &&
        !($('coach-input') && $('coach-input').value);
      // `to`: signed in as someone else, or signed out
      for (const mode of ['checkin', 'chat', 'photo'])
        for (const to of [B, null]) {
          const name = mode + (to ? ' to B' : ' signed out');
          const w = weighs();
          // 1. while the missing file is on its way: then it arrives, or it never does
          for (const how of ['load', 'error']) {
            await fresh();
            window.assess = undefined;
            ask(mode);
            await pause();
            writes = [];
            Store.user = null; // as main.js does at once
            holder = to;
            if (to) Store.user = to;
            if (how === 'load') window.assess = real.assess;
            scripts[0].onload();
            await pause(120);
            out[name + ', file ' + how] = !sent.length && quiet(w);
          }
          // 2. just before sending, while the sign-in is checked
          await fresh();
          ask(mode);
          writes = [];
          holder = to;
          Store.user = to;
          await pause(120);
          out[name + ', before sending'] = !sent.length && quiet(w);
          // 3. sent as A; the answer, or a failure, comes after
          for (const what of ['answer', 'failure']) {
            await fresh();
            ask(mode);
            await pause();
            writes = [];
            holder = to;
            Store.user = to;
            answer(
              what === 'answer'
                ? good
                : {
                    error: {
                      message: 'made-up',
                      context: {
                        status: 500,
                        json: () => Promise.resolve({error: 'limit', limit: 10, message: 'made-up'})
                      }
                    }
                  }
            );
            await pause(120);
            out[name + ', ' + what + ' after'] =
              sent.length === 1 && sent[0].key === 'Bearer key-test-user' && quiet(w);
          }
          // 4. answered, then the change before it's read aloud
          await fresh();
          ask(mode);
          await pause();
          answer(good);
          for (let i = 0; i < 12; i++) await null;
          Store.user = to;
          await pause(120);
          out[name + ', before reading aloud'] = !spoken.length;
        }

      // the page still thinks it's A, but another tab has signed in as B
      for (const mode of ['checkin', 'chat', 'photo']) {
        await fresh();
        holder = B;
        ask(mode);
        await pause(120);
        const said = mode === 'checkin' ? (COACH.error || {}).message : chatMessages().slice(-1)[0].text;
        out[mode + ', another tab'] = !sent.length && !COACH.busy && /confirm your sign-in/.test(said);
        if (mode === 'chat') out.marked = chatMessages()[0].unsent === true && $('coach-input').value === 'A only';
        // and back as A: trying again works, once, with A's own key, and the answer is kept
        holder = A;
        $('coach-input') && ($('coach-input').value = '');
        ask(mode);
        await pause();
        if (answer) answer(good);
        await pause(120);
        const kept = mode === 'checkin' ? coachDoc('checkin').text : chatMessages().slice(-1)[0].text;
        out[mode + ', same account again'] =
          sent.length === 1 &&
          sent[0].key === 'Bearer key-test-user' &&
          kept === 'Made-up answer.' &&
          spoken.length === 1 &&
          !COACH.busy;
      }
      // B changes hands after the check, just as the library sends: A's own key still goes with it
      await fresh();
      const get = auth.getSession;
      auth.getSession = () => get().then(x => ((holder = B), x));
      ask('chat');
      await pause();
      out['key is the one checked'] = sent.length === 1 && sent[0].key === 'Bearer key-test-user';
      answer(good);
      await pause(120);
      // the page moves on to B while A's sign-in is still being read
      await fresh();
      const reads = []; // syncing checks it too
      auth.getSession = () =>
        new Promise(ok => reads.push(() => ok({data: {session: {user: A, access_token: 'key-test-user'}}})));
      ask('chat');
      await pause();
      writes = [];
      Store.user = B;
      reads.forEach(read => read());
      await pause(120);
      out['account changed while the sign-in was read'] = !sent.length && quiet(weighs());
      auth.getSession = () => Promise.reject(new Error('made-up'));
      await fresh();
      ask('chat');
      await pause(120);
      out['sign-in can’t be read'] =
        !sent.length && !COACH.busy && /confirm your sign-in/.test(chatMessages().slice(-1)[0].text);
      document.head.appendChild = real.add;
      return out;
    });
    const bad = Object.keys(r).filter(k => !r[k]);
    check(Object.keys(r).length === 46, 'every case ran', Object.keys(r).length);
    check(
      !bad.length,
      'nothing is sent, shown, applied, saved or read aloud for the wrong account; A can try again',
      bad
    );
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });

  test('coach MCO-08: a photo picked by one account is not sent by the next', async browser => {
    const {page, ctx, errors} = await openApp(browser);
    const r = await page.evaluate(async () => {
      const out = [];
      let ready;
      window.readPhoto = () => new Promise(done => (ready = done));
      window.sendToCoach = mode => out.push(mode + ' ' + Store.user.id);
      const pick = async to => {
        const t = new DataTransfer();
        t.items.add(new File(['made-up'], 'a.png', {type: 'image/png'}));
        coachFile.files = t.files;
        coachFile.dispatchEvent(new Event('change'));
        const was = Store.user;
        if (to) Store.user = to;
        ready({type: 'image/jpeg', data: ''});
        await new Promise(ok => setTimeout(ok, 40));
        Store.user = was;
      };
      await pick({id: 'made-up-b'});
      const wrong = out.length;
      await pick(null);
      return {wrong, right: out.join()};
    });
    check(r.wrong === 0, 'not after the account changes', r);
    check(r.right === 'photo test-user', 'sent as usual otherwise', r);
    check(!errors.length, 'no errors', errors);
    await ctx.close();
  });
};
