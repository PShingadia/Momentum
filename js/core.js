/* Momentum Coach · core.js: Shared state, helpers, toast, icons, routine (sessions, auto meals, skips, away), targets
   and totals, tabs.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
var $ = function (id) {
  return document.getElementById(id);
};
var Store = window.MomentumStore,
  DB = window.MomentumDB,
  Cfg = window.MomentumConfig;

var MEALS = ['breakfast', 'preworkout', 'postworkout', 'lunch', 'dinner', 'snack'];
var MEAL_LABELS = {
  breakfast: 'Breakfast',
  preworkout: 'Pre-workout',
  postworkout: 'Post-workout',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack'
};
var DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
var DAY_LABELS = {mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun'};
var WEEK_ORDER = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri']; // training week runs Saturday to Friday
var DEFAULT_SESSION_MIN = 90;
var GOAL_LABELS = {
  lose: 'Lean Cut',
  maintain: 'Maintain',
  recomp: 'Lean Build',
  gain: 'Muscle Build',
  fitness: 'Fitness'
};

var state = {
  foodpacks: {},
  db: null,
  ready: false,
  goals: null,
  food: [],
  exercise: [],
  plan: null,
  weighins: {},
  foods: {},
  meals: {},
  skips: {},
  away: {},
  coach: {},
  checkins: {},
  foodDate: todayStr(),
  editingFoodId: null,
  editingAuto: null,
  editingExerciseId: null,
  editingVirtual: null,
  pendingDeletes: {},
  foodBase: null,
  exSetsRows: [],
  exWeekStart: null,
  reportText: '',
  goalsFormTouched: false
};

// ---------- helpers ----------
function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}
function formatDate(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function todayStr() {
  return formatDate(new Date());
}
function parseDateStr(s) {
  var p = s.split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]);
}
function addDays(s, n) {
  var d = parseDateStr(s);
  d.setDate(d.getDate() + n);
  return formatDate(d);
}
function weekdayMon0(s) {
  return (parseDateStr(s).getDay() + 6) % 7;
}
function weekIdx(s) {
  return (parseDateStr(s).getDay() + 1) % 7;
}
function startOfWeek(s) {
  return addDays(s, -weekIdx(s));
}
function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
function num(v) {
  var n = parseFloat(v);
  return isFinite(n) ? n : 0;
}
function slugify(s) {
  return (
    String(s || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 80) || 'item'
  );
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
  });
}
function distinctDates(arr) {
  var s = {};
  arr.forEach(function (x) {
    s[x.date] = 1;
  });
  return Object.keys(s).length;
}
function shortDate(s) {
  return parseDateStr(s).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
}
function friendlyDate(s) {
  var t = todayStr();
  if (s === t) return 'Today';
  if (s === addDays(t, -1)) return 'Yesterday';
  if (s === addDays(t, 1)) return 'Tomorrow';
  return shortDate(s);
}
function defaultMeal() {
  var h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : h < 21 ? 'dinner' : 'snack';
}

// weight units: everything is stored in kg, shown in the chosen unit
function wUnit() {
  return state.goals && state.goals.units === 'lb' ? 'lb' : 'kg';
}
function wDisp(kg) {
  return wUnit() === 'lb' ? kg * 2.20462 : kg;
}
function wToKg(v) {
  return wUnit() === 'lb' ? v / 2.20462 : v;
}
function zUnit() {
  return state.goals && state.goals.waistUnit === 'cm' ? 'cm' : 'in';
}
function zDisp(cm) {
  return zUnit() === 'in' ? cm / 2.54 : cm;
}
function zToCm(v) {
  return zUnit() === 'in' ? v * 2.54 : v;
}
function zTxt(cm, d) {
  return zDisp(cm).toFixed(d == null ? 1 : d) + ' ' + zUnit();
}
function wTxt(kg, d) {
  return wDisp(kg).toFixed(d == null ? 1 : d) + ' ' + wUnit();
}

// ---------- toast ----------
var toastTimer = null,
  toastUndoFn = null;
/* The pop-up after an action. Any action that changed data gets Undo (from the change history, Store.undoGroup) even
   if the caller didn't pass one; Undo stays 8 seconds. */
function showToast(msg, onUndo, label) {
  if (!onUndo && Store.group && Date.now() - Store.groupAt < 1000) {
    var g = Store.group;
    onUndo = function () {
      Store.undoGroup(g);
      showToast('Undone.');
    };
  }
  // never "Added" for a change the phone couldn't store and the cloud doesn't have yet
  if (Date.now() - Store.groupAt < 1000 && Store.unsaved()) msg = Store.unsavedMsg();
  $('toast-msg').textContent = msg;
  $('toast-undo').style.display = onUndo ? '' : 'none';
  $('toast-undo').textContent = label || 'Undo';
  $('toast').hidden = false;
  toastUndoFn = onUndo || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    function () {
      $('toast').hidden = true;
      toastUndoFn = null;
    },
    onUndo ? 8000 : 5000
  );
}
$('toast-undo').addEventListener('click', function () {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
  if (toastUndoFn) toastUndoFn();
  toastUndoFn = null;
});

/* "Are you sure?" before anything is deleted or replaced. Resolves true when confirmed. */
function confirmDialog(msg, okLabel) {
  return new Promise(function (done) {
    var ov = document.createElement('div');
    ov.className = 'overlay confirm-ov';
    ov.innerHTML =
      '<div class="sheet confirm" role="alertdialog" aria-modal="true" aria-labelledby="cf-msg"><p id="cf-msg">' +
      escapeHtml(msg) +
      '</p>' +
      '<div class="confirm-btns"><button type="button" class="btn" data-cf="0">Cancel</button><button type="button" class="btn danger-solid" data-cf="1">' +
      escapeHtml(okLabel || 'Delete') +
      '</button></div></div>';
    function close(ok) {
      ov.remove();
      done(ok);
    }
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cf]');
      if (b) close(b.dataset.cf === '1');
      else if (e.target === ov) close(false);
    });
    document.body.appendChild(ov);
    ov.querySelector('[data-cf="0"]').focus();
  });
}

// ---------- icons ----------
/* Line icons for activities and meals: each is the drawing inside one shared 24×24 outline. */
function exIcon(drawing) {
  return (
    '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    drawing +
    '</svg>'
  );
}
var ICONS = {
  strength: exIcon('<path d="M5 7v10M19 7v10M2 12h3M19 12h3M8 12h8M5 9.5v5M19 9.5v5"/>'),
  run: exIcon(
    '<circle cx="14" cy="4.5" r="1.5" fill="currentColor" stroke="none"/><path d="M16 7.5l-3 3-4.5 1.2M16 7.5l2.5 2-1 4.3M8.5 11.7l2.3 4-2 4.8M12.8 15.7l2.4 1-1 3.8"/>'
  ),
  cycle: exIcon(
    '<circle cx="5.5" cy="17.5" r="3.2"/><circle cx="18.5" cy="17.5" r="3.2"/><path d="M5.5 17.5L10 8h4l4.5 9.5M10 8l2 4h5M12 12l-2.3 5.3"/>'
  ),
  walk: exIcon(
    '<path d="M13 4a1.8 1.8 0 110 3.6A1.8 1.8 0 0113 4z"/><path d="M12 9l-3 2-1 4M12 9l1 5 3 2M13 14l-2 7M16 16l1 5"/>'
  ),
  activity: exIcon('<path d="M3 12h4l2-7 4 14 2-7h6"/>'),
  breakfast: exIcon(
    '<path d="M4 8h12v5a4 4 0 01-4 4H8a4 4 0 01-4-4V8z"/><path d="M16 9h2a2 2 0 010 4h-2M8 2v2M12 2v2"/>'
  ),
  lunch: exIcon('<path d="M3 11h18a9 6.5 0 01-9 7 9 6.5 0 01-9-7z"/><path d="M12 11V4"/>'),
  dinner: exIcon('<path d="M6 2v8a2 2 0 002 2 2 2 0 002-2V2M8 12v10M16 2c-1.5 1.5-2 3-2 5s.5 3 2 4v11"/>'),
  snack: exIcon(
    '<path d="M12 8c-3 0-5 2.6-5 6.2S9.2 21 11.7 21c1 0 1.5-.5 2.3-.5s1.3.5 2.3.5c2.5 0 4.7-4.2 4.7-7.8 0-1.9-1-3.4-2.5-4.1"/><path d="M12 8c0-2 1-3 2.5-3"/>'
  )
};
var TICK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l5 5L20 6"/></svg>';
function getExerciseIcon(type) {
  var t = (type || '').toLowerCase();
  if (/run/.test(t)) return ICONS.run;
  if (/cycl|bike|ride/.test(t)) return ICONS.cycle;
  if (/walk|hike/.test(t)) return ICONS.walk;
  if (/back|arm|leg|chest|shoulder|strength|gym|lift|upper|lower|full ?body|push|pull|core|weights/.test(t))
    return ICONS.strength;
  return ICONS.activity;
}
function getMealIcon(m) {
  return (
    ICONS[m] ||
    (m === 'preworkout' ? ICONS.breakfast : m === 'postworkout' ? ICONS.strength || ICONS.snack : ICONS.snack)
  );
}

// ---------- routine: sessions, auto meals, skips, away ----------
function isAway(d) {
  var a = state.away;
  return Object.keys(a).some(function (k) {
    return d >= a[k].from && d <= a[k].to;
  });
}
function skipId(kind, d, key) {
  return kind + '|' + d + '|' + key;
}
function isSkipped(kind, d, key) {
  return !!state.skips[skipId(kind, d, key)];
}
function addSkip(kind, d, key, extra) {
  return DB.collection('skips')
    .doc(skipId(kind, d, key))
    .set(Object.assign({date: d, kind: kind, key: key}, extra || {}));
}
function removeSkip(kind, d, key) {
  return DB.collection('skips')
    .doc(skipId(kind, d, key))
    .delete();
}

function planFor(d) {
  return state.plan ? state.plan[DAY_KEYS[weekdayMon0(d)]] || [] : null;
}
/* A planned session with no details set: a usual length and effort, and its active calories worked out from the
   user's own weight (estimateBurn in exercise.js), so nothing here is fixed to one person. */
/* A routine session's minutes and effort when none were set: runs 30 min, rides 90, walks 90 (light), else the
   usual session length. */
function defaultDetails(type) {
  var t = (type || '').toLowerCase();
  return /run/.test(t)
    ? {durationMin: 30, intensity: 'moderate'}
    : /cycl|bike|ride/.test(t)
      ? {durationMin: 90, intensity: 'moderate'}
      : /walk|hike/.test(t)
        ? {durationMin: 90, intensity: 'light'}
        : {durationMin: DEFAULT_SESSION_MIN, intensity: 'moderate'};
}
/* A routine session's details: its saved minutes and effort, with calories always worked out now by the current
   formula (active calories at today's weight, estimateBurn in exercise.js), never a figure saved with the routine,
   which could be from an older formula or weight (Pravin's 20-minute run showed 320 kcal, the formula gives 250). */
function planDetails(type) {
  var saved = state.plan && state.plan.details && state.plan.details[type],
    d = Object.assign({}, saved || defaultDetails(type)),
    b = typeof estimateBurn === 'function' ? estimateBurn(type, num(d.durationMin), d.intensity || 'moderate') : null;
  d.caloriesBurned = b ? b.kcal : 0;
  return d;
}
function sameType(a, b) {
  return (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
}
function realSessionsOn(d) {
  return state.exercise.filter(function (x) {
    return x.date === d && !state.pendingDeletes[x.id];
  });
}
/* The day's sessions: what was logged, plus the routine's planned sessions for today and later (the plan).
   From midday on the day, and after, a planned session counts only if it was logged: one not logged and not skipped is
   "unconfirmed" (unconfirmedOn) and Today asks "Did you do it?" (Yes logs it, No marks it missed). Logging a
   session of the same name, from here or from Milestone, takes the planned one's place with the real figures. */
function sessionsOn(d) {
  var out = realSessionsOn(d).map(function (x) {
    return Object.assign({}, x, {virtual: false});
  });
  return d >= todayStr() && !askNow(d) ? out.concat(plannedOn(d, out)) : out;
}
/* "Did you do it?" is asked from ASK_FROM_HOUR on the day itself (Pravin: 7pm on 8 Dec, midday from 9 Dec), and on
   every day after. Worked out when a screen is drawn; nothing runs on a timer. */
var ASK_FROM_HOUR = 12;
function askNow(d) {
  var t = todayStr();
  return d < t || (d === t && new Date().getHours() >= ASK_FROM_HOUR);
}
/* Planned sessions not logged and not skipped (missed, or done but not logged) on a day that's being asked about. */
function unconfirmedOn(d) {
  return askNow(d) ? plannedOn(d, realSessionsOn(d)) : [];
}
/* The routine's sessions for a day that nothing logged has taken the place of, and that weren't skipped. */
function plannedOn(d, logged) {
  var out = [],
    p = planFor(d),
    start = state.plan && state.plan.startDate;
  if (p && p.length && (!start || d >= start) && !isAway(d)) {
    p.forEach(function (type) {
      var key = slugify(type);
      if (isSkipped('ex', d, key)) return;
      if (
        logged.some(function (r) {
          return sameType(r.type, type);
        })
      )
        return;
      var det = planDetails(type);
      out.push({
        id: 'v|' + d + '|' + key,
        key: key,
        date: d,
        type: type,
        durationMin: num(det.durationMin) || DEFAULT_SESSION_MIN,
        intensity: det.intensity || 'moderate',
        caloriesBurned: num(det.caloriesBurned),
        notes: 'From routine',
        virtual: true
      });
    });
  }
  return out;
}
/* Days from a to b (inclusive) on which the routine plans a session (from its start, not while away). */
function plannedDaysIn(a, b) {
  var n = 0,
    start = state.plan && state.plan.startDate;
  for (var d = a; d <= b; d = addDays(d, 1)) {
    var p = planFor(d);
    if (p && p.length && (!start || d >= start) && !isAway(d)) n++;
  }
  return n;
}
/* Sessions actually done between two days: logged ones only (today's plan isn't done until it's logged). */
function doneIn(a, b) {
  return sessionsIn(a, b).filter(function (x) {
    return !x.virtual;
  });
}
function sessionsIn(a, b) {
  var out = [];
  for (var d = a; d <= b; d = addDays(d, 1)) out = out.concat(sessionsOn(d));
  return out;
}
function sessionById(id) {
  if (id.indexOf('v|') === 0) {
    var d = id.split('|')[1];
    return (
      plannedOn(d, realSessionsOn(d)).filter(function (s) {
        return s.id === id;
      })[0] || null
    );
  }
  var x = state.exercise.filter(function (e) {
    return e.id === id;
  })[0];
  return x ? Object.assign({}, x, {virtual: false}) : null;
}

/* Automatic meals. A saved meal's auto is its schedule ("Repeats"): null (log it yourself), { days: [...DAY_KEYS] }
   (every day, weekdays, or one day a week) or { monthDay: n } (that date each month; the 29th–31st fall on the last
   day of shorter months), each with start (the first day). Editing a meal's items or schedule applies from that day
   on: what it had before is kept in history as { until, items, auto } (until = the day the change took effect), so
   past days never change. */
function mealOn(m, d) {
  // the items and schedule a meal had on day d
  var h = (m.history || []).filter(function (x) {
    return d < x.until;
  })[0];
  return h
    ? {items: h.items || [], auto: h.auto !== undefined ? h.auto : m.auto}
    : {items: m.items || [], auto: m.auto};
}
function runsOn(auto, d) {
  // does this schedule log the meal on day d?
  if (!auto || (auto.start && d < auto.start)) return false;
  if (auto.monthDay) {
    var p = parseDateStr(d),
      last = new Date(p.getFullYear(), p.getMonth() + 1, 0).getDate();
    return p.getDate() === Math.min(auto.monthDay, last);
  }
  return (auto.days || []).indexOf(DAY_KEYS[weekdayMon0(d)]) >= 0;
}
function baseName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[~\s]+/g, ' ')
    .trim();
} // a food's name without amounts, to spot the same food
function isAutoMeal(m) {
  return !!(m && m.auto && ((m.auto.days && m.auto.days.length) || m.auto.monthDay));
}
function autoMeals() {
  return Object.keys(state.meals)
    .map(function (id) {
      return Object.assign({id: id}, state.meals[id]);
    })
    .filter(isAutoMeal);
}
/* The day's food: what was logged, plus the automatic meals that run that day. An automatic item is left out when the
   same food is already logged in the same meal (logged by hand or by the coach), so it isn't counted twice; the same
   food in another meal is a second one (a banana before the gym and another as a snack). */
function foodOn(d) {
  var real = state.food.filter(function (f) {
    return f.date === d && !state.pendingDeletes[f.id];
  });
  if (d > todayStr() || isAway(d)) return real;
  var out = real.slice();
  Object.keys(state.meals).forEach(function (id) {
    var m = Object.assign({id: id}, state.meals[id]),
      on = mealOn(m, d);
    if (!runsOn(on.auto, d) || isSkipped('meal', d, m.id)) return;
    on.items.forEach(function (it, idx) {
      var meal = it.meal || 'breakfast';
      if (isSkipped('item', d, m.id + '.' + idx)) return;
      if (
        real.some(function (r) {
          return r.meal === meal && baseName(r.description) === baseName(it.description);
        })
      )
        return;
      out.push({
        id: 'a|' + d + '|' + m.id + '|' + idx,
        date: d,
        meal: meal,
        description: it.description,
        calories: num(it.calories),
        protein: num(it.protein),
        carbs: num(it.carbs),
        fat: num(it.fat),
        auto: true,
        mealId: m.id,
        mealName: m.name,
        idx: idx
      });
    });
  });
  return out;
}

// ---------- targets & totals ----------
function goalTypeNow() {
  return state.goals ? state.goals.goalType || 'maintain' : 'maintain';
}
function isBuildGoal(t) {
  return t === 'gain' || t === 'recomp';
}
function heroTitle() {
  if (!state.goals) return 'Momentum Coach';
  var n = (state.goals.name || '').trim(),
    l = GOAL_LABELS[state.goals.goalType] || 'Coach';
  return n ? n + ' · ' + l : l;
}
function dayTargetsFor(d) {
  var g = state.goals || {},
    ss = sessionsOn(d);
  // a rest day has nothing done and nothing planned waiting to be confirmed ("Did you do it?"): an unconfirmed
  // session keeps the training target until it's answered (No makes it a rest day)
  var rest = !!state.plan && ss.length === 0 && unconfirmedOn(d).length === 0;
  var burned = ss.reduce(function (s, x) {
    return s + num(x.caloriesBurned);
  }, 0);
  var extra = Math.round(burned * num(g.eatBack));
  return {
    cal: (rest ? Math.max(0, num(g.targetCalories) - 200) : num(g.targetCalories)) + extra,
    p: num(g.targetProtein),
    c: (rest ? Math.max(0, num(g.targetCarbs) - 50) : num(g.targetCarbs)) + Math.round(extra / 4),
    f: num(g.targetFat),
    rest: rest,
    burned: burned,
    extra: extra
  };
}
/* How a day's calorie target is made up, step by step, for the "How … is worked out" panel (food.js): the target
   from Goals, the rest-day cut, each session's active calories (planned ones count unless skipped), the share of
   them added back (Goals › Add exercise calories), and what's eaten and left. Its sum is always dayTargetsFor. */
function targetSteps(d) {
  var g = state.goals || {},
    t = dayTargetsFor(d),
    eaten = foodOn(d).reduce(function (s, f) {
      return s + num(f.calories);
    }, 0);
  return {
    base: num(g.targetCalories),
    rest: t.rest ? -Math.min(200, num(g.targetCalories)) : 0,
    sessions: sessionsOn(d).map(function (x) {
      return {name: x.type, kcal: Math.round(num(x.caloriesBurned)), planned: !!x.virtual};
    }),
    burned: Math.round(t.burned),
    eatBack: num(g.eatBack),
    extra: t.extra,
    carbs: Math.round(t.extra / 4) - (t.rest ? Math.min(50, num(g.targetCarbs)) : 0),
    cal: t.cal,
    eaten: Math.round(eaten),
    left: Math.round(t.cal - eaten)
  };
}
/* All readings: Day (every weigh-in), Month or Year (averages of the readings in each, with how many).
   Tap a month to see its days, a year to see its months. The chosen view is remembered on the phone. */
var RL_PER_KEY = 'momentum-readings-period',
  RL = {filter: null};
function rlPer() {
  try {
    var p = localStorage.getItem(RL_PER_KEY);
    return /^(day|month|year)$/.test(p) ? p : 'day';
  } catch (e) {
    return 'day';
  }
}
function readingsLogHtml() {
  var ds = Object.keys(state.weighins)
    .filter(function (d) {
      var w = state.weighins[d];
      return w && !w.deleted && (num(w.weightKg) || num(w.bodyFatPct) || num(w.restingHr) || num(w.waistCm));
    })
    .sort()
    .reverse();
  if (!ds.length) return '';
  var per = rlPer(),
    flt = RL.filter,
    dash = '<span class="muted">–</span>';
  if (flt)
    ds = ds.filter(function (d) {
      return d.indexOf(flt) === 0;
    });
  var f = function (v, dp) {
    return v ? (+v).toFixed(dp) : dash;
  };
  // one row's numbers: a single weigh-in, or the average of each field over the readings that have it
  function avg(days) {
    var o = {};
    ['weightKg', 'bodyFatPct', 'visceralFat', 'skeletalMusclePct', 'restingHr', 'waistCm'].forEach(function (k) {
      var v = days
        .map(function (d) {
          return num(state.weighins[d][k]);
        })
        .filter(Boolean);
      o[k] = v.length
        ? v.reduce(function (a, b) {
            return a + b;
          }, 0) / v.length
        : 0;
    });
    return o;
  }
  function cells(o, many) {
    return (
      '<td>' +
      (o.weightKg ? wDisp(o.weightKg).toFixed(1) : dash) +
      '</td><td>' +
      f(o.bodyFatPct, 1) +
      '</td><td>' +
      f(o.visceralFat, many ? 1 : 0) +
      '</td><td>' +
      f(o.skeletalMusclePct, 1) +
      '</td><td>' +
      f(o.restingHr, 0) +
      '</td><td>' +
      (o.waistCm ? zDisp(o.waistCm).toFixed(1) : dash) +
      '</td>'
    );
  }
  var rows, sub;
  if (per === 'day') {
    var lim = state.readingsAll || flt ? ds.length : 14;
    sub = 'Every weigh-in, newest first. Tap a row to edit it.';
    rows = ds
      .slice(0, lim)
      .map(function (d) {
        return (
          '<tr data-rl="' +
          d +
          '"><td>' +
          parseDateStr(d).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'}) +
          '</td>' +
          cells(avg([d]), false) +
          '</tr>'
        );
      })
      .join('');
    if (ds.length > lim)
      rows +=
        '<tr class="rl-more"><td colspan="7"><button type="button" class="btn small" data-rl-all>Show all ' +
        ds.length +
        '</button></td></tr>';
  } else {
    var n = per === 'month' ? 7 : 4,
      groups = {};
    ds.forEach(function (d) {
      (groups[d.slice(0, n)] = groups[d.slice(0, n)] || []).push(d);
    });
    sub =
      per === 'month'
        ? 'Monthly averages, newest first. Tap a month to see its days.'
        : 'Yearly averages. Tap a year to see its months.';
    rows = Object.keys(groups)
      .sort()
      .reverse()
      .map(function (k) {
        var days = groups[k];
        var label =
          per === 'month' ? parseDateStr(k + '-01').toLocaleDateString('en-GB', {month: 'short', year: 'numeric'}) : k;
        return (
          '<tr data-rl-open="' +
          k +
          '"><td>' +
          label +
          '<small>' +
          days.length +
          ' reading' +
          (days.length === 1 ? '' : 's') +
          '</small></td>' +
          cells(avg(days), true) +
          '</tr>'
        );
      })
      .join('');
  }
  var back = flt
    ? '<button type="button" class="btn small rl-back" data-rl-back>‹ ' +
      (flt.length === 7
        ? parseDateStr(flt + '-01').toLocaleDateString('en-GB', {month: 'long', year: 'numeric'}) + ' · all months'
        : flt + ' · all years') +
      '</button>'
    : '';
  var seg =
    '<div class="wkseg rl-seg">' +
    ['day', 'month', 'year']
      .map(function (p) {
        return (
          '<button type="button" data-rl-per="' +
          p +
          '"' +
          (p === per ? ' class="on"' : '') +
          '>' +
          p.charAt(0).toUpperCase() +
          p.slice(1) +
          '</button>'
        );
      })
      .join('') +
    '</div>';
  return (
    '<div class="card"><h2>All readings</h2>' +
    seg +
    back +
    '<div class="subhead" style="margin:0 0 8px">' +
    sub +
    '</div><div class="rl-wrap"><table class="rl"><thead><tr><th>' +
    (per === 'day' ? 'Date' : per === 'month' ? 'Month' : 'Year') +
    '</th><th>Weight</th><th>Fat %</th><th>Visc.</th><th>Muscle %</th><th>RHR</th><th>Waist</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></div></div>'
  );
}
document.addEventListener('click', function (e) {
  if (e.target.closest('[data-rl-all]')) {
    state.readingsAll = true;
    renderProgress();
    return;
  }
  var rp = e.target.closest('[data-rl-per]');
  if (rp) {
    try {
      localStorage.setItem(RL_PER_KEY, rp.dataset.rlPer);
    } catch (_) {}
    RL.filter = null;
    renderProgress();
    return;
  }
  var ro = e.target.closest('tr[data-rl-open]');
  if (ro) {
    var k = ro.dataset.rlOpen;
    RL.filter = k;
    try {
      localStorage.setItem(RL_PER_KEY, k.length === 7 ? 'day' : 'month');
    } catch (_) {}
    renderProgress();
    return;
  }
  if (e.target.closest('[data-rl-back]')) {
    var up = RL.filter.length === 7 ? 'month' : 'year';
    RL.filter = null;
    try {
      localStorage.setItem(RL_PER_KEY, up);
    } catch (_) {}
    renderProgress();
    return;
  }
  var r = e.target.closest('tr[data-rl]');
  if (r) {
    setWeighDay(r.dataset.rl);
    $('pw-form').scrollIntoView({behavior: 'smooth', block: 'start'});
    return;
  }
  var p = e.target.closest('[data-wkp]');
  if (p) {
    try {
      localStorage.setItem('momentum-wk-period', p.dataset.wkp);
    } catch (_) {}
    renderToday();
  }
});
/* Calories eaten against target from start up to today (days with food logged only) and what's left to the end of
   the period: {eat, tgt, run (eaten − target), prot, logged, first, remTg, remDays, on (within calTol), aim (a day
   for the days left to finish on target, or null if that's over 500 a day away from their targets)}. One source for
   This week so far and the calories item in the day's to-do. */
function calTol(t) {
  return Math.max(150, t * 0.03);
}
function calBalance(start, end, today) {
  var b = {eat: 0, tgt: 0, prot: 0, logged: 0, first: null, remTg: 0, remDays: 0};
  for (var d = start; d <= today; d = addDays(d, 1)) {
    var t = dayTotalsFor(d);
    if (!t.n) continue;
    if (!b.first) b.first = d;
    b.eat += t.cal;
    b.tgt += dayTargetsFor(d).cal;
    b.prot += t.p;
    b.logged++;
  }
  for (var dd = addDays(today, 1); dd <= end; dd = addDays(dd, 1)) {
    if (isAway(dd)) continue;
    b.remTg += dayTargetsFor(dd).cal;
    b.remDays++;
  }
  b.run = b.eat - b.tgt;
  b.on = b.logged > 0 && Math.abs(b.run) <= calTol(b.tgt);
  b.aim = b.remDays && Math.abs(b.run / b.remDays) <= 500 ? (b.remTg - b.run) / b.remDays : null;
  return b;
}
function periodSoFarHtml(today) {
  var per = 'week';
  try {
    per = localStorage.getItem('momentum-wk-period') || 'week';
  } catch (e) {}
  var td = parseDateStr(today),
    y = td.getFullYear(),
    m = td.getMonth(),
    start,
    end,
    fmt = function (n) {
      return Math.round(n).toLocaleString('en-GB');
    };
  if (per === 'month') {
    start = today.slice(0, 8) + '01';
    end = addDays(m === 11 ? y + 1 + '-01-01' : y + '-' + String(m + 2).padStart(2, '0') + '-01', -1);
  } else if (per === 'year') {
    start = y + '-01-01';
    end = y + '-12-31';
  } else {
    per = 'week';
    start = startOfWeek(today);
    end = addDays(start, 6);
  }
  var b = calBalance(start, end, today),
    groups = [],
    gi = {},
    run = 0;
  if (!b.logged || !(b.tgt > 0)) return '';
  for (var d = start; d <= today; d = addDays(d, 1)) {
    var key,
      label,
      dt = parseDateStr(d);
    if (per === 'week') {
      key = d;
      label = dt.toLocaleDateString('en-GB', {weekday: 'short'});
    } else if (per === 'month') {
      var wk = startOfWeek(d);
      key = wk;
      label =
        'w/c ' + parseDateStr(wk < start ? start : wk).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
    } else {
      key = d.slice(0, 7);
      label = dt.toLocaleDateString('en-GB', {month: 'short'});
    }
    if (!gi[key]) {
      gi[key] = {label: label, eat: 0, tg: 0, n: 0, today: false};
      groups.push(gi[key]);
    }
    var G = gi[key];
    if (d === today) G.today = true;
    var t = dayTotalsFor(d);
    if (!t.n) continue;
    G.eat += t.cal;
    G.tg += dayTargetsFor(d).cal;
    G.n++;
  }
  groups.forEach(function (G) {
    if (G.n) {
      G.diff = G.eat - G.tg;
      run += G.diff;
      G.run = run;
    }
  });
  if (per !== 'week')
    groups = groups.filter(function (G) {
      return G.n || G.today;
    });
  var eat = b.eat,
    tgt = b.tgt,
    prot = b.prot,
    logged = b.logged,
    first = b.first,
    remDays = b.remDays;
  var cumT = 0,
    st = b.on ? 'on' : run < 0 ? 'under' : 'over';
  var sign = function (n) {
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n));
  };
  var unit = {week: 'Day', month: 'Week', year: 'Month'}[per];
  var head =
    st === 'on'
      ? 'On track for the ' + per
      : run < 0
        ? 'Under for the ' + per + ' so far'
        : 'Over for the ' + per + ' so far';
  var range =
    per === 'week'
      ? parseDateStr(start).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'}) +
        ' – ' +
        parseDateStr(end).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'})
      : per === 'month'
        ? td.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})
        : String(y);
  var seg =
    '<div class="wkseg">' +
    ['week', 'month', 'year']
      .map(function (p) {
        return (
          '<button type="button" data-wkp="' +
          p +
          '"' +
          (p === per ? ' class="on"' : '') +
          '>' +
          p.charAt(0).toUpperCase() +
          p.slice(1) +
          '</button>'
        );
      })
      .join('') +
    '</div>';
  return (
    '<div class="card wk-card"><div class="wk-top"><h2>This ' +
    per +
    ' so far</h2>' +
    seg +
    '</div><div class="subhead" style="margin:-2px 0 12px">' +
    range +
    ' · ' +
    unit.toLowerCase() +
    's add up as you go' +
    (per !== 'week' && first > start
      ? ' · logging since ' + parseDateStr(first).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})
      : '') +
    '</div>' +
    '<div class="wk-head ' +
    st +
    '"><div class="wk-big">' +
    sign(run) +
    '<small>kcal</small></div><div><b>' +
    head +
    '</b><span>' +
    fmt(eat) +
    ' eaten of ' +
    fmt(tgt) +
    ' target · ' +
    logged +
    ' day' +
    (logged === 1 ? '' : 's') +
    ' logged</span></div></div>' +
    '<div class="wk-table"><div class="wk-row wk-th"><span>' +
    unit +
    '</span><span>Eaten</span><span>Target</span><span>' +
    unit +
    '</span><span>Running</span></div>' +
    groups
      .map(function (G) {
        if (!G.n)
          return (
            '<div class="wk-row muted' +
            (G.today ? ' today" aria-current="date' : '') +
            '"><span>' +
            G.label +
            '</span><span class="wk-none">Nothing logged</span></div>'
          );
        cumT += G.tg;
        var dt = calTol(G.tg / G.n) * Math.sqrt(G.n),
          rt = calTol(cumT);
        return (
          '<div class="wk-row' +
          (G.today ? ' today" aria-current="date' : '') +
          '"><span>' +
          G.label +
          '</span><span>' +
          fmt(G.eat) +
          '</span><span>' +
          fmt(G.tg) +
          '</span><span class="' +
          (G.diff < -dt ? 'u' : G.diff > dt ? 'o' : 'k') +
          '">' +
          sign(G.diff) +
          '</span><span class="run ' +
          (Math.abs(G.run) <= rt ? 'k' : G.run < 0 ? 'u' : 'o') +
          '">' +
          sign(G.run) +
          '</span></div>'
        );
      })
      .join('') +
    '</div>' +
    '<p class="hint" style="margin:10px 0 0">Protein: ' +
    fmt(prot / logged) +
    ' g a day on average (target ' +
    fmt(num((state.goals || {}).targetProtein)) +
    ' g).' +
    ' Average ' +
    fmt(eat / logged) +
    ' kcal a day against ' +
    fmt(tgt / logged) +
    '.' +
    (remDays
      ? b.aim != null
        ? ' To finish the ' +
          per +
          ' on target, aim for about <b>' +
          fmt(b.aim) +
          ' kcal</b> a day on the ' +
          remDays +
          ' day' +
          (remDays === 1 ? '' : 's') +
          ' left.'
        : ' That’s too much to make up safely, so just hit each day’s target from here.'
      : '') +
    '</p></div>'
  );
}
function dayTotalsFor(d) {
  var items = foodOn(d),
    meals = {};
  items.forEach(function (f) {
    meals[f.meal] = 1;
  });
  function sum(k) {
    return items.reduce(function (s, f) {
      return s + num(f[k]);
    }, 0);
  }
  return {
    n: items.length,
    meals: Object.keys(meals).length,
    cal: sum('calories'),
    p: sum('protein'),
    c: sum('carbs'),
    f: sum('fat')
  };
}
function weightAvgEnding(end, days) {
  var v = [];
  for (var i = 0; i < days; i++) {
    var r = state.weighins[addDays(end, -i)];
    if (r && num(r.weightKg) > 0) v.push(num(r.weightKg));
  }
  return {
    n: v.length,
    avg: v.length
      ? v.reduce(function (a, b) {
          return a + b;
        }, 0) / v.length
      : null
  };
}
function currentWeight() {
  var a = weightAvgEnding(todayStr(), 7);
  if (a.n) return a.avg;
  var keys = Object.keys(state.weighins).sort();
  for (var i = keys.length - 1; i >= 0; i--)
    if (num(state.weighins[keys[i]].weightKg) > 0) return num(state.weighins[keys[i]].weightKg);
  return state.goals ? num(state.goals.currentWeight) : 0;
}
function weeklyRate() {
  var t = todayStr(),
    a = weightAvgEnding(t, 7),
    b = weightAvgEnding(addDays(t, -21), 7);
  if (a.n >= 2 && b.n >= 2) return {rate: (a.avg - b.avg) / 3, basis: '4-week trend'};
  var c = weightAvgEnding(addDays(t, -7), 7);
  if (a.n >= 2 && c.n >= 2) return {rate: a.avg - c.avg, basis: '2-week trend'};
  return null;
}
/* Weight milestones on the way to the goal weight: a step every 1 kg (2 lb), on whole numbers in the user's unit,
   then the goal itself. Each says whether it's reached (the 7-day average is past it), since when (the day the
   average last crossed it) and, if not, roughly when at the current pace (weeklyRate). Used by the hero (the next
   one, and ticks on the goal bar) and Progress (the Milestones card). Worked out from the weigh-ins on the phone. */
var MS_CACHE = {key: null, val: null}; // worked out again only when the weigh-ins, goals or day change
function weightMilestones() {
  var g = state.goals,
    key = [state.weighins, g, todayStr()];
  if (
    MS_CACHE.key &&
    MS_CACHE.key.every(function (k, i) {
      return k === key[i];
    })
  )
    return MS_CACHE.val;
  MS_CACHE.key = key;
  MS_CACHE.val = milestonesNow(g);
  return MS_CACHE.val;
}
function milestonesNow(g) {
  var target = g ? num(g.targetWeight) : 0,
    cur = currentWeight();
  if (!target || !cur) return null;
  var start = num(g.startWeight) || num(g.currentWeight) || cur,
    up = target > start,
    rr = weeklyRate(),
    stepD = wUnit() === 'lb' ? 2 : 1,
    sD = wDisp(start),
    tD = wDisp(target),
    kgs = [];
  var v = up ? Math.floor(sD / stepD) * stepD + stepD : Math.ceil(sD / stepD) * stepD - stepD;
  for (; up ? v < tD - 0.05 : v > tD + 0.05; v += up ? stepD : -stepD) kgs.push(wToKg(v));
  kgs.push(target);
  // when the 7-day average last crossed each one (and stayed past it)
  var since = {},
    days = Object.keys(state.weighins)
      .filter(function (d) {
        return num(state.weighins[d].weightKg) > 0;
      })
      .sort();
  days.forEach(function (d) {
    var a = weightAvgEnding(d, 7).avg;
    kgs.forEach(function (m, i) {
      var past = up ? a >= m : a <= m;
      if (past && !since[i]) since[i] = d;
      if (!past) since[i] = null;
    });
  });
  return {
    start: start,
    target: target,
    cur: cur,
    up: up,
    rr: rr,
    items: kgs.map(function (m, i) {
      var reached = up ? cur >= m : cur <= m;
      return {
        kg: m,
        goal: i === kgs.length - 1,
        reached: reached,
        since: reached ? since[i] || null : null,
        eta: reached ? null : etaFor(m, cur, rr)
      };
    })
  };
}
function etaFor(targetKg, cur, rr) {
  if (!rr || !rr.rate) return null;
  var weeks = (targetKg - cur) / rr.rate;
  if (!isFinite(weeks) || weeks <= 0 || weeks > 104) return null;
  var d = parseDateStr(todayStr());
  d.setDate(d.getDate() + Math.round(weeks * 7));
  return d.toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
}

// ---------- tabs ----------
$('tabbar').addEventListener('click', function (e) {
  var btn = e.target.closest('button[data-tab]');
  if (!btn) return;
  goToTab(btn.dataset.tab);
});
function goToTab(name) {
  var navName = name === 'insights' ? 'progress' : name;
  document.querySelectorAll('nav.tabbar button').forEach(function (b) {
    b.classList.toggle('active', b.dataset.tab === navName);
  });
  document.querySelectorAll('.view').forEach(function (v) {
    v.classList.toggle('active', v.id === 'view-' + name);
  });
  window.scrollTo(0, 0);
  if (name === 'food' && !state.editingFoodId) {
    state.foodDate = todayStr();
    $('food-date').value = todayStr();
    $('food-meal').value = defaultMeal();
    renderFood();
  }
  if (name === 'exercise' && !state.editingExerciseId) {
    // like Food, the tab opens on now: this week
    state.exWeekStart = startOfWeek(todayStr());
    $('ex-date').value = todayStr();
    renderExercise();
  }
  if (name === 'progress') {
    setWeighDay(todayStr());
    renderProgress();
  }
  if (name === 'insights') renderInsights();
  if (name === 'coach') renderCoachTab();
}
document.addEventListener('click', function (e) {
  var sb = e.target.closest('[data-sub]');
  if (sb) {
    goToTab(sb.dataset.sub);
    return;
  }
  if (e.target.closest('#gear-btn')) {
    goToTab('goals');
    return;
  }
  if (e.target.closest('[data-back-today]')) {
    goToTab('coach');
    return;
  }
  if (e.target.closest('[data-goto-coach]')) {
    goToTab('coach');
    return;
  }
});
