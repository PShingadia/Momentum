/* Momentum Coach · coach.js: AI coach (Claude via the Supabase coach function), read-aloud and talk mode.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- AI COACH (Claude, via the Supabase "coach" function) ----------
var COACH = {busy: false, usage: null, error: null, overlay: null};
function coachLimit() {
  return Math.min(25, Math.max(1, num(state.goals && state.goals.coachLimit) || 10));
}
function coachDoc(id) {
  return (state.coach && state.coach[id]) || null;
}
function coachSummary() {
  var t = todayStr(),
    g = state.goals || {},
    r1 = function (v) {
      return Math.round(num(v));
    };
  var days = [];
  for (var i = 27; i >= 0; i--) {
    var d = addDays(t, -i),
      tot = dayTotalsFor(d),
      tg = dayTargetsFor(d),
      ss = sessionsOn(d);
    if (!tot.n && !ss.length && !state.weighins[d]) continue;
    days.push({
      date: d,
      day: DAY_KEYS[weekdayMon0(d)],
      kcal: r1(tot.cal),
      protein: r1(tot.p),
      carbs: r1(tot.c),
      fat: r1(tot.f),
      items_logged: tot.n,
      target: {kcal: r1(tg.cal), protein: r1(tg.p), carbs: r1(tg.c), fat: r1(tg.f)},
      rest_day: !!tg.rest,
      away: isAway(d),
      sessions: ss.map(function (s) {
        return (
          s.type +
          (s.virtual ? ' (routine, assumed done)' : '') +
          (s.notes && /^Moved/.test(s.notes) ? ' (' + s.notes + ')' : '')
        );
      })
    });
  }
  var foods = [];
  for (var j = 6; j >= 0; j--) {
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
      sessions: sessionsOn(nd).map(function (s) {
        return s.type;
      }),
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
    note: 'Weights are stored in kg and waist in cm; show them in goals.units / goals.waistUnit.',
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
      'Rest days: target 200 kcal (50 g carbs) lower. Training week runs Saturday to Friday. Routine sessions count as done unless skipped or moved.',
    routine: routine,
    routine_details: plan.details || {},
    next_7_days: next7,
    last_28_days: days,
    foods_last7: foods,
    weighins_last_56_days: weighins,
    trend: {
      current_weight_kg: +currentWeight().toFixed(2),
      weekly_rate_kg: rr ? +rr.rate.toFixed(2) : null,
      basis: rr ? rr.basis : 'not enough weigh-ins yet'
    },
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
    })
  };
}
function coachCall(body) {
  if (!Store.client || !Store.client.functions)
    return Promise.reject({message: 'Not connected. Check your signal and try again.'});
  body.summary = coachSummary();
  body.limit = coachLimit();
  body.today = todayStr();
  return Store.client.functions.invoke('coach', {body: body}).then(function (res) {
    if (!res.error) {
      COACH.error = null;
      if (res.data && res.data.kind === 'message')
        COACH.usage = {date: todayStr(), used: res.data.used, limit: res.data.limit};
      return res.data;
    }
    var ctx = res.error.context;
    var parse =
      ctx && typeof ctx.json === 'function'
        ? ctx.json().catch(function () {
            return {};
          })
        : Promise.resolve({});
    return parse.then(function (j) {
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
function actionsHtml(actions, applied, ref) {
  if (!actions || !actions.length) return '';
  return (
    '<div class="cb-actions">' +
    actions
      .map(function (a, i) {
        var done = applied && applied[i];
        return (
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
          (a.type === 'add_food' && !done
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
// ---- read replies aloud (built-in iPhone/Mac voices; free) ----
var SPEAK = {ref: null};
function coachSpeakOn() {
  return !!(state.goals && state.goals.coachSpeak);
}
function speechOk() {
  return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}
function pickVoice() {
  var v = speechOk() ? speechSynthesis.getVoices() : [];
  var gb = v.filter(function (x) {
    return /^en[-_]GB/i.test(x.lang);
  });
  var pref = [
    'Daniel',
    'Arthur',
    'Serena',
    'Kate',
    'Martha',
    'Oliver',
    'Google UK English Male',
    'Google UK English Female'
  ];
  for (var i = 0; i < pref.length; i++) {
    var f = gb.filter(function (x) {
      return x.name.indexOf(pref[i]) >= 0;
    })[0];
    if (f) return f;
  }
  return (
    gb[0] ||
    v.filter(function (x) {
      return /^en/i.test(x.lang);
    })[0] ||
    null
  );
}
function speakable(t) {
  return String(t || '')
    .replace(/\*\*/g, '')
    .replace(/^[-•*]\s+/gm, '')
    .replace(/(\d)\s?kcal/g, '$1 calories')
    .replace(/(\d)\s?g\b/g, '$1 grams')
    .replace(/(\d)\s?kg\b/g, '$1 kilos')
    .replace(/(\d)\s?cm\b/g, '$1 centimetres')
    .replace(/(\d)\s?in\b/g, '$1 inches')
    .replace(/→/g, ' to ')
    .replace(/~/g, 'about ')
    .replace(/\n+/g, '. ');
}
function stopSpeaking() {
  SPEAK.ref = null;
  SPEAK.token = (SPEAK.token || 0) + 1;
  if (speechOk()) {
    try {
      speechSynthesis.cancel();
    } catch (e) {}
  }
  refreshSpeakButtons();
}
function speak(text, ref, done) {
  if (!speechOk()) {
    showToast('Reading aloud isn’t available on this device.');
    return;
  }
  SPEAK.token = (SPEAK.token || 0) + 1;
  var token = SPEAK.token;
  try {
    speechSynthesis.cancel();
  } catch (e) {}
  var u = new SpeechSynthesisUtterance(speakable(text)),
    v = pickVoice();
  if (v) {
    u.voice = v;
    u.lang = v.lang;
  } else u.lang = 'en-GB';
  u.rate = 1.0;
  var finished = false;
  u.onend = u.onerror = function () {
    if (finished || token !== SPEAK.token) return;
    finished = true;
    SPEAK.ref = null;
    refreshSpeakButtons();
    if (done) setTimeout(done, 250);
  };
  SPEAK.ref = ref;
  refreshSpeakButtons();
  speechSynthesis.speak(u);
}
function unlockSpeech(force) {
  // iPhone only lets a page speak after a tap: start a silent line during the tap
  if ((!force && !coachSpeakOn() && !CONV.on) || !speechOk()) return;
  try {
    if (!speechSynthesis.speaking && !speechSynthesis.pending) {
      var u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  } catch (e) {}
}
function speakBtn(ref) {
  var on = SPEAK.ref === ref;
  return (
    '<button type="button" class="speak-btn' +
    (on ? ' on' : '') +
    '" data-coach-speak="' +
    ref +
    '" aria-label="' +
    (on ? 'Stop reading' : 'Read aloud') +
    '">' +
    (on ? '■ Stop' : '🔊 Listen') +
    '</button>'
  );
}
function refreshSpeakButtons() {
  document.querySelectorAll('[data-coach-speak]').forEach(function (b) {
    var on = SPEAK.ref === b.dataset.coachSpeak;
    b.classList.toggle('on', on);
    b.textContent = on ? '■ Stop' : '🔊 Listen';
    b.setAttribute('aria-label', on ? 'Stop reading' : 'Read aloud');
  });
}
if (speechOk() && speechSynthesis.onvoiceschanged !== undefined) speechSynthesis.onvoiceschanged = function () {};
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-coach-speak]');
  if (!b) return;
  var ref = b.dataset.coachSpeak;
  if (SPEAK.ref === ref) {
    stopSpeaking();
    return;
  }
  var text = ref === 'c' ? (coachDoc('checkin') || {}).text : (chatMessages()[+ref.slice(1)] || {}).text;
  if (text) speak(text, ref);
});

// ---- talk mode: speak to the coach, it answers aloud, then listens again ----
var CONV = {on: false, listening: false, rec: null, heard: '', status: ''};
function recCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}
function setConvStatus(t) {
  CONV.status = t;
  var el = $('conv-status');
  if (el) {
    el.textContent = t;
    el.hidden = !t;
  }
  var b = $('coach-talk');
  if (b) {
    b.classList.toggle('on', CONV.on);
    b.textContent = CONV.on ? '■ End' : '🎙 Talk';
  }
}
function startConversation() {
  var R = recCtor();
  if (!R) {
    showToast('Talking isn’t supported here. Tap the message box and use the 🎤 on your keyboard instead.');
    return;
  }
  CONV.on = true;
  unlockSpeech(true);
  openCoach();
  listen();
}
function endConversation() {
  CONV.on = false;
  stopListening();
  stopSpeaking();
  setConvStatus('');
}
function stopListening() {
  var r = CONV.rec;
  CONV.rec = null;
  CONV.listening = false;
  clearTimeout(CONV.watch);
  if (r) {
    r.onresult = r.onerror = r.onend = null;
    try {
      r.abort();
    } catch (e) {}
  }
}
function listen() {
  var R = recCtor();
  if (!R || !CONV.on || COACH.busy || CONV.listening) return;
  if ((CONV.fails || 0) >= 2) {
    setConvStatus('Use the 🎤 on your keyboard to speak, then Send. Replies are read aloud.');
    return;
  }
  stopSpeaking();
  stopListening();
  var rec = new R();
  CONV.rec = rec;
  CONV.heard = '';
  CONV.listening = true;
  // if the phone never reports back (seen in home-screen apps), give up after 12 s so nothing hangs
  CONV.watch = setTimeout(function () {
    if (CONV.rec !== rec) return;
    var said = (CONV.heard || '').trim();
    stopListening();
    if (said && CONV.on) {
      if ($('coach-input')) $('coach-input').value = '';
      setConvStatus('Thinking…');
      sendToCoach('chat', said);
    } else {
      CONV.fails = (CONV.fails || 0) + 1;
      setConvStatus(
        CONV.fails >= 2
          ? 'Voice input isn’t working here. Use the 🎤 on your keyboard instead; replies will still be read aloud.'
          : 'Didn’t catch that. Tap 🎙 Reply to try again.'
      );
    }
  }, 12000);
  rec.lang = 'en-GB';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  rec.onresult = function (ev) {
    if (CONV.rec !== rec) return;
    var t = '';
    for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
    CONV.heard = t;
    if ($('coach-input')) $('coach-input').value = t;
    setConvStatus('Listening… “' + t + '”');
  };
  rec.onerror = function (ev) {
    if (CONV.rec !== rec) return;
    CONV.listening = false;
    clearTimeout(CONV.watch);
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      endConversation();
      showToast('Allow the microphone and Speech Recognition for Safari in iPhone Settings, then try again.');
    } else if (ev.error === 'no-speech') setConvStatus('Didn’t hear anything. Tap 🎙 Reply to speak.');
  };
  rec.onend = function () {
    if (CONV.rec !== rec) return;
    CONV.rec = null;
    CONV.listening = false;
    clearTimeout(CONV.watch);
    var said = (CONV.heard || '').trim();
    if (said) CONV.fails = 0;
    if (!CONV.on) return;
    if (/^(stop|end|goodbye|bye|that's all|thats all|thank you that's all)\.?$/i.test(said)) {
      endConversation();
      showToast('Conversation ended.');
      return;
    }
    if (said) {
      if ($('coach-input')) $('coach-input').value = '';
      setConvStatus('Thinking…');
      sendToCoach('chat', said);
    } else if (!CONV.status || /^Listening/.test(CONV.status)) setConvStatus('Tap 🎙 Reply to speak.');
  };
  setConvStatus('Listening… speak now');
  setTimeout(function () {
    if (CONV.rec !== rec) return;
    try {
      rec.start();
    } catch (e) {
      stopListening();
      setConvStatus('Tap 🎙 Reply to speak.');
    }
  }, 0);
}
function afterCoachReply(text, ref) {
  if (CONV.on) {
    setConvStatus('Speaking… (tap ■ End to finish)');
    speak(text, ref, function () {
      if (CONV.on) {
        setConvStatus('');
        listen();
      }
    });
  } else if (coachSpeakOn()) speak(text, ref);
}
document.addEventListener('click', function (e) {
  if (e.target.closest('#coach-talk')) {
    if (CONV.on) endConversation();
    else startConversation();
    return;
  }
  if (e.target.closest('#conv-reply')) {
    if (!CONV.on) {
      CONV.on = true;
      unlockSpeech(true);
    }
    CONV.fails = Math.min(CONV.fails || 0, 1);
    stopListening();
    listen();
    return;
  }
  if (e.target.closest('[data-coach-talk]')) {
    startConversation();
  }
});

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
              coachFormat(String(m.text || '').slice(0, 500)) +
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
  if (!COACH.overlay) {
    COACH.overlay = document.createElement('div');
    COACH.overlay.className = 'overlay';
    document.body.appendChild(COACH.overlay);
    COACH.overlay.addEventListener('click', function (e) {
      if (e.target === COACH.overlay || e.target.closest('[data-close]')) {
        COACH.overlay.hidden = true;
        endConversation();
      }
    });
  }
  COACH.overlay.hidden = false;
  renderCoachSheet(true);
}
function renderCoachSheet(focus) {
  if (!COACH.overlay || COACH.overlay.hidden) return;
  var msgs = chatMessages(),
    keep = $('coach-input') ? $('coach-input').value : '';
  COACH.overlay.innerHTML =
    '<div class="sheet coach-sheet" role="dialog" aria-modal="true" aria-label="Your coach"><div class="sheet-head"><h2>Your coach</h2><button type="button" class="sheet-close" data-close aria-label="Close">×</button></div>' +
    '<div class="cb-list" id="coach-list">' +
    (msgs.length
      ? msgs
          .map(function (m, i) {
            return (
              '<div class="cb-msg ' +
              m.role +
              (m.error ? ' err' : '') +
              '">' +
              (m.photo ? '<div class="cb-photo">📷 Photo</div>' : '') +
              coachFormat(m.text || '') +
              (m.role === 'assistant' && !m.error
                ? speakBtn('m' + i) + actionsHtml(m.actions, m.applied, 'm' + i)
                : '') +
              '</div>'
            );
          })
          .join('')
      : '<p class="hint">Ask anything about your training, food or progress. For example: “It’s raining Friday, when should I ride?”, “Why isn’t my waist moving?” or “Plan tomorrow’s food.” You can also send an MFP screenshot or a photo of your plate.</p>') +
    (COACH.busy
      ? '<div class="cb-msg assistant"><div class="typing"><span></span><span></span><span></span></div></div>'
      : '') +
    '</div>' +
    '<div class="conv-bar"><button type="button" class="btn conv-talk' +
    (CONV.on ? ' on' : '') +
    '" id="coach-talk">' +
    (CONV.on ? '■ End' : '🎙 Talk') +
    '</button>' +
    (CONV.on ? '<button type="button" class="btn" id="conv-reply">🎙 Reply</button>' : '') +
    '<span class="hint" id="conv-status"' +
    (CONV.status ? '' : ' hidden') +
    '>' +
    escapeHtml(CONV.status) +
    '</span></div>' +
    '<form id="coach-form" class="coach-form"><button type="button" class="btn icon" data-coach-photo aria-label="Send a photo">📷</button>' +
    '<textarea id="coach-input" rows="1" placeholder="Message your coach" ' +
    (COACH.busy ? 'disabled' : '') +
    '></textarea>' +
    '<button type="submit" class="btn primary" ' +
    (COACH.busy ? 'disabled' : '') +
    '>Send</button></form><p class="hint" style="margin:6px 0 0">' +
    coachUsageText() +
    ' · Replies can be wrong; not medical advice.</p></div>';
  if ($('coach-input')) $('coach-input').value = keep;
  var list = $('coach-list');
  if (list) list.scrollTop = list.scrollHeight;
  if (focus && $('coach-input') && !('ontouchstart' in window)) $('coach-input').focus();
}
function sendToCoach(mode, text, image) {
  if (COACH.busy) return;
  var msgs = chatMessages().slice(),
    history = msgs
      .filter(function (m) {
        return !m.error;
      })
      .map(function (m) {
        // photos aren't re-sent, so tell the coach what it read from them and what was applied
        var t =
          (m.photo ? '[I sent a photo here; it is not re-sent now. Trust what you read from it below.] ' : '') +
          (m.text || '');
        if (m.role === 'assistant' && m.actions && m.actions.length)
          t +=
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
        return {role: m.role, text: t};
      });
  msgs.push({
    role: 'user',
    text: text || (image ? 'Please read this photo.' : ''),
    photo: !!image,
    at: new Date().toISOString()
  });
  saveChat(msgs);
  COACH.busy = mode;
  unlockSpeech();
  openCoach();
  coachCall(
    Object.assign({mode: mode, text: text, messages: history}, Array.isArray(image) ? {images: image} : {image: image})
  )
    .then(function (r) {
      var acts = r.actions || [],
        applied = [];
      if (mode === 'photo')
        acts.forEach(function (a, i) {
          if (a.type === 'log_weighin' && applyCoachAction(a)) applied[i] = true;
        });
      msgs.push({role: 'assistant', text: r.text, actions: acts, applied: applied, at: new Date().toISOString()});
      var ref = 'm' + (msgs.length - 1);
      setTimeout(function () {
        afterCoachReply(r.text, ref);
      }, 60);
    })
    .catch(function (e) {
      msgs.push({
        role: 'assistant',
        text: e.message || 'Something went wrong.',
        error: true,
        at: new Date().toISOString()
      });
    })
    .then(function () {
      COACH.busy = false;
      saveChat(msgs);
      renderCoachSheet();
      renderToday();
      var last = msgs[msgs.length - 1];
      if (CONV.on && last && last.error) {
        speak(last.text, 'm' + (msgs.length - 1), function () {
          endConversation();
        });
      }
    });
}
function getCheckin() {
  if (COACH.busy) return;
  COACH.busy = 'checkin';
  unlockSpeech();
  renderToday();
  renderCoachTab();
  coachCall({mode: 'checkin'})
    .then(function (r) {
      if (!r || !r.text || !r.text.trim()) return;
      if (coachSpeakOn())
        setTimeout(function () {
          speak(r.text, 'c');
        }, 50);
      DB.doc('coach/checkin').set({
        date: todayStr(),
        text: r.text,
        actions: r.actions || [],
        applied: [],
        at: new Date().toISOString()
      });
    })
    .catch(function () {})
    .then(function () {
      COACH.busy = false;
      renderToday();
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
  var note = $('coach-input') && $('coach-input').value.trim();
  if ($('coach-input')) $('coach-input').value = '';
  var forBody = COACH_PHOTO_FOR === 'body';
  COACH_PHOTO_FOR = '';
  Promise.all(fs.map(readPhoto))
    .then(function (imgs) {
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
  var b = e.target.closest('[data-coach-act]');
  if (!b || b.disabled) return;
  var parts = b.dataset.coachAct.split('|'),
    ref = parts[0],
    idx = +parts[1];
  // changing targets or the weekly routine asks first; everything else can be undone from its pop-up
  var act =
    ref === 'c'
      ? (coachDoc('checkin') || {actions: []}).actions[idx]
      : ((chatMessages()[+ref.slice(1)] || {}).actions || [])[idx];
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
    if (applyCoachAction(ci.actions[idx])) {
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
  if (applyCoachAction(m.actions[idx])) {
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
