/* Momentum Coach · main.js: Render all, morning panel, sign-in gate and start-up (load last).
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- render all ----------
function renderAll() {
  if (!state.ready) {
    renderToday();
    return;
  }
  renderToday();
  renderFood();
  renderExercise();
  renderPlan();
  renderProgress();
  renderFoodSuggestions();
  renderSavedMeals();
  renderAway();
  renderChanges();
  try {
    renderErrors();
    renderStore();
  } catch (e) {}
  renderCoachSheet();
  renderCoachTab();
  renderMorning();
  if ($('view-insights').classList.contains('active')) renderInsights();
}

/* ---------- Morning routine panel (6–11am, disappears when done) ---------- */
var AM = {ov: null, closedAt: 0, entering: false};
function amKey() {
  return 'momentum-am-' + todayStr();
}
function amState() {
  var t = todayStr(),
    w = state.weighins[t] || {},
    ci = coachDoc('checkin'),
    sat = parseDateStr(t).getDay() === 6;
  return {
    t: t,
    w: w,
    sat: sat,
    rhr: num(w.restingHr) > 0,
    scale: num(w.weightKg) > 0,
    waist: !sat || num(w.waistCm) > 0,
    check: !!(ci && ci.date === t && ci.text && !/^Sorry, I couldn/.test(ci.text))
  };
}
function amDue() {
  if (!state.ready || !state.goals) return false;
  var h = window.__amHour != null ? window.__amHour : new Date().getHours(),
    s = amState();
  if (h < 6 || h >= 11 || isAway(s.t)) return false;
  try {
    if (localStorage.getItem(amKey())) return false;
  } catch (e) {}
  return !(s.rhr && s.scale && s.waist && s.check);
}
function readingsStepsHtml(s, n0) {
  var w = s.w,
    n = n0 || 1,
    step = function (done, title, sub, body) {
      return (
        '<div class="am-step' +
        (done ? ' done' : '') +
        '"><div class="am-n">' +
        (done ? '✓' : n++) +
        '</div><div class="am-b"><b>' +
        title +
        '</b>' +
        (sub ? '<small>' + sub + '</small>' : '') +
        (done ? '' : body) +
        '</div></div>'
      );
    };
  var h = step(
    s.rhr,
    'Resting heart rate',
    s.rhr ? w.restingHr + ' bpm' : 'Best on waking, sitting up, before coffee',
    '<form class="am-row" data-am="rhr"><input type="number" name="v" min="30" max="120" inputmode="numeric" placeholder="bpm"><button class="btn primary" type="submit">Save</button></form>'
  );
  h += step(
    s.scale,
    'Weigh in',
    s.scale
      ? [
          wTxt(num(w.weightKg)),
          num(w.bodyFatPct) ? w.bodyFatPct + '% fat' : '',
          num(w.visceralFat) ? 'visceral ' + w.visceralFat : '',
          num(w.skeletalMusclePct) ? 'muscle ' + w.skeletalMusclePct + '%' : ''
        ]
          .filter(Boolean)
          .join(' · ')
      : 'Best after the bathroom, before food',
    '<button type="button" class="btn primary block" data-coach-photo="body">📷 Read my scale screenshots</button>' +
      '<details class="am-hand"><summary>Or type them in</summary><form class="am-grid" data-am="scale">' +
      '<label>Weight (' +
      wUnit() +
      ')<input name="weightKg" type="number" step="0.1" inputmode="decimal" required></label><label>Body fat %<input name="bodyFatPct" type="number" step="0.1" inputmode="decimal"></label>' +
      '<label>Visceral fat<input name="visceralFat" type="number" step="0.1" inputmode="decimal"></label><label>Skeletal muscle %<input name="skeletalMusclePct" type="number" step="0.1" inputmode="decimal"></label>' +
      '<button class="btn primary block" type="submit" style="grid-column:1/-1">Save weigh-in</button></form></details>'
  );
  if (s.sat)
    h += step(
      s.waist,
      'Waist (Saturday)',
      s.waist ? +zDisp(num(w.waistCm)).toFixed(1) + ' ' + zUnit() : 'At the belly button, relaxed, after breathing out',
      '<form class="am-row" data-am="waist"><input type="number" name="v" step="0.1" inputmode="decimal" placeholder="' +
        zUnit() +
        '"><button class="btn primary" type="submit">Save</button></form>'
    );
  return h;
}
function renderMorning(force) {
  if (!AM.ov) {
    AM.ov = document.createElement('div');
    AM.ov.className = 'overlay am-ov';
    AM.ov.hidden = true;
    document.body.appendChild(AM.ov);
    AM.ov.addEventListener('click', amClick);
    AM.ov.addEventListener('focusin', function (e) {
      if (e.target.matches('input')) AM.entering = true;
    });
  }
  var due = amDue();
  if (!due) {
    if (!AM.ov.hidden) {
      var s0 = amState();
      if (s0.rhr && s0.scale && s0.waist && s0.check) {
        AM.ov.hidden = true;
        showToast('Morning routine done. Have a great day!');
      } else AM.ov.hidden = true;
    }
    return;
  }
  if (AM.ov.hidden && !force) {
    if (Date.now() - AM.closedAt < 30 * 60e3) return;
  }
  if (AM.entering && !AM.ov.hidden) {
    amUpdateTicks();
    return;
  }
  var s = amState(),
    step = function (done, n, title, sub, body) {
      return (
        '<div class="am-step' +
        (done ? ' done' : '') +
        '"><div class="am-n">' +
        (done ? '✓' : n) +
        '</div><div class="am-b"><b>' +
        title +
        '</b>' +
        (sub ? '<small>' + sub + '</small>' : '') +
        (done ? '' : body) +
        '</div></div>'
      );
    };
  var w = s.w,
    n = 1;
  var html =
    '<div class="sheet am-sheet" role="dialog" aria-label="Morning routine"><div class="sheet-head"><h2>Good morning</h2><button type="button" class="sheet-close" data-am-close aria-label="Close">×</button></div>' +
    '<p class="hint" style="margin:-6px 0 12px">Your morning check, about two minutes. This closes by itself once it’s done.</p>';
  html += readingsStepsHtml(s, 1);
  n = s.sat ? 4 : 3;
  html += step(
    s.check,
    n++,
    'Your coach’s check-in',
    s.check
      ? 'Ready on the Coach tab'
      : s.scale
        ? 'Your coach will include this morning’s numbers'
        : 'Best after you’ve weighed in',
    '<button type="button" class="btn ' +
      (s.scale && s.rhr ? 'primary' : '') +
      ' block" data-am-checkin>' +
      (COACH.busy === 'checkin' ? 'Your coach is looking at your week…' : 'Get my check-in') +
      '</button>'
  );
  html +=
    '<div class="am-foot"><button type="button" class="btn small" data-am-skip>Not today</button><span class="hint" style="margin:0">Missed something? It stays on Today’s checklist.</span></div></div>';
  AM.ov.innerHTML = html;
  AM.ov.hidden = false;
}
function amUpdateTicks() {
  var s = amState();
  AM.ov.querySelectorAll('.am-step').forEach(function (el, i) {
    var k = ['rhr', 'scale'].concat(s.sat ? ['waist'] : []).concat(['check'])[i];
    if (s[k]) el.classList.add('done');
  });
}
function amClick(e) {
  if (e.target === AM.ov || e.target.closest('[data-am-close]')) {
    AM.ov.hidden = true;
    AM.closedAt = Date.now();
    return;
  }
  if (e.target.closest('[data-am-skip]')) {
    try {
      localStorage.setItem(amKey(), '1');
    } catch (_) {}
    AM.ov.hidden = true;
    showToast('Hidden until tomorrow morning.');
    return;
  }
  if (e.target.closest('[data-am-checkin]')) {
    getCheckin();
    AM.ov.hidden = true;
    goToTab('coach');
    return;
  }
  var d = e.target.closest('details.am-hand');
  if (d) AM.entering = true;
}
function amSubmit(e) {
  var f = e.target.closest('form[data-am]');
  if (!f) return;
  e.preventDefault();
  AM.entering = false;
  var t = todayStr(),
    w = Object.assign({date: t}, state.weighins[t] || {}),
    kind = f.dataset.am,
    v;
  if (kind === 'rhr') {
    v = num(f.v.value);
    if (v < 30 || v > 120) {
      showToast('That doesn’t look like a resting heart rate (30–120).');
      return;
    }
    w.restingHr = Math.round(v);
  } else if (kind === 'waist') {
    v = num(f.v.value);
    if (!v) return;
    w.waistCm = Math.round(zToCm(v) * 10) / 10;
  } else {
    v = num(f.weightKg.value);
    if (!v) return;
    w.weightKg = +wToKg(v).toFixed(2);
    ['bodyFatPct', 'visceralFat', 'skeletalMusclePct'].forEach(function (k) {
      if (num(f[k].value)) w[k] = num(f[k].value);
    });
  }
  w.loggedAt = new Date().toISOString();
  DB.collection('weighins').doc(t).set(w);
  showToast('Saved.');
  COACH_TYPING = false;
  setTimeout(function () {
    renderMorning(true);
    renderCoachTab();
  }, 120);
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible')
    setTimeout(function () {
      renderMorning();
    }, 300);
});
document.addEventListener('submit', amSubmit);
document.addEventListener('focusin', function (e) {
  if (e.target.closest && e.target.closest('#coach-content form[data-am]')) COACH_TYPING = true;
});
document.addEventListener('click', function (e) {
  if (e.target.closest('#coach-content [data-am-checkin]')) getCheckin();
});
var renderTimer = null;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderAll, 30);
}

function attach() {
  state.db = DB;
  DB.doc('goals/current').onSnapshot(function (s) {
    state.goals = s.exists ? s.data() : null;
    if (state.goals && !state.goalsFormTouched) populateGoalsForm(state.goals);
    scheduleRender();
  });
  DB.doc('plan/weekly').onSnapshot(function (s) {
    state.plan = s.exists ? s.data() : null;
    scheduleRender();
  });
  DB.collection('food')
    .orderBy('date', 'desc')
    .onSnapshot(function (s) {
      state.food = s.docs.map(function (d) {
        return Object.assign(d.data(), {id: d.id});
      });
      scheduleRender();
    });
  DB.collection('exercise')
    .orderBy('date', 'desc')
    .onSnapshot(function (s) {
      state.exercise = s.docs.map(function (d) {
        return Object.assign(d.data(), {id: d.id});
      });
      scheduleRender();
    });
  function mapCol(name, key) {
    DB.collection(name).onSnapshot(function (s) {
      var m = {};
      s.docs.forEach(function (d) {
        m[d.id] = d.data();
      });
      state[key] = m;
      scheduleRender();
    });
  }
  mapCol('weighins', 'weighins');
  mapCol('foods', 'foods');
  mapCol('meals', 'meals');
  mapCol('skips', 'skips');
  mapCol('away', 'away');
  mapCol('coach', 'coach');
  mapCol('checkins', 'checkins');
  mapCol('foodpacks', 'foodpacks');
  mapCol('changes', 'changes');
  state.ready = true;
  scheduleRender();
  setTimeout(tipsShow, 800);
}

// ---------- sign-in gate ----------
var authMode = 'signin';
function gate(view, msg) {
  $('gate').hidden = !view;
  ['setup', 'auth', 'error'].forEach(function (v) {
    $('gate-' + v).hidden = v !== view;
  });
  if (view === 'error') $('gate-error-msg').textContent = msg || '';
}
function setAuthMode(m) {
  authMode = m;
  $('auth-submit').textContent = m === 'signup' ? 'Create account' : m === 'newpass' ? 'Set new password' : 'Sign in';
  $('auth-switch').textContent = m === 'signup' ? 'Already have an account? Sign in' : 'New here? Create an account';
  $('auth-switch').hidden = m === 'newpass';
  $('auth-forgot').hidden = m !== 'signin';
  $('auth-email').closest('.field').hidden = m === 'newpass';
  $('auth-pass').setAttribute('autocomplete', m === 'signin' ? 'current-password' : 'new-password');
  $('auth-intro').textContent =
    m === 'signup'
      ? 'Create your account. Use any email and a password of 6+ characters.'
      : m === 'newpass'
        ? 'Choose a new password.'
        : 'Sign in to load your plan. Your data syncs to your own database.';
  $('auth-msg').textContent = '';
  $('auth-msg').className = 'msg';
}
function authMsg(t, ok) {
  $('auth-msg').textContent = t;
  $('auth-msg').className = 'msg ' + (ok ? 'ok' : 'err');
}
$('auth-switch').addEventListener('click', function () {
  setAuthMode(authMode === 'signup' ? 'signin' : 'signup');
});
$('auth-forgot').addEventListener('click', function () {
  var em = $('auth-email').value.trim();
  if (!em) {
    authMsg('Type your email first, then tap Forgot password.');
    return;
  }
  Store.client.auth.resetPasswordForEmail(em, {redirectTo: location.origin + location.pathname}).then(function (r) {
    authMsg(r.error ? r.error.message : 'Check your email for a reset link.', !r.error);
  });
});
$('auth-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var em = $('auth-email').value.trim(),
    pw = $('auth-pass').value,
    a = Store.client.auth,
    btn = $('auth-submit');
  btn.disabled = true;
  var p =
    authMode === 'signup'
      ? a.signUp({email: em, password: pw, options: {emailRedirectTo: location.origin + location.pathname}})
      : authMode === 'newpass'
        ? a.updateUser({password: pw})
        : a.signInWithPassword({email: em, password: pw});
  p.then(function (r) {
    btn.disabled = false;
    if (r.error) {
      var bad = /api key|apikey|jwt/i.test(r.error.message);
      authMsg(
        r.error.message === 'Invalid login credentials'
          ? 'Email or password not recognised.'
          : bad
            ? 'The database key isn’t right. Tap “Database settings” below and paste the anon key again.'
            : r.error.message
      );
      return;
    }
    if (authMode === 'signup' && !r.data.session) {
      authMsg('Account created. Check your email and tap the confirmation link, then come back and sign in.', true);
      setAuthMode('signin');
      return;
    }
    if (authMode === 'newpass') showToast('Password updated.');
    signedIn(r.data.user || (r.data.session && r.data.session.user));
  }).catch(function (err) {
    btn.disabled = false;
    authMsg(
      navigator.onLine === false
        ? 'You’re offline. Connect to sign in for the first time.'
        : err.message || 'Something went wrong.'
    );
  });
});
$('auth-dbsettings').addEventListener('click', function () {
  var c = Cfg.get() || {};
  $('cfg-url').value = c.url || '';
  $('cfg-key').value = '';
  gate('setup');
});
$('cfg-save').addEventListener('click', function () {
  var url = $('cfg-url').value.trim(),
    key = $('cfg-key').value.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url)) {
    $('cfg-msg').textContent = 'That doesn’t look like a Supabase project URL (https://xxxx.supabase.co).';
    $('cfg-msg').className = 'msg err';
    return;
  }
  if (key.length < 40) {
    $('cfg-msg').textContent = 'Paste the full anon public key; it’s very long.';
    $('cfg-msg').className = 'msg err';
    return;
  }
  Cfg.save(url, key);
  location.reload();
});
var pageUser = null; // the account this page has been showing
/* A different account signed in on a page that has shown someone else's data: start the page afresh, so nothing of
   theirs (on screen, or a reply still on its way) reaches this account. If the last account has changes that exist only
   in this page, refuse instead, as starting afresh would lose them. */
function changeAccount() {
  Store.user = null;
  if (Store.unsaved()) Store.client.auth.signOut({scope: 'local'}).then(showSignIn);
  else location.reload();
}
function showSignIn() {
  gate('auth');
  setAuthMode('signin');
  var n = Store.unsaved();
  if (n)
    authMsg(
      'Phone storage is full, and ' +
        n +
        (n === 1 ? ' change' : ' changes') +
        ' from the last account couldn’t be saved. Without closing Momentum, sign in to that account again to send ' +
        (n === 1 ? 'it.' : 'them.')
    );
}
/* Changes an older version left unsent (Store.oldQueue): asks whose they are, each time the app opens, until claimed. */
function offerOldChanges() {
  var n = Store.user ? Store.oldChanges() : 0;
  if (!n) return;
  confirmDialog(
    n +
      (n === 1 ? ' change' : ' changes') +
      ' made before the last update never reached the cloud. Add ' +
      (n === 1 ? 'it' : 'them') +
      ' to ' +
      (Store.user.email || 'this account') +
      '? Only say yes if nobody else has signed in on this phone. You can undo it in Undo & restore.',
    'Yes, add'
  ).then(function (ok) {
    if (ok) showToast(Store.claimOldQueue() ? 'Added.' : Store.unsavedMsg());
  });
}
function signedIn(user) {
  if (!user) return;
  if (pageUser && pageUser !== user.id) {
    changeAccount();
    return;
  }
  pageUser = user.id;
  Store.user = user;
  $('acct-email').textContent = user.email || '—';
  gate(null);
  Store.loadCache();
  if (!state.db) attach();
  else {
    Store.emit();
  }
  Store.pull().then(scheduleRender).then(pruneErrors).then(offerOldChanges);
  if (window.ErrorLog && !window.ErrorLog._on) {
    window.ErrorLog._on = 1;
    window.ErrorLog.setSender(function (batch) {
      if (!Store.user) throw new Error('Signed out'); // kept, and sent after the next sign-in
      batch.forEach(function (r) {
        DB.collection('errors').doc(r.id).set(r);
      });
    });
  }
}
function start() {
  if (!window.supabase) {
    gate('error', 'Couldn’t load the sign-in library. Check your connection and reopen the app.');
    return;
  }
  if (!Cfg.get()) {
    gate('setup');
    return;
  }
  if (!Store.init()) {
    gate('setup');
    return;
  }
  Store.client.auth.onAuthStateChange(function (ev, session) {
    // another account signed in, perhaps in another tab: this page stops saving at once
    var other = session && session.user && pageUser && session.user.id !== pageUser;
    if (other) Store.user = null;
    if (ev === 'PASSWORD_RECOVERY') {
      gate('auth');
      setAuthMode('newpass');
    } else if (ev === 'SIGNED_OUT') {
      Store.user = null;
      showSignIn();
    } else if (other) {
      // after this handler: the sign-in library mustn't be called from inside it
      setTimeout(function () {
        signedIn(session.user);
      }, 0);
    }
  });
  Store.client.auth
    .getSession()
    .then(function (r) {
      var s = r && r.data && r.data.session;
      if (s && !/type=recovery/.test(location.hash)) signedIn(s.user);
      else if (!s) {
        gate('auth');
        setAuthMode('signin');
      }
    })
    .catch(function () {
      gate('auth');
      setAuthMode('signin');
    });
}

// ---------- init ----------
$('food-date').value = todayStr();
$('ex-date').value = todayStr();
$('ex-duration').value = DEFAULT_SESSION_MIN;
$('food-meal').value = defaultMeal();
renderToday();
renderSuggestion();
renderExSetsRows();
renderAway();
setInterval(function () {
  if (state.ready && document.visibilityState === 'visible') {
    renderToday();
    renderMorning();
  }
}, 60000);
window.__mc = {goToTab: goToTab, renderMorning: renderMorning, amDue: amDue};
start();
