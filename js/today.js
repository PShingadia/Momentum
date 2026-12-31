/* Momentum Coach · today.js: Hero, the Today screen, the coaching engine, skipping and moving sessions.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- hero ----------
function setGreeting() {
  var h = new Date().getHours(),
    text = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  var nm = state.goals && state.goals.name ? ', ' + state.goals.name : '';
  $('greeting-h1').textContent = heroTitle();
  $('greeting-eyebrow').textContent =
    text + nm + ' · ' + new Date().toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'});
}
function setHeroStats(html) {
  $('hero-stats').innerHTML = html;
}
function renderHeroGoal() {
  var el = $('hero-goal'),
    g = state.goals;
  if (!g || !num(g.targetWeight)) {
    el.innerHTML = '';
    return;
  }
  var target = num(g.targetWeight),
    start = num(g.startWeight) || num(g.currentWeight),
    cur = currentWeight();
  if (!start || !cur) {
    el.innerHTML = '';
    return;
  }
  var span = target - start,
    pct = span ? clamp((cur - start) / span, 0, 1) * 100 : 100,
    eta = etaFor(target, cur, weeklyRate()),
    ms = weightMilestones(),
    next =
      ms &&
      ms.items.filter(function (m) {
        return !m.reached && !m.goal;
      })[0];
  // a tick on the bar at each milestone, and the next one under it (weightMilestones in core.js)
  var ticks = ms
    ? ms.items
        .filter(function (m) {
          return !m.goal;
        })
        .map(function (m) {
          return '<i style="left:' + (span ? clamp((m.kg - start) / span, 0, 1) * 100 : 0).toFixed(1) + '%"></i>';
        })
        .join('')
    : '';
  el.innerHTML =
    '<div class="hero-road"><div class="hero-road-row"><span>' +
    wTxt(start) +
    '</span><b>' +
    wTxt(cur) +
    ' now</b><span>' +
    wTxt(target) +
    '</span></div>' +
    '<div class="hero-bar"><span style="width:' +
    Math.max(3, pct).toFixed(0) +
    '%"></span>' +
    ticks +
    '</div>' +
    (next
      ? '<div class="hero-next"><b>Next: ' +
        wTxt(next.kg, 0) +
        '</b> ' +
        (next.eta ? 'around ' + next.eta.replace(' ' + new Date().getFullYear(), '') + ' · ' : '') + // the year only if not this one
        wTxt(Math.abs(next.kg - cur)) +
        ' to go</div>'
      : '') +
    (eta ? '<div class="hero-eta">On pace to reach ' + wTxt(target, 0) + ' around ' + eta + '</div>' : '') +
    '</div>';
}

// ---------- TODAY ----------
function rhrBaseline(day) {
  // median resting heart rate over the 14 days before 'day' (needs 4+ readings)
  var v = [];
  for (var i = 1; i <= 14; i++) {
    var r = state.weighins[addDays(day, -i)];
    if (r && num(r.restingHr) > 0) v.push(num(r.restingHr));
  }
  if (v.length < 4) return 0;
  v.sort(function (a, b) {
    return a - b;
  });
  var m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function quickWeighForm() {
  return (
    '<form class="qw-form" id="qw-form"><div class="qw-row"><input type="number" id="qw-weight" step="0.1" min="0" placeholder="Weight ' +
    wUnit() +
    '" inputmode="decimal" required>' +
    '<button type="submit" class="btn primary">Save</button></div></form>'
  );
}
function sessionActions(s) {
  // revealed by swiping the row left
  return (
    '<div class="swipe-acts"><button type="button" class="sa-move" data-move="' +
    escapeHtml(s.id) +
    '" tabindex="-1">Move</button>' +
    '<button type="button" class="sa-del" data-skip="' +
    escapeHtml(s.id) +
    '" tabindex="-1">' +
    (!s.virtual ? 'Delete' : s.date < todayStr() ? 'I skipped it' : 'Skip') +
    '</button></div>'
  );
}
function buildChecklistHtml(p) {
  var hour = new Date().getHours(),
    today = todayStr(),
    w = p.weighinToday,
    build = isBuildGoal(p.goalType),
    items = [];
  var wk = w && num(w.weightKg) > 0;
  if (!p.noReadings) {
    items.push({
      label: 'Weigh in',
      done: wk,
      msg: wk ? wTxt(num(w.weightKg)) + ' logged.' : 'First thing, after the bathroom, before food.',
      custom: wk ? '' : quickWeighForm()
    });
    var rh = w && num(w.restingHr) > 0 ? num(w.restingHr) : 0,
      rb = rhrBaseline(today);
    items.push({
      label: 'Resting heart rate',
      done: !!rh,
      msg: rh
        ? rh +
          ' bpm logged' +
          (rb
            ? rh >= rb + 5
              ? '. That’s ' +
                Math.round(rh - rb) +
                ' above your usual ' +
                Math.round(rb) +
                ': take it easier today if you feel run down.'
              : ' (your usual is about ' + Math.round(rb) + ').'
            : '.')
        : 'On waking, sitting up, before coffee. Use your heart rate app.',
      custom: rh
        ? ''
        : '<form class="qw-form" data-quick-field="restingHr"><div class="qw-row"><input type="number" step="1" min="30" max="120" placeholder="Resting HR (bpm)" inputmode="numeric"><button type="submit" class="btn primary">Save</button></div></form>'
    });
    if (weekIdx(today) === 0) {
      var waistLogged = p.weekWeighins.some(function (x) {
        return x.waistCm;
      });
      items.push({
        label: 'Measure your waist',
        done: waistLogged,
        msg: waistLogged
          ? 'Done. This is your best measure of belly fat.'
          : 'Saturday check-in: tape at the navel, relaxed, before food.',
        custom: waistLogged
          ? ''
          : '<form class="qw-form" data-quick-field="waistCm"><div class="qw-row"><input type="number" step="0.1" min="0" placeholder="Waist (' +
            zUnit() +
            ')" inputmode="decimal"><button type="submit" class="btn primary">Save</button></div></form>'
      });
    }
  }
  var ss = p.sessions,
    waiting = unconfirmedOn(today); // from midday: today's planned sessions not logged yet
  waiting.forEach(function (s) {
    items.push({label: escapeHtml(s.type), done: false, msg: 'Did you do it?', custom: didBtnsHtml(s)});
  });
  if (!ss.length && !waiting.length) {
    var planned = planFor(today) || [];
    items.push({
      label: 'Rest day',
      done: true,
      msg: planned.length
        ? 'Session skipped or moved. Your calorie target is 200 lower today.'
        : 'Rest and recover. Your calorie target is 200 lower today.'
    });
  } else {
    ss.forEach(function (s) {
      var msg = s.virtual ? 'Planned: log it when you’ve done it.' : 'Logged.';
      if (build && s.virtual && hour < 17 && !/walk/i.test(s.type))
        msg += ' Have some carbs 1–2 hours before, like a banana and 50g oats.';
      if (/cycl|bike|ride/i.test(s.type)) msg += ' Bike ride today: eat a bit more, such as a bagel and a banana.';
      if (!s.virtual && s.notes && /^Moved/.test(s.notes)) msg += ' (' + escapeHtml(s.notes) + ')';
      items.push({label: escapeHtml(s.type), done: true, msg: msg, acts: sessionActions(s)});
    });
  }
  var eaten = Math.round(p.consumedCal),
    target = Math.round(p.targetCal),
    diff = target - eaten;
  /* Calories count as done when today is on target, or when the week so far is (calBalance in core.js, the same
     figures as This week so far): a day over followed by a day under is on track, not two misses. */
  var dayOn = build ? diff <= 100 && diff >= -250 : Math.abs(diff) <= 100,
    wkB = calBalance(startOfWeek(today), addDays(startOfWeek(today), 6), today),
    weekOn = wkB.on && wkB.logged >= 2,
    calDone = dayOn || weekOn,
    aimTxt = wkB.aim
      ? 'aim for about ' + Math.round(wkB.aim).toLocaleString('en-GB') + ' kcal a day for the rest of the week'
      : '';
  var proteinGap = Math.round(p.targetProtein - p.consumedProtein),
    proteinTip = proteinGap > 15 ? ' Still ' + proteinGap + 'g protein short: add a scoop of whey.' : '',
    calMsg;
  if (eaten === 0) calMsg = 'Log meals as you eat and I’ll tell you if you’re under or over.';
  else if (dayOn) calMsg = 'On target.' + proteinTip;
  else if (weekOn)
    calMsg =
      '<b>' +
      Math.abs(diff) +
      ' kcal ' +
      (diff > 0 ? 'under' : 'over') +
      ' today, but on track for the week (' +
      (wkB.run > 0 ? '+' : wkB.run < 0 ? '−' : '±') +
      Math.abs(Math.round(wkB.run)) +
      ').</b>' +
      (aimTxt ? ' To stay there, ' + aimTxt + '.' : '') +
      proteinTip;
  else if (diff > 0) {
    var opts = (proteinGap > 15 ? [{n: 'a scoop of whey', k: 116}] : []).concat(
      build
        ? [
            {n: '80g oats', k: 300},
            {n: '150g cooked rice', k: 195},
            {n: 'a bagel', k: 250},
            {n: 'a banana', k: 105},
            {n: '150g grapes', k: 100}
          ]
        : [
            {n: '150g chicken breast', k: 250},
            {n: '200g Greek yoghurt', k: 130},
            {n: 'a banana', k: 105}
          ]
    );
    var picks = [],
      tot = 0;
    for (var i = 0; i < opts.length && tot < diff * 0.85 && picks.length < 4; i++) {
      picks.push(opts[i].n);
      tot += opts[i].k;
    }
    var fix =
      (picks.length > 1 ? picks.slice(0, -1).join(', ') + ' and ' + picks[picks.length - 1] : picks[0]) +
      ' (about ' +
      tot +
      ' kcal).';
    calMsg =
      '<b>' +
      diff +
      ' kcal under.</b> ' +
      (hour >= 21
        ? 'Too late to fix tonight. ' +
          (aimTxt ? 'To finish the week on target, ' + aimTxt + '.' : 'Tomorrow, add: ' + fix)
        : 'Fix: ' + fix) +
      (proteinGap > 15 ? ' (You’re also ' + proteinGap + 'g short on protein.)' : '');
  } else
    calMsg =
      '<b>' +
      -diff +
      ' kcal over.</b> ' +
      (build
        ? 'A little over is fine for building muscle; just don’t add more today.'
        : 'Fix: skip your next snack or have a lighter dinner.');
  items.push({
    label: 'Calories: ' + eaten + ' of ' + target,
    done: calDone && eaten > 0,
    msg: calMsg,
    go: calDone ? null : 'food'
  });

  if (p.extraDone) items = p.extraDone.concat(items);
  var doneCount = items.filter(function (x) {
      return x.done;
    }).length,
    pc = doneCount / items.length,
    r = 18,
    c = 2 * Math.PI * r;
  var html =
    '<div class="card"><h2>' +
    parseDateStr(today).toLocaleDateString('en-GB', {weekday: 'long'}) +
    '’s plan</h2>' +
    '<div class="plan-ring"><svg width="46" height="46" viewBox="0 0 46 46"><circle cx="23" cy="23" r="' +
    r +
    '" fill="none" stroke="var(--surface-2)" stroke-width="6"/>' +
    '<circle cx="23" cy="23" r="' +
    r +
    '" fill="none" stroke="var(--accent)" stroke-width="6" stroke-linecap="round" stroke-dasharray="' +
    (pc * c).toFixed(1) +
    ' ' +
    c.toFixed(1) +
    '" transform="rotate(-90 23 23)"/></svg>' +
    '<div><div class="pct">' +
    Math.round(pc * 100) +
    '%</div><div class="sub">' +
    doneCount +
    ' of ' +
    items.length +
    ' done today</div></div></div><div class="checklist">';
  var show = p.collapseDone
      ? items.filter(function (it) {
          return !it.done;
        })
      : items,
    hid = p.collapseDone
      ? items.filter(function (it) {
          return it.done;
        })
      : [];
  if (p.collapseDone && !show.length)
    html += '<p class="hint" style="margin:6px 0 0">All done for today. Nice work.</p>';
  function wrapAct(it, h) {
    return it.acts
      ? '<div class="swipe">' + it.acts + h.replace('class="check-item', 'class="check-item swipe-row') + '</div>'
      : h;
  }
  show.forEach(function (it) {
    html += wrapAct(
      it,
      '<div class="check-item' +
        (it.done ? ' done' : '') +
        '"' +
        (it.go ? ' data-goto-tab="' + it.go + '"' : '') +
        '>' +
        '<div class="check-dot">' +
        (it.done ? TICK : '') +
        '</div><div class="check-body"><div class="check-label">' +
        it.label +
        '</div>' +
        (it.msg ? '<div class="check-msg">' + it.msg + '</div>' : '') +
        (it.go ? '<div class="check-go">Open Food ›</div>' : '') +
        (it.custom || '') +
        '</div></div>'
    );
  });
  if (hid.length)
    html +=
      '<details class="done-fold"><summary>✓ ' +
      hid.length +
      ' done: ' +
      hid
        .map(function (it) {
          return String(it.label).replace(/<[^>]+>/g, '');
        })
        .join(', ') +
      '</summary>' +
      hid
        .map(function (it) {
          return wrapAct(
            it,
            '<div class="check-item done"><div class="check-dot">' +
              TICK +
              '</div><div class="check-body"><div class="check-label">' +
              it.label +
              '</div>' +
              (it.msg ? '<div class="check-msg">' + it.msg + '</div>' : '') +
              (it.custom || '') +
              '</div></div>'
          );
        })
        .join('') +
      '</details>';
  return html + '</div></div>';
}

function welcomeHtml() {
  return (
    '<div class="card"><div class="empty"><div class="display">Welcome to Momentum Coach</div>' +
    'Moving from the old version? Import your backup file and everything comes straight back.' +
    '<div class="btn-row" style="justify-content:center;margin-top:16px"><button type="button" class="btn primary" data-action="import">Import backup</button>' +
    '<button type="button" class="btn" data-action="goals">Start fresh</button></div></div></div>'
  );
}

function renderToday() {
  var el = $('today-content');
  if (!state.ready) {
    el.innerHTML = '<div class="card"><div class="loading-note">Loading your plan…</div></div>';
    setHeroStats('');
    return;
  }
  setGreeting();
  renderHeroGoal();
  if (!state.goals) {
    el.innerHTML = Store.isEmpty()
      ? welcomeHtml()
      : '<div class="card"><div class="empty"><div class="display">Set up your goals</div>Tell Momentum Coach what you’re working toward and it will build your daily targets.<div style="margin-top:16px"><button class="btn primary" data-action="goals">Set goals</button></div></div></div>';
    setHeroStats('<div class="hero-stat"><div class="num">—</div><div class="label">set your goals</div></div>');
    return;
  }
  var g = state.goals,
    today = todayStr(),
    tot = dayTotalsFor(today),
    tg = dayTargetsFor(today);
  var remaining = tg.cal - tot.cal,
    ws = startOfWeek(today);
  var sessionsDone = distinctDates(doneIn(ws, today)),
    weeklyGoal = num(g.weeklyExerciseGoal);
  setHeroStats(
    '<button type="button" class="hero-stat hero-why" data-action="target-why" aria-label="How today’s calories are worked out"><div class="num">' +
      Math.round(Math.abs(remaining)) +
      '</div><div class="label">' +
      (remaining >= 0 ? 'kcal left' : 'kcal over') +
      ' ›</div></button>' +
      '<div class="hero-stat"><div class="num">' +
      sessionsDone +
      (weeklyGoal ? '/' + weeklyGoal : '') +
      '</div><div class="label">sessions this week</div></div>'
  );
  var weekWeighins = [];
  for (var i = 0; i <= weekIdx(today); i++) {
    var wd = addDays(ws, i);
    if (state.weighins[wd]) weekWeighins.push(state.weighins[wd]);
  }
  // planned sessions not logged (from midday on the day): a reminder that opens them on the Exercise tab
  var ask = unconfirmedIn(addDays(today, -ASK_DAYS), today),
    html = ask.length
      ? '<button type="button" class="card did-nudge" data-did-check="' +
        ask[0].date +
        '"><span>' +
        ask.length +
        ' planned session' +
        (ask.length === 1 ? '' : 's') +
        ' not logged. Did you do ' +
        (ask.length === 1 ? 'it' : 'them') +
        '?</span><b>Check ›</b></button>'
      : '';
  // the phone's small store over half full: a nudge to move Momentum's copy to the larger one (goals.js)
  var st = phoneStore();
  if (st.pct >= STORE_WARN)
    html +=
      '<button type="button" class="card did-nudge" data-action="storage"><span>Phone storage is ' +
      Math.round(st.pct * 100) +
      '% full. Ask Claude to move Momentum to the larger store.</span><b>See ›</b></button>';

  var pct = tg.cal > 0 ? clamp(tot.cal / tg.cal, 0, 1.3) : 0,
    good = pct <= 0.9;
  var ringColor = good ? 'url(#ringGrad)' : pct <= 1 ? 'var(--warn)' : 'var(--critical)',
    R = 50,
    C = 2 * Math.PI * R;
  html +=
    '<div class="card" data-fold-sum="' +
    Math.round(tot.cal) +
    ' of ' +
    Math.round(tg.cal) +
    ' kcal · ' +
    Math.round(Math.abs(remaining)) +
    (remaining >= 0 ? ' left' : ' over') +
    '"><h2>Calories today</h2>' +
    (tg.rest
      ? '<div class="subhead" style="margin:-6px 0 12px">Rest day: target lowered by 200 kcal (carbs).</div>'
      : '') +
    '<div class="ring-wrap"><svg class="ring" width="124" height="124" viewBox="0 0 124 124"><defs><linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#C6F432"/><stop offset="100%" stop-color="#DBFF6A"/></linearGradient></defs>' +
    '<circle cx="62" cy="62" r="' +
    R +
    '" fill="none" stroke="var(--surface-2)" stroke-width="11"/>' +
    '<circle cx="62" cy="62" r="' +
    R +
    '" fill="none" stroke="' +
    ringColor +
    '" stroke-width="11" stroke-linecap="round" stroke-dasharray="' +
    (Math.min(pct, 1) * C).toFixed(1) +
    ' ' +
    C.toFixed(1) +
    '" transform="rotate(-90 62 62)"' +
    (good ? ' style="filter:drop-shadow(0 0 7px rgba(198,244,50,.45))"' : '') +
    '/></svg>' +
    '<div class="ring-stat"><div class="num">' +
    Math.round(Math.abs(remaining)) +
    '</div><div class="label">' +
    (remaining >= 0 ? 'calories left' : 'over target') +
    '</div>' +
    '<div class="label">' +
    Math.round(tot.cal) +
    ' of ' +
    Math.round(tg.cal) +
    ' kcal</div></div></div>' +
    (tg.extra ? '<div class="earned">+' + tg.extra + ' kcal added for today’s training</div>' : '') +
    macroBar('Protein', tot.p, tg.p, false) +
    macroBar('Carbs', tot.c, tg.c) +
    macroBar('Fat', tot.f, tg.f) +
    '</div>';
  html += periodSoFarHtml(today);
  var keep = $('qw-weight') ? $('qw-weight').value : '';
  el.innerHTML = html;
  if (keep && $('qw-weight')) $('qw-weight').value = keep;
}
function macroBar(label, consumed, target, warnOnOver) {
  if (warnOnOver == null) warnOnOver = true;
  var over = consumed - target,
    isOver = target > 0 && over > 0 && warnOnOver,
    pct = target > 0 ? clamp(consumed / target, 0, 1) * 100 : 0;
  return (
    '<div class="macro"><div class="macro-row"><span>' +
    label +
    '</span><span><b>' +
    Math.round(consumed) +
    'g</b> / ' +
    Math.round(target) +
    'g' +
    (isOver ? ' <span class="over-label">+' + Math.round(over) + 'g over</span>' : '') +
    '</span></div><div class="bar"><span class="' +
    (isOver ? 'over' : '') +
    '" style="width:' +
    pct.toFixed(0) +
    '%"></span></div></div>'
  );
}

// ---------- coaching engine ----------
var CARB_FOODS = [
  {n: '80g oats at breakfast', c: 52},
  {n: 'a bagel or 2 slices of toast', c: 48},
  {n: '150g cooked rice at dinner', c: 43},
  {n: 'a banana before training', c: 27},
  {n: '150g grapes', c: 27}
];
var PROTEIN_FOODS = [
  {n: '150g chicken breast', p: 47},
  {n: 'a scoop of whey', p: 24},
  {n: '200g Greek yoghurt', p: 20},
  {n: '3 eggs', p: 18}
];
function foodFix(gap, list, key, unit) {
  var picks = [],
    sum = 0;
  for (var i = 0; i < list.length && picks.length < 3 && sum < gap * 0.9; i++) {
    picks.push(list[i]);
    sum += list[i][key];
  }
  var txt = picks
    .map(function (p) {
      return p.n + ' (' + p[key] + unit + ')';
    })
    .join(', ');
  return sum < gap * 0.8
    ? 'Add ' +
        txt +
        ' = +' +
        sum +
        unit +
        ' a day. That closes most of the ' +
        Math.round(gap) +
        unit +
        ' gap; build up the rest over two weeks.'
    : 'Add ' + txt + ' = +' + sum + unit + ' a day.';
}
/* Progressive overload, from one tap a week: Saturday's briefing asks "Did you add weight or reps this week?" about the
   week just ended (asked until Monday). Answers are kept in the checkins collection, one doc per week (id = the
   week's Saturday): {week, overload: true|false, at}. overloadRun counts the latest unbroken run of the same answer,
   newest week first; an unanswered week ends the run. */
function overloadRun() {
  var out = {yes: 0, no: 0},
    w = addDays(startOfWeek(todayStr()), -7),
    first = state.checkins[w];
  if (!first) return out;
  for (var k = 0; k < 52; k++, w = addDays(w, -7)) {
    var c = state.checkins[w];
    if (!c || c.overload !== first.overload) break;
    out[c.overload ? 'yes' : 'no']++;
  }
  return out;
}
function overloadAskHtml(week) {
  var c = state.checkins[week];
  if (c)
    return (
      '<div class="ov-ask done"><span>' +
      (c.overload ? '✓ Added weight or reps last week.' : 'No added weight or reps last week.') +
      '</span><button type="button" class="btn small" data-ov="' +
      (c.overload ? 'n' : 'y') +
      '" data-ov-week="' +
      week +
      '">Change</button></div>'
    );
  return (
    '<div class="ov-ask"><p>Did you add weight or reps last week?</p><div class="btn-row">' +
    '<button type="button" class="btn primary" data-ov="y" data-ov-week="' +
    week +
    '">Yes</button><button type="button" class="btn" data-ov="n" data-ov-week="' +
    week +
    '">No</button></div></div>'
  );
}
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-ov]');
  if (!b) return;
  var yes = b.dataset.ov === 'y';
  DB.collection('checkins')
    .doc(b.dataset.ovWeek)
    .set({week: b.dataset.ovWeek, overload: yes, at: new Date().toISOString()});
  showToast(yes ? 'Saved: you added weight or reps.' : 'Saved: no added weight or reps.');
});
function analyzeWeek() {
  var t = goalTypeNow(),
    today = todayStr(),
    g = state.goals || {},
    days = [];
  for (var i = 1; i <= 7; i++) {
    var d = addDays(today, -i),
      tot = dayTotalsFor(d);
    if (tot.n >= 2 && tot.meals >= 2) days.push({d: d, tot: tot, tg: dayTargetsFor(d)});
  }
  var n = days.length,
    flags = [],
    wins = [],
    need = n >= 7 ? 4 : Math.max(2, Math.ceil(n * 0.6));
  function stat(fn) {
    return days.filter(fn).length;
  }
  function avg(fn) {
    return n
      ? days.reduce(function (s, x) {
          return s + fn(x);
        }, 0) / n
      : 0;
  }
  if (n >= 3) {
    if (isBuildGoal(t)) {
      // carbs fuel the muscle-building goals; other goals don't get carb nudges
      var cl = stat(function (x) {
          return x.tot.c < x.tg.c * 0.85;
        }),
        ca = avg(function (x) {
          return x.tot.c;
        }),
        ct = avg(function (x) {
          return x.tg.c;
        });
      if (cl >= need)
        flags.push({
          sev: (((ct - ca) / ct) * cl) / n,
          title: 'Carbs are running low',
          evidence:
            'Short on ' +
            cl +
            ' of your last ' +
            n +
            ' logged days: average ' +
            Math.round(ca) +
            'g vs ' +
            Math.round(ct) +
            'g target.',
          fix: foodFix(ct - ca, CARB_FOODS, 'c', 'g carbs'),
          why: 'Carbs fuel your training and spare protein for building muscle instead of being burned for energy.'
        });
      else if (n - cl >= 5) wins.push('Carbs on target ' + (n - cl) + ' of ' + n + ' days.');
    }
    if (isBuildGoal(t)) {
      var kl = stat(function (x) {
          return x.tot.cal < x.tg.cal * 0.9;
        }),
        ka = avg(function (x) {
          return x.tot.cal;
        }),
        kt = avg(function (x) {
          return x.tg.cal;
        });
      if (kl >= need)
        flags.push({
          sev: (((kt - ka) / kt) * kl) / n,
          title: 'Not eating enough to grow',
          evidence:
            'Under target on ' +
            kl +
            ' of ' +
            n +
            ' days: average ' +
            Math.round(ka) +
            ' vs ' +
            Math.round(kt) +
            ' kcal.',
          fix:
            'Add about ' +
            Math.round(kt - ka) +
            ' kcal a day, mostly from carbs: ' +
            CARB_FOODS[0].n +
            ' and ' +
            CARB_FOODS[2].n +
            '.',
          why: 'Muscle needs a small surplus; below target your body has nothing spare to build with.'
        });
    } else {
      // lose, maintain and general fitness: warn when calories run over
      var kh = stat(function (x) {
          return x.tot.cal > x.tg.cal * 1.05;
        }),
        kha = avg(function (x) {
          return x.tot.cal;
        }),
        kht = avg(function (x) {
          return x.tg.cal;
        });
      if (kh >= need)
        flags.push({
          sev: (((kha - kht) / kht) * kh) / n,
          title: 'Calories running over',
          evidence:
            'Over target on ' +
            kh +
            ' of ' +
            n +
            ' days: average ' +
            Math.round(kha) +
            ' vs ' +
            Math.round(kht) +
            ' kcal.',
          fix:
            'Trim about ' +
            Math.round(kha - kht) +
            ' kcal a day: start with the highest-calorie snack you log most often.',
          why:
            t === 'lose'
              ? 'Fat loss only happens below your maintenance calories.'
              : 'Running over most days adds up to slow weight gain.'
        });
    }
    var pl = stat(function (x) {
        return x.tot.p < x.tg.p * 0.9;
      }),
      pa = avg(function (x) {
        return x.tot.p;
      }),
      pt = avg(function (x) {
        return x.tg.p;
      });
    if (pl >= need)
      flags.push({
        sev: ((((pt - pa) / pt) * pl) / n) * 1.2,
        title: 'Protein is short',
        evidence:
          'Under target on ' + pl + ' of ' + n + ' days: average ' + Math.round(pa) + 'g vs ' + Math.round(pt) + 'g.',
        fix: foodFix(pt - pa, PROTEIN_FOODS, 'p', 'g protein'),
        why: 'Protein repairs and builds muscle after training.'
      });
    else if (n - pl >= 5) wins.push('Protein on target ' + (n - pl) + ' of ' + n + ' days.');
  }
  /* Training: this week so far (weeks run Saturday to Friday, as everywhere in the app) against the routine's
     planned days that have already passed, so a new week, a rest day or a routine changed mid-week never reads as
     "behind". With no routine, the weekly goal spread over the days gone. */
  var goalS = num(g.weeklyExerciseGoal),
    wk0 = startOfWeek(today),
    doneW = distinctDates(doneIn(wk0, today)),
    dueW = state.plan ? plannedDaysIn(wk0, addDays(today, -1)) : Math.floor((goalS * weekIdx(today)) / 7);
  if (dueW && doneW < dueW)
    flags.push({
      sev: ((dueW - doneW) / dueW) * 0.8,
      title: 'Training is behind this week',
      evidence: doneW + ' of ' + dueW + ' planned session' + (dueW === 1 ? '' : 's') + ' done so far this week.',
      fix: 'Fit the next planned session in today, or move a skipped one to a free day.',
      why: 'Consistent training is the signal that tells your body to build muscle.'
    });
  else if (goalS && doneW >= goalS) wins.push(doneW + ' training sessions this week.');
  var sl = [],
    wc = 0;
  for (var k = 0; k < 7; k++) {
    var w = state.weighins[addDays(today, -k)];
    if (w) {
      wc++;
      if (num(w.sleepHours) > 0) sl.push(num(w.sleepHours));
    }
  }
  if (sl.length >= 3) {
    var sa =
      sl.reduce(function (a, b) {
        return a + b;
      }, 0) / sl.length;
    if (sa < 7)
      flags.push({
        sev: ((7 - sa) / 7) * 1.5,
        title: 'Sleep is short',
        evidence: 'Averaging ' + sa.toFixed(1) + ' hours over ' + sl.length + ' nights.',
        fix: 'Lights out 30 minutes earlier this week.',
        why: 'Muscle repair and appetite control both depend on 7+ hours.'
      });
  }
  var rN = null;
  for (var q = 0; q < 2 && !rN; q++) {
    var rw = state.weighins[addDays(today, -q)];
    if (rw && num(rw.restingHr) > 0) rN = {v: num(rw.restingHr), d: addDays(today, -q)};
  }
  if (rN) {
    var rB = rhrBaseline(rN.d);
    if (rB && rN.v >= rB + 5)
      flags.push({
        sev: 0.9 + (rN.v - rB - 5) * 0.1,
        title: 'Resting heart rate is up',
        evidence:
          rN.v +
          ' bpm ' +
          (rN.d === today ? 'this morning' : 'yesterday') +
          ' vs your usual ' +
          Math.round(rB) +
          ' bpm.',
        fix: 'Swap today’s hardest session for an easy walk, drink more water and get to bed earlier. If it stays up for 3+ days or you feel unwell, rest.',
        why: 'A raised morning heart rate often means poor sleep, stress, illness coming on or not recovering from training.'
      });
    else if (rB && rN.v <= rB - 2)
      wins.push('Resting heart rate ' + rN.v + ' bpm, below your usual ' + Math.round(rB) + '.');
  }
  if (wc < 3)
    flags.push({
      sev: 0.12,
      title: 'Weigh in more often',
      evidence: wc + ' weigh-in' + (wc === 1 ? '' : 's') + ' in the last 7 days.',
      fix: 'Weigh in each morning after the bathroom, before food. It takes ten seconds.',
      why: 'Daily readings make the weekly trend reliable, so target changes are based on fact.'
    });
  /* Plateau detector. For goals where weight should move (build and lose): weight flat for 3 weeks and the waist not
     coming down. The fix is the one most likely to help, in this order: sleep (under 7 h), training (no added weight
     or reps two weeks running, from the Saturday question), then calories. For any goal, two weeks of no overload
     on its own is flagged too, and a run of it is a win. */
  var a7 = weightAvgEnding(today, 7),
    b7 = weightAvgEnding(addDays(today, -21), 7),
    ov = overloadRun(),
    sleepAvg = sl.length >= 3 ? sa : null,
    zNow = avgWeighinField(datesInRange(addDays(today, -13), 14), 'waistCm'),
    zThen = avgWeighinField(datesInRange(addDays(today, -34), 14), 'waistCm'),
    waistDown = zNow != null && zThen != null && zNow - zThen <= -0.5,
    liftFix = 'Add 2.5 kg or one rep to your main lifts each session this week.';
  var flat =
    a7.n >= 3 &&
    b7.n >= 3 &&
    !waistDown &&
    ((isBuildGoal(t) && a7.avg - b7.avg < 0.2) || (t === 'lose' && a7.avg - b7.avg > -0.2));
  if (flat) {
    var ev =
      '7-day average ' +
      wTxt(a7.avg) +
      ' vs ' +
      wTxt(b7.avg) +
      ' three weeks ago' +
      (zNow != null && zThen != null
        ? ', waist ' + (zNow - zThen >= 0 ? '+' : '') + zDisp(zNow - zThen).toFixed(1) + ' ' + zUnit()
        : '') +
      '.' +
      (sleepAvg != null ? ' Sleep ' + sleepAvg.toFixed(1) + ' h' + (sleepAvg < 7 ? '.' : ': fine.') : '') +
      (ov.no >= 2 ? ' No added weight or reps for ' + ov.no + ' weeks.' : ov.yes ? ' Lifts going up.' : '');
    var pf =
      sleepAvg != null && sleepAvg < 7
        ? {
            fix: 'Get to 7+ hours first: lights out 30 minutes earlier every night this week.',
            why: 'Muscle repair and appetite both depend on sleep; short nights stall progress whatever you eat.'
          }
        : ov.no >= 2
          ? {fix: liftFix, why: 'Muscles grow when the work gets harder. Calories come next if this doesn’t move it.'}
          : isBuildGoal(t)
            ? {
                fix: 'Add 150 kcal a day from carbs (about 40g more rice at dinner): tap Apply under Progress › Verdict, then give it two weeks.',
                why: 'With weight not going up, the surplus has gone and muscle growth slows with it.'
              }
            : {
                fix: 'Trim 150 kcal a day and add 2,000 steps.',
                why: 'Your body adapts; small adjustments restart progress.'
              };
    flags.push({
      sev: 0.6,
      // "flat" only if it is: this also catches weight going the wrong way
      title:
        Math.abs(a7.avg - b7.avg) > 0.2
          ? isBuildGoal(t)
            ? 'Weight going down, not up, over 3 weeks'
            : 'Weight going up, not down, over 3 weeks'
          : isBuildGoal(t)
            ? 'Plateau: weight flat for 3 weeks'
            : 'Plateau: weight loss stalled for 3 weeks',
      evidence: ev,
      fix: pf.fix,
      why: pf.why
    });
  } else if (ov.no >= 2)
    flags.push({
      sev: 0.35,
      title: 'Lifts not progressing',
      evidence: 'No added weight or reps for ' + ov.no + ' weeks.',
      fix: liftFix,
      why: 'Muscles grow when the work gets harder; the same weights keep what you have.'
    });
  if (ov.yes >= 2) wins.push('Progressive overload ' + ov.yes + ' weeks running.');
  flags.sort(function (a, b) {
    return b.sev - a.sev;
  });
  return {days: n, flags: flags, wins: wins};
}
function scoreCell(label, val, sub, hit) {
  return (
    '<div class="score ' +
    (hit === true ? 'hit' : hit === false ? 'miss' : '') +
    '"><div class="score-label">' +
    label +
    '</div><div class="score-val">' +
    val +
    '</div><div class="score-target">' +
    sub +
    '</div></div>'
  );
}
function buildWeekReport(an) {
  var ls = addDays(startOfWeek(todayStr()), -7),
    dates = datesInRange(ls, 7),
    lines = [];
  var aw = avgWeighinField(dates, 'weightKg'),
    pw = avgWeighinField(datesInRange(addDays(ls, -7), 7), 'weightKg');
  var wa = avgWeighinField(dates, 'waistCm'),
    pwa = avgWeighinField(datesInRange(addDays(ls, -7), 7), 'waistCm');
  lines.push('Week of ' + parseDateStr(ls).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}));
  if (aw != null)
    lines.push(
      'Weight: ' +
        wTxt(aw) +
        ' avg' +
        (pw != null ? ' (' + (aw - pw >= 0 ? '+' : '') + wDisp(aw - pw).toFixed(2) + ' ' + wUnit() + ')' : '')
    );
  if (wa != null)
    lines.push(
      'Waist: ' +
        zTxt(wa) +
        (pwa != null ? ' (' + (wa - pwa >= 0 ? '+' : '') + zDisp(wa - pwa).toFixed(1) + ' ' + zUnit() + ')' : '')
    );
  var cal = avgFoodField(dates, 'calories'),
    p = avgFoodField(dates, 'protein'),
    c = avgFoodField(dates, 'carbs');
  if (cal != null)
    lines.push(
      'Food: ' + Math.round(cal) + ' kcal, ' + Math.round(p) + 'g protein, ' + Math.round(c) + 'g carbs a day'
    );
  lines.push('Training: ' + distinctDates(doneIn(ls, addDays(ls, 6))) + ' sessions');
  if (state.checkins[ls])
    lines.push('Overload: ' + (state.checkins[ls].overload ? 'added weight or reps' : 'none added'));
  if (an.wins.length) lines.push('Keep: ' + an.wins[0]);
  if (an.flags.length) lines.push('Fix: ' + an.flags[0].title + ' — ' + an.flags[0].fix);
  return lines.join('\n');
}
function buildBriefingHtml() {
  if (!state.goals) return '';
  var t = goalTypeNow(),
    today = todayStr(),
    y = addDays(today, -1),
    yt = dayTotalsFor(y),
    tg = dayTargetsFor(y);
  var html =
    '<div class="card"><div class="brief-head"><h2>Morning briefing</h2><span class="brief-date">' +
    escapeHtml(shortDate(today)) +
    '</span></div><div class="brief-sub">Yesterday</div>';
  if (!yt.n) html += '<div class="brief-empty">Nothing logged yesterday. Log today so I can coach you properly.</div>';
  else {
    var calHit = isBuildGoal(t)
      ? yt.cal >= tg.cal * 0.9 && yt.cal <= tg.cal * 1.15
      : yt.cal <= tg.cal * 1.05 && yt.cal >= tg.cal * 0.8;
    var carbHit = isBuildGoal(t) ? yt.c >= tg.c * 0.85 : yt.c <= tg.c * 1.15;
    var ys = sessionsOn(y),
      planned = planFor(y) || [],
      trained = ys.length > 0,
      restY = !trained && planned.length === 0;
    html +=
      '<div class="score-grid">' +
      scoreCell('Calories', Math.round(yt.cal), 'of ' + Math.round(tg.cal), calHit) +
      scoreCell('Protein', Math.round(yt.p) + 'g', 'of ' + Math.round(tg.p) + 'g', yt.p >= tg.p * 0.9) +
      scoreCell('Carbs', Math.round(yt.c) + 'g', 'of ' + Math.round(tg.c) + 'g', carbHit) +
      scoreCell(
        'Training',
        trained ? 'Done' : restY ? 'Rest' : 'Missed',
        trained ? escapeHtml(ys[0].type) : planned.length ? escapeHtml(planned[0]) : 'rest day',
        trained || restY
      ) +
      '</div>';
  }
  var an = analyzeWeek();
  if (an.flags.length) {
    var f = an.flags[0];
    html +=
      '<div class="focus-box"><div class="focus-kicker">Focus this week</div><div class="focus-title">' +
      f.title +
      '</div><div class="focus-evidence">' +
      f.evidence +
      '</div>' +
      '<div class="focus-fix"><b>Fix:</b> ' +
      f.fix +
      '</div><div class="focus-why">Why: ' +
      f.why +
      '</div></div>';
    an.flags.slice(1, 3).forEach(function (w) {
      html += '<div class="watch"><b>Also watch:</b> ' + w.title + '. ' + w.evidence + '</div>';
    });
  } else if (an.days < 3)
    html +=
      '<div class="tip">Log at least 3 full days and I’ll start spotting patterns and telling you what to fix.</div>';
  else html += '<div class="tip"><b>No recurring gaps this week.</b> Keep doing exactly what you’re doing.</div>';
  if (an.wins.length) html += '<div class="win">Win: ' + an.wins[0] + '</div>';
  var ts = sessionsOn(today).filter(function (s) {
    return !/walk/i.test(s.type);
  });
  if (ts.length && isBuildGoal(t) && new Date().getHours() < 17)
    html +=
      '<div class="tip"><b>Fuel today’s session</b> (' +
      escapeHtml(
        ts
          .map(function (s) {
            return s.type;
          })
          .join(' + ')
      ) +
      '): 40–60g carbs 1–2 hours before, e.g. a banana and 50g oats. Carbs power the session so protein goes to muscle.</div>';
  var wt = state.weighins[today],
    av = weightAvgEnding(y, 7);
  if (wt && num(wt.weightKg) && av.n >= 3) {
    var diff = num(wt.weightKg) - av.avg;
    if (diff >= 0.5)
      html +=
        '<div class="tip">Scale is up ' +
        wDisp(diff).toFixed(1) +
        ' ' +
        wUnit() +
        ' on your 7-day average. That’s water and food (more carbs hold more water), not fat. The trend is what counts.</div>';
    else if (diff <= -0.6)
      html +=
        '<div class="tip">Scale is down ' +
        wDisp(-diff).toFixed(1) +
        ' ' +
        wUnit() +
        ' on your average, most likely water. One reading doesn’t change the plan.</div>';
  }
  var lastWk = addDays(startOfWeek(today), -7);
  if (weekIdx(today) === 0) {
    state.reportText = buildWeekReport(an);
    html +=
      '<div class="brief-sub">Last week</div><div class="report">' +
      escapeHtml(state.reportText) +
      '</div><button type="button" class="btn small" id="copy-report" style="margin-top:8px">Copy report</button>' +
      overloadAskHtml(lastWk);
  } else if (weekIdx(today) <= 2 && !state.checkins[lastWk]) html += overloadAskHtml(lastWk); // until Monday

  return html + '</div>';
}

// Today interactions
document.addEventListener('click', function (e) {
  var go = e.target.closest('.check-item[data-goto-tab]');
  if (go && !e.target.closest('form,button')) {
    goToTab(go.dataset.gotoTab);
    return;
  }
  var act = e.target.closest('[data-action]');
  if (act) {
    if (act.dataset.action === 'import') $('import-file').click();
    if (act.dataset.action === 'goals') goToTab('goals');
    if (act.dataset.action === 'storage') {
      goToTab('goals');
      $('store-row').scrollIntoView({block: 'center'});
    }
    return;
  }
  if (e.target.closest('#copy-report') && state.reportText) {
    try {
      navigator.clipboard.writeText(state.reportText).then(
        function () {
          showToast('Report copied.');
        },
        function () {
          showToast('Couldn’t copy here; select the text instead.');
        }
      );
    } catch (err) {
      showToast('Couldn’t copy here; select the text instead.');
    }
    return;
  }
  var mv = e.target.closest('[data-move]');
  if (mv) {
    openMove(mv.dataset.move);
    return;
  }
  var sk = e.target.closest('[data-skip]');
  if (sk) {
    skipSession(sk.dataset.skip);
    return;
  }
  var ap = e.target.closest('#apply-weekly-adjust');
  if (ap && state.goals) {
    var delta = num(ap.dataset.delta),
      newCal = Math.round(Math.max(0, num(state.goals.targetCalories) + delta));
    confirmDialog(
      'Change your daily target to ' + newCal + ' kcal (' + (delta > 0 ? '+' : '') + delta + ' from carbs)?',
      'Change'
    ).then(function (ok) {
      if (!ok) return;
      ap.disabled = true;
      DB.doc('goals/current')
        .update({
          targetCalories: Math.round(Math.max(0, num(state.goals.targetCalories) + delta)),
          targetCarbs: Math.round(Math.max(0, num(state.goals.targetCarbs) + delta / 4)),
          lastAdjustWeek: startOfWeek(todayStr())
        })
        .then(function () {
          showToast('Targets updated: ' + (delta > 0 ? '+' : '') + delta + ' kcal from carbs.');
        });
    });
  }
});
document.addEventListener('submit', function (e) {
  var f = e.target;
  if (f.id === 'qw-form') {
    e.preventDefault();
    var v = num($('qw-weight').value);
    if (!v) return;
    var t = todayStr();
    DB.collection('weighins')
      .doc(t)
      .set(
        Object.assign({}, state.weighins[t] || {}, {
          date: t,
          weightKg: +wToKg(v).toFixed(2),
          loggedAt: new Date().toISOString()
        })
      );
    showToast('Weight saved.');
  } else if (f.dataset && f.dataset.quickField) {
    e.preventDefault();
    var val = num(f.querySelector('input').value);
    if (!val) return;
    if (f.dataset.quickField === 'restingHr' && (val < 30 || val > 120)) {
      showToast('That doesn’t look like a resting heart rate (30–120 bpm).');
      return;
    }
    var d = todayStr(),
      data = Object.assign({}, state.weighins[d] || {}, {date: d});
    data[f.dataset.quickField] = f.dataset.quickField === 'waistCm' ? Math.round(zToCm(val) * 10) / 10 : val;
    DB.collection('weighins').doc(d).set(data);
    showToast('Saved.');
  }
});

// ---------- sessions: skip & move ----------
function skipSession(id) {
  var s = sessionById(id);
  if (!s) return;
  confirmDialog(
    (s.virtual ? 'Skip ' : 'Delete ') + s.type + ' on ' + shortDate(s.date) + '?',
    s.virtual ? 'Skip' : 'Delete'
  ).then(function (ok) {
    if (!ok) return;
    if (s.virtual) {
      addSkip('ex', s.date, s.key, {type: s.type});
      showToast(s.type + ' skipped on ' + shortDate(s.date) + '.', function () {
        removeSkip('ex', s.date, s.key);
      });
    } else scheduleDelete(id, 'exercise', s.type + ' removed.');
  });
}
var moveOverlay = null;
function openMove(id) {
  var s = sessionById(id);
  if (!s) return;
  if (!moveOverlay) {
    moveOverlay = document.createElement('div');
    moveOverlay.className = 'overlay';
    document.body.appendChild(moveOverlay);
    moveOverlay.addEventListener('click', function (e) {
      if (e.target === moveOverlay || e.target.closest('[data-close]')) moveOverlay.hidden = true;
    });
  }
  var base = s.date < todayStr() ? todayStr() : s.date,
    d1 = addDays(base, 1),
    d2 = addDays(base, 2);
  moveOverlay.innerHTML =
    '<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-head"><h2>Move ' +
    escapeHtml(s.type) +
    '</h2><button type="button" class="sheet-close" data-close aria-label="Close">×</button></div>' +
    '<p class="hint" style="margin-top:-6px">Planned for ' +
    shortDate(s.date) +
    '. Calories follow the session to its new day.</p>' +
    '<div class="btn-row">' +
    (s.date !== todayStr() ? '<button type="button" class="btn" data-to="' + todayStr() + '">Today</button>' : '') +
    '<button type="button" class="btn" data-to="' +
    d1 +
    '">' +
    shortDate(d1) +
    '</button><button type="button" class="btn" data-to="' +
    d2 +
    '">' +
    shortDate(d2) +
    '</button></div>' +
    '<div class="row2 field" style="margin-top:14px"><div><label for="move-date">Or pick a date</label><input type="date" id="move-date" value="' +
    d1 +
    '"></div><div style="display:flex;align-items:flex-end"><button type="button" class="btn primary block" data-to-pick>Move</button></div></div></div>';
  moveOverlay.hidden = false;
  moveOverlay.querySelectorAll('[data-to]').forEach(function (b) {
    b.addEventListener('click', function () {
      doMove(s, b.dataset.to);
    });
  });
  moveOverlay.querySelector('[data-to-pick]').addEventListener('click', function () {
    var v = $('move-date').value;
    if (v) doMove(s, v);
  });
}
function doMove(s, to) {
  if (moveOverlay) moveOverlay.hidden = true;
  if (to === s.date) return;
  var note =
    'Moved from ' +
    parseDateStr(s.date).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
  if (s.virtual) {
    var rec = {
      date: to,
      type: s.type,
      durationMin: s.durationMin,
      intensity: s.intensity,
      caloriesBurned: s.caloriesBurned,
      notes: note,
      loggedAt: new Date().toISOString()
    };
    addSkip('ex', s.date, s.key, {type: s.type, reason: 'moved', movedTo: to});
    DB.collection('exercise')
      .add(rec)
      .then(function (r) {
        showToast(s.type + ' moved to ' + shortDate(to) + '.', function () {
          DB.collection('exercise').doc(r.id).delete();
          removeSkip('ex', s.date, s.key);
        });
      });
  } else {
    var orig = state.exercise.filter(function (x) {
      return x.id === s.id;
    })[0];
    if (!orig) return;
    var upd = Object.assign({}, orig);
    delete upd.id;
    var before = Object.assign({}, upd);
    upd.date = to;
    upd.notes = note;
    DB.collection('exercise').doc(s.id).set(upd);
    showToast(s.type + ' moved to ' + shortDate(to) + '.', function () {
      DB.collection('exercise').doc(s.id).set(before);
    });
  }
}
function scheduleDelete(id, col, label) {
  state.pendingDeletes[id] = true;
  renderAll();
  var timer = setTimeout(function () {
    if (!state.pendingDeletes[id]) return;
    delete state.pendingDeletes[id];
    DB.collection(col).doc(id).delete();
  }, 4500);
  showToast(label, function () {
    clearTimeout(timer);
    delete state.pendingDeletes[id];
    renderAll();
  });
}
addEventListener('pagehide', function () {
  Object.keys(state.pendingDeletes).forEach(function (id) {
    ['food', 'exercise'].forEach(function (c) {
      if ((Store.cache[c] || {})[id]) DB.collection(c).doc(id).delete();
    });
  });
});

// "kcal left" at the top: today on Food, with how its target is worked out opened
document.addEventListener('click', function (e) {
  if (!e.target.closest('[data-action="target-why"]')) return;
  goToTab('food');
  FOOD_WHY_OPEN = true;
  renderFood();
  var w = $('food-why');
  if (w) w.scrollIntoView({block: 'center'});
});

// the "not logged" reminder: the week of the first one on the Exercise tab
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-did-check]');
  if (!b) return;
  goToTab('exercise');
  state.exWeekStart = startOfWeek(b.dataset.didCheck);
  renderExercise();
  var r = document.querySelector('#exercise-list .did-row');
  if (r) r.scrollIntoView({block: 'center'});
});
