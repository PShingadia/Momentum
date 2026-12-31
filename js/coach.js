/* Momentum Coach · coach.js: the AI coach (Claude via the Supabase coach function): what it's told, its check-in,
   chat and photos, the actions it suggests, and the Coach tab. (Read-aloud and talk mode are in voice.js.)
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- AI COACH (Claude, via the Supabase "coach" function) ----------
/* The coach's state. For the open conversation (renderCoachSheet): last, the newest message drawn; waiting, whether the
   dots were drawn; atEnd, whether it was scrolled to the very end; unread, a reply that came while reading earlier
   ones; place, where he was reading when it was closed. */
var COACH = {
  busy: false,
  usage: null,
  error: null,
  overlay: null,
  last: '',
  waiting: false,
  atEnd: true,
  unread: false,
  place: null
};
/* One session as the coach reads it: name, minutes, active calories, miles, and where it came from, so it can
   tell a real walk from Milestone (which takes the planned one's place) from a plan, and never logs one twice. */
function sessionForCoach(s) {
  var from = s.virtual
    ? 'planned, not yet logged'
    : s.source === 'milestone'
      ? 'logged from Milestone: the real walk or ride, in place of the planned one'
      : s.notes === 'Logged by coach'
        ? 'logged by you, the coach'
        : 'logged';
  return (
    s.type +
    ' · ' +
    Math.round(num(s.durationMin)) +
    ' min · ' +
    Math.round(num(s.caloriesBurned)) +
    ' active kcal' +
    (num(s.distanceMi) ? ' · ' + num(s.distanceMi) + ' mi' : '') +
    ' (' +
    from +
    ')' +
    (s.notes && /^Moved/.test(s.notes) ? ' (' + s.notes + ')' : '')
  );
}
var COACH_SESSION_RULES =
  'How sessions count: a planned session is the plan for today and later. A logged session with the same name takes its place (Milestone logs walks and rides this way, with the real miles and calories). Once a day has passed, an unlogged planned session does not count yet: it is listed in that day’s planned_not_confirmed, waiting for him to answer “Did you do it?”. Such a day is NOT a rest day: say the session was planned but isn’t confirmed, and ask whether he did it. Before proposing log_session, check that day’s sessions: never log one that is already there, and never log a walk or ride on a day Milestone already logged one unless he says it was a second, separate one. Calories are active calories; each day’s target already includes the exercise share set in his goals.';
/* How the coach must use the assessment (assess.js). It goes with every request, so it holds whatever the function's own
   instructions say. */
var COACH_ASSESSMENT_RULES =
  'assessment is the app’s own working-out, and the only source for how things are going. Quote its figures, dates and day counts as they are. Never add up or average last_28_days or foods_last7 yourself: they are rounded, and only for looking up one day or one food. ' +
  'The goal is assessment.goal, even if other instructions assume a different one. Say which period a figure is for (week_to_date, last_7_days, last_28_days or month_to_date) and never mix them; if calories_by_period_differ is filled in, say plainly that they differ. ' +
  'A day with nothing logged is unknown, not zero. not_enough_data means say there isn’t enough to tell; don’t guess, and don’t invent a baseline or a reason. ' +
  'Today isn’t over: today’s food and the so-far totals, which include it, are only for planning the rest of the day or week. ' +
  'For each conclusion, change says what is new since compared_with. same or kept: don’t present it as news, and don’t change your advice because of it. changed: give the reason in why before changing your advice. measured is only what today’s figures alone would give; result is the conclusion. ' +
  'needs_attention null means it isn’t on plan, or can’t be told, and the app has no rule on whether it matters: state the difference as a fact, and give neither reassurance nor a warning. Say things are on track overall only if overall is on_track; differs_from_plan and partly_known are not, and overall_why says which conclusions are behind it. ' +
  'Keep what was recorded apart from your suggestions. Don’t suggest changing targets from one day, one period, or a conclusion that is kept or not_enough_data; if a change might help, explain why and leave the choice to the user. ' +
  'app_analysis is what the app’s screens show; where it and the assessment differ, the assessment stands, so explain the difference in dates or rules. ' +
  'If this summary doesn’t finish with "end":"complete", part of it was cut off: say you can’t see everything.';
/* Calories for the week or month so far, today included: the same figures as This week or This month so far
   (calBalance in core.js), so the coach and the screen agree. */
function coachSoFar(start, end, t) {
  var b = calBalance(start, end, t);
  return {
    from: start,
    to: t,
    rule: 'every day with any food logged, today included',
    days_logged: b.logged,
    eaten_kcal: Math.round(b.eat),
    target_kcal: Math.round(b.tgt),
    balance_kcal: Math.round(b.run),
    on_track: b.on,
    aim_kcal_a_day_for_rest_of_week: b.aim ? Math.round(b.aim) : null
  };
}
function endOfMonth(d) {
  return addDays(addDays(d.slice(0, 8) + '28', 4).slice(0, 8) + '01', -1);
}
/* The weight milestones for the coach (weightMilestones in core.js): each step, reached or its estimated date. */
function coachMilestones() {
  var ms = weightMilestones();
  return ms
    ? ms.items.map(function (m) {
        return {kg: +m.kg.toFixed(1), goal: m.goal, reached: m.reached, since: m.since, estimate: m.eta};
      })
    : [];
}
function coachLimit() {
  return Math.min(25, Math.max(1, num(state.goals && state.goals.coachLimit) || 10));
}
function coachDoc(id) {
  return (state.coach && state.coach[id]) || null;
}
/* The check-in he has already read today, for the chat, and whether it used the same assessment as now. */
function todaysCheckin(m) {
  var ci = coachDoc('checkin');
  if (!ci || ci.date !== m.as_of || !ci.text) return null;
  var id = (ci.assessment || {}).id || null;
  return {text: ci.text, assessment_id: id, same_assessment_as_now: id === m.id};
}
/* Everything the coach is told: `m` is the assessment (assess.js). The parts that matter most come first, in case the
   function shortens it, and the long lists run from the newest day back. */
function coachSummary(m) {
  m = m || assess().result;
  var t = todayStr(),
    g = state.goals || {},
    r1 = function (v) {
      return Math.round(num(v));
    };
  var days = [];
  for (var i = 0; i < 28; i++) {
    var d = addDays(t, -i),
      tot = dayTotalsFor(d),
      tg = dayTargetsFor(d),
      ss = sessionsOn(d);
    if (!tot.n && !ss.length && !unconfirmedOn(d).length) {
      days.push({date: d, nothing_logged: true, away: isAway(d)});
      continue;
    }
    // no food logged: null, not 0
    days.push({
      date: d,
      day: DAY_KEYS[weekdayMon0(d)],
      kcal: tot.n ? r1(tot.cal) : null,
      protein: tot.n ? r1(tot.p) : null,
      carbs: tot.n ? r1(tot.c) : null,
      fat: tot.n ? r1(tot.f) : null,
      food_logged: d === t ? 'day not over' : dayLogged(tot),
      items_logged: tot.n,
      target: {kcal: r1(tg.cal), protein: r1(tg.p), carbs: r1(tg.c), fat: r1(tg.f)},
      rest_day: !!tg.rest,
      away: isAway(d),
      sessions: ss.map(sessionForCoach),
      planned_not_confirmed: unconfirmedOn(d).map(function (x) {
        return x.type;
      })
    });
  }
  var foods = [];
  for (var j = 0; j < 7; j++) {
    var dd = addDays(t, -j);
    foodOn(dd).forEach(function (f) {
      foods.push({
        date: dd,
        meal: f.meal,
        food: f.description,
        kcal: r1(f.calories),
        protein: r1(f.protein),
        carbs: r1(f.carbs),
        fat: r1(f.fat),
        auto: !!f.auto
      });
    });
  }
  var weighins = Object.keys(state.weighins)
    .filter(function (d) {
      return d >= addDays(t, -56);
    })
    .sort()
    .reverse()
    .map(function (d) {
      var w = state.weighins[d],
        o = {date: d};
      [
        'weightKg',
        'waistCm',
        'bodyFatPct',
        'visceralFat',
        'skeletalMusclePct',
        'sleepHours',
        'steps',
        'restingHr'
      ].forEach(function (k) {
        if (num(w[k])) o[k] = num(w[k]);
      });
      return o;
    });
  var next7 = [];
  for (var k = 0; k <= 7; k++) {
    var nd = addDays(t, k);
    next7.push({
      date: nd,
      day: DAY_KEYS[weekdayMon0(nd)],
      sessions: sessionsOn(nd).map(sessionForCoach),
      away: isAway(nd)
    });
  }
  var an = analyzeWeek(),
    v = buildVerdict(),
    rr = weeklyRate();
  var plan = state.plan || {},
    routine = {};
  DAY_KEYS.forEach(function (dk) {
    routine[dk] = plan[dk] || [];
  });
  return {
    today: t,
    assessment_rules: COACH_ASSESSMENT_RULES,
    assessment: m,
    todays_checkin: todaysCheckin(m),
    week_so_far: coachSoFar(startOfWeek(t), addDays(startOfWeek(t), 6), t),
    month_so_far: coachSoFar(t.slice(0, 8) + '01', endOfMonth(t), t),
    note: 'Weights are stored in kg and waist in cm; show them in goals.units / goals.waistUnit.',
    how_sessions_count: COACH_SESSION_RULES,
    goals: {
      name: g.name,
      goalType: g.goalType,
      units: g.units || 'kg',
      waistUnit: g.waistUnit || 'in',
      currentWeightKg: g.currentWeight,
      targetWeightKg: g.targetWeight,
      startWeightKg: g.startWeight,
      height: g.height,
      heightUnit: g.heightUnit,
      age: g.age,
      sex: g.sex,
      targetCalories: g.targetCalories,
      targetProtein: g.targetProtein,
      targetCarbs: g.targetCarbs,
      targetFat: g.targetFat,
      sessionsPerWeek: g.weeklyExerciseGoal,
      addExerciseCalories: num(g.eatBack),
      notes: g.notes || ''
    },
    rules:
      'Rest days: target 200 kcal (50 g carbs) lower. Training week runs Saturday to Friday. Judge calories on a period, not one day: a day over then a day under is on track.',
    routine: routine,
    routine_details: Object.keys(plan.details || {}).reduce(function (o, k) {
      o[k] = planDetails(k); // calories by the current formula, as the app shows them
      return o;
    }, {}),
    next_7_days: next7,
    trend: {
      current_weight_kg: +currentWeight().toFixed(2),
      weekly_rate_kg: rr ? +rr.rate.toFixed(2) : null,
      basis: rr ? rr.basis : 'not enough weigh-ins yet'
    },
    milestones: coachMilestones(),
    overload_answers: Object.keys(state.checkins)
      .sort()
      .slice(-8)
      .map(function (w) {
        return {week_from: w, added_weight_or_reps: !!state.checkins[w].overload};
      }),
    app_analysis: {
      days_fully_logged_last7: an.days,
      issues: an.flags.slice(0, 4).map(function (f) {
        return {title: f.title, evidence: f.evidence, fix: f.fix};
      }),
      wins: an.wins,
      verdict: v.label + ': ' + v.text
    },
    away_periods: Object.keys(state.away).map(function (id) {
      var a = state.away[id];
      return {from: a.from, to: a.to, label: a.label || ''};
    }),
    automatic_meals: autoMeals().map(function (m) {
      return {
        name: m.name,
        items: (m.items || []).map(function (it) {
          return it.description + ' (' + it.meal + ', ' + it.calories + ' kcal)';
        })
      };
    }),
    weighins_last_56_days: weighins,
    last_28_days: days,
    foods_last7: foods,
    end: 'complete'
  };
}
/* Whether a reply has any words in it: one that's missing, empty or only spaces is no answer. */
function saysSomething(r) {
  return !!String((r && r.text) || '').trim();
}
/* The rules in assess.js this file was written for. Raise it with ASSESS_VERSION (the tests check they match). */
var COACH_ASSESS_VERSION = 2;
function assessReady() {
  return typeof assess === 'function' && ASSESS_VERSION === COACH_ASSESS_VERSION;
}
/* assess.js can be missing, or another version, if the signal dropped halfway through an update: fetches it again.
   Without the right one the coach isn't asked at all, so nothing is guessed or worked out by other rules. If the
   connection stalls it gives up after ASSESS_WAIT; should the file turn up later, it's simply there for the next try. */
var ASSESS_WAIT = 15000; // milliseconds
function loadAssess() {
  return new Promise(function (resolve, reject) {
    var s = document.createElement('script'),
      timer = setTimeout(done, ASSESS_WAIT);
    s.src = 'js/assess.js';
    s.onload = s.onerror = done;
    document.head.appendChild(s);
    function done() {
      if (!timer) return; // already settled
      clearTimeout(timer);
      timer = null;
      s.onload = s.onerror = null;
      s.remove();
      if (assessReady()) return resolve();
      reject({
        code: 'update',
        again: true,
        unsent: true,
        message:
          'Part of the app’s update hasn’t downloaded, so the coach can’t answer yet. Check your signal and try again. If it still doesn’t work, close the app and open it again.'
      });
    }
  });
}
/* Who is signed in here (null if nobody). Everything the coach is asked, and every answer, belongs to the account that
   asked: each step after a wait checks it's still this one, and otherwise stops without sending, showing or saving. */
function coachOwner() {
  return (Store.user && Store.user.id) || null;
}
/* For a step that finds another account signed in, or nobody. */
function ownerLeft() {
  return {message: 'You’re no longer signed in here.'};
}
/* The sign-in key the question goes with, if it's this account's. Another tab can sign in as someone else before this page
   hears of it, and the library would then use theirs, so the key that was checked is the very one sent. */
function coachKey(owner) {
  function check(r) {
    var s = r && r.data && r.data.session;
    if (s && s.user && s.user.id === owner) return s.access_token;
    throw {
      unsent: true,
      again: true,
      message:
        'Couldn’t confirm your sign-in, so nothing was sent. Check your signal and try again, or close the app and open it again.'
    };
  }
  return Store.client.auth.getSession().then(check, check);
}
/* Asks the coach, once everything it needs is there. */
function coachCall(body) {
  var owner = coachOwner();
  if (!owner) return Promise.reject(ownerLeft());
  if (!Store.client || !Store.client.functions)
    return Promise.reject({unsent: true, message: 'Not connected. Check your signal and try again.'});
  return (assessReady() ? Promise.resolve() : loadAssess())
    .then(function () {
      return coachKey(owner);
    })
    .then(function (key) {
      if (coachOwner() !== owner) throw ownerLeft();
      return askCoach(body, key, owner);
    })
    .catch(function (e) {
      if (coachOwner() !== owner) throw ownerLeft();
      if (e.unsent) COACH.error = e; // so the check-in can say why
      throw e;
    });
}
/* Sends the question. The reply comes back with the assessment it was given (id, day and one line on what it rests on),
   to be kept with the check-in or message. */
function askCoach(body, key, owner) {
  var a = assess();
  body.summary = coachSummary(a.result);
  body.limit = coachLimit();
  body.today = todayStr();
  return Store.client.functions
    .invoke('coach', {body: body, headers: {Authorization: 'Bearer ' + key}})
    .then(function (res) {
      if (coachOwner() !== owner) throw ownerLeft();
      if (!res.error) {
        COACH.error = null;
        if (res.data && res.data.kind === 'message')
          COACH.usage = {date: todayStr(), used: res.data.used, limit: res.data.limit};
        if (!res.data) return res.data;
        if (saysSomething(res.data)) rememberAssessment(a); // a blank reply told him nothing
        return Object.assign({}, res.data, {
          assessment: {id: a.result.id, as_of: a.result.as_of, basis: assessmentBasis(a.result)}
        });
      }
      var ctx = res.error.context;
      var parse =
        ctx && typeof ctx.json === 'function'
          ? ctx.json().catch(function () {
              return {};
            })
          : Promise.resolve({});
      return parse.then(function (j) {
        if (coachOwner() !== owner) throw ownerLeft();
        var e = {
          code: j.error || 'error',
          message:
            j.message || 'The coach isn’t reachable yet. If you haven’t finished the coach setup, see COACH-SETUP.md.'
        };
        if (!j.error && ctx && ctx.status === 404) {
          e.code = 'not_configured';
          e.message = 'The coach isn’t set up yet (the “coach” function isn’t in Supabase). See COACH-SETUP.md.';
        }
        if (j.error === 'limit' && j.limit) COACH.usage = {date: todayStr(), used: j.limit, limit: j.limit};
        COACH.error = e;
        throw e;
      });
    });
}
function coachFormat(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .split(/\n+/)
    .map(function (l) {
      l = l.trim();
      if (!l) return '';
      return /^[-•*]\s+/.test(l) ? '<div class="cb-li">' + l.replace(/^[-•*]\s+/, '') + '</div>' : '<p>' + l + '</p>';
    })
    .join('');
}
function actionLabel(a) {
  var sd = function (d) {
    return friendlyDate(d) === 'Today' || friendlyDate(d) === 'Tomorrow' || friendlyDate(d) === 'Yesterday'
      ? friendlyDate(d).toLowerCase()
      : shortDate(d);
  };
  if (a.type === 'set_targets')
    return (
      'Set targets: ' +
      [
        a.calories ? a.calories + ' kcal' : '',
        a.protein ? a.protein + 'g protein' : '',
        a.carbs ? a.carbs + 'g carbs' : '',
        a.fat ? a.fat + 'g fat' : ''
      ]
        .filter(Boolean)
        .join(' · ')
    );
  if (a.type === 'move_session') return 'Move ' + a.type_name + ': ' + sd(a.from) + ' → ' + sd(a.to);
  if (a.type === 'skip_session') return 'Skip ' + a.type_name + ' ' + sd(a.date);
  if (a.type === 'add_food_pack')
    return (
      'Add ' +
      (a.items || []).length +
      ' ' +
      a.name +
      ' foods' +
      (a.from ? ' (' + sd(a.from) + ' – ' + sd(a.to || a.from) + ')' : '')
    );
  if (a.type === 'add_away')
    return 'Away ' + sd(a.from) + ' – ' + sd(a.to) + (a.label && a.label !== 'Away' ? ': ' + a.label : '');
  if (a.type === 'set_routine_day')
    return 'Routine ' + DAY_LABELS[a.day] + ': ' + (a.sessions.length ? a.sessions.join(' + ') : 'Rest');
  if (a.type === 'log_weighin')
    return (
      'Log ' +
      sd(a.date) +
      ': ' +
      [
        a.weightKg ? wTxt(a.weightKg) : '',
        a.bodyFatPct ? a.bodyFatPct + '% fat' : '',
        a.visceralFat ? 'visceral ' + a.visceralFat : '',
        a.skeletalMusclePct ? 'muscle ' + a.skeletalMusclePct + '%' : '',
        a.restingHr ? a.restingHr + ' bpm' : '',
        a.waistIn ? 'waist ' + a.waistIn + ' in' : ''
      ]
        .filter(Boolean)
        .join(' · ')
    );
  if (a.type === 'log_session') return 'Log ' + a.type_name + ' (' + a.durationMin + ' min) ' + sd(a.date);
  if (a.type === 'add_food') {
    var k = a.items.reduce(function (s, i) {
      return s + num(i.calories);
    }, 0);
    return (
      'Add ' +
      a.items.length +
      ' food' +
      (a.items.length === 1 ? '' : 's') +
      ' to ' +
      sd(a.date) +
      ' (' +
      Math.round(k) +
      ' kcal)'
    );
  }
  return 'Apply';
}
/* An add-food card: which meal the foods go to (the coach's choice, changeable before adding), shown above its
   button; and once added, Add again (asks first), for when he deleted them to put them somewhere else.
   key = "ref|index". */
function addFoodMealHtml(a, key) {
  var first = a.items[0] && a.items[0].meal,
    same = a.items.every(function (it) {
      return it.meal === first;
    })
      ? first
      : '';
  return (
    '<label class="cb-meal">Add to <select data-coach-meal="' +
    key +
    '">' +
    (same ? '' : '<option value="">As suggested</option>') +
    MEALS.map(function (m) {
      return '<option value="' + m + '"' + (m === same ? ' selected' : '') + '>' + MEAL_LABELS[m] + '</option>';
    }).join('') +
    '</select></label>'
  );
}
function addFoodAgainHtml(key) {
  return '<button type="button" class="btn small" data-coach-again="' + key + '">Add again</button>';
}
/* A coach action by its card key ("c" for the check-in, "m<n>" for a chat message), with an add-food card's meal
   choice applied to every item. */
function coachActionAt(ref, idx) {
  var a =
    ref === 'c'
      ? (coachDoc('checkin') || {actions: []}).actions[idx]
      : ((chatMessages()[+ref.slice(1)] || {}).actions || [])[idx];
  var pick = document.querySelector('[data-coach-meal="' + ref + '|' + idx + '"]');
  if (!a || a.type !== 'add_food' || !pick || !pick.value) return a;
  return Object.assign({}, a, {
    items: a.items.map(function (it) {
      return Object.assign({}, it, {meal: pick.value});
    })
  });
}
function actionsHtml(actions, applied, ref) {
  if (!actions || !actions.length) return '';
  return (
    '<div class="cb-actions">' +
    actions
      .map(function (a, i) {
        var done = applied && applied[i],
          food = a.type === 'add_food';
        return (
          (food ? addFoodMealHtml(a, ref + '|' + i) : '') +
          '<button type="button" class="btn small' +
          (done ? ' done' : ' primary') +
          '" data-coach-act="' +
          ref +
          '|' +
          i +
          '"' +
          (done ? ' disabled' : '') +
          '>' +
          (done ? '✓ ' : '') +
          escapeHtml(actionLabel(a)) +
          '</button>' +
          (food && done ? addFoodAgainHtml(ref + '|' + i) : '') +
          (food && !done
            ? '<div class="cb-items">' +
              a.items
                .map(function (it) {
                  return escapeHtml(it.description) + ' · ' + it.calories + ' kcal';
                })
                .join('<br>') +
              '</div>'
            : '') +
          (a.reason && !done ? '<div class="cb-why">' + escapeHtml(a.reason) + '</div>' : '')
        );
      })
      .join('') +
    '</div>'
  );
}
function findSession(date, typeName) {
  return (
    sessionsOn(date).filter(function (s) {
      return sameType(s.type, typeName);
    })[0] || null
  );
}
/* Logs a session the coach suggested, with Undo. */
function coachLog(a, now) {
  DB.collection('exercise')
    .add({
      date: a.date,
      type: a.type_name,
      durationMin: a.durationMin,
      intensity: a.intensity,
      caloriesBurned: a.caloriesBurned,
      notes: 'Logged by coach',
      loggedAt: now
    })
    .then(function (r) {
      showToast(a.type_name + ' logged.', function () {
        DB.collection('exercise').doc(r.id).delete();
      });
    });
}
function applyCoachAction(a) {
  var now = new Date().toISOString();
  if (a.type === 'set_targets') {
    var u = {};
    if (a.calories) u.targetCalories = a.calories;
    if (a.protein) u.targetProtein = a.protein;
    if (a.carbs) u.targetCarbs = a.carbs;
    if (a.fat) u.targetFat = a.fat;
    var before = {};
    Object.keys(u).forEach(function (k) {
      before[k] = state.goals[k];
    });
    DB.doc('goals/current').update(u);
    showToast('Targets updated.', function () {
      DB.doc('goals/current').update(before);
    });
    return true;
  }
  if (a.type === 'move_session') {
    var s = findSession(a.from, a.type_name);
    if (!s) {
      showToast('Couldn’t find ' + a.type_name + ' on ' + shortDate(a.from) + '.');
      return false;
    }
    doMove(s, a.to);
    return true;
  }
  if (a.type === 'skip_session') {
    var s2 = findSession(a.date, a.type_name);
    if (!s2) {
      showToast('Couldn’t find ' + a.type_name + ' on ' + shortDate(a.date) + '.');
      return false;
    }
    skipSession(s2.id);
    return true;
  }
  if (a.type === 'log_weighin') {
    var prev = state.weighins[a.date] || {},
      wd = Object.assign({}, prev, {date: a.date, loggedAt: now});
    [
      ['weightKg', 'weightKg'],
      ['bodyFatPct', 'bodyFatPct'],
      ['visceralFat', 'visceralFat'],
      ['skeletalMusclePct', 'skeletalMusclePct'],
      ['restingHr', 'restingHr']
    ].forEach(function (p) {
      if (a[p[0]] != null) wd[p[1]] = +a[p[0]];
    });
    if (a.waistIn) wd.waistCm = Math.round(a.waistIn * 2.54 * 10) / 10;
    DB.collection('weighins').doc(a.date).set(wd);
    showToast(
      'Saved to ' + (friendlyDate(a.date) === 'Today' ? 'today’s' : shortDate(a.date) + '’s') + ' weigh-in.',
      function () {
        if (prev.date) DB.collection('weighins').doc(a.date).set(prev);
        else DB.collection('weighins').doc(a.date).delete();
      }
    );
    return true;
  }
  if (a.type === 'add_food_pack') {
    if (!a.name || !(a.items || []).length) return false;
    var pid = slugify(a.name + (a.from ? '-' + a.from : ''));
    DB.collection('foodpacks')
      .doc(pid)
      .set({name: a.name, from: a.from || '', to: a.to || '', items: a.items, addedAt: new Date().toISOString()})
      .then(function () {
        showToast(a.items.length + ' ' + a.name + ' foods added. Search for them in Add food.', function () {
          DB.collection('foodpacks').doc(pid).delete();
        });
      });
    return true;
  }
  if (a.type === 'add_away') {
    if (!a.from || !a.to || a.from > a.to) return false;
    DB.collection('away')
      .add({from: a.from, to: a.to, label: a.label || 'Away'})
      .then(function (r) {
        showToast(
          'Away ' + shortDate(a.from) + ' – ' + shortDate(a.to) + ' added. Sessions and automatic meals are paused.',
          function () {
            DB.collection('away').doc(r.id).delete();
          }
        );
      });
    return true;
  }
  if (a.type === 'set_routine_day') {
    var p = {};
    p[a.day] = a.sessions;
    var old = {};
    old[a.day] = (state.plan && state.plan[a.day]) || [];
    DB.doc('plan/weekly').update(p);
    showToast('Routine updated.', function () {
      DB.doc('plan/weekly').update(old);
    });
    return true;
  }
  if (a.type === 'log_session') {
    // a walk or ride already in from Milestone, or one of the same name: ask before adding a second
    var dup = realSessionsOn(a.date).filter(function (x) {
      return (
        sameType(x.type, a.type_name) || (x.source === 'milestone' && /walk|hike|ride|cycl|bike/i.test(a.type_name))
      );
    })[0];
    if (dup) {
      confirmDialog(
        dup.type + ' is already logged on ' + shortDate(a.date) + '. Add ' + a.type_name + ' as a second session?',
        'Add it'
      ).then(function (ok) {
        if (ok) coachLog(a, now);
      });
      return true;
    }
    coachLog(a, now);
    return true;
  }
  if (a.type === 'add_food') {
    Promise.all(
      a.items.map(function (it) {
        return DB.collection('food').add(Object.assign({}, it, {date: a.date, loggedAt: now}));
      })
    ).then(function (refs) {
      state.foodDate = a.date;
      renderFood();
      showToast(a.items.length + ' foods added.', function () {
        refs.forEach(function (r) {
          DB.collection('food').doc(r.id).delete();
        });
      });
    });
    return true;
  }
  return false;
}
function coachUsageText() {
  var u = COACH.usage && COACH.usage.date === todayStr() ? COACH.usage : null,
    lim = coachLimit();
  return u
    ? Math.max(0, u.limit - u.used) + ' of ' + u.limit + ' coach messages left today'
    : lim + ' coach messages a day';
}
function bodyGridHtml() {
  var h = bodyTodayHtml();
  var i = h.indexOf('<div class="body-am-grid">'),
    j = h.indexOf('<div class="body-am-btns">');
  return i < 0 ? '' : h.slice(i, j);
}
function bodyTodayHtml() {
  var t = todayStr(),
    w = state.weighins[t] || {},
    prevD = Object.keys(state.weighins)
      .filter(function (d) {
        return d < t && !state.weighins[d].deleted;
      })
      .sort()
      .pop(),
    p = prevD ? state.weighins[prevD] : {};
  var F = [
    [
      'weightKg',
      'Weight',
      function (v) {
        return wTxt(v);
      },
      1,
      false
    ],
    [
      'bodyFatPct',
      'Body fat',
      function (v) {
        return v + '%';
      },
      1,
      false
    ],
    [
      'visceralFat',
      'Visceral',
      function (v) {
        return '' + v;
      },
      0,
      false
    ],
    [
      'skeletalMusclePct',
      'Muscle',
      function (v) {
        return v + '%';
      },
      1,
      true
    ],
    [
      'restingHr',
      'Resting HR',
      function (v) {
        return v + ' bpm';
      },
      0,
      false
    ]
  ];
  var got = F.filter(function (f) {
    return num(w[f[0]]) > 0;
  });
  var h =
    '<div class="body-am"><div class="body-am-h"><b>This morning</b><span>' +
    (got.length
      ? 'logged ' +
        (w.loggedAt ? new Date(w.loggedAt).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'}) : '')
      : 'scale &amp; heart rate not logged yet') +
    '</span></div>';
  if (got.length)
    h +=
      '<div class="body-am-grid">' +
      got
        .map(function (f) {
          var v = num(w[f[0]]),
            pv = num(p[f[0]]),
            d = pv ? v - pv : 0,
            dTxt = '';
          if (pv && Math.abs(d) >= (f[3] ? 0.1 : 1)) {
            var dv = f[0] === 'weightKg' ? wDisp(Math.abs(d)).toFixed(1) : Math.abs(d).toFixed(f[3]);
            dTxt =
              '<small class="' +
              ((f[4] ? d > 0 : d < 0) ? 'good' : 'bad') +
              '">' +
              (d > 0 ? '▲' : '▼') +
              dv +
              '</small>';
          }
          return (
            '<div><span>' +
            f[1] +
            '</span><b>' +
            f[2](f[0] === 'weightKg' ? v : +v.toFixed(f[3])) +
            '</b>' +
            dTxt +
            '</div>'
          );
        })
        .join('') +
      '</div>';
  var missing = F.filter(function (f) {
    return !(num(w[f[0]]) > 0);
  }).map(function (f) {
    return f[1].toLowerCase();
  });
  h +=
    '<div class="body-am-btns"><button type="button" class="btn small" data-coach-photo="body">📷 ' +
    (got.length ? 'Add from screenshots' : 'Read my scale screenshots') +
    '</button><button type="button" class="btn small" data-body-manual>✏️ Enter by hand</button></div>';
  if (got.length && missing.length)
    h += '<p class="hint" style="margin:6px 0 0">Not logged: ' + missing.join(', ') + '.</p>';
  return h + '</div>';
}
var COACH_TYPING = false;
function renderCoachTab() {
  var el = $('coach-content');
  if (!el) return;
  if (!state.ready) {
    el.innerHTML = '<div class="card"><div class="loading-note">Loading…</div></div>';
    return;
  }
  if (!state.goals) {
    el.innerHTML =
      '<div class="card"><div class="empty"><div class="display">Set up your goals</div>Tell your coach what you’re working toward and it will build your plan.<div style="margin-top:16px"><button class="btn primary" data-action="goals">Set goals</button></div></div></div>';
    return;
  }
  if (COACH_TYPING && el.contains(document.activeElement)) return;
  var t = todayStr(),
    s = amState(),
    all = s.rhr && s.scale && s.waist,
    g = state.goals,
    tot = dayTotalsFor(t),
    tg = dayTargetsFor(t),
    ws = startOfWeek(t),
    weekWeighins = [];
  for (var i = 0; i <= weekIdx(t); i++) {
    var wd = addDays(ws, i);
    if (state.weighins[wd]) weekWeighins.push(state.weighins[wd]);
  }
  var h = parseDateStr(t).toLocaleDateString('en-GB', {weekday: 'long'}),
    readings;
  if (all)
    readings =
      '<div class="card"><div class="card-head"><h2>This morning</h2><button type="button" class="btn small" data-body-manual>Edit</button></div>' +
      bodyGridHtml() +
      '</div>';
  else
    readings =
      '<div class="card coach-todo"><div class="card-head"><h2>' +
      (s.rhr || s.scale ? 'Finish today’s readings' : 'Start with today’s readings') +
      '</h2><span class="ai-badge">Coach</span></div>' +
      '<p class="hint" style="margin:-4px 0 6px">' +
      (new Date().getHours() >= 11
        ? 'Missed this morning? No problem: log them now and I’ll still use them.'
        : 'Two minutes, then I’ll give you today’s plan.') +
      '</p>' +
      readingsStepsHtml(s, 1) +
      '</div>';
  var plan = buildChecklistHtml({
    weighinToday: state.weighins[t],
    consumedCal: tot.cal,
    targetCal: tg.cal,
    consumedProtein: tot.p,
    targetProtein: tg.p,
    sessions: sessionsOn(t),
    goalType: g.goalType,
    weekWeighins: weekWeighins,
    noReadings: true,
    collapseDone: true
  }).replace('’s plan</h2>', '’s to-do</h2>');
  var msgs = chatMessages().filter(function (m) {
      return !m.error;
    }),
    recent = msgs.slice(-3);
  var conv =
    '<div class="card"><div class="card-head"><h2>Conversation</h2>' +
    (msgs.length ? '<span class="hint" style="margin:0">' + msgs.length + ' messages</span>' : '') +
    '</div>' +
    (recent.length
      ? '<div class="cb-list cb-inline">' +
        recent
          .map(function (m) {
            return (
              '<div class="cb-msg ' +
              m.role +
              '">' +
              (m.photo ? '<div class="cb-photo">📷 Photo</div>' : '') +
              coachFormat(shortened(m.text || '', 500, '…')) +
              '</div>'
            );
          })
          .join('') +
        '</div>'
      : '<p class="hint">Ask anything about your training, food or progress, or send a photo of a plate or a menu.</p>') +
    '<button type="button" class="btn block" data-coach-open style="margin-top:10px">' +
    (msgs.length ? 'Open conversation' : 'Start a conversation') +
    '</button></div>';
  el.innerHTML = readings + buildCoachCardHtml() + plan + conv + buildBriefingHtml();
}
function buildCoachCardHtml() {
  if (!state.goals) return '';
  var ci = coachDoc('checkin'),
    today = todayStr(),
    has = ci && ci.date === today && ci.text && !/^Sorry, I couldn/.test(ci.text);
  var html =
    '<div class="card coach-card"><div class="card-head"><h2>Today’s check-in</h2><span class="ai-badge">AI</span></div>';
  if (has)
    html +=
      '<div class="cb-text">' +
      coachFormat(ci.text) +
      '</div>' +
      (ci.assessment ? '<p class="hint cb-basis">Based on ' + escapeHtml(ci.assessment.basis) + '.</p>' : '') +
      speakBtn('c') +
      actionsHtml(ci.actions, ci.applied, 'c');
  else if (COACH.busy === 'checkin')
    html += '<div class="loading-note" style="text-align:left">Your coach is looking at your week…</div>';
  else if (COACH.error && COACH.error.code === 'not_configured')
    html += '<p class="hint" style="margin:0 0 10px">' + escapeHtml(COACH.error.message) + '</p>';
  else
    html +=
      '<p class="hint" style="margin:0 0 10px">A personal-trainer review of yesterday and the one thing to focus on today.</p><button type="button" class="btn primary block" id="coach-checkin">Get today’s check-in</button>';
  if (COACH.error && COACH.error.code !== 'not_configured' && !has && COACH.busy !== 'checkin')
    html += '<p class="hint" style="color:var(--warn)">' + escapeHtml(COACH.error.message) + '</p>';
  html +=
    '<div class="coach-actions"><button type="button" class="btn" data-coach-open>💬 Ask</button><button type="button" class="btn" data-coach-talk>🎙 Talk</button><button type="button" class="btn" data-coach-photo>📷 Photo</button></div>' +
    '<p class="hint" style="margin:8px 0 0">' +
    coachUsageText() +
    '</p></div>';
  return html;
}
function chatMessages() {
  var c = coachDoc('chat');
  return (c && c.messages) || [];
}
function saveChat(msgs) {
  DB.doc('coach/chat').set({messages: msgs.slice(-40), updatedAt: new Date().toISOString()});
}
function openCoach() {
  if (!COACH.overlay) buildCoachSheet();
  var opening = COACH.overlay.hidden;
  COACH.overlay.hidden = false;
  fitCoach();
  renderCoachSheet(opening);
  if (!('ontouchstart' in window)) $('coach-input').focus();
}
function closeCoach() {
  COACH.place = coachPlace();
  COACH.overlay.hidden = true;
  endConversation();
}
/* The conversation sheet, built once and then updated in place (renderCoachSheet), so a redraw, say after a sync,
   never takes away the keyboard, the draft or selected text. */
function buildCoachSheet() {
  var ov = document.createElement('div');
  COACH.overlay = ov;
  ov.className = 'overlay coach-ov';
  ov.hidden = true;
  ov.innerHTML =
    '<div class="sheet coach-sheet" role="dialog" aria-modal="true" aria-label="Your coach"><div class="sheet-head"><h2>Your coach</h2><button type="button" class="sheet-close" data-close aria-label="Close">×</button></div>' +
    '<div class="cb-view"><div class="cb-list" id="coach-list" role="log" aria-label="Conversation" tabindex="0"></div>' +
    '<button type="button" class="btn small cb-latest" id="coach-latest" hidden></button></div>' +
    '<div class="conv-bar"><button type="button" class="btn conv-talk" id="coach-talk">🎙 Talk</button>' +
    '<button type="button" class="btn" id="conv-reply" hidden>🎙 Reply</button>' +
    '<span class="hint" id="conv-status" hidden></span></div>' +
    '<form id="coach-form" class="coach-form"><button type="button" class="btn icon" data-coach-photo aria-label="Send a photo">📷</button>' +
    '<textarea id="coach-input" rows="1" placeholder="Message your coach"></textarea>' +
    '<button type="submit" class="btn primary">Send</button></form><p class="hint coach-foot" id="coach-foot"></p></div>';
  document.body.appendChild(ov);
  ov.addEventListener('click', function (e) {
    if (e.target === ov || e.target.closest('[data-close]')) closeCoach();
    else if (e.target.closest('#coach-latest')) showLatest();
  });
  $('coach-list').addEventListener('scroll', noteCoachPlace, {passive: true});
  // resting on the last line, it stays there when the list gets shorter (the keyboard, or Talk's messages)
  new ResizeObserver(function () {
    if (COACH.atEnd) $('coach-list').scrollTop = $('coach-list').scrollHeight;
  }).observe($('coach-list'));
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fitCoach);
    visualViewport.addEventListener('scroll', fitCoach);
  }
}
/* Keeps the sheet in the part of the screen the keyboard leaves free: an iPhone lays the keyboard over the page
   without resizing it. Only while the coach is open, and not when zoomed in. */
function fitCoach() {
  var v = window.visualViewport,
    ov = COACH.overlay;
  if (!v || ov.hidden || v.scale > 1.01) return;
  var keyboard = window.innerHeight - v.height > 120;
  ov.classList.toggle('kb', keyboard);
  ov.style.height = keyboard ? v.height + 'px' : '';
  ov.style.top = keyboard ? v.offsetTop + 'px' : '';
}
/* The messages as {key, cls, html}, in order; the key stays with a message when older ones drop off (saveChat). */
function coachItems() {
  var used = {},
    items = chatMessages().map(function (m, i) {
      var key = m.role + (m.at || i);
      if (used[key]) key += '#' + i;
      used[key] = 1;
      return {
        key: key,
        cls: 'cb-msg ' + m.role + (m.error ? ' err' : ''),
        html:
          (m.photo ? '<div class="cb-photo">📷 Photo</div>' : '') +
          coachFormat(m.text || '') +
          (m.role === 'assistant' && !m.error ? speakBtn('m' + i) + actionsHtml(m.actions, m.applied, 'm' + i) : '')
      };
    });
  if (!items.length)
    items.push({
      key: 'empty',
      cls: 'hint',
      html: 'Ask anything about your training, food or progress. For example: “It’s raining Friday, when should I ride?”, “Why isn’t my waist moving?” or “Plan tomorrow’s food.” You can also send an MFP screenshot or a photo of your plate.'
    });
  if (COACH.busy)
    items.push({
      key: 'typing',
      cls: 'cb-msg assistant',
      html: '<div class="typing" role="status" aria-label="Your coach is thinking"><span></span><span></span><span></span></div>'
    });
  return items;
}
/* Makes the list show these items, touching only what changed; a meal picked on a card is kept. */
function drawItems(list, items) {
  var keys = {},
    have = {};
  items.forEach(function (it) {
    keys[it.key] = 1;
  });
  [].slice.call(list.children).forEach(function (el) {
    if (keys[el.dataset.key]) have[el.dataset.key] = el;
    else el.remove();
  });
  items.forEach(function (it, i) {
    var el = have[it.key] || document.createElement('div');
    el.dataset.key = it.key;
    if (el.className !== it.cls) el.className = it.cls;
    if (el.drawn !== it.html) {
      var meals = [].map.call(el.querySelectorAll('[data-coach-meal]'), function (s) {
        return s.value;
      });
      el.innerHTML = el.drawn = it.html;
      [].forEach.call(el.querySelectorAll('[data-coach-meal]'), function (s, k) {
        if (meals[k] != null) s.value = meals[k];
      });
    }
    if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null);
  });
}
/* Where he is in the conversation: whether the newest message is in view (so he's following it), and the message at the
   top with how far it is from the top, to come back to. */
function coachPlace() {
  var list = $('coach-list'),
    box = list.getBoundingClientRect(),
    all = [].slice.call(list.children),
    last = all[all.length - 1],
    first = all.filter(function (el) {
      return el.getBoundingClientRect().bottom > box.top + 1;
    })[0];
  return {
    following: !last || last.getBoundingClientRect().top < box.bottom - 4,
    key: first && first.dataset.key,
    top: first ? first.getBoundingClientRect().top - box.top : 0
  };
}
/* Scrolls so that this message is `top` px below the top of the list. */
function putAt(el, top) {
  var list = $('coach-list');
  list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - top;
}
/* The newest message from its first line (a long reply is read from its top); a short one lands at the very end. */
function showLatest() {
  var last = $('coach-list').lastElementChild;
  if (last) putAt(last, 8);
  noteCoachPlace();
}
/* After any scroll: Jump to latest shows whenever the newest message is out of view. */
function noteCoachPlace() {
  var list = $('coach-list'),
    jump = $('coach-latest'),
    following = coachPlace().following;
  COACH.atEnd = list.scrollHeight - list.clientHeight - list.scrollTop < 4;
  if (following) COACH.unread = false;
  jump.hidden = following;
  jump.textContent = COACH.unread ? 'New reply ↓' : 'Jump to latest ↓';
}
/* Brings the open conversation up to date. It goes to the newest message on opening, after his own message, and when a
   reply comes while he's following; otherwise it stays exactly where he's reading. */
function renderCoachSheet(opening) {
  if (!COACH.overlay || COACH.overlay.hidden) return;
  var list = $('coach-list'),
    msgs = chatMessages(),
    items = coachItems(),
    place = opening ? COACH.place : coachPlace(),
    newest = msgs.length ? items[msgs.length - 1].key : '',
    arrived = newest !== COACH.last,
    sent = !!COACH.busy && !COACH.waiting,
    his = arrived && msgs.length > 0 && msgs[msgs.length - 1].role === 'user';
  $('coach-input').disabled = $('coach-form').querySelector('[type="submit"]').disabled = !!COACH.busy;
  $('coach-foot').textContent = coachUsageText() + ' · Replies can be wrong; not medical advice.';
  setConvStatus(CONV.status);
  drawItems(list, items);
  COACH.last = newest;
  COACH.waiting = !!COACH.busy;
  var at =
    place &&
    items.findIndex(function (it) {
      return it.key === place.key;
    });
  if (!place || his || ((arrived || sent) && place.following)) showLatest();
  else {
    if (at >= 0) putAt(list.children[at], place.top);
    if (arrived) COACH.unread = true;
    noteCoachPlace();
  }
}
/* Notes that a question never left the phone, so it isn't sent as something already asked when he tries again. It stays
   in the conversation. Only for failures before sending: after that, the coach may have seen it. */
function markUnsent(asked) {
  var msgs = chatMessages().slice();
  for (var i = msgs.length - 1; i >= 0; i--) {
    var m = msgs[i];
    if (m.role !== 'user' || m.at !== asked.at || m.text !== asked.text) continue;
    msgs[i] = Object.assign({}, m, {unsent: true});
    saveChat(msgs);
    return;
  }
}
var COACH_MESSAGE_MAX = 2000; // characters the coach function keeps of each earlier message
/* Text cut to `max` characters with `mark` where it was cut, so nothing is left out unsaid. */
function shortened(text, max, mark) {
  return text.length <= max ? text : text.slice(0, max - mark.length) + mark;
}
function sendToCoach(mode, text, image) {
  var owner = coachOwner();
  if (COACH.busy || !owner) return;
  var msgs = chatMessages().slice(),
    history = msgs
      .filter(function (m) {
        return !m.error && !m.unsent;
      })
      .map(function (m) {
        // photos aren't re-sent, so tell the coach what it read from them and what was applied
        var acts = '',
          t =
            (m.photo ? '[I sent a photo here; it is not re-sent now. Trust what you read from it below.] ' : '') +
            (m.text || '');
        if (m.role === 'assistant' && m.actions && m.actions.length)
          acts =
            '\n[Your proposed actions from that reply: ' +
            m.actions
              .map(function (a, i) {
                return (
                  actionLabel(a) +
                  (a.type === 'add_food'
                    ? ' = ' +
                      a.items
                        .map(function (it) {
                          return (
                            it.meal +
                            ': ' +
                            it.description +
                            ' ' +
                            it.calories +
                            ' kcal, P' +
                            it.protein +
                            ' C' +
                            it.carbs +
                            ' F' +
                            it.fat
                          );
                        })
                        .join('; ')
                    : '') +
                  ((m.applied || [])[i]
                    ? ' (APPLIED by Pravin)'
                    : ' (NOT applied yet; if he asks to add/update, propose it again, corrected if needed)')
                );
              })
              .join(' | ') +
            ']';
        // the function keeps the first 2,000 characters of each message: shorten the words, never what was applied
        return {
          role: m.role,
          text: shortened(
            shortened(t, Math.max(200, COACH_MESSAGE_MAX - acts.length), ' [… the rest of this message was left out]') +
              acts,
            COACH_MESSAGE_MAX,
            ' [… the rest of these actions was left out]'
          )
        };
      });
  var asked = {
    role: 'user',
    text: text || (image ? 'Please read this photo.' : ''),
    photo: !!image,
    at: new Date().toISOString()
  };
  msgs.push(asked);
  saveChat(msgs);
  COACH.busy = mode;
  unlockSpeech();
  openCoach();
  coachCall(
    Object.assign({mode: mode, text: text, messages: history}, Array.isArray(image) ? {images: image} : {image: image})
  )
    .then(function (r) {
      if (coachOwner() !== owner) throw ownerLeft();
      // no words: an error, so nothing it suggests is shown or applied, and he can send it again
      if (!saysSomething(r))
        throw {
          again: true,
          message: 'The coach’s reply came back empty, so nothing was changed. Please send it again.'
        };
      var acts = r.actions || [],
        applied = [];
      if (mode === 'photo')
        acts.forEach(function (a, i) {
          if (a.type === 'log_weighin' && applyCoachAction(a)) applied[i] = true;
        });
      return {
        role: 'assistant',
        text: r.text,
        actions: acts,
        applied: applied,
        assessment: r.assessment.id,
        at: new Date().toISOString()
      };
    })
    .catch(function (e) {
      if (coachOwner() !== owner) return null;
      if (e.unsent) markUnsent(asked);
      if (e.again && !$('coach-input').value) $('coach-input').value = text || ''; // ready to send again
      return {
        role: 'assistant',
        text: e.message || 'Something went wrong.',
        error: true,
        at: new Date().toISOString()
      };
    })
    .then(function (reply) {
      COACH.busy = false;
      if (!reply || coachOwner() !== owner) {
        // the answer isn't this account's: it goes no further
        if (CONV.on) endConversation();
        renderCoachSheet();
        renderToday();
        return;
      }
      saveChat(chatMessages().concat(reply)); // as it is now: a card may have been tapped while waiting
      var ref = 'm' + (chatMessages().length - 1);
      renderCoachSheet();
      renderToday();
      if (!reply.error)
        setTimeout(function () {
          if (coachOwner() === owner) afterCoachReply(reply.text, ref);
        }, 60);
      else if (CONV.on)
        speak(reply.text, ref, function () {
          endConversation();
        });
    });
}
function getCheckin() {
  var owner = coachOwner();
  if (COACH.busy || !owner) return;
  COACH.busy = 'checkin';
  unlockSpeech();
  renderToday();
  renderCoachTab();
  coachCall({mode: 'checkin'})
    .then(function (r) {
      if (coachOwner() !== owner || !saysSomething(r)) return;
      if (coachSpeakOn())
        setTimeout(function () {
          if (coachOwner() === owner) speak(r.text, 'c');
        }, 50);
      DB.doc('coach/checkin').set({
        date: todayStr(),
        text: r.text,
        actions: r.actions || [],
        applied: [],
        assessment: r.assessment,
        at: new Date().toISOString()
      });
    })
    .catch(function () {})
    .then(function () {
      COACH.busy = false;
      renderToday();
      renderCoachTab(); // after a failure too: the reason, and the button to try again
    });
}
function readPhoto(file) {
  return new Promise(function (resolve, reject) {
    var img = new Image(),
      url = URL.createObjectURL(file);
    img.onload = function () {
      var max = 1500,
        w = img.naturalWidth,
        h = img.naturalHeight,
        sc = Math.min(1, max / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * sc);
      c.height = Math.round(h * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82).split(',')[1]});
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error('Couldn’t read that image.'));
    };
    img.src = url;
  });
}
var coachFile = document.createElement('input');
coachFile.type = 'file';
coachFile.accept = 'image/*';
coachFile.multiple = true;
coachFile.hidden = true;
var COACH_PHOTO_FOR = '';
document.body.appendChild(coachFile);
coachFile.addEventListener('change', function () {
  var fs = [].slice.call(coachFile.files || [], 0, 4);
  coachFile.value = '';
  if (!fs.length) return;
  if (COACH.busy) {
    showToast('Your coach is still replying. Send the photo again in a moment.');
    return;
  }
  var note = $('coach-input') && $('coach-input').value.trim();
  var forBody = COACH_PHOTO_FOR === 'body',
    owner = coachOwner();
  COACH_PHOTO_FOR = '';
  Promise.all(fs.map(readPhoto))
    .then(function (imgs) {
      if (coachOwner() !== owner) return; // someone else signed in while it was read
      if ($('coach-input') && !COACH.busy) $('coach-input').value = '';
      sendToCoach(
        'photo',
        note ||
          (forBody
            ? "These are this morning's scale / heart-rate screenshots (" + todayStr() + '). Log them.'
            : 'Add these to ' + friendlyDate(state.foodDate).toLowerCase() + ' (' + state.foodDate + ').'),
        imgs.length === 1 ? imgs[0] : imgs
      );
    })
    .catch(function (e) {
      showToast(e.message);
    });
});
document.addEventListener('click', function (e) {
  if (e.target.closest('#coach-checkin')) {
    getCheckin();
    return;
  }
  if (e.target.closest('[data-coach-open]')) {
    openCoach();
    return;
  }
  var cp = e.target.closest('[data-coach-photo]');
  if (cp) {
    COACH_PHOTO_FOR = cp.dataset.coachPhoto || '';
    coachFile.click();
    return;
  }
  if (e.target.closest('[data-body-manual]')) {
    goToTab('progress');
    prefillWeighin();
    setTimeout(function () {
      var f = $('pw-form');
      f.scrollIntoView({behavior: 'smooth', block: 'start'});
      $('pw-weight').focus();
    }, 80);
    return;
  }
  var again = e.target.closest('[data-coach-again]');
  if (again) {
    var ap2 = again.dataset.coachAgain.split('|'),
      a2 = coachActionAt(ap2[0], +ap2[1]);
    if (a2)
      confirmDialog('Add these foods again? They were added once already.', 'Add again').then(function (ok) {
        if (ok) applyCoachAction(a2);
      });
    return;
  }
  var b = e.target.closest('[data-coach-act]');
  if (!b || b.disabled) return;
  var parts = b.dataset.coachAct.split('|'),
    ref = parts[0],
    idx = +parts[1];
  // changing targets or the weekly routine asks first; everything else can be undone from its pop-up
  var act = coachActionAt(ref, idx);
  if (act && (act.type === 'set_targets' || act.type === 'set_routine_day') && !b.dataset.sure) {
    confirmDialog(actionLabel(act) + '?', 'Change').then(function (ok) {
      if (ok) {
        b.dataset.sure = '1';
        b.click();
      }
    });
    return;
  }
  if (ref === 'c') {
    var ci = coachDoc('checkin');
    if (!ci || !ci.actions[idx]) return;
    if (applyCoachAction(act)) {
      var ap = (ci.applied || []).slice();
      ap[idx] = true;
      DB.doc('coach/checkin').update({applied: ap});
    }
    return;
  }
  var mi = +ref.slice(1),
    msgs = chatMessages().slice(),
    m = msgs[mi];
  if (!m || !m.actions || !m.actions[idx]) return;
  if (applyCoachAction(act)) {
    m = Object.assign({}, m);
    m.applied = (m.applied || []).slice();
    m.applied[idx] = true;
    msgs[mi] = m;
    saveChat(msgs);
  }
});
document.addEventListener('submit', function (e) {
  if (e.target.id !== 'coach-form') return;
  e.preventDefault();
  var t = $('coach-input').value.trim();
  if (!t) return;
  $('coach-input').value = '';
  sendToCoach('chat', t);
});
document.addEventListener('keydown', function (e) {
  if (
    e.target &&
    e.target.id === 'coach-input' &&
    e.key === 'Enter' &&
    !e.shiftKey &&
    window.matchMedia('(pointer:fine)').matches
  ) {
    e.preventDefault();
    $('coach-form').requestSubmit();
  }
});
