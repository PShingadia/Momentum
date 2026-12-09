/* Momentum Coach · exercise.js: Exercise log, sets and calories burned.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- EXERCISE ----------
/* Planned sessions not logged (unconfirmedOn in core.js: from midday on the day, and after) sit in their own day on
   this tab with "Did you do it?": Yes logs it with the planned figures, No marks it missed; both can be undone.
   Today shows a one-line reminder for the last ASK_DAYS days that opens the right week here, and the to-do asks
   about today's. Older ones not answered simply don't count. */
var ASK_DAYS = 7;
function unconfirmedIn(a, b) {
  var out = [],
    t = todayStr();
  for (var d = a; d <= b && d <= t; d = addDays(d, 1)) out = out.concat(unconfirmedOn(d));
  return out;
}
function didBtnsHtml(s) {
  var id = escapeHtml(s.id);
  return (
    '<div class="did-btns"><button type="button" class="btn small" data-did-no="' +
    id +
    '">No</button><button type="button" class="btn small primary" data-did-yes="' +
    id +
    '">Yes</button></div>'
  );
}
function didRowHtml(s) {
  return (
    '<div class="exrow notlogged did-row"><span class="exic">' +
    getExerciseIcon(s.type) +
    '</span><div class="exmain"><div class="exname">' +
    escapeHtml(s.type) +
    '</div><div class="exsub">Did you do it?</div></div>' +
    didBtnsHtml(s) +
    '</div>'
  );
}
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-did-yes], [data-did-no]');
  if (!b) return;
  var s = sessionById(b.dataset.didYes || b.dataset.didNo);
  if (!s) return;
  if (b.dataset.didYes)
    DB.collection('exercise')
      .add({
        date: s.date,
        type: s.type,
        durationMin: s.durationMin,
        intensity: s.intensity,
        caloriesBurned: s.caloriesBurned,
        notes: 'Done, from your routine',
        loggedAt: new Date().toISOString()
      })
      .then(function (r) {
        showToast(s.type + ' counted on ' + shortDate(s.date) + '.', function () {
          DB.collection('exercise').doc(r.id).delete();
        });
      });
  else {
    addSkip('ex', s.date, s.key, {type: s.type, reason: 'missed'});
    showToast(s.type + ' marked as missed on ' + shortDate(s.date) + '.', function () {
      removeSkip('ex', s.date, s.key);
    });
  }
});
function renderExercise() {
  try {
    fillActivityList();
    updateCalEstimate();
  } catch (e) {}
  var today = todayStr(),
    thisWeek = startOfWeek(today),
    ws = state.exWeekStart || thisWeek,
    we = addDays(ws, 6);
  $('ex-week-label').textContent =
    ws === thisWeek
      ? 'This week'
      : ws === addDays(thisWeek, -7)
        ? 'Last week'
        : ws === addDays(thisWeek, 7)
          ? 'Next week'
          : 'Week of ' + parseDateStr(ws).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
  var items = sessionsIn(ws, we).sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
  var done = items.filter(function (x) {
      return x.date <= today && !x.virtual;
    }),
    goal = state.goals ? num(state.goals.weeklyExerciseGoal) : 0;
  var mins = done.reduce(function (s, x) {
    return s + num(x.durationMin);
  }, 0);
  $('exercise-summary').innerHTML =
    '<div class="ring-stat"><div class="num">' +
    distinctDates(done) +
    (goal ? ' / ' + goal : '') +
    '</div><div class="label">days trained · ' +
    mins +
    ' min</div></div>' +
    '<p class="hint">Your routine plans the sessions. Once a day has passed, only the ones you logged (or said yes to) count. Tap a session to edit it, or <b>⋯</b> to move or skip it.</p>';
  if (!items.length && !unconfirmedIn(ws, we).length) {
    $('exercise-list').innerHTML = '<div class="empty" style="padding:16px 8px">No sessions this week.</div>';
    return;
  }
  function rank(x) {
    var t = (x.type || '').toLowerCase();
    if (
      (x.sets || []).length ||
      /back|arm|leg|chest|shoulder|strength|gym|lift|weight|core|abs|push|pull|upper|lower|full ?body|glute|squat|deadlift|bench/.test(
        t
      )
    )
      return 0;
    if (/run|jog|cycl|bike|ride|walk|hike|swim|row|cardio|spin|elliptical/.test(t)) return 1;
    return 2;
  }
  var html = '';
  for (var di = 0; di < 7; di++) {
    var d = addDays(ws, di),
      day = items
        .filter(function (x) {
          return x.date === d;
        })
        .sort(function (a, b) {
          return rank(a) - rank(b) || String(a.type).localeCompare(String(b.type));
        });
    var dt = parseDateStr(d),
      long = dt.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
    var name =
      d === today
        ? 'Today'
        : d === addDays(today, 1)
          ? 'Tomorrow'
          : d === addDays(today, -1)
            ? 'Yesterday'
            : dt.toLocaleDateString('en-GB', {weekday: 'long'});
    var dm = day.reduce(function (s, x) {
        return s + num(x.durationMin);
      }, 0),
      dk = day.reduce(function (s, x) {
        return s + num(x.caloriesBurned);
      }, 0);
    var ask = unconfirmedOn(d),
      cls =
        'exday' +
        (d === today ? ' today' : '') +
        (d > today ? ' future' : '') +
        (!day.length && !ask.length ? ' rest' : '');
    html +=
      '<section class="' +
      cls +
      '"><div class="exday-head"><b>' +
      name +
      '</b>' +
      '<div class="exday-tot">' +
      long +
      ' · ' +
      (day.length
        ? day.length +
          ' session' +
          (day.length === 1 ? '' : 's') +
          ' · ' +
          dm +
          ' min' +
          (dk ? ' · ' + Math.round(dk) + ' kcal' : '')
        : ask.length
          ? 'Nothing logged'
          : 'Rest day') +
      '</div></div>';
    html +=
      day
        .map(function (x) {
          var future = x.virtual,
            id = escapeHtml(x.id),
            sets = (x.sets || [])
              .map(function (s) {
                return escapeHtml(s.exercise) + ' ' + num(s.weightKg) + 'kg × ' + num(s.reps);
              })
              .join(' · ');
          var note =
            x.notes && x.notes !== 'From routine'
              ? escapeHtml(
                  String(x.notes)
                    .replace(/^Milestone \(GPX\): /, 'Milestone · ')
                    .replace(/^Milestone: /, 'Milestone · ')
                )
              : '';
          var sub = [future ? 'Planned' : '', note, sets].filter(Boolean).join(' · ');
          return (
            '<div class="swipe"><div class="swipe-acts"><button type="button" class="sa-move" data-move="' +
            id +
            '" tabindex="-1">Move</button><button type="button" class="sa-del" data-skip="' +
            id +
            '" tabindex="-1">' +
            (x.virtual ? 'Skip' : 'Delete') +
            '</button></div><div class="exrow swipe-row' +
            (future ? ' planned' : '') +
            '" data-edit-ex="' +
            id +
            '"><span class="exic">' +
            getExerciseIcon(x.type) +
            '</span>' +
            '<div class="exmain"><div class="exname">' +
            escapeHtml(x.type) +
            (future ? '' : '<span class="exok" aria-label="Done">✓</span>') +
            '</div>' +
            (sub ? '<div class="exsub">' + sub + '</div>' : '') +
            '</div>' +
            '<div class="exnums">' +
            num(x.durationMin) +
            ' min' +
            (num(x.caloriesBurned) ? '<small>' + Math.round(x.caloriesBurned) + ' kcal</small>' : '') +
            '</div>' +
            '</div></div>'
          );
        })
        .join('') +
      ask.map(didRowHtml).join('') +
      '</section>';
  }
  $('exercise-list').innerHTML = html;
}
$('ex-week-prev').addEventListener('click', function () {
  state.exWeekStart = addDays(state.exWeekStart || startOfWeek(todayStr()), -7);
  renderExercise();
});
$('ex-week-next').addEventListener('click', function () {
  state.exWeekStart = addDays(state.exWeekStart || startOfWeek(todayStr()), 7);
  renderExercise();
});
// tap the week for a calendar; a dot marks each day with a session, and any day opens its week
$('ex-week-label').addEventListener('click', function () {
  calToggle({
    label: this,
    sel: state.exWeekStart || startOfWeek(todayStr()),
    week: true,
    mark: calExMark,
    pick: function (d) {
      state.exWeekStart = startOfWeek(d);
      renderExercise();
    }
  });
});
$('exercise-list').addEventListener('click', function (e) {
  var mb = e.target.closest('[data-exmenu]');
  if (mb) {
    var m = document.querySelector('[data-exmenu-for="' + mb.dataset.exmenu + '"]'),
      open = m && m.hidden;
    document.querySelectorAll('.exmenu').forEach(function (x) {
      x.hidden = true;
    });
    document.querySelectorAll('.exmore').forEach(function (x) {
      x.setAttribute('aria-expanded', 'false');
    });
    if (m && open) {
      m.hidden = false;
      mb.setAttribute('aria-expanded', 'true');
    }
    return;
  }
  if (e.target.closest('button')) return;
  var sw = e.target.closest('.swipe');
  if (sw && sw.dataset.justSwiped) return;
  var row = e.target.closest('[data-edit-ex]');
  if (row) startEditExercise(row.dataset.editEx);
});
function oneRM(w, r) {
  return w * (1 + r / 30);
}
function findExerciseHistory(name, excludeId) {
  var n = (name || '').trim().toLowerCase();
  if (!n) return null;
  var byDate = {};
  state.exercise.forEach(function (x) {
    if (excludeId && x.id === excludeId) return;
    (x.sets || []).forEach(function (s) {
      if ((s.exercise || '').trim().toLowerCase() === n) (byDate[x.date] = byDate[x.date] || []).push(s);
    });
  });
  var dates = Object.keys(byDate).sort();
  if (!dates.length) return null;
  function best(arr) {
    return arr.reduce(function (b, s) {
      return !b || oneRM(num(s.weightKg), num(s.reps)) > oneRM(num(b.weightKg), num(b.reps)) ? s : b;
    }, null);
  }
  var all = [];
  dates.forEach(function (d) {
    all = all.concat(byDate[d]);
  });
  return {lastDate: dates[dates.length - 1], lastTop: best(byDate[dates[dates.length - 1]]), bestEver: best(all)};
}
function updateSetFeedback(i) {
  var r = state.exSetsRows[i],
    el = document.querySelector('[data-es-feedback="' + i + '"]');
  if (!el || !r) return;
  if (!r.exercise || !r.exercise.trim()) {
    el.textContent = '';
    el.className = 'set-note';
    return;
  }
  var h = findExerciseHistory(r.exercise, state.editingExerciseId);
  if (!h || !h.lastTop) {
    el.textContent = 'New exercise: no history yet.';
    el.className = 'set-note';
    return;
  }
  var w = num(r.weightKg),
    rp = num(r.reps),
    text = 'Last (' + friendlyDate(h.lastDate) + '): ' + num(h.lastTop.weightKg) + 'kg × ' + num(h.lastTop.reps),
    pr = false;
  if (w > 0 && rp > 0) {
    var c1 = oneRM(w, rp),
      l1 = oneRM(num(h.lastTop.weightKg), num(h.lastTop.reps));
    text += ' ' + (Math.abs(c1 - l1) < 0.5 ? '→' : c1 > l1 ? '↑' : '↓');
    if (h.bestEver && c1 > oneRM(num(h.bestEver.weightKg), num(h.bestEver.reps)) + 0.01) {
      text += ' · New personal best';
      pr = true;
    }
  }
  el.textContent = text;
  el.className = 'set-note' + (pr ? ' pr' : '');
}
function renderExSetsRows() {
  $('ex-sets-rows').innerHTML = state.exSetsRows
    .map(function (r, i) {
      return (
        '<div class="meal-row"><input type="text" data-es="exercise" data-i="' +
        i +
        '" placeholder="Exercise" value="' +
        escapeHtml(r.exercise || '') +
        '">' +
        '<input type="number" data-es="weightKg" data-i="' +
        i +
        '" placeholder="Kg" step="0.5" value="' +
        (r.weightKg || '') +
        '" inputmode="decimal">' +
        '<input type="number" data-es="reps" data-i="' +
        i +
        '" placeholder="Reps" value="' +
        (r.reps || '') +
        '" inputmode="numeric">' +
        '<button type="button" data-es-remove="' +
        i +
        '" class="btn danger" aria-label="Remove set">×</button></div><div class="set-note" data-es-feedback="' +
        i +
        '"></div>'
      );
    })
    .join('');
  state.exSetsRows.forEach(function (r, i) {
    updateSetFeedback(i);
  });
}
$('ex-sets-rows').addEventListener('input', function (e) {
  var t = e.target.closest('[data-es]');
  if (!t) return;
  state.exSetsRows[+t.dataset.i][t.dataset.es] = t.value;
  updateSetFeedback(+t.dataset.i);
});
$('ex-sets-rows').addEventListener('click', function (e) {
  var r = e.target.closest('[data-es-remove]');
  if (r) {
    state.exSetsRows.splice(+r.dataset.esRemove, 1);
    renderExSetsRows();
  }
});
$('ex-add-set').addEventListener('click', function () {
  state.exSetsRows.push({});
  renderExSetsRows();
});
$('ex-repeat-last').addEventListener('click', function () {
  var tv = $('ex-type').value.trim().toLowerCase();
  if (!tv) {
    showToast('Choose an activity first.');
    return;
  }
  var m = state.exercise
    .filter(function (x) {
      return (x.type || '').trim().toLowerCase() === tv && x.sets && x.sets.length && x.id !== state.editingExerciseId;
    })
    .sort(function (a, b) {
      return a.date < b.date ? 1 : -1;
    });
  if (!m.length) {
    showToast('No previous session with sets found for “' + $('ex-type').value + '”.');
    return;
  }
  state.exSetsRows = m[0].sets.map(function (s) {
    return {exercise: s.exercise, weightKg: s.weightKg, reps: s.reps};
  });
  renderExSetsRows();
});
function startEditExercise(id) {
  var x = sessionById(id);
  if (!x) return;
  state.editingExerciseId = x.virtual ? null : id;
  state.editingVirtual = x.virtual ? {date: x.date, key: x.key, type: x.type} : null;
  $('ex-date').value = x.date;
  $('ex-type').value = x.type;
  $('ex-duration').value = x.durationMin || '';
  $('ex-intensity').value = x.intensity || 'moderate';
  syncTypeSelect(x.type);
  $('ex-cal').value = x.caloriesBurned || '';
  exCalAuto = !x.caloriesBurned;
  $('ex-notes').value = x.notes && x.notes !== 'From routine' ? x.notes : '';
  state.exSetsRows = (x.sets || []).map(function (s) {
    return {exercise: s.exercise, weightKg: s.weightKg, reps: s.reps};
  });
  renderExSetsRows();
  $('ex-edit-note').hidden = false;
  document.querySelector('#exercise-form button[type=submit]').textContent = 'Save changes';
  $('ex-form-title').textContent = 'Edit session';
  foldApply();
  $('exercise-form').scrollIntoView({behavior: 'smooth', block: 'start'});
}
// ---- calories burned: estimated from activity, minutes, intensity and your weight ----
// Active calories, as a fitness watch shows them: (MET − 1) × kg × hours, leaving out the 1 MET your body burns at
// rest anyway, so adding them to your target doesn't count that twice.
var METS = [
  [/run|jog|parkrun/i, [7, 9.8, 11.5]],
  [/cycl|bike|ride|spin|peloton/i, [5.8, 8, 10]],
  [/swim/i, [6, 8, 10]],
  [/hike|walk|ramble|trek/i, [3, 4.3, 6]],
  [/yoga|stretch|pilates|mobility/i, [2.5, 3, 4]],
  [/row/i, [4.8, 7, 8.5]],
  [/football|tennis|squash|badminton|netball|rugby|hockey|basketball|padel/i, [5, 7, 8]],
  [/hiit|circuit|crossfit|bootcamp/i, [6, 8, 10]],
  [/back|arm|leg|chest|shoulder|strength|gym|weight|lift|full body|upper|lower|core|abs|push|pull/i, [3.5, 5, 6]]
];
var exCalAuto = true;
function estimateBurn(type, minutes, intensity) {
  var t = String(type || '').trim();
  if (!t || !(minutes > 0)) return null;
  var row = null;
  for (var i = 0; i < METS.length; i++)
    if (METS[i][0].test(t)) {
      row = METS[i][1];
      break;
    }
  var met = (row || [3.5, 5, 7])[{light: 0, moderate: 1, intense: 2}[intensity] || 1];
  var kg = currentWeight() || num(state.goals && state.goals.currentWeight) || 75;
  return {kcal: Math.round(((met - 1) * kg * minutes) / 60 / 5) * 5, kg: kg, guessed: !row};
}
function updateCalEstimate() {
  var e = estimateBurn($('ex-type').value, num($('ex-duration').value), $('ex-intensity').value),
    hint = $('ex-cal-hint');
  if (!e) {
    if (exCalAuto) $('ex-cal').value = '';
    hint.textContent = 'Calories fill in automatically once you enter the activity and minutes.';
    return;
  }
  if (exCalAuto) $('ex-cal').value = e.kcal;
  var h = exCalAuto
    ? 'Calculated: ' +
      e.kcal +
      ' kcal for ' +
      escapeHtml(wTxt(e.kg)) +
      (e.guessed ? ' (general activity)' : '') +
      '. Or type your own number (e.g. from your watch).'
    : '<span class="hint-row"><span>Using your number.</span><button type="button" class="pill-btn" id="ex-use-est">Use calculated ' +
      e.kcal +
      ' kcal</button></span>';
  if (hint.innerHTML !== h) hint.innerHTML = h; // don't redraw under a finger mid-tap
}
['ex-type', 'ex-duration', 'ex-intensity'].forEach(function (id) {
  $(id).addEventListener('input', updateCalEstimate);
  $(id).addEventListener('change', updateCalEstimate);
});
$('ex-cal').addEventListener('input', function () {
  exCalAuto = !$('ex-cal').value;
  updateCalEstimate();
});
document.addEventListener('click', function (e) {
  if (e.target.closest('#ex-use-est')) {
    exCalAuto = true;
    updateCalEstimate();
  }
});
// Activity dropdown: your routine sessions first, then common activities, then "Other…" to type your own
var COMMON_ACTS = [
  'Walk',
  'Hike',
  'Run',
  'Cycle Ride',
  'Swim',
  'Gym (weights)',
  'Yoga',
  'HIIT',
  'Football',
  'Tennis',
  'Rowing'
];
function fillActivityList() {
  var sel = $('ex-type-sel'),
    cur = $('ex-type').value,
    routine = {};
  DAY_KEYS.forEach(function (k) {
    ((state.plan && state.plan[k]) || []).forEach(function (n) {
      routine[n] = 1;
    });
  });
  var r = Object.keys(routine),
    c = COMMON_ACTS.filter(function (n) {
      return !r.some(function (x) {
        return sameType(x, n);
      });
    });
  var opt = function (n) {
    return '<option value="' + escapeHtml(n) + '">' + escapeHtml(n) + '</option>';
  };
  var html =
    '<option value="">Choose an activity…</option>' +
    (r.length ? '<optgroup label="Your routine">' + r.map(opt).join('') + '</optgroup>' : '') +
    '<optgroup label="Other activities">' +
    c.map(opt).join('') +
    '</optgroup><option value="__other">Other… (type it)</option>';
  if (sel.dataset.html !== html) {
    sel.innerHTML = html;
    sel.dataset.html = html;
  }
  syncTypeSelect(cur);
}
function syncTypeSelect(v) {
  var sel = $('ex-type-sel'),
    inp = $('ex-type');
  v = v == null ? inp.value : v;
  var match = [].slice.call(sel.options).filter(function (o) {
    return o.value && o.value !== '__other' && o.value.toLowerCase() === String(v).trim().toLowerCase();
  })[0];
  if (!v) {
    sel.value = inp.hidden ? '' : '__other';
  } else if (match) {
    sel.value = match.value;
    inp.hidden = true;
    inp.value = match.value;
  } else {
    sel.value = '__other';
    inp.hidden = false;
    inp.value = v;
  }
}
$('ex-type-sel').addEventListener('change', function () {
  var v = this.value,
    inp = $('ex-type');
  if (v === '__other') {
    inp.hidden = false;
    inp.value = '';
    inp.focus();
  } else {
    inp.hidden = true;
    inp.value = v;
  }
  updateCalEstimate();
});
function cancelEditExercise() {
  state.editingExerciseId = null;
  state.editingVirtual = null;
  $('ex-type').value = '';
  $('ex-duration').value = DEFAULT_SESSION_MIN;
  $('ex-cal').value = '';
  exCalAuto = true;
  $('ex-notes').value = '';
  $('ex-date').value = todayStr();
  $('ex-type').hidden = true;
  syncTypeSelect('');
  state.exSetsRows = [];
  renderExSetsRows();
  updateCalEstimate();
  $('ex-edit-note').hidden = true;
  document.querySelector('#exercise-form button[type=submit]').textContent = 'Add session';
  $('ex-form-title').textContent = 'Log a session';
  foldApply();
}
$('ex-edit-cancel').addEventListener('click', cancelEditExercise);
$('exercise-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var data = {
    date: $('ex-date').value || todayStr(),
    type: $('ex-type').value.trim(),
    durationMin: num($('ex-duration').value),
    intensity: $('ex-intensity').value,
    caloriesBurned: num($('ex-cal').value),
    notes: $('ex-notes').value.trim(),
    sets: state.exSetsRows
      .filter(function (r) {
        return r.exercise && r.exercise.trim() && num(r.weightKg) > 0 && num(r.reps) > 0;
      })
      .map(function (r) {
        return {exercise: r.exercise.trim(), weightKg: num(r.weightKg), reps: num(r.reps)};
      }),
    loggedAt: new Date().toISOString()
  };
  if (!data.type) {
    showToast('Choose an activity first.');
    return;
  }
  if (state.editingExerciseId) DB.collection('exercise').doc(state.editingExerciseId).set(data);
  else {
    var v = state.editingVirtual;
    if (v && (v.date !== data.date || !sameType(v.type, data.type)))
      addSkip('ex', v.date, v.key, {type: v.type, reason: 'edited'});
    DB.collection('exercise').add(data);
  }
  showToast(state.editingExerciseId || state.editingVirtual ? 'Session updated.' : 'Session logged.');
  cancelEditExercise();
  renderExercise();
});
function renderPlan() {
  var plan = state.plan || {},
    today = todayStr(),
    tk = DAY_KEYS[weekdayMon0(today)],
    ws = startOfWeek(today);
  $('plan-view').innerHTML =
    WEEK_ORDER.map(function (k, i) {
      var w = plan[k] || [],
        d = addDays(ws, i);
      return (
        '<div class="plan-row"><div class="day' +
        (k === tk ? ' today' : '') +
        '">' +
        DAY_LABELS[k] +
        '</div><div class="workout' +
        (w.length ? '' : ' rest') +
        '">' +
        (w.length ? getExerciseIcon(w[0]) + '<span>' + escapeHtml(w.join(' + ')) + '</span>' : 'Rest') +
        '</div></div>'
      );
    }).join('') +
    (state.plan
      ? ''
      : '<div class="hint">No routine yet. Tap Edit to add your weekly schedule; sessions will then appear automatically each week.</div>');
}
$('plan-edit-toggle').addEventListener('click', function () {
  var f = $('plan-edit-form'),
    show = f.hidden;
  f.hidden = !show;
  $('plan-view').hidden = show;
  this.textContent = show ? 'Cancel' : 'Edit';
  if (show) {
    var plan = state.plan || {};
    $('plan-edit-rows').innerHTML = DAY_KEYS.map(function (k) {
      return (
        '<div class="plan-edit-row"><label for="plan-' +
        k +
        '">' +
        DAY_LABELS[k] +
        '</label><input type="text" id="plan-' +
        k +
        '" value="' +
        escapeHtml((plan[k] || []).join(', ')) +
        '" placeholder="Rest"></div>'
      );
    }).join('');
  }
});
$('plan-edit-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var old = state.plan || {},
    details = Object.assign({}, old.details || {}),
    data = {updatedAt: new Date().toISOString(), startDate: old.startDate || todayStr()};
  DAY_KEYS.forEach(function (k) {
    data[k] = $('plan-' + k)
      .value.split(',')
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    data[k].forEach(function (t) {
      if (!details[t]) details[t] = defaultDetails(t);
    });
  });
  data.details = details;
  DB.doc('plan/weekly').set(data);
  $('plan-edit-toggle').click();
  showToast('Routine saved. Future weeks now follow it.');
});
