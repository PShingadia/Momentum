/* Momentum Coach · assess.js: the assessment, one set of figures and conclusions that the check-in and the chat both
   use, so the coach never has to add up the days itself. The same records and settings always give the same assessment
   and the same id. It covers finished days only: today is still going, so logging lunch doesn't change it.
   Nothing here changes a target or a record; it only reads them, and notes what the coach was last told.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';

var ASSESS_VERSION = 2; // raise it (and COACH_ASSESS_VERSION in coach.js) when a rule below changes, so results from different rules are never compared
var ASSESS_MIN_DAYS = 3; // fully logged days needed for a result (the same as analyzeWeek in today.js)

function roundTo(v, places) {
  var k = Math.pow(10, places);
  return v == null ? null : Math.round((v + Number.EPSILON) * k) / k;
}
/* A short id for any data: the same data gives the same id, whatever order its fields are in. Not for security. */
function dataId(v) {
  function flat(x) {
    if (Array.isArray(x)) return '[' + x.map(flat).join() + ']';
    if (x && typeof x === 'object')
      return (
        '{' +
        Object.keys(x)
          .sort()
          .map(function (k) {
            return JSON.stringify(k) + ':' + flat(x[k]);
          })
          .join() +
        '}'
      );
    return x === undefined ? 'null' : JSON.stringify(x);
  }
  var s = flat(v),
    a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (var i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ s.charCodeAt(i), 1597334677);
  }
  return ((a ^ (b >>> 15)) >>> 0).toString(36) + ((b ^ (a >>> 13)) >>> 0).toString(36);
}

/* ---------- food, period by period ---------- */
/* How well a day was logged. "Full" is the app's own rule for judging a day: two or more items over two or more meals.
   Nothing logged is "none", which means unknown, never zero. */
function dayLogged(tot) {
  return !tot.n ? 'none' : tot.n >= 2 && tot.meals >= 2 ? 'full' : 'part';
}
/* One period's figures. Averages use fully logged days only, each against its own target for that same day. */
function foodPeriod(from, to) {
  var p = {
      from: from,
      to: to,
      finished_days: 0,
      fully_logged: 0,
      partly_logged: 0,
      not_logged: 0,
      away: 0,
      only_automatic_meals: 0
    },
    keys = {kcal: 'cal', protein: 'p', carbs: 'c', fat: 'f'},
    eaten = {cal: 0, p: 0, c: 0, f: 0},
    target = {cal: 0, p: 0, c: 0, f: 0};
  for (var d = from; d <= to; d = addDays(d, 1)) {
    var tot = dayTotalsFor(d),
      how = dayLogged(tot),
      away = isAway(d);
    p.finished_days++;
    if (away) p.away++;
    if (how === 'none' && !away) p.not_logged++;
    if (how === 'part') p.partly_logged++;
    if (how !== 'full') continue;
    p.fully_logged++;
    if (
      foodOn(d).every(function (f) {
        return f.auto;
      })
    )
      p.only_automatic_meals++;
    var tg = dayTargetsFor(d);
    Object.keys(eaten).forEach(function (k) {
      eaten[k] += tot[k];
      target[k] += tg[k];
    });
  }
  // a week needs three full days; a longer period needs half of its days (not counting days away)
  var expected = p.finished_days - p.away;
  p.days_needed = p.finished_days > 7 ? Math.max(ASSESS_MIN_DAYS, Math.ceil(expected / 2)) : ASSESS_MIN_DAYS;
  p.enough = p.fully_logged >= p.days_needed;
  p.average = p.average_target = p.difference = null;
  if (p.fully_logged) {
    p.average = {};
    p.average_target = {};
    p.difference = {};
    Object.keys(keys).forEach(function (name) {
      var e = roundTo(eaten[keys[name]] / p.fully_logged, 6),
        t = roundTo(target[keys[name]] / p.fully_logged, 6);
      p.average[name] = roundTo(e, 1);
      p.average_target[name] = roundTo(t, 1);
      p.difference[name] = roundTo(e - t, 1);
    });
  }
  var aim = p.fully_logged ? target.cal / p.fully_logged : 0,
    diff = p.fully_logged ? roundTo((eaten.cal - target.cal) / p.fully_logged, 6) : 0;
  p.calories =
    !p.enough || !(aim > 0)
      ? 'not_enough_data'
      : Math.abs(diff) <= calTol(aim)
        ? 'on_target'
        : diff < 0
          ? 'under'
          : 'over';
  p.protein = !p.enough || !(target.p > 0) ? 'not_enough_data' : eaten.p < target.p * 0.9 ? 'short' : 'met';
  return p;
}
/* The four periods. All end yesterday; the week starts on Saturday, as everywhere in the app. */
function foodPeriods(t) {
  var y = addDays(t, -1);
  return {
    week_to_date: foodPeriod(startOfWeek(t), y),
    last_7_days: foodPeriod(addDays(t, -7), y),
    last_28_days: foodPeriod(addDays(t, -28), y),
    month_to_date: foodPeriod(t.slice(0, 8) + '01', y)
  };
}

/* ---------- weight, waist and training ---------- */
/* The average of one reading over `days` days ending on `end`, with the dates and how many readings it rests on. */
function readingWindow(field, end, days) {
  var v = datesInRange(addDays(end, 1 - days), days)
    .map(function (d) {
      return num((state.weighins[d] || {})[field]);
    })
    .filter(function (x) {
      return x > 0;
    });
  return {
    from: addDays(end, 1 - days),
    to: end,
    readings: v.length,
    average: v.length
      ? v.reduce(function (a, b) {
          return a + b;
        }, 0) / v.length
      : null
  };
}
/* Weigh-ins more than 8% from the middle one of the last four weeks: likely a slip or someone else on the scale. */
function oddWeights(t) {
  var days = datesInRange(addDays(t, -27), 28).filter(function (d) {
      return num((state.weighins[d] || {}).weightKg) > 0;
    }),
    kg = function (d) {
      return num(state.weighins[d].weightKg);
    },
    mid = days.map(kg).sort(function (a, b) {
      return a - b;
    })[Math.floor(days.length / 2)];
  return days.filter(function (d) {
    return Math.abs(kg(d) - mid) > mid * 0.08;
  });
}
/* The weight trend, by the same rule as the plateau check in today.js: this week's average against the one three weeks
   before, three or more readings in each. "steady" means within 0.2 kg over the three weeks (0.9 kg when the goal is to
   hold weight), so everyday ups and downs aren't called a change. */
function weightTrend(t, goal) {
  var now = readingWindow('weightKg', t, 7),
    then = readingWindow('weightKg', addDays(t, -21), 7),
    zNow = readingWindow('waistCm', t, 14),
    zThen = readingWindow('waistCm', addDays(t, -21), 14),
    odd = oddWeights(t),
    moves = isBuildGoal(goal) || goal === 'lose',
    small = moves ? 0.2 : 0.9,
    change = now.readings && then.readings ? now.average - then.average : null,
    waist = zNow.readings && zThen.readings ? zNow.average - zThen.average : null,
    r;
  if (now.readings < 3 || then.readings < 3 || odd.length) r = 'not_enough_data';
  else if (goal === 'lose' && change / 3 < -1) r = 'falling_fast';
  else if (isBuildGoal(goal) && change / 3 > 0.5) r = 'rising_fast';
  else if (roundTo(change, 6) >= small) r = 'rising';
  else if (roundTo(change, 6) <= -small) r = 'falling';
  else r = 'steady';
  [now, then, zNow, zThen].forEach(function (w) {
    w.average = roundTo(w.average, 2);
  });
  return {
    method: 'Average of the last 7 days against the 7 days ending three weeks earlier; 3 readings needed in each',
    now: now,
    before: then,
    change_kg: roundTo(change, 2),
    kg_a_week: change == null ? null : roundTo(change / 3, 2),
    waist: {now: zNow, before: zThen, change_cm: roundTo(waist, 1), down: waist != null && roundTo(waist, 6) <= -0.5},
    readings_to_check: odd,
    result: r
  };
}
/* Training this week up to yesterday: days trained against planned days that have passed. A planned session with no
   answer to "Did you do it?" is unknown, not missed. */
function trainingWeek(t) {
  var from = startOfWeek(t),
    y = addDays(t, -1),
    done = distinctDates(doneIn(from, y)),
    due = state.plan
      ? plannedDaysIn(from, y)
      : Math.floor((num((state.goals || {}).weeklyExerciseGoal) * weekIdx(t)) / 7),
    waiting = 0;
  for (var d = from; d <= y; d = addDays(d, 1)) if (unconfirmedOn(d).length) waiting++;
  return {
    from: from,
    to: y,
    days_trained: done,
    days_due: due,
    waiting_for_an_answer: waiting,
    result: !due ? 'nothing_due_yet' : done >= due ? 'on_plan' : done + waiting >= due ? 'not_confirmed' : 'behind'
  };
}

/* ---------- the assessment ---------- */
function dayName(d) {
  return parseDateStr(d).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
}
/* Each conclusion: its result, the exact figure behind it, and one line of evidence with dates and sample size. */
function conclusionsFrom(week, weight, training) {
  var span =
      dayName(week.from) +
      ' – ' +
      dayName(week.to) +
      ': ' +
      week.fully_logged +
      ' of ' +
      week.finished_days +
      ' days fully logged',
    food = function (name, unit) {
      return (
        span +
        (week.average
          ? ', average ' + week.average[name] + unit + ' against ' + week.average_target[name] + unit + ' on those days'
          : '') +
        '.'
      );
    };
  return {
    calories: {result: week.calories, value: week.difference && week.difference.kcal, evidence: food('kcal', ' kcal')},
    protein: {result: week.protein, value: week.difference && week.difference.protein, evidence: food('protein', ' g')},
    weight: {
      result: weight.result,
      value: weight.change_kg,
      evidence:
        (weight.now.readings ? wTxt(weight.now.average) : 'No reading') +
        ' (' +
        weight.now.readings +
        ' readings to ' +
        dayName(weight.now.to) +
        ') against ' +
        (weight.before.readings ? wTxt(weight.before.average) : 'none') +
        ' (' +
        weight.before.readings +
        ' to ' +
        dayName(weight.before.to) +
        ')' +
        (weight.waist.change_cm == null
          ? '; no waist trend'
          : '; waist ' + (weight.waist.change_cm > 0 ? '+' : '') + zTxt(weight.waist.change_cm)) +
        '.' +
        (weight.readings_to_check.length
          ? ' Check the weigh-in on ' + weight.readings_to_check.map(dayName).join(', ') + '.'
          : '')
    },
    training: {
      result: training.result,
      value: training.days_trained - training.days_due,
      evidence:
        training.days_trained +
        ' of ' +
        training.days_due +
        ' planned days done from ' +
        dayName(training.from) +
        (training.waiting_for_an_answer ? ', ' + training.waiting_for_an_answer + ' waiting for an answer' : '') +
        '.'
    }
  };
}
/* Whether a result works against this goal: true or false only where the app already has a rule (the flags in today.js,
   the weight verdict in progress.js). null means it isn't on plan but no rule says whether that matters, such as eating
   under target on Maintain, or that it can't be told. null is never good news: overallOf keeps it apart. */
function needsAttention(name, result, goal, waistDown) {
  var good = {
    calories: 'on_target',
    protein: 'met',
    training: 'on_plan',
    weight: isBuildGoal(goal) ? 'rising' : goal === 'lose' ? 'falling' : 'steady'
  }[name];
  if (result === good || result === 'nothing_due_yet') return false;
  if (result === 'not_enough_data' || result === 'not_confirmed') return null;
  if (name === 'calories') return result === (isBuildGoal(goal) ? 'under' : 'over') || null;
  if (name === 'weight' && waistDown && !/_fast$/.test(result)) return null;
  return true;
}
/* The overall reading, and the conclusions behind it (`why`). on_track is only said when every conclusion is known, settled
   and on plan. */
function overallOf(conclusions) {
  var o = {needs_attention: [], differs_from_plan: [], not_enough_data: [], earlier_conclusion_kept: []};
  Object.keys(conclusions).forEach(function (name) {
    var c = conclusions[name];
    if (c.needs_attention) o.needs_attention.push(name);
    else if (c.result === 'not_enough_data' || c.result === 'not_confirmed') o.not_enough_data.push(name);
    else if (c.needs_attention === null) o.differs_from_plan.push(name);
    else if (c.change === 'kept') o.earlier_conclusion_kept.push(name);
  });
  var result =
    conclusions.calories.result === 'not_enough_data' && conclusions.weight.result === 'not_enough_data'
      ? 'not_enough_data'
      : o.needs_attention.length
        ? 'needs_attention'
        : o.differs_from_plan.length
          ? 'differs_from_plan'
          : o.not_enough_data.length || o.earlier_conclusion_kept.length
            ? 'partly_known'
            : 'on_track';
  return {result: result, why: o};
}
/* The day the targets or goal last changed within these dates, from the change history, or null. */
function goalsChangedSince(from) {
  var ch = Store.cache.changes || {},
    fields = ['goalType', 'targetCalories', 'targetProtein', 'targetCarbs', 'targetFat', 'eatBack'],
    last = null;
  Object.keys(ch).forEach(function (k) {
    var c = ch[k];
    if (c.col !== 'goals' || !c.before || !c.after || !c.at || formatDate(new Date(c.at)) < from) return;
    var differs = fields.some(function (f) {
      return (c.before[f] || '') !== (c.after[f] || '');
    });
    if (differs && (!last || c.at > last)) last = c.at;
  });
  return last && formatDate(new Date(last));
}
/* The assessment as measured, before comparing it with the last one. */
function measure() {
  var t = todayStr(),
    g = state.goals || {},
    goal = goalTypeNow(),
    periods = foodPeriods(t),
    weight = weightTrend(t, goal),
    training = trainingWeek(t),
    results = {};
  Object.keys(periods).forEach(function (k) {
    if (periods[k].enough) results[k] = periods[k].calories;
  });
  var differ =
    distinctDates(
      Object.keys(results).map(function (k) {
        return {date: results[k]};
      })
    ) > 1;
  return {
    version: ASSESS_VERSION,
    as_of: t,
    covers: 'finished days, to ' + addDays(t, -1) + '; weigh-ins to ' + t,
    goal: {
      type: goal,
      name: GOAL_LABELS[goal] || goal,
      wants_weight: isBuildGoal(goal) ? 'up' : goal === 'lose' ? 'down' : 'steady'
    },
    settings: {
      calories: num(g.targetCalories),
      protein: num(g.targetProtein),
      carbs: num(g.targetCarbs),
      fat: num(g.targetFat),
      exercise_share_added: num(g.eatBack),
      changed_on: goalsChangedSince(addDays(t, -31))
    },
    past_targets:
      'Worked out now from the current goals, the routine and each day’s sessions. The app keeps no record of the target shown on the day, so after a change of goals, past days are compared with the new ones.',
    food: periods,
    calories_by_period_differ: differ ? results : null,
    weight: weight,
    training: training,
    conclusions: conclusionsFrom(periods.last_7_days, weight, training)
  };
}

/* ---------- what changed since last time ---------- */
/* A short id for each day's own records, to tell new information from the calendar simply moving on. Only days that
   count towards the figures have one: fully logged, and not by automatic meals alone. */
function recordIds(t, m) {
  var food = {},
    weight = {};
  datesInRange(m.food.last_7_days.from, 7).forEach(function (d) {
    var items = foodOn(d);
    if (
      dayLogged(dayTotalsFor(d)) === 'full' &&
      items.some(function (f) {
        return !f.auto;
      })
    )
      food[d] = dataId([
        items
          .map(function (f) {
            return [f.meal, f.description, num(f.calories), num(f.protein), num(f.carbs), num(f.fat)].join('|');
          })
          .sort(),
        dayTargetsFor(d).burned
      ]);
  });
  datesInRange(addDays(t, -34), 35).forEach(function (d) {
    var w = state.weighins[d] || {};
    if (num(w.weightKg) || num(w.waistCm)) weight[d] = dataId([num(w.weightKg), num(w.waistCm)]);
  });
  return {
    food: food,
    weight: weight,
    from: {food: m.food.last_7_days.from, weight: addDays(t, -34)},
    settings: dataId([
      m.goal.type,
      m.settings.calories,
      m.settings.protein,
      m.settings.carbs,
      m.settings.fat,
      m.settings.exercise_share_added,
      num((state.goals || {}).weeklyExerciseGoal),
      state.plan || null
    ])
  };
}
/* True if a day was added, edited or removed. Days before `from` only dropped out as the dates moved on: not news. */
function anyNew(now, before, from) {
  return Object.keys(Object.assign({}, before, now)).some(function (d) {
    return d >= from && now[d] !== before[d];
  });
}
/* How far a figure must move before a changed result is worth calling a change. */
function smallMove(name, m) {
  if (name === 'calories') return Math.max(50, m.settings.calories * 0.02);
  if (name === 'protein') return m.settings.protein * 0.03;
  return 0.1; // kg
}
/* Settles each conclusion against the last one he was told (`last`, from an earlier day). A result that differs only
   because the calendar moved on, or by a hair over a limit, isn't new: the earlier conclusion stands, and `measured`
   says what today's figures alone would give. `standing` is what to remember for next time. */
function settle(m, ids, last) {
  var standing = {};
  Object.keys(m.conclusions).forEach(function (name) {
    var c = m.conclusions[name],
      was = last && last.standing[name],
      // training is about the current week, which starts afresh each Saturday, so its result is always this week's
      kind = {calories: 'food', protein: 'food', weight: 'weight'}[name],
      fresh = !!was && !!kind && (was.fresh || anyNew(ids[kind], last.records[kind], ids.from[kind])),
      now = {result: c.result, value: c.value, since: m.as_of, fresh: false};
    if (!was) c.change = 'first';
    else if (was.result === c.result) {
      c.change = 'same';
      now.since = was.since;
    } else {
      c.before = was.result;
      c.change = 'changed';
      var held = false;
      if (last.records.settings !== ids.settings) c.why = 'The goals, targets or routine changed.';
      else if (!kind) c.why = 'This week’s sessions.';
      else if (c.result === 'not_enough_data') c.why = 'There aren’t enough recent records any more to say.';
      else if (was.result === 'not_enough_data') c.why = 'There are enough records now.';
      else if (!fresh) {
        held = true;
        c.why = 'No new records: only the dates moved on, so the earlier conclusion stands.';
      } else if (was.value != null && Math.abs(c.value - was.value) < smallMove(name, m)) {
        held = true;
        c.why = 'The figure barely moved, from ' + was.value + ' to ' + c.value + ', so the earlier conclusion stands.';
      } else c.why = 'New records moved the figure from ' + was.value + ' to ' + c.value + '.';
      if (held) {
        c.change = 'kept';
        c.measured = c.result;
        c.result = was.result;
        now = {result: was.result, value: was.value, since: was.since, fresh: fresh};
      }
    }
    c.since = now.since;
    c.needs_attention = needsAttention(name, c.result, m.goal.type, m.weight.waist.down);
    standing[name] = now;
  });
  return standing;
}
/* When a question was asked, in milliseconds; always later than the one before, so the order is never in doubt. */
var askedAt = 0;
function nextAskedAt() {
  askedAt = Math.max(Date.now(), askedAt + 1);
  return askedAt;
}
/* The assessment for the coach, and `memory`: what to keep once he has been told it. The last one is kept privately
   with his other coach records (coach/assessment), and is always from an earlier day, so asking twice in a day gives the
   same answer twice. */
function assess() {
  var m = measure(),
    ids = recordIds(m.as_of, m),
    saved = coachDoc('assessment') || {},
    last = [saved.latest, saved.before].filter(function (s) {
      return s && s.version === ASSESS_VERSION && s.as_of < m.as_of;
    })[0],
    standing = settle(m, ids, last || null),
    overall = overallOf(m.conclusions),
    names = Object.keys(m.conclusions),
    told = {};
  names.forEach(function (n) {
    told[n] = {result: m.conclusions[n].result, evidence: m.conclusions[n].evidence};
  });
  m.compared_with = last ? {id: last.id, as_of: last.as_of, conclusions: last.told} : null;
  m.overall = overall.result;
  m.overall_why = overall.why;
  // last of all, so the id covers the conclusions as he is told them, not just the figures
  m.id = 'a' + ASSESS_VERSION + '-' + dataId(m);
  return {
    result: m,
    memory: {
      latest: {
        version: m.version,
        id: m.id,
        as_of: m.as_of,
        asked_at: nextAskedAt(),
        records: ids,
        standing: standing,
        told: told
      },
      before: last || null
    }
  };
}
/* Remembers what he was told, once a reply has come back. Replies can arrive out of order (another tab or phone), so one
   asked earlier never replaces one asked later. A saved time that's still to come (a wrong clock) doesn't count. */
function rememberAssessment(a) {
  var now = a.memory.latest,
    saved = (coachDoc('assessment') || {}).latest,
    later = saved && (saved.as_of > now.as_of || (saved.as_of === now.as_of && num(saved.asked_at) > now.asked_at));
  if (later && num(saved.asked_at) <= Math.max(Date.now(), askedAt)) return;
  DB.doc('coach/assessment').set(a.memory);
}
/* One line for the check-in card: the dates and how many days it rests on. */
function assessmentBasis(m) {
  var w = m.food.last_7_days;
  return dayName(w.from) + ' – ' + dayName(w.to) + ': ' + w.fully_logged + ' of 7 days fully logged';
}
