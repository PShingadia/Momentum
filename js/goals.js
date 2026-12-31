/* Momentum Coach · goals.js: Goals, away dates and trip foods, account, food search hookup.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- GOALS ----------
var formUnits = 'kg';
[
  'g-name',
  'g-type',
  'g-units',
  'g-current-weight',
  'g-target-weight',
  'g-height',
  'g-height-unit',
  'g-age',
  'g-sex',
  'g-calories',
  'g-protein',
  'g-carbs',
  'g-fat',
  'g-weekly-exercise',
  'g-notes',
  'g-eatback',
  'g-waist-unit',
  'g-coach-limit',
  'g-coach-speak'
].forEach(function (id) {
  $(id).addEventListener('input', function () {
    state.goalsFormTouched = true;
  });
});
['g-type', 'g-current-weight', 'g-height', 'g-height-unit', 'g-age', 'g-sex', 'g-eatback', 'g-calories'].forEach(
  function (id) {
    $(id).addEventListener('input', renderSuggestion);
  }
);
$('g-units').addEventListener('change', function () {
  var to = this.value;
  if (to === formUnits) return;
  ['g-current-weight', 'g-target-weight'].forEach(function (id) {
    var v = num($(id).value);
    if (v) $(id).value = (to === 'lb' ? v * 2.20462 : v / 2.20462).toFixed(1);
  });
  formUnits = to;
  $('g-cw-label').textContent = 'Current weight (' + to + ')';
  $('g-tw-label').textContent = 'Target weight (' + to + ')';
  renderSuggestion();
});
function formKg(id) {
  var v = num($(id).value);
  return formUnits === 'lb' ? v / 2.20462 : v;
}
/* eatOverride: work it out as if Add exercise calories were set to that (true or false) instead of the form's choice. */
function calcSuggestions(eatOverride) {
  var wkg = formKg('g-current-weight'),
    h = num($('g-height').value),
    age = num($('g-age').value);
  if (!wkg || !h || !age) return null;
  var hcm = $('g-height-unit').value === 'in' ? h * 2.54 : h,
    sex = $('g-sex').value,
    type = $('g-type').value;
  var bmr = sex === 'female' ? 10 * wkg + 6.25 * hcm - 5 * age - 161 : 10 * wkg + 6.25 * hcm - 5 * age + 5;
  var days = state.plan
    ? DAY_KEYS.filter(function (k) {
        return (state.plan[k] || []).length;
      }).length
    : null;
  // Exercise is counted once: either in the activity level (a fixed target), or added on the day you do it
  // (Add exercise calories), when maintenance is your everyday life without workouts.
  var eat = eatOverride == null ? num($('g-eatback').value) > 0 : eatOverride;
  var mult = eat ? 1.2 : days == null ? 1.375 : days <= 1 ? 1.2 : days <= 3 ? 1.375 : days <= 5 ? 1.55 : 1.725,
    maint = bmr * mult;
  var adj = {lose: -500, maintain: 0, recomp: 175, gain: 250, fitness: 0}[type] || 0,
    cal = maint + adj,
    perKg = type === 'maintain' || type === 'fitness' ? 1.8 : 2.2,
    prot = wkg * perKg,
    fat = (cal * 0.25) / 9;
  return {
    bmr: bmr,
    mult: mult,
    eat: eat,
    adj: adj,
    perKg: perKg,
    maint: maint,
    cal: cal,
    prot: prot,
    fat: fat,
    carbs: (cal - prot * 4 - fat * 9) / 4,
    days: days
  };
}
/* Exercise counted twice: Half or All chosen while the daily target is still close to one worked out with your
   training already in it. Says so, and how to put it right. */
function eatClash(s) {
  if (!s.eat) return '';
  var fixed = calcSuggestions(false),
    cur = num($('g-calories').value);
  if (!fixed || !cur || Math.abs(cur - fixed.cal) > Math.abs(cur - s.cal) || fixed.cal - s.cal < 150) return '';
  return (
    '<p class="hint warn-note">Your daily target of ' +
    Math.round(cur) +
    ' already includes your training, so adding exercise calories would count it twice. Either set Add exercise calories to <b>No</b>, or tap <b>Use these numbers</b> for ' +
    Math.round(s.cal) +
    ' kcal plus exercise on the day.</p>'
  );
}
var GOAL_ADJ_WHY = {
  lose: 'to lose weight: 500 kcal less a day, about 0.5 kg a week',
  maintain: 'to keep your weight: no change',
  recomp: 'to build muscle and stay lean: 175 kcal more a day',
  gain: 'to build muscle and gain: 250 kcal more a day',
  fitness: 'for general fitness: no change'
};
function renderSuggestion() {
  var s = calcSuggestions(),
    box = $('suggest-box');
  if (!s) {
    box.innerHTML =
      '<div class="hint" style="margin:0">Fill in weight, height and age for a calculated daily target.</div>';
    return;
  }
  var act = s.eat
    ? 'everyday life only (× 1.2), because your workouts are added on the day you do them'
    : s.days == null
      ? 'an assumed light activity level (× 1.375)'
      : 'your ' + s.days + ' training day' + (s.days === 1 ? '' : 's') + ' a week (× ' + s.mult + ')';
  var why =
    '<ol class="why-steps">' +
    '<li>Your body uses about <b>' +
    Math.round(s.bmr) +
    ' kcal</b> a day at rest, from your weight, height, age and sex.</li>' +
    '<li>Times ' +
    act +
    ' = <b>' +
    Math.round(s.maint) +
    ' kcal</b> to stay the same weight.</li>' +
    '<li>Your goal is ' +
    GOAL_ADJ_WHY[$('g-type').value] +
    ' = <b>' +
    Math.round(s.cal) +
    ' kcal</b>.</li>' +
    '<li>Protein ' +
    s.perKg +
    ' g per kg of your weight; fat a quarter of the calories; carbs the rest.</li></ol>';
  box.innerHTML =
    why +
    '<div class="suggest-row"><span>Estimated maintenance</span><b>' +
    Math.round(s.maint) +
    ' kcal</b></div><div class="suggest-row"><span>Suggested target</span><b>' +
    Math.round(s.cal) +
    ' kcal</b></div>' +
    '<div class="suggest-row"><span>Protein / fat / carbs</span><b>' +
    Math.round(s.prot) +
    'g / ' +
    Math.round(s.fat) +
    'g / ' +
    Math.round(s.carbs) +
    'g</b></div>' +
    '<div class="hint" style="margin:6px 0 10px">Based on ' +
    (s.eat
      ? 'everyday life, with exercise added on the day you do it'
      : s.days == null
        ? 'an assumed activity level'
        : s.days + ' training days a week') +
    '. Re-check every few weeks.</div>' +
    eatClash(s) +
    '<button type="button" class="btn primary block" id="apply-suggested">Use these numbers</button>';
  $('apply-suggested').addEventListener('click', function () {
    $('g-calories').value = Math.round(s.cal);
    $('g-protein').value = Math.round(s.prot);
    $('g-fat').value = Math.round(s.fat);
    $('g-carbs').value = Math.round(s.carbs);
    state.goalsFormTouched = true;
  });
}
function populateGoalsForm(g) {
  formUnits = g.units || 'kg';
  var d = function (kg) {
    return kg ? (formUnits === 'lb' ? kg * 2.20462 : kg).toFixed(1).replace(/\.0$/, '') : '';
  };
  $('g-name').value = g.name || '';
  $('g-type').value = g.goalType || 'maintain';
  $('g-units').value = formUnits;
  $('g-cw-label').textContent = 'Current weight (' + formUnits + ')';
  $('g-tw-label').textContent = 'Target weight (' + formUnits + ')';
  $('g-current-weight').value = d(num(g.currentWeight));
  $('g-target-weight').value = d(num(g.targetWeight));
  $('g-height').value = g.height || '';
  $('g-height-unit').value = g.heightUnit || 'cm';
  $('g-waist-unit').value = g.waistUnit === 'cm' ? 'cm' : 'in';
  $('g-age').value = g.age || '';
  $('g-sex').value = g.sex || 'male';
  $('g-calories').value = g.targetCalories || '';
  $('g-protein').value = g.targetProtein || '';
  $('g-carbs').value = g.targetCarbs || '';
  $('g-fat').value = g.targetFat || '';
  $('g-weekly-exercise').value = g.weeklyExerciseGoal || '';
  $('g-notes').value = g.notes || '';
  $('g-eatback').value = String(num(g.eatBack));
  $('g-coach-limit').value = String(num(g.coachLimit) || 10);
  $('g-coach-speak').value = g.coachSpeak ? '1' : '0';
  renderSuggestion();
}
$('goals-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var keep = function (id, old) {
    var v = formKg(id);
    return old && Math.abs(v - num(old)) < 0.06 ? num(old) : +v.toFixed(2);
  };
  var cur = keep('g-current-weight', state.goals && state.goals.currentWeight);
  DB.doc('goals/current').set({
    name: $('g-name').value.trim(),
    goalType: $('g-type').value,
    units: formUnits,
    currentWeight: cur,
    targetWeight: keep('g-target-weight', state.goals && state.goals.targetWeight),
    startWeight: (state.goals && num(state.goals.startWeight)) || cur,
    lastAdjustWeek: (state.goals && state.goals.lastAdjustWeek) || '',
    height: num($('g-height').value),
    heightUnit: $('g-height-unit').value,
    waistUnit: $('g-waist-unit').value,
    age: num($('g-age').value),
    sex: $('g-sex').value,
    targetCalories: num($('g-calories').value),
    targetProtein: num($('g-protein').value),
    targetCarbs: num($('g-carbs').value),
    targetFat: num($('g-fat').value),
    weeklyExerciseGoal: num($('g-weekly-exercise').value),
    eatBack: num($('g-eatback').value),
    coachLimit: num($('g-coach-limit').value) || 10,
    coachSpeak: $('g-coach-speak').value === '1',
    notes: $('g-notes').value.trim(),
    updatedAt: new Date().toISOString()
  });
  state.goalsFormTouched = false;
  showToast('Goals saved.');
});

// ---------- away / holidays ----------
var awayCard = document.createElement('div');
awayCard.className = 'card';
awayCard.id = 'away-card';
$('view-goals').insertBefore(awayCard, $('account-card'));
function renderPacksHtml() {
  var ids = Object.keys(state.foodpacks || {}),
    t = todayStr();
  return (
    '<h3 style="margin:22px 0 4px">Trip foods</h3><p class="subhead">Local foods and hotel breakfasts with typical calories and macros. They show when you search in Add food (tagged) around your trip dates. Ask the coach, e.g. “Add Polish foods for my trip 12–19 Dec”.</p>' +
    (ids.length
      ? ids
          .map(function (id) {
            var p = state.foodpacks[id],
              when =
                p.from || p.to
                  ? shortDate(p.from || p.to) + ' – ' + shortDate(p.to || p.from)
                  : 'No dates: always shown';
            var st = packActive(p, t)
              ? ' · showing now'
              : p.from && p.from > t
                ? ' · shows from ' + shortDate(addDays(p.from, -1))
                : ' · trip over';
            return (
              '<div class="swipe"><button type="button" class="swipe-del" data-del-pack="' +
              escapeHtml(id) +
              '" tabindex="-1">Delete</button><div class="acct-row swipe-row"><div>' +
              escapeHtml(p.name || 'Trip') +
              ' · ' +
              (p.items || []).length +
              ' foods<small>' +
              when +
              st +
              '</small></div></div></div>'
            );
          })
          .join('')
      : '<div class="loading-note" style="text-align:left">No trip foods yet.</div>')
  );
}
function renderAway() {
  var list = Object.keys(state.away)
    .map(function (id) {
      return Object.assign({id: id}, state.away[id]);
    })
    .sort(function (a, b) {
      return a.from < b.from ? -1 : 1;
    })
    .filter(function (a) {
      return a.to >= addDays(todayStr(), -30);
    });
  awayCard.innerHTML =
    '<h2>Away &amp; holidays</h2><p class="subhead">Pauses your automatic meals and routine sessions for these dates.</p>' +
    (list.length
      ? list
          .map(function (a) {
            return (
              '<div class="swipe"><button type="button" class="swipe-del" data-del-away="' +
              escapeHtml(a.id) +
              '" tabindex="-1">Delete</button><div class="acct-row swipe-row"><div>' +
              escapeHtml(a.label || 'Away') +
              '<small>' +
              shortDate(a.from) +
              ' – ' +
              shortDate(a.to) +
              '</small></div></div></div>'
            );
          })
          .join('')
      : '') +
    '<div class="row2 field" style="margin-top:10px"><div><label for="away-from">From</label><input type="date" id="away-from" value="' +
    todayStr() +
    '"></div><div><label for="away-to">To</label><input type="date" id="away-to" value="' +
    addDays(todayStr(), 6) +
    '"></div></div>' +
    '<div class="field"><label for="away-label">Label</label><input type="text" id="away-label" placeholder="e.g. Holiday in Spain"></div><button type="button" class="btn block" id="away-add">Add away dates</button>' +
    renderPacksHtml();
}
awayCard.addEventListener('click', function (e) {
  if (e.target.closest('#away-add')) {
    var f = $('away-from').value,
      t = $('away-to').value;
    if (!f || !t || t < f) {
      showToast('Choose a start and end date.');
      return;
    }
    DB.collection('away').add({from: f, to: t, label: $('away-label').value.trim()});
    showToast('Away dates added. Automatic meals and sessions are paused.');
    return;
  }
  var d = e.target.closest('[data-del-away]');
  if (d) {
    var aw = state.away[d.dataset.delAway] || {},
      aid = d.dataset.delAway;
    confirmDialog(
      'Delete away dates' +
        (aw.from ? ' ' + shortDate(aw.from) + ' – ' + shortDate(aw.to) : '') +
        '? Automatic meals and sessions start again on those days.',
      'Delete'
    ).then(function (ok) {
      if (ok) {
        DB.collection('away').doc(aid).delete();
        showToast('Away dates deleted.');
      }
    });
  }
  var dp = e.target.closest('[data-del-pack]');
  if (dp) {
    var pid = dp.dataset.delPack,
      pk = state.foodpacks[pid];
    if (!pk) return;
    confirmDialog(
      'Remove ' + (pk.name || 'trip') + ' foods from Find a food? Anything you already logged stays in your diary.',
      'Remove'
    ).then(function (ok) {
      if (ok) {
        DB.collection('foodpacks').doc(pid).delete();
        showToast((pk.name || 'Trip') + ' foods removed.');
      }
    });
  }
});

// ---------- account ----------
function shareOrDownload(name, text, type) {
  var file;
  try {
    file = new File([text], name, {type: type});
  } catch (e) {}
  if (file && navigator.canShare && navigator.canShare({files: [file]}))
    return navigator.share({files: [file], title: name}).catch(function () {});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type: type}));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
$('backup-btn').addEventListener('click', function () {
  shareOrDownload('momentum-backup-' + todayStr() + '.json', JSON.stringify(Store.exportAll()), 'application/json');
});
$('import-btn').addEventListener('click', function () {
  $('import-file').click();
});
$('import-file').addEventListener('change', function () {
  var f = this.files && this.files[0];
  if (!f) return;
  var input = this;
  f.text()
    .then(function (t) {
      var o = JSON.parse(t),
        n = Object.keys((o && o.docs) || {}).reduce(function (s, c) {
          return s + (c === 'changes' ? 0 : Object.keys(o.docs[c] || {}).length);
        }, 0);
      return confirmDialog(
        'Import ' +
          n +
          ' item' +
          (n === 1 ? '' : 's') +
          ' from this backup? Anything in it replaces what’s in the app now. You can undo it in Undo & restore.',
        'Import'
      ).then(function (ok) {
        if (!ok) throw new Error('Import cancelled.');
        return Store.importAll(o);
      });
    })
    .then(function (n) {
      showToast('Imported ' + n + ' items. Welcome back!');
      goToTab('today');
    })
    .catch(function (err) {
      showToast(err && err.message ? err.message : 'Couldn’t read that file.');
    })
    .then(function () {
      input.value = '';
    });
});
$('sync-now').addEventListener('click', function () {
  var ask = !Store.maySend() && Store.queue().length;
  (ask
    ? confirmDialog(
        'Is this the only Momentum tab open? With another one open, an older change could replace a newer one.',
        'Yes, send'
      )
    : Promise.resolve(false)
  ).then(function (alone) {
    if (alone) Store.onlyTab = true;
    Store.pull().then(function () {
      showToast(Store.status === 'synced' ? 'Up to date.' : Store.statusMsg || 'Sync attempted.');
    });
  });
});
/* Signs out and starts the app afresh. Unsent changes wait on the phone for the next sign-in to this account; any the
   phone couldn't store would be lost, so it asks first. `before` runs once that's agreed. */
function signOut(before) {
  var n = Store.unsaved(),
    asked = n
      ? confirmDialog(
          'Phone storage is full, and ' +
            n +
            (n === 1 ? ' change hasn’t' : ' changes haven’t') +
            ' been saved. Signing out now loses ' +
            (n === 1 ? 'it' : 'them') +
            '. To keep what you added or edited, cancel and tap Back up data first, ' +
            'then import it into this same account. ' +
            'A backup can’t keep deletions: you’d need to delete those again.',
          'Sign out and lose ' + (n === 1 ? 'it' : 'them')
        )
      : Promise.resolve(true);
  asked.then(function (ok) {
    if (!ok) return;
    if (before) before();
    Store.client.auth.signOut().then(function () {
      location.reload();
    });
  });
}
$('signout-btn').addEventListener('click', function () {
  signOut();
});
$('reset-config-btn').addEventListener('click', function () {
  var b = this;
  if (!b.dataset.sure) {
    b.dataset.sure = 1;
    b.textContent = 'Tap again to confirm';
    return;
  }
  signOut(Cfg.clear);
});
$('sync-pill').addEventListener('click', function () {
  goToTab('goals');
  setTimeout(function () {
    $('account-card').scrollIntoView({behavior: 'smooth'});
  }, 50);
});
var lastStatus = '';
Store.onStatus(function (s, msg) {
  var t = {synced: 'Saved', syncing: 'Syncing', offline: 'Offline', error: 'Sync issue', idle: 'Saved'}[s] || 'Saved';
  $('sync-pill').className = 'sync ' + s;
  $('sync-text').textContent = t;
  $('acct-sync').textContent =
    s === 'synced'
      ? 'Everything saved to the cloud.'
      : s === 'syncing'
        ? 'Syncing…'
        : s === 'offline'
          ? 'Offline. ' + (msg || 'Changes will sync later.')
          : s === 'error'
            ? msg
            : '—';
  if (s === 'error' && lastStatus !== 'error')
    showToast(msg || 'Couldn’t save to the cloud. Your entries are safe on this phone; tap Sync now later.');
  lastStatus = s;
});

// ---------- food search hookup ----------
if (window.FoodSearch)
  window.FoodSearch.init({
    getDate: function () {
      return state.foodDate;
    },
    getMeal: defaultMeal,
    toast: showToast,
    onAdd: function (entry, fav) {
      DB.collection('food')
        .add(entry)
        .then(function (r) {
          showToast(entry.description + ' added.', function () {
            DB.collection('food').doc(r.id).delete();
          });
        });
      if (fav)
        saveFavourite({
          name: entry.description,
          servingLabel: entry.servingLabel,
          calories: entry.calories,
          protein: entry.protein,
          carbs: entry.carbs,
          fat: entry.fat
        });
      state.foodDate = entry.date;
      renderFood();
    }
  });

// ---------- app problems (errors caught on the phone, from Momentum and Milestone) ----------
function errorList() {
  var m = {};
  Object.keys(Store.cache.errors || {}).forEach(function (id) {
    var r = Store.cache.errors[id];
    if (r && r.message) m[id] = r;
  });
  (window.ErrorLog ? window.ErrorLog.list() : []).forEach(function (r) {
    if (r && r.id && !m[r.id]) m[r.id] = r;
  });
  return Object.keys(m)
    .map(function (k) {
      return m[k];
    })
    .sort(function (a, b) {
      return a.at < b.at ? 1 : -1;
    });
}
/* Phone storage: everything this app keeps in the phone's small store (localStorage, about 5 MB on an iPhone), as
   {mb, pct}. Text is counted at 2 bytes a character, so the figure errs on the full side. Worked out at most every
   10 minutes, when a screen that shows it is drawn (nothing runs on its own). At STORE_WARN Today flags it, so the
   phone copy can be moved to the larger store (IndexedDB) long before it fills. */
var STORE_MAX = 5 * 1024 * 1024,
  STORE_WARN = 0.5,
  STORE = {at: 0, v: null};
function phoneStore() {
  if (STORE.v && Date.now() - STORE.at < 600e3) return STORE.v;
  var n = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i) || ''; // none, if another tab has just removed one
      n += (k.length + (localStorage.getItem(k) || '').length) * 2;
    }
  } catch (e) {}
  STORE.at = Date.now();
  STORE.v = {mb: n / 1048576, pct: n / STORE_MAX};
  return STORE.v;
}
function renderStore() {
  var s = phoneStore();
  $('store-sum').textContent =
    (s.mb < 0.1 ? 'Under 0.1' : s.mb.toFixed(1)) +
    ' MB of about 5 MB (' +
    Math.round(s.pct * 100) +
    '%)' +
    (s.pct >= STORE_WARN ? '. Over half full: time to move Momentum to the phone’s larger store.' : '');
}
function renderErrors() {
  var list = errorList(),
    wk = list.filter(function (r) {
      return r.at >= addDays(todayStr(), -7);
    }).length;
  $('err-sum').textContent = list.length
    ? list.length + ' recorded' + (wk ? ' · ' + wk + ' this week' : ' · none this week')
    : 'None recorded. Everything’s running smoothly.';
  $('err-view').hidden = !list.length;
  var box = $('err-list');
  if (box.hidden) return;
  box.innerHTML =
    list
      .slice(0, 15)
      .map(function (r) {
        return (
          '<div class="err-row"><b>' +
          escapeHtml(r.app === 'milestone' ? 'Milestone' : 'Momentum') +
          ' · ' +
          escapeHtml(
            new Date(r.at).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})
          ) +
          '</b><span>' +
          escapeHtml(r.message) +
          '</span>' +
          (r.source || r.page
            ? '<small>' + escapeHtml([r.source, r.page].filter(Boolean).join(' · ')) + '</small>'
            : '') +
          '</div>'
        );
      })
      .join('') +
    '<div class="btn-row" style="margin-top:8px"><button type="button" class="btn small" id="err-copy">Copy for Claude</button><button type="button" class="btn small danger" id="err-clear">Clear all</button></div>';
}
function pruneErrors() {
  var cut = addDays(todayStr(), -30);
  Object.keys(Store.cache.errors || {}).forEach(function (id) {
    var r = Store.cache.errors[id];
    if (r && r.at && r.at.slice(0, 10) < cut) DB.collection('errors').doc(id).delete();
  });
}
document.addEventListener('click', function (e) {
  if (e.target.closest('#err-view')) {
    var b = $('err-list');
    b.hidden = !b.hidden;
    $('err-view').textContent = b.hidden ? 'View' : 'Hide';
    renderErrors();
    return;
  }
  if (e.target.closest('#err-copy')) {
    var t =
      'App problems from my phone:\n' +
      errorList()
        .slice(0, 15)
        .map(function (r) {
          return (
            '- ' +
            r.at +
            ' ' +
            r.app +
            ' v' +
            (r.version || '') +
            ': ' +
            r.message +
            (r.source ? ' @ ' + r.source : '') +
            (r.page ? ' [' + r.page + ']' : '') +
            (r.stack ? '\n    ' + r.stack.split('\n').slice(0, 3).join(' | ') : '')
          );
        })
        .join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject())
      .then(function () {
        showToast('Copied. Paste it into your chat with Claude.');
      })
      .catch(function () {
        showToast('Couldn’t copy; take a screenshot instead.');
      });
    return;
  }
  if (e.target.closest('#err-clear')) {
    confirmDialog('Clear the list of app problems?', 'Clear').then(function (ok) {
      if (!ok) return;
      Object.keys(Store.cache.errors || {}).forEach(function (id) {
        DB.collection('errors').doc(id).delete();
      });
      if (window.ErrorLog) window.ErrorLog.clear();
      renderErrors();
      showToast('Cleared.');
    });
  }
});

// ---------- Undo & restore (top of ⚙ Goals & settings): undo anything from the last 30 days (history kept by db.js) ----------
var CHANGE_NAMES = {
  food: 'food',
  exercise: 'session',
  weighins: 'weigh-in',
  meals: 'saved meal',
  foods: 'favourite',
  goals: 'goals',
  plan: 'weekly routine',
  away: 'away dates',
  foodpacks: 'trip foods',
  skips: ''
};
function describeChange(e) {
  var d = e.after || e.before || {},
    day = d.date ? ' (' + shortDate(d.date) + ')' : '';
  if (e.col === 'skips') {
    var what =
      d.type ||
      (d.kind === 'meal'
        ? (state.meals[d.key] || {}).name || 'automatic meal'
        : d.kind === 'item'
          ? 'automatic meal item'
          : 'session');
    return (e.after ? 'Removed ' : 'Brought back ') + what.toLowerCase() + ' on ' + shortDate(d.date);
  }
  if (e.col === 'goals') return 'Changed goals';
  if (e.col === 'plan') return 'Changed weekly routine';
  var name = d.name || d.description || d.type || d.label || (e.col === 'weighins' ? 'weigh-in' + day : ''),
    kind = CHANGE_NAMES[e.col] || e.col;
  return (
    (!e.before ? 'Added ' : !e.after ? 'Deleted ' : 'Changed ') +
    (e.col === 'weighins' ? name : kind + ': ' + name + (e.col === 'food' || e.col === 'exercise' ? day : ''))
  );
}
function changeWhen(at) {
  var d = new Date(at),
    ds = formatDate(d),
    t = d.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  return (
    (ds === todayStr()
      ? 'Today'
      : ds === addDays(todayStr(), -1)
        ? 'Yesterday'
        : d.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'})) +
    ' ' +
    t
  );
}
function renderChanges() {
  var el = $('changes-list');
  if (!el) return;
  var gs = Store.changeGroups().slice(0, 25);
  if (!gs.length) {
    el.innerHTML = '<div class="hint">No changes yet.</div>';
    return;
  }
  var last = Store.lastGroup();
  el.innerHTML =
    (last
      ? '<button type="button" class="btn block" data-undo-group="' +
        last.group +
        '" style="margin-bottom:6px">Undo last change</button>'
      : '') +
    gs
      .map(function (g) {
        var first = describeChange(g.entries[0]),
          more = g.entries.length - 1;
        return (
          '<div class="chg-row' +
          (g.undone ? ' undone' : '') +
          '"><div class="t">' +
          escapeHtml(first) +
          (more ? ' and ' + more + ' more' : '') +
          '<small>' +
          changeWhen(g.at) +
          (g.undone ? ' · undone' : '') +
          '</small></div>' +
          (g.undone
            ? ''
            : '<button type="button" class="btn small" data-undo-group="' +
              g.group +
              '">' +
              (g.entries[0].after ? 'Undo' : 'Restore') +
              '</button>') +
          '</div>'
        );
      })
      .join('');
}
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-undo-group]');
  if (!b) return;
  var g = Store.changeGroups().filter(function (x) {
    return x.group === b.dataset.undoGroup;
  })[0];
  if (!g) return;
  var what = describeChange(g.entries[0]) + (g.entries.length > 1 ? ' and ' + (g.entries.length - 1) + ' more' : '');
  confirmDialog(
    'Undo “' + what + '”? It goes back to how it was before ' + changeWhen(g.at).replace(/^Today /, '') + '.',
    'Undo'
  ).then(function (ok) {
    if (ok) {
      Store.undoGroup(g.group);
      $('toast-undo').style.display = 'none';
      showToast('Undone: ' + what + '.');
    }
  });
});
