/* Momentum Coach · food.js: the Food tab's day log (meal groups, tap to edit, delete, add again, copy a day) and the
   Add food form (meal, day, servings, macros, favourites). Find a food and paste a list are in findfood.js; swipes
   and pull to refresh in gestures.js.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- FOOD ----------
function renderFood() {
  $('food-day-label').textContent = friendlyDate(state.foodDate);
  // which day new food goes to: quiet for today, a green chip on any other day so it isn't added there by mistake
  var fd = friendlyDate(state.foodDate),
    other = state.foodDate !== todayStr();
  $('add-to-label').classList.toggle('other', other);
  $('add-to-label').innerHTML =
    '<span class="add-to-w">Adding to </span><span class="add-to-d">' +
    escapeHtml(/^(Today|Yesterday|Tomorrow)$/.test(fd) ? fd.toLowerCase() : fd) +
    '</span>';
  var el = $('food-list');
  if (!state.ready) {
    el.innerHTML = '<div class="loading-note">Loading…</div>';
    return;
  }
  var entries = foodOn(state.foodDate),
    notToday = state.foodDate !== todayStr(),
    tg = state.goals ? dayTargetsFor(state.foodDate) : null;
  var totals = {cal: 0, p: 0, c: 0, f: 0};
  entries.forEach(function (f) {
    totals.cal += num(f.calories);
    totals.p += num(f.protein);
    totals.c += num(f.carbs);
    totals.f += num(f.fat);
  });
  $('food-day-total').innerHTML =
    '<div class="day-total"><span><b>' +
    Math.round(totals.cal) +
    '</b>' +
    (tg ? ' of ' + Math.round(tg.cal) + ' kcal' : ' kcal') +
    '</span><span>' +
    Math.round(totals.p) +
    'P · ' +
    Math.round(totals.c) +
    'C · ' +
    Math.round(totals.f) +
    'F</span></div>' +
    (tg ? targetWhyHtml(state.foodDate) : '');
  var own = entries.some(function (f) {
    return !f.auto;
  });
  $('food-copy-day').innerHTML = own
    ? '<div class="day-btns">' +
      (notToday ? '<button type="button" class="btn" id="copy-day-btn">Copy this day to today</button>' : '') +
      '<button type="button" class="btn" id="save-as-meal">Save as a meal</button></div>'
    : '';
  if (isAway(state.foodDate))
    $('food-copy-day').innerHTML +=
      '<p class="hint">You’re marked as away on this day, so automatic meals are paused.</p>';
  if (!entries.length) {
    el.innerHTML = '<div class="empty" style="padding:20px 8px">Nothing logged for this day yet. Add food below.</div>';
    return;
  }
  var html = '',
    setGroups = {},
    setLast = {};
  MEALS.forEach(function (meal) {
    entries.forEach(function (f) {
      if (f.auto && f.meal === meal) {
        (setGroups[f.mealId] = setGroups[f.mealId] || []).indexOf(meal) < 0 && setGroups[f.mealId].push(meal);
        setLast[f.mealId] = meal;
      }
    });
  });
  MEALS.forEach(function (meal) {
    var items = entries.filter(function (f) {
      return f.meal === meal;
    });
    if (!items.length) return;
    // the meal's totals for its header: calories, then protein, carbs and fat
    var sum = function (k) {
        return Math.round(
          items.reduce(function (s, f) {
            return s + num(f[k]);
          }, 0)
        );
      },
      autoIds = {};
    items.forEach(function (f) {
      if (f.auto) autoIds[f.mealId] = f.mealName;
    });
    html +=
      '<div class="meal-group"><div class="meal-group-head"><div class="mg-title"><h3>' +
      getMealIcon(meal) +
      MEAL_LABELS[meal] +
      '</h3>' +
      moveMealHtml(meal, items) +
      '</div><span class="totals"><b>' +
      sum('calories') +
      ' kcal</b><small>' +
      [sum('protein') + 'g P', sum('carbs') + 'g C', sum('fat') + 'g F'].join(' · ') +
      '</small></span></div>';
    items.forEach(function (f) {
      html +=
        '<div class="swipe"><button type="button" class="swipe-left" data-again-food="' +
        escapeHtml(f.id) +
        '" tabindex="-1">Add again</button><button type="button" class="swipe-del" data-delete-food="' +
        escapeHtml(f.id) +
        '" tabindex="-1">' +
        (f.auto ? 'Skip today' : 'Delete') +
        '</button><div class="entry swipe-row" data-edit-food="' +
        escapeHtml(f.id) +
        '"><div class="desc"><div class="desc-text">' +
        escapeHtml(f.description) +
        '<div class="sub">' +
        (f.auto ? 'Auto · ' : '') +
        (num(f.servings) && num(f.servings) !== 1 ? '× ' + num(f.servings) + ' · ' : '') +
        [Math.round(num(f.protein)) + 'g P', Math.round(num(f.carbs)) + 'g C', Math.round(num(f.fat)) + 'g F'].join(
          ' · '
        ) +
        '</div></div></div>' +
        '<div class="nums">' +
        Math.round(num(f.calories)) +
        ' kcal</div></div></div>';
    });
    Object.keys(autoIds).forEach(function (mid) {
      if (setLast[mid] !== meal) return;
      var gs = setGroups[mid] || [meal];
      html +=
        '<button type="button" class="btn small meal-skip" data-skip-meal="' +
        escapeHtml(mid) +
        '">Didn’t have ' +
        escapeHtml((autoIds[mid] || 'this meal').toLowerCase()) +
        ' today' +
        (gs.length > 1
          ? ' <span>(' +
            gs
              .map(function (g) {
                return MEAL_LABELS[g].toLowerCase();
              })
              .join(' + ') +
            ')</span>'
          : '') +
        '</button>';
    });
    if (
      notToday &&
      items.some(function (f) {
        return !f.auto;
      })
    )
      html +=
        '<button type="button" class="btn small" data-copy-meal="' +
        meal +
        '" style="margin-top:6px">Copy ' +
        MEAL_LABELS[meal].toLowerCase() +
        ' to today</button>';
    html += '</div>';
  });
  // how to edit and swipe is a one-time tip (js/tips.js); only "Auto" needs saying here, and only when it shows
  el.innerHTML =
    html +
    (entries.some(function (f) {
      return f.auto;
    })
      ? '<p class="hint">“Auto” items come from a saved meal that logs itself.</p>'
      : '');
  try {
    renderSavedMeals();
  } catch (e) {}
  try {
    foodDetailsUi();
  } catch (e) {}
}
function copyEntriesToToday(entries, sure) {
  var today = foodOn(todayStr()).map(function (f) {
    return baseName(f.description);
  });
  if (
    !sure &&
    entries.length &&
    entries.every(function (f) {
      return today.indexOf(baseName(f.description)) >= 0;
    })
  ) {
    // already copied: ask before doubling up
    confirmDialog('Those foods are already on today. Copy them again?', 'Copy again').then(function (ok) {
      if (ok) copyEntriesToToday(entries, true);
    });
    return;
  }
  var now = new Date().toISOString();
  entries.forEach(function (f) {
    DB.collection('food').add({
      date: todayStr(),
      meal: f.meal,
      description: f.description,
      calories: num(f.calories),
      protein: num(f.protein),
      carbs: num(f.carbs),
      fat: num(f.fat),
      loggedAt: now
    });
  });
  showToast('Copied to today.');
}
$('food-copy-day').addEventListener('click', function (e) {
  if (e.target.closest('#copy-day-btn'))
    copyEntriesToToday(
      foodOn(state.foodDate).filter(function (f) {
        return !f.auto;
      })
    );
  if (e.target.closest('#save-as-meal')) openSaveAsMeal();
});
$('food-prev').addEventListener('click', function () {
  state.foodDate = addDays(state.foodDate, -1);
  renderFood();
});
/* "How 2,798 kcal is worked out": the day's target step by step (targetSteps in core.js). Its open or shut state
   is kept while you move between days; "kcal left" at the top of the app opens it on today. */
var FOOD_WHY_OPEN = false;
function targetWhyHtml(d) {
  var t = targetSteps(d),
    k = function (n) {
      return Math.round(n).toLocaleString('en-GB');
    },
    sign = function (n) {
      return (n < 0 ? '−' : '+') + k(Math.abs(n));
    },
    share = {0.5: 'half', 1: 'all'}[t.eatBack];
  var rows = ['<li><span>Your daily target (Goals)</span><b>' + k(t.base) + '</b></li>'];
  if (t.rest) rows.push('<li><span>Rest day: nothing planned or logged</span><b>' + sign(t.rest) + '</b></li>');
  t.sessions.forEach(function (x) {
    rows.push(
      '<li class="sub"><span>' +
        escapeHtml(x.name) +
        (x.planned ? ' (planned: counts unless you skip it)' : '') +
        '</span><span>' +
        k(x.kcal) +
        ' kcal burned</span></li>'
    );
  });
  if (t.burned)
    rows.push(
      share
        ? '<li><span>Exercise added: ' + share + ' of ' + k(t.burned) + '</span><b>' + sign(t.extra) + '</b></li>'
        : '<li><span>Exercise not added (Goals › Add exercise calories is No)</span><b>+0</b></li>'
    );
  rows.push('<li class="total"><span>Target for the day</span><b>' + k(t.cal) + '</b></li>');
  rows.push('<li><span>Eaten</span><b>' + sign(-t.eaten) + '</b></li>');
  rows.push(
    '<li class="total"><span>' + (t.left >= 0 ? 'Left' : 'Over') + '</span><b>' + k(Math.abs(t.left)) + '</b></li>'
  );
  return (
    '<details class="why" id="food-why"' +
    (FOOD_WHY_OPEN ? ' open' : '') +
    '><summary>How ' +
    k(t.cal) +
    ' kcal is worked out</summary><ul class="why-list">' +
    rows.join('') +
    '</ul>' +
    (t.carbs
      ? '<p class="hint">Carbs target ' + (t.carbs > 0 ? 'up' : 'down') + ' ' + Math.abs(t.carbs) + ' g with this.</p>'
      : '') +
    '<p class="hint">Burned calories are active calories, as a fitness watch shows them. Change how exercise counts in Goals › Add exercise calories.</p></details>'
  );
}
document.addEventListener(
  'toggle',
  function (e) {
    if (e.target.id === 'food-why') FOOD_WHY_OPEN = e.target.open;
  },
  true
);
$('food-next').addEventListener('click', function () {
  state.foodDate = addDays(state.foodDate, 1);
  renderFood();
});
// tap the day for a calendar; each day's dot shows how it went against that day's calorie target
$('food-day-label').addEventListener('click', function () {
  calToggle({
    label: this,
    sel: state.foodDate,
    mark: calFoodMark,
    legend:
      '<div class="cal-key"><span><i class="cal-dot on"></i>On target</span><span><i class="cal-dot over"></i>Over</span>' +
      '<span><i class="cal-dot under"></i>Under</span></div>',
    pick: function (d) {
      state.foodDate = d;
      renderFood();
    }
  });
});
$('food-list').addEventListener('click', function (e) {
  var ag = e.target.closest('[data-again-food]');
  if (ag) {
    var f0 = foodOn(state.foodDate).filter(function (x) {
      return x.id === ag.dataset.againFood;
    })[0];
    if (!f0) return;
    DB.collection('food')
      .add({
        date: state.foodDate,
        meal: f0.meal,
        description: f0.description,
        calories: num(f0.calories),
        protein: num(f0.protein),
        carbs: num(f0.carbs),
        fat: num(f0.fat),
        loggedAt: new Date().toISOString()
      })
      .then(function (r) {
        showToast(f0.description + ' added again.', function () {
          DB.collection('food').doc(r.id).delete();
        });
      });
    return;
  }
  var del = e.target.closest('[data-delete-food]');
  if (del) {
    removeFood(del.dataset.deleteFood);
    return;
  }
  var sw = e.target.closest('.swipe');
  if (sw && sw.dataset.justSwiped) return;
  var sm = e.target.closest('[data-skip-meal]');
  if (sm) {
    var mid = sm.dataset.skipMeal,
      d = state.foodDate,
      mn = (state.meals[mid] || {}).name || 'this meal';
    confirmDialog('Remove ' + mn.toLowerCase() + ' from ' + friendlyDate(d).toLowerCase() + '?', 'Remove').then(
      function (ok) {
        if (!ok) return;
        addSkip('meal', d, mid);
        showToast('Removed for ' + friendlyDate(d).toLowerCase() + '.', function () {
          removeSkip('meal', d, mid);
        });
      }
    );
    return;
  }
  var cm = e.target.closest('[data-copy-meal]');
  if (cm) {
    copyEntriesToToday(
      foodOn(state.foodDate).filter(function (f) {
        return f.meal === cm.dataset.copyMeal && !f.auto;
      })
    );
    return;
  }
  var row = e.target.closest('[data-edit-food]');
  if (row) startEditFood(row.dataset.editFood);
});
function removeFood(id) {
  var f =
      foodOn(state.foodDate).filter(function (x) {
        return x.id === id;
      })[0] ||
      (state.food || []).filter(function (x) {
        return x.id === id;
      })[0],
    auto = id.indexOf('a|') === 0;
  var day = f
    ? friendlyDate(f.date).replace(/^(Today|Yesterday|Tomorrow)$/, function (w) {
        return w.toLowerCase();
      })
    : 'that day';
  confirmDialog(
    (auto ? 'Remove ' : 'Delete ') + (f ? f.description : 'this entry') + ' from ' + day + '?',
    auto ? 'Remove' : 'Delete'
  ).then(function (ok) {
    if (!ok) return;
    if (auto) {
      var p = id.split('|'),
        key = p[2] + '.' + p[3];
      addSkip('item', p[1], key);
      showToast('Removed for that day.', function () {
        removeSkip('item', p[1], key);
      });
    } else scheduleDelete(id, 'food', 'Entry removed.');
  });
}
function showMeals(open) {
  $('more-meals').hidden = !open;
  $('meals-toggle').setAttribute('aria-expanded', String(!!open));
  $('meals-toggle').classList.toggle('on', !!open);
}
$('meals-toggle').addEventListener('click', function () {
  showMeals($('more-meals').hidden);
});
function foodDetailsUi() {
  var has = !!(state.editingFoodId || state.editingAuto || ($('food-desc').value.trim() && $('food-sugg').hidden));
  $('food-details').hidden = !has;
  $('food-clear').hidden = !$('food-desc').value || !!(state.editingFoodId || state.editingAuto);
  var ml =
    {
      breakfast: 'breakfast',
      preworkout: 'pre-workout',
      postworkout: 'post-workout',
      lunch: 'lunch',
      dinner: 'dinner',
      snack: 'snacks'
    }[$('food-meal').value] || 'log';
  $('food-submit').textContent = state.editingFoodId || state.editingAuto ? 'Save changes' : 'Add to ' + ml;
  var fav = !!state.foods[slugify($('food-desc').value.trim())] && !!$('food-desc').value.trim();
  $('food-save-star').setAttribute('aria-pressed', String(fav));
  $('food-save-star').setAttribute('aria-label', fav ? 'Remove from favourites' : 'Save to favourites');
  $('food-save-star').classList.toggle('on', fav);
}
$('food-meal').addEventListener('change', foodDetailsUi);
$('food-clear').addEventListener('click', function () {
  clearFoodForm();
  $('food-desc').focus();
});
/* Move… on a meal's header: puts all of the meal's logged items in another meal at once, with Undo. Automatic items
   (from a saved meal's schedule) stay where their schedule puts them; skip them instead. */
function moveMealHtml(meal, items) {
  if (
    !items.some(function (f) {
      return !f.auto;
    })
  )
    return '';
  return (
    '<select class="meal-move" data-move-meal="' +
    meal +
    '" aria-label="Move this meal’s food to another meal"><option value="">Move…</option>' +
    MEALS.filter(function (m) {
      return m !== meal;
    })
      .map(function (m) {
        return '<option value="' + m + '">To ' + MEAL_LABELS[m].toLowerCase() + '</option>';
      })
      .join('') +
    '</select>'
  );
}
document.addEventListener('change', function (e) {
  var sel = e.target.closest('[data-move-meal]');
  if (!sel || !sel.value) return;
  var from = sel.dataset.moveMeal,
    to = sel.value,
    all = foodOn(state.foodDate).filter(function (f) {
      return f.meal === from;
    }),
    mine = all.filter(function (f) {
      return !f.auto;
    });
  mine.forEach(function (f) {
    DB.collection('food').doc(f.id).update({meal: to});
  });
  showToast(
    'Moved ' +
      mine.length +
      ' to ' +
      MEAL_LABELS[to].toLowerCase() +
      '.' +
      (all.length > mine.length ? ' Automatic items stay: skip them instead.' : ''),
    function () {
      mine.forEach(function (f) {
        DB.collection('food').doc(f.id).update({meal: from});
      });
    }
  );
});
function startEditFood(id) {
  var f = foodOn(state.foodDate).filter(function (x) {
    return x.id === id;
  })[0];
  if (!f) return;
  state.editingRawId = id;
  state.editingFoodId = f.auto ? null : id;
  state.editingAuto = f.auto ? {date: f.date, key: f.mealId + '.' + f.idx} : null;
  $('food-date').value = f.date;
  $('food-meal').value = f.meal;
  $('food-desc').value = f.description;
  $('food-cal').value = f.calories || '';
  $('food-protein').value = f.protein || '';
  $('food-carbs').value = f.carbs || '';
  $('food-fat').value = f.fat || '';
  // servings can be changed while editing (e.g. 1 → 0.5): scale from what one serving of this entry was
  var sv = num(f.servings) || 1;
  $('food-servings').value = sv;
  state.foodBase = {cal: num(f.calories) / sv, p: num(f.protein) / sv, c: num(f.carbs) / sv, f: num(f.fat) / sv};
  updateFoodFormMode(true);
  foodDetailsUi();
  $('add-food-card').scrollIntoView({behavior: 'smooth', block: 'start'});
}
function clearFoodForm() {
  ['food-desc', 'food-cal', 'food-protein', 'food-carbs', 'food-fat'].forEach(function (i) {
    $(i).value = '';
  });
  $('food-servings').value = 1;
  state.foodBase = null;
  state.editingFoodId = null;
  state.editingAuto = null;
  $('food-date').value = state.foodDate;
  updateFoodFormMode(false);
}
function updateFoodFormMode(editing) {
  $('food-edit-note').hidden = !editing;
  foodDetailsUi();
  foldApply();
}
$('food-edit-cancel').addEventListener('click', clearFoodForm);
$('food-edit-del').addEventListener('click', function () {
  var id = state.editingRawId;
  if (!id) return;
  clearFoodForm();
  removeFood(id);
});
$('food-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var data = {
    date: $('food-date').value || todayStr(),
    meal: $('food-meal').value,
    description: $('food-desc').value.trim(),
    calories: num($('food-cal').value),
    protein: num($('food-protein').value),
    carbs: num($('food-carbs').value),
    fat: num($('food-fat').value),
    servings: servingsVal(),
    loggedAt: new Date().toISOString()
  };
  if (!data.description) return;
  var wasEdit = !!(state.editingFoodId || state.editingAuto),
    dk = data.description.trim().toLowerCase();
  var prevTimes = state.food.filter(function (f) {
    return (
      String(f.description || '')
        .trim()
        .toLowerCase() === dk &&
      !state.pendingDeletes[f.id] &&
      !f.auto
    );
  }).length;
  if (state.editingFoodId) DB.collection('food').doc(state.editingFoodId).set(data);
  else {
    if (state.editingAuto) addSkip('item', state.editingAuto.date, state.editingAuto.key);
    DB.collection('food').add(data);
  }
  var addedMsg = wasEdit ? 'Entry updated.' : 'Added to ' + friendlyDate(data.date).toLowerCase() + '.';
  // favourites: keep them up to date, and offer to save foods you eat often
  var fid = slugify(data.description),
    fav = state.foods[fid],
    m = servingsVal();
  var per = {
    name: data.description,
    calories: Math.round(data.calories / m),
    protein: Math.round(data.protein / m),
    carbs: Math.round(data.carbs / m),
    fat: Math.round(data.fat / m)
  };
  if (fav) {
    var changed = ['calories', 'protein', 'carbs', 'fat'].some(function (k) {
      return Math.abs(num(fav[k]) - per[k]) >= 1;
    });
    if (!wasEdit)
      DB.collection('foods')
        .doc(fid)
        .update({useCount: num(fav.useCount) + 1, lastUsed: new Date().toISOString()});
    if (changed)
      showToast(
        addedMsg + ' Your favourite has different numbers.',
        function () {
          DB.collection('foods')
            .doc(fid)
            .update({calories: per.calories, protein: per.protein, carbs: per.carbs, fat: per.fat});
          showToast('Favourite updated.');
        },
        'Update favourite'
      );
    else showToast(addedMsg);
  } else if (!wasEdit) {
    var times = prevTimes + 1;
    if (times >= 3)
      showToast(
        addedMsg + ' You’ve had this ' + times + ' times.',
        function () {
          saveFavourite(per);
          showToast('Saved to favourites.');
        },
        '☆ Save as favourite'
      );
    else showToast(addedMsg);
  } else showToast(addedMsg);
  state.foodDate = data.date;
  clearFoodForm();
  renderFood();
});
$('food-desc').addEventListener('input', function () {
  var v = this.value.trim().toLowerCase(),
    match = null;
  Object.keys(state.foods).forEach(function (id) {
    if ((state.foods[id].name || '').toLowerCase() === v) match = state.foods[id];
  });
  if (match) state.foodBase = {cal: num(match.calories), p: num(match.protein), c: num(match.carbs), f: num(match.fat)};
  else {
    var h =
      v &&
      foodCandidates($('food-date').value || todayStr(), $('food-meal').value).filter(function (c) {
        return c.name.toLowerCase() === v;
      })[0];
    state.foodBase = h ? {cal: h.mac.cal, p: h.mac.p, c: h.mac.c, f: h.mac.f} : null;
  }
  applyServings();
});
/* Servings as typed: 0.5, 0,5 (a comma keypad) or 1/2. A text box, not a number box, because the iPhone's number box
   quietly drops what it can't read, so a half was lost. Anything unreadable counts as 1. */
function servingsVal() {
  var v = String($('food-servings').value || '')
      .trim()
      .replace(',', '.'),
    m = v.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  var n = m ? m[1] / m[2] : parseFloat(v);
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 1;
}
function applyServings() {
  if (!state.foodBase) return;
  var m = servingsVal();
  $('food-cal').value = Math.round(state.foodBase.cal * m);
  $('food-protein').value = Math.round(state.foodBase.p * m);
  $('food-carbs').value = Math.round(state.foodBase.c * m);
  $('food-fat').value = Math.round(state.foodBase.f * m);
}
$('food-servings').addEventListener('input', applyServings);
function saveFavourite(f) {
  var id = slugify(f.name),
    ex = state.foods[id];
  return DB.collection('foods')
    .doc(id)
    .set({
      name: f.name,
      servingLabel: f.servingLabel || (ex && ex.servingLabel) || '',
      calories: num(f.calories),
      protein: num(f.protein),
      carbs: num(f.carbs),
      fat: num(f.fat),
      useCount: ex ? num(ex.useCount) + 1 : 1,
      lastUsed: new Date().toISOString()
    });
}
$('food-save-star').addEventListener('click', function () {
  var name = $('food-desc').value.trim();
  if (!name) {
    showToast('Find or type a food first.');
    return;
  }
  var id = slugify(name);
  if (state.foods[id]) {
    confirmDialog('Remove ' + name + ' from favourites?', 'Remove').then(function (ok) {
      if (ok) {
        DB.collection('foods').doc(id).delete();
        showToast('Removed from favourites.');
      }
    });
  } else {
    var b = state.foodBase,
      m = servingsVal();
    saveFavourite({
      name: name,
      calories: b ? b.cal : num($('food-cal').value) / m,
      protein: b ? b.p : num($('food-protein').value) / m,
      carbs: b ? b.c : num($('food-carbs').value) / m,
      fat: b ? b.f : num($('food-fat').value) / m
    });
    showToast('Saved to favourites.');
  }
  setTimeout(foodDetailsUi, 50);
});
function renderFoodSuggestions() {
  if (document.activeElement === $('food-desc')) showFoodSugg();
}
