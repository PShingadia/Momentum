/* Momentum Coach · meals.js: Saved meals: the list (one card per meal: Log or Skip today, and Edit), the editor
   (name, Repeats schedule, items picked from food search with an amount, Delete meal), and Save as a meal from a day's
   log. Schedules and their history are in core.js (mealOn, runsOn). The app's scripts share one global scope; load
   order is set in index.html (core first, main last). */
'use strict';

// ---------- Repeats: the schedule choices ----------
var WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];
var DAY_NAMES = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday'
};
function ordinal(n) {
  return (
    n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')
  );
}
/* what a schedule is, as the editor shows it: { kind: none|day|weekdays|week|month, day, date } */
function repeatOf(auto) {
  var t = todayStr(),
    r = {kind: 'none', day: DAY_KEYS[weekdayMon0(t)], date: parseDateStr(t).getDate()};
  if (!auto) return r;
  if (auto.monthDay) {
    r.kind = 'month';
    r.date = auto.monthDay;
    return r;
  }
  var d = auto.days || [];
  if (d.length === 7) r.kind = 'day';
  else if (
    d.length === 5 &&
    WEEKDAYS.every(function (k) {
      return d.indexOf(k) >= 0;
    })
  )
    r.kind = 'weekdays';
  else if (d.length) {
    r.kind = 'week';
    r.day = d[0];
  }
  return r;
}
function autoFromRepeat(r, start) {
  if (r.kind === 'day') return {days: DAY_KEYS.slice(), start: start};
  if (r.kind === 'weekdays') return {days: WEEKDAYS.slice(), start: start};
  if (r.kind === 'week') return {days: [r.day], start: start};
  if (r.kind === 'month') return {monthDay: +r.date, start: start};
  return null;
}
function repeatLabel(auto) {
  var r = repeatOf(auto);
  return {
    none: 'Log when you have it',
    day: 'Every day',
    weekdays: 'Weekdays',
    week: 'Every ' + DAY_NAMES[r.day],
    month: 'Monthly on the ' + ordinal(r.date)
  }[r.kind];
}

// ---------- the list ----------
function mealTotals(items) {
  return items.reduce(
    function (t, it) {
      t.cal += num(it.calories);
      t.p += num(it.protein);
      t.c += num(it.carbs);
      t.f += num(it.fat);
      return t;
    },
    {cal: 0, p: 0, c: 0, f: 0}
  );
}
function dayWord(d) {
  return d === todayStr() ? 'today' : shortDate(d);
}
function renderSavedMeals() {
  var el = $('saved-meals-list');
  if (!el) return;
  var d = state.foodDate,
    ids = Object.keys(state.meals);
  var h =
    '<div class="meals-head"><h3>Saved meals</h3><p class="hint">Log a set of foods in one tap, or let a meal log itself on a schedule.</p></div>';
  if (!ids.length)
    h += '<p class="hint">No saved meals yet. Make one below, or use <b>Save as a meal</b> on a day you’ve logged.</p>';
  h += ids
    .map(function (id) {
      var m = state.meals[id],
        items = m.items || [],
        t = mealTotals(items),
        auto = isAutoMeal(m),
        runs = auto && runsOn(m.auto, d) && !isAway(d),
        skipped = runs && isSkipped('meal', d, id);
      var logged =
          !runs &&
          foodOn(d).some(function (f) {
            return f.fromMeal === id;
          }),
        groups = {};
      items.forEach(function (it) {
        var k = it.meal || 'breakfast';
        (groups[k] = groups[k] || []).push(it.description.replace(/\s*\(.*\)$/, '').split(',')[0]);
      });
      var action = runs
        ? skipped
          ? '<button type="button" class="btn" data-meal-unskip="' +
            escapeHtml(id) +
            '">Bring back ' +
            dayWord(d) +
            '</button>'
          : '<button type="button" class="btn" data-meal-skip="' + escapeHtml(id) + '">Skip ' + dayWord(d) + '</button>'
        : '<button type="button" class="btn' +
          (logged ? '' : ' primary') +
          '" data-meal-log="' +
          escapeHtml(id) +
          '">' +
          (logged ? 'Logged ✓' : 'Log ' + dayWord(d)) +
          '</button>';
      return (
        '<article class="meal-card' +
        (MEAL_ED && MEAL_ED.id === id ? ' editing' : '') +
        '" data-meal-card="' +
        escapeHtml(id) +
        '">' +
        '<div class="mc-top"><div class="mc-t"><b>' +
        escapeHtml(m.name) +
        '</b><small>' +
        items.length +
        ' item' +
        (items.length === 1 ? '' : 's') +
        ' · ' +
        Math.round(t.cal) +
        ' kcal · ' +
        Math.round(t.p) +
        'P ' +
        Math.round(t.c) +
        'C ' +
        Math.round(t.f) +
        'F</small></div>' +
        '<span class="mc-rep' +
        (auto ? ' on' : '') +
        '">' +
        escapeHtml(repeatLabel(m.auto)) +
        '</span></div>' +
        '<p class="mc-items">' +
        MEALS.filter(function (k) {
          return groups[k];
        })
          .map(function (k) {
            return '<b>' + MEAL_LABELS[k] + ':</b> ' + escapeHtml(groups[k].join(', '));
          })
          .join(' · ') +
        '</p>' +
        (skipped
          ? '<p class="mc-note">Skipped ' + dayWord(d) + '.</p>'
          : isAway(d) && auto
            ? '<p class="mc-note">Paused while you’re away. Tap Log if you had it.</p>'
            : '') +
        '<div class="mc-btns">' +
        action +
        '<button type="button" class="btn" data-meal-edit="' +
        escapeHtml(id) +
        '">Edit</button></div>' +
        (MEAL_ED && MEAL_ED.id === id ? '<div id="meal-ed-slot"></div>' : '') +
        '</article>'
      );
    })
    .join('');
  h +=
    MEAL_ED && !MEAL_ED.id
      ? '<div id="meal-ed-slot"></div>'
      : '<button type="button" class="btn block new-meal" data-meal-new>+ New meal</button>';
  el.innerHTML = h;
  if (MEAL_ED) renderMealEditor();
}
function logMeal(id) {
  var m = state.meals[id],
    d = state.foodDate,
    now = new Date().toISOString(),
    ids = [];
  Promise.all(
    (m.items || []).map(function (it) {
      return DB.collection('food').add({
        date: d,
        meal: it.meal || 'breakfast',
        description: it.description,
        calories: num(it.calories),
        protein: num(it.protein),
        carbs: num(it.carbs),
        fat: num(it.fat),
        fromMeal: id,
        loggedAt: now
      });
    })
  ).then(function (refs) {
    refs.forEach(function (r) {
      ids.push(r.id);
    });
  });
  showToast(m.name + ' logged for ' + dayWord(d) + '.', function () {
    ids.forEach(function (x) {
      DB.collection('food').doc(x).delete();
    });
  });
}
$('saved-meals-list').addEventListener('click', function (e) {
  var b;
  if ((b = e.target.closest('[data-meal-log]'))) {
    var id = b.dataset.mealLog,
      m = state.meals[id];
    if (!m) return;
    if (
      foodOn(state.foodDate).some(function (f) {
        return f.fromMeal === id;
      })
    )
      confirmDialog(m.name + ' is already logged for ' + dayWord(state.foodDate) + '. Log it again?', 'Log again').then(
        function (ok) {
          if (ok) logMeal(id);
        }
      );
    else logMeal(id);
    return;
  }
  if ((b = e.target.closest('[data-meal-skip]'))) {
    var sid = b.dataset.mealSkip,
      d = state.foodDate,
      nm = (state.meals[sid] || {}).name || 'this meal';
    confirmDialog('Skip ' + nm.toLowerCase() + ' ' + dayWord(d) + '?', 'Skip').then(function (ok) {
      if (ok) {
        addSkip('meal', d, sid);
        showToast('Skipped ' + dayWord(d) + '.', function () {
          removeSkip('meal', d, sid);
        });
      }
    });
    return;
  }
  if ((b = e.target.closest('[data-meal-unskip]'))) {
    removeSkip('meal', state.foodDate, b.dataset.mealUnskip);
    showToast('Back on ' + dayWord(state.foodDate) + '.');
    return;
  }
  if ((b = e.target.closest('[data-meal-edit]'))) {
    openMealEditor(b.dataset.mealEdit);
    return;
  }
  if (e.target.closest('[data-meal-new]')) {
    openMealEditor(null);
    return;
  }
});

// ---------- the editor ----------
/* MEAL_ED: the meal being edited (id null = new): name, items, repeat, the open item, and the food being added */
var MEAL_ED = null;
function openMealEditor(id) {
  var m = id ? state.meals[id] : null;
  MEAL_ED = {
    id: id,
    name: m ? m.name : '',
    items: m
      ? (m.items || []).map(function (it) {
          return Object.assign({}, it);
        })
      : [],
    repeat: repeatOf(m ? m.auto : null),
    open: -1,
    q: '',
    list: [],
    pick: null,
    adjust: false,
    busy: false
  };
  showMeals(true);
  renderSavedMeals();
  setTimeout(function () {
    var s = $('meal-ed-slot');
    if (s) s.scrollIntoView({behavior: 'smooth', block: 'start'});
    if (!id && $('me-name')) $('me-name').focus();
  }, 60);
}
function closeMealEditor() {
  MEAL_ED = null;
  renderSavedMeals();
}
function renderMealEditor() {
  var slot = $('meal-ed-slot'),
    E = MEAL_ED;
  if (!slot || !E) return;
  var r = E.repeat,
    groups = {};
  E.items.forEach(function (it, i) {
    (groups[it.meal || 'breakfast'] = groups[it.meal || 'breakfast'] || []).push(i);
  });
  var itemsHtml =
    MEALS.filter(function (k) {
      return groups[k];
    })
      .map(function (k) {
        var kc = groups[k].reduce(function (s, i) {
          return s + num(E.items[i].calories);
        }, 0);
        return (
          '<div class="me-group">' +
          MEAL_LABELS[k] +
          ' · ' +
          Math.round(kc) +
          ' kcal</div>' +
          groups[k]
            .map(function (i) {
              var it = E.items[i];
              var row =
                '<button type="button" class="me-item" data-me-open="' +
                i +
                '"><span>' +
                escapeHtml(it.description) +
                '<small>' +
                Math.round(num(it.protein)) +
                'P · ' +
                Math.round(num(it.carbs)) +
                'C · ' +
                Math.round(num(it.fat)) +
                'F</small></span><span>' +
                Math.round(num(it.calories)) +
                '</span></button>';
              if (E.open !== i) return row;
              return (
                row +
                '<div class="me-fix">' +
                numbersHtml(it, 'it') +
                '<div class="row2"><select aria-label="Meal" data-it="meal">' +
                mealOptions(it.meal) +
                '</select><button type="button" class="btn danger" data-me-remove="' +
                i +
                '">Remove item</button></div></div>'
              );
            })
            .join('')
        );
      })
      .join('') || '<p class="hint" style="margin:0">No items yet: add one below.</p>';
  var p = E.pick,
    pickHtml = '';
  if (p) {
    var t = scaled(p);
    pickHtml =
      '<div class="me-pick"><div class="me-pick-h"><b>' +
      escapeHtml(p.name) +
      '</b><button type="button" class="btn small" data-me-unpick>Change</button></div>' +
      '<div class="me-lbl">How much' +
      (p.portion ? ' <small>(1 = ' + escapeHtml(p.portion) + ')</small>' : '') +
      '</div><div class="me-amt">' +
      [0.5, 1, 1.5, 2]
        .map(function (x) {
          return (
            '<button type="button" class="' +
            (p.mult === x ? 'on' : '') +
            '" data-me-amt="' +
            x +
            '">' +
            (x === 0.5 ? '½' : x === 1.5 ? '1½' : x) +
            '</button>'
          );
        })
        .join('') +
      '<input type="number" inputmode="decimal" step="0.25" min="0" aria-label="Other amount" placeholder="Other" data-me-mult value="' +
      ([0.5, 1, 1.5, 2].indexOf(p.mult) < 0 ? p.mult : '') +
      '"></div>' +
      '<div class="me-sum"><span><b>' +
      Math.round(t.calories) +
      '</b> kcal · ' +
      Math.round(t.protein) +
      'P · ' +
      Math.round(t.carbs) +
      'C · ' +
      Math.round(t.fat) +
      'F</span><select aria-label="Meal" data-me-pmeal>' +
      mealOptions(p.meal) +
      '</select></div>' +
      (E.adjust
        ? numbersHtml(t, 'pk')
        : '<button type="button" class="me-adjust" data-me-adjust>Adjust numbers</button>') +
      '<button type="button" class="btn primary block" data-me-add>Add to meal</button></div>';
  }
  slot.innerHTML =
    '<form class="meal-ed" id="meal-ed" autocomplete="off">' +
    '<div class="me-head"><h3>' +
    (E.id ? 'Editing ' + escapeHtml((state.meals[E.id] || {}).name || 'meal') : 'New meal') +
    '</h3><button type="button" class="sheet-close" data-me-close aria-label="Close without saving">×</button></div>' +
    '<div class="field"><label for="me-name">Meal name</label><input type="text" id="me-name" value="' +
    escapeHtml(E.name) +
    '" placeholder="e.g. Usual breakfast"></div>' +
    '<div class="field"><label for="me-rep">Repeats</label><select id="me-rep">' +
    [
      ['none', 'Not automatic: I’ll log it'],
      ['day', 'Every day'],
      ['weekdays', 'Weekdays (Mon–Fri)'],
      ['week', 'Every week'],
      ['month', 'Every month']
    ]
      .map(function (o) {
        return '<option value="' + o[0] + '"' + (r.kind === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      })
      .join('') +
    '</select>' +
    (r.kind === 'week'
      ? '<select id="me-rep-day" aria-label="Which day">' +
        DAY_KEYS.map(function (k) {
          return '<option value="' + k + '"' + (r.day === k ? ' selected' : '') + '>on ' + DAY_NAMES[k] + '</option>';
        }).join('') +
        '</select>'
      : '') +
    (r.kind === 'month'
      ? '<select id="me-rep-date" aria-label="Which date">' +
        Array.apply(null, Array(31))
          .map(function (_, i) {
            return (
              '<option value="' +
              (i + 1) +
              '"' +
              (+r.date === i + 1 ? ' selected' : '') +
              '>on the ' +
              ordinal(i + 1) +
              '</option>'
            );
          })
          .join('') +
        '</select>'
      : '') +
    (E.id && isAutoMeal(state.meals[E.id])
      ? '<p class="hint" style="margin:6px 0 0">Changes apply from today. Past days keep what they had.</p>'
      : r.kind === 'month' && r.date > 28
        ? '<p class="hint" style="margin:6px 0 0">In shorter months it logs on the last day.</p>'
        : '') +
    '</div>' +
    '<div class="me-lbl">Items</div><div class="me-items">' +
    itemsHtml +
    '</div>' +
    '<div class="me-add"><div class="me-lbl">Add an item</div>' +
    (p
      ? pickHtml
      : '<div class="find-in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="text" id="me-q" placeholder="Find a food, e.g. banana" value="' +
        escapeHtml(E.q) +
        '" enterkeyhint="search" aria-label="Find a food to add"></div>' +
        '<div class="me-sugg" id="me-sugg">' +
        suggHtml() +
        '</div>') +
    '</div>' +
    '<button type="submit" class="btn primary block">' +
    (E.id ? 'Save changes' : 'Save meal') +
    '</button>' +
    (E.id ? '<button type="button" class="btn block me-del" data-me-delete>Delete meal</button>' : '') +
    '</form>';
}
function mealOptions(sel) {
  return MEALS.map(function (k) {
    return (
      '<option value="' + k + '"' + ((sel || 'breakfast') === k ? ' selected' : '') + '>' + MEAL_LABELS[k] + '</option>'
    );
  }).join('');
}
function numbersHtml(o, key) {
  return (
    '<div class="me-nums">' +
    [
      ['calories', 'kcal'],
      ['protein', 'Protein'],
      ['carbs', 'Carbs'],
      ['fat', 'Fat']
    ]
      .map(function (f) {
        return (
          '<label><span>' +
          f[1] +
          '</span><input type="number" inputmode="numeric" min="0" data-' +
          key +
          '="' +
          f[0] +
          '" value="' +
          Math.round(num(o[f[0]])) +
          '"></label>'
        );
      })
      .join('') +
    '</div>'
  );
}
function scaled(p) {
  return (
    p.over || {calories: p.mac.cal * p.mult, protein: p.mac.p * p.mult, carbs: p.mac.c * p.mult, fat: p.mac.f * p.mult}
  );
}

// food search for the editor: your foods, everyday foods and branded products (the same sources as Find a food)
function suggHtml() {
  var E = MEAL_ED,
    q = E.q.trim().toLowerCase(),
    toks = q.split(/\s+/).filter(Boolean);
  E.list = [];
  if (!toks.length) return '';
  var yours = foodCandidates(todayStr(), 'breakfast')
    .filter(function (c) {
      var n = c.name.toLowerCase();
      return (
        c.mac &&
        toks.every(function (t) {
          return n.indexOf(t) >= 0;
        })
      );
    })
    .sort(function (a, b) {
      return b.score - a.score;
    })
    .slice(0, 4);
  function row(c, kind, tag) {
    var i = E.list.push(Object.assign({kind: kind}, c)) - 1;
    return (
      '<button type="button" data-me-pickfood="' +
      i +
      '">' +
      escapeHtml(c.name) +
      (tag ? ' <span class="tag">' + tag + '</span>' : '') +
      '<small>' +
      (c.portion ? escapeHtml(c.portion) + ' · ' : '') +
      Math.round(c.mac.cal) +
      ' kcal · ' +
      Math.round(c.mac.p) +
      'P ' +
      Math.round(c.mac.c) +
      'C ' +
      Math.round(c.mac.f) +
      'F</small></button>'
    );
  }
  var h =
    yours
      .map(function (c) {
        return row(c, 'yours', c.fav ? '★' : '');
      })
      .join('') +
    commonMatches(q)
      .slice(0, 4)
      .map(function (c) {
        return row(c, 'common', 'Everyday');
      })
      .join('');
  var prods = FS.prodQ === q && FS.prod ? FS.prod.slice(0, 4) : [];
  h += prods
    .map(function (c) {
      return row(c, 'product', 'Branded');
    })
    .join('');
  if (q.length >= 3 && !(FS.prodQ === q && FS.prod)) h += '<div class="fs-note">Searching branded products…</div>';
  return (
    h +
    '<div class="me-other"><button type="button" class="btn small" data-me-estimate>Ask the coach to estimate it</button><button type="button" class="btn small" data-me-own>Type my own numbers</button></div>'
  );
}
function meSearch() {
  var q = MEAL_ED.q.trim().toLowerCase();
  if ($('me-sugg')) $('me-sugg').innerHTML = suggHtml();
  if (q.length < 3 || !window.FoodSearch || !window.FoodSearch.searchProducts || FS.prodQ === q) return;
  clearTimeout(FS.timer);
  FS.prodQ = q;
  FS.prod = null;
  FS.timer = setTimeout(function () {
    window.FoodSearch.searchProducts(q).then(
      function (list) {
        if (FS.prodQ === q) {
          FS.prod = list;
          if (MEAL_ED && $('me-sugg')) $('me-sugg').innerHTML = suggHtml();
        }
      },
      function () {
        if (FS.prodQ === q) {
          FS.prod = [];
          if (MEAL_ED && $('me-sugg')) $('me-sugg').innerHTML = suggHtml();
        }
      }
    );
  }, 600);
}
function edMeal() {
  var its = MEAL_ED.items;
  return its.length ? its[its.length - 1].meal : defaultMeal();
} // a new item goes with the last one added
function pickFood(c) {
  var name = c.kind === 'yours' ? c.name : c.name + (c.portion ? ' (' + c.portion + ')' : '');
  MEAL_ED.pick = {
    name: name,
    portion: c.kind === 'yours' ? '' : c.portion,
    mac: c.mac,
    mult: 1,
    meal: edMeal(),
    over: null
  };
  MEAL_ED.adjust = false;
  renderMealEditor();
}
/* a food that isn't listed: the coach estimates its numbers from the description (counts as one coach message) */
function estimateFood(desc) {
  if (!desc) {
    showToast('Type what it is first, e.g. “restaurant chicken curry, about 300g”.');
    return;
  }
  if (typeof coachCall !== 'function') {
    showToast('The coach isn’t available here.');
    return;
  }
  MEAL_ED.busy = true;
  showToast('Asking the coach…');
  coachCall({
    mode: 'chat',
    messages: [],
    text:
      'Estimate calories, protein, carbs and fat for one serving of: "' +
      desc +
      '". Reply with one add_food action holding just this one item, and nothing else to do.'
  })
    .then(function (r) {
      var a = (r.actions || []).filter(function (x) {
          return x.type === 'add_food' && x.items && x.items.length;
        })[0],
        it = a && a.items[0];
      if (!it || !MEAL_ED)
        throw new Error('The coach couldn’t estimate that. Try describing it more, or type your own numbers.');
      MEAL_ED.pick = {
        name: it.description || desc,
        portion: '',
        mac: {cal: num(it.calories), p: num(it.protein), c: num(it.carbs), f: num(it.fat)},
        mult: 1,
        meal: edMeal(),
        over: null
      };
      MEAL_ED.adjust = true;
      renderMealEditor();
      showToast('Estimated by the coach: check the numbers.');
    })
    .catch(function (e) {
      showToast(e && e.message ? e.message : 'The coach couldn’t estimate that.');
    })
    .then(function () {
      if (MEAL_ED) MEAL_ED.busy = false;
    });
}
$('saved-meals-list').addEventListener('input', function (e) {
  var E = MEAL_ED;
  if (!E) return;
  var t = e.target;
  if (t.id === 'me-name') E.name = t.value;
  else if (t.id === 'me-q') {
    E.q = t.value;
    meSearch();
  } else if (t.dataset.it && E.open >= 0) {
    E.items[E.open][t.dataset.it] = t.dataset.it === 'meal' ? t.value : num(t.value);
  } else if (t.dataset.pk && E.pick) {
    E.pick.over = Object.assign({}, scaled(E.pick));
    E.pick.over[t.dataset.pk] = num(t.value);
  } else if (t.hasAttribute('data-me-mult') && E.pick && num(t.value) > 0) {
    E.pick.mult = num(t.value);
    E.pick.over = null;
    renderMealEditor();
    var m = document.querySelector('[data-me-mult]');
    if (m) {
      m.focus();
      m.setSelectionRange(m.value.length, m.value.length);
    }
  }
});
$('saved-meals-list').addEventListener('change', function (e) {
  var E = MEAL_ED;
  if (!E) return;
  var t = e.target;
  if (t.id === 'me-rep') {
    E.repeat.kind = t.value;
    renderMealEditor();
  } else if (t.id === 'me-rep-day') E.repeat.day = t.value;
  else if (t.id === 'me-rep-date') {
    E.repeat.date = +t.value;
    renderMealEditor();
  } else if (t.dataset.it === 'meal') renderMealEditor();
  else if (t.hasAttribute('data-me-pmeal') && E.pick) E.pick.meal = t.value;
});
$('saved-meals-list').addEventListener('click', function (e) {
  var E = MEAL_ED,
    b;
  if (!E) return;
  if (e.target.closest('[data-me-close]')) {
    closeMealEditor();
    return;
  }
  if ((b = e.target.closest('[data-me-open]'))) {
    E.open = E.open === +b.dataset.meOpen ? -1 : +b.dataset.meOpen;
    renderMealEditor();
    return;
  }
  if ((b = e.target.closest('[data-me-remove]'))) {
    E.items.splice(+b.dataset.meRemove, 1);
    E.open = -1;
    renderMealEditor();
    return;
  }
  if ((b = e.target.closest('[data-me-pickfood]'))) {
    pickFood(E.list[+b.dataset.mePickfood]);
    return;
  }
  if (e.target.closest('[data-me-own]')) {
    E.pick = {name: E.q.trim(), portion: '', mac: {cal: 0, p: 0, c: 0, f: 0}, mult: 1, meal: edMeal(), over: null};
    E.adjust = true;
    renderMealEditor();
    return;
  }
  if (e.target.closest('[data-me-estimate]')) {
    if (!E.busy) estimateFood(E.q.trim());
    return;
  }
  if (e.target.closest('[data-me-unpick]')) {
    E.pick = null;
    renderMealEditor();
    setTimeout(function () {
      if ($('me-q')) $('me-q').focus();
    }, 30);
    return;
  }
  if ((b = e.target.closest('[data-me-amt]'))) {
    E.pick.mult = +b.dataset.meAmt;
    E.pick.over = null;
    renderMealEditor();
    return;
  }
  if (e.target.closest('[data-me-adjust]')) {
    E.adjust = true;
    renderMealEditor();
    return;
  }
  if (e.target.closest('[data-me-add]')) {
    var p = E.pick,
      t = scaled(p),
      mult = p.over || p.mult === 1 ? '' : ' × ' + p.mult;
    if (!p.name) {
      showToast('Give the item a name.');
      return;
    }
    E.items.push({
      meal: p.meal,
      description: p.name + mult,
      calories: Math.round(t.calories),
      protein: Math.round(t.protein),
      carbs: Math.round(t.carbs),
      fat: Math.round(t.fat)
    });
    E.pick = null;
    E.q = '';
    renderMealEditor();
    showToast(p.name + ' added. Save when you’re done.');
    return;
  }
  if (e.target.closest('[data-me-delete]')) {
    var id = E.id,
      saved = state.meals[id];
    confirmDialog(
      'Delete saved meal “' +
        saved.name +
        '”?' +
        (isAutoMeal(saved) ? ' It stops logging itself, and comes off every past day it was logged on.' : ''),
      'Delete'
    ).then(function (ok) {
      if (!ok) return;
      MEAL_ED = null;
      DB.collection('meals').doc(id).delete();
      showToast('Meal deleted.', function () {
        DB.collection('meals').doc(id).set(saved);
      });
    });
    return;
  }
});
$('saved-meals-list').addEventListener('submit', function (e) {
  e.preventDefault();
  var E = MEAL_ED;
  if (!E) return;
  var name = E.name.trim();
  if (!name) {
    showToast('Give the meal a name.');
    $('me-name').focus();
    return;
  }
  var items = E.items
    .filter(function (it) {
      return it.description;
    })
    .map(function (it) {
      return {
        meal: it.meal || 'breakfast',
        description: it.description,
        calories: num(it.calories),
        protein: num(it.protein),
        carbs: num(it.carbs),
        fat: num(it.fat)
      };
    });
  if (!items.length) {
    showToast('Add at least one item.');
    return;
  }
  var today = todayStr(),
    old = E.id ? state.meals[E.id] || {} : {},
    mid = E.id || slugify(name);
  if (!E.id) for (var k = 2; state.meals[mid]; k++) mid = slugify(name) + '-' + k; // a new meal never replaces another
  var oldR = repeatOf(old.auto),
    sameRepeat =
      JSON.stringify(oldR) === JSON.stringify(E.repeat) || (oldR.kind === 'none' && E.repeat.kind === 'none');
  var auto = sameRepeat
    ? old.auto || null
    : autoFromRepeat(
        E.repeat,
        isAutoMeal(old) && old.auto.start < today ? today : (old.auto && old.auto.start) || today
      );
  var doc = {name: name, items: items, auto: auto, createdAt: old.createdAt || new Date().toISOString()};
  // older history entries (from before schedules were kept) ran on the schedule the meal had until now
  var hist = (old.history || []).map(function (h) {
    return h.auto === undefined ? Object.assign({}, h, {auto: old.auto || null}) : h;
  });
  // an automatic meal changes from today on: what it had before stays on past days (core.js mealOn)
  var changed = JSON.stringify(old.items) !== JSON.stringify(items) || !sameRepeat;
  if (isAutoMeal(old) && changed && old.auto.start < today && !(hist.length && hist[hist.length - 1].until === today))
    hist.push({until: today, items: old.items, auto: old.auto});
  if (hist.length) doc.history = hist;
  DB.collection('meals').doc(mid).set(doc);
  MEAL_ED = null;
  renderSavedMeals();
  showToast(
    E.id
      ? isAutoMeal(old) && changed
        ? 'Saved from today. Past days stay as they were.'
        : 'Meal saved.'
      : name + ' saved.'
  );
});

// ---------- Save as a meal: tick foods already logged on a day ----------
function openSaveAsMeal() {
  var d = state.foodDate,
    list = foodOn(d).filter(function (f) {
      return !f.auto;
    });
  if (!list.length) return;
  var ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML =
    '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sam-h"><div class="sheet-head"><h2 id="sam-h">Save as a meal</h2><button type="button" class="sheet-close" data-sam-close aria-label="Close">×</button></div>' +
    '<p class="hint" style="margin-top:-6px">Tick what goes in the meal from ' +
    (d === todayStr() ? 'today' : shortDate(d)) +
    '. No numbers to type.</p><div class="sam-list">' +
    list
      .map(function (f, i) {
        return (
          '<label class="sam-row"><input type="checkbox" data-sam="' +
          i +
          '" checked><span>' +
          escapeHtml(f.description) +
          '<small>' +
          MEAL_LABELS[f.meal] +
          ' · ' +
          Math.round(num(f.calories)) +
          ' kcal</small></span></label>'
        );
      })
      .join('') +
    '</div><div class="field"><label for="sam-name">Meal name</label><input type="text" id="sam-name" placeholder="e.g. Usual lunch"></div><button type="button" class="btn primary block" data-sam-save>Save as a meal</button></div>';
  function close() {
    ov.remove();
  }
  ov.addEventListener('click', function (e) {
    if (e.target === ov || e.target.closest('[data-sam-close]')) {
      close();
      return;
    }
    if (!e.target.closest('[data-sam-save]')) return;
    var name = ov.querySelector('#sam-name').value.trim(),
      pick = [].slice.call(ov.querySelectorAll('[data-sam]:checked')).map(function (c) {
        return list[+c.dataset.sam];
      });
    if (!pick.length) {
      showToast('Tick at least one food.');
      return;
    }
    if (!name) {
      ov.querySelector('#sam-name').focus();
      showToast('Give the meal a name.');
      return;
    }
    var mid = slugify(name);
    for (var k = 2; state.meals[mid]; k++) mid = slugify(name) + '-' + k;
    DB.collection('meals')
      .doc(mid)
      .set({
        name: name,
        auto: null,
        createdAt: new Date().toISOString(),
        items: pick.map(function (f) {
          return {
            meal: f.meal,
            description: f.description,
            calories: num(f.calories),
            protein: num(f.protein),
            carbs: num(f.carbs),
            fat: num(f.fat)
          };
        })
      });
    close();
    showToast(name + ' saved. Find it in Saved meals.');
  });
  document.body.appendChild(ov);
  setTimeout(function () {
    ov.querySelector('#sam-name').focus();
  }, 50);
}
