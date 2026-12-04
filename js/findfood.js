/* Momentum Coach · findfood.js: Add food › Find a food: suggestions as you type (your
   frequent foods, favourites and trip foods, everyday UK foods, and Open Food Facts products), and Paste a list
   (one food per line, previewed before adding).
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
/* ---- Food suggestions: your frequent foods, favourites and trip foods, with macros ---- */
function packActive(p, date) {
  if (!p) return false;
  if (!p.from && !p.to) return true;
  return (!p.from || date >= addDays(p.from, -1)) && (!p.to || date <= addDays(p.to, 1));
}
function foodCandidates(date, meal) {
  var m = {},
    since = addDays(date, -120),
    recent = addDays(date, -7);
  function key(n) {
    return String(n || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }
  function get(n) {
    var k = key(n);
    if (!k) return null;
    return (
      m[k] || (m[k] = {name: String(n).trim(), count: 0, meals: {}, fav: false, uses: 0, pack: '', mac: null, last: ''})
    );
  }
  state.food.forEach(function (f) {
    // newest first, so the first one seen gives the latest macros
    if (!f.description || f.date < since || f.date > date || state.pendingDeletes[f.id]) return;
    var c = get(f.description);
    if (!c) return;
    c.count++;
    c.meals[f.meal] = (c.meals[f.meal] || 0) + 1;
    if (!c.last) c.last = f.date;
    if (!c.mac) c.mac = {cal: num(f.calories), p: num(f.protein), c: num(f.carbs), f: num(f.fat)};
  });
  Object.keys(state.foods).forEach(function (id) {
    var x = state.foods[id],
      c = get(x.name);
    if (!c) return;
    c.fav = true;
    c.uses = num(x.useCount);
    c.mac = {cal: num(x.calories), p: num(x.protein), c: num(x.carbs), f: num(x.fat)};
    if (x.servingLabel) c.serving = x.servingLabel;
  });
  Object.keys(state.foodpacks || {}).forEach(function (id) {
    var p = state.foodpacks[id];
    if (!packActive(p, date)) return;
    (p.items || []).forEach(function (it) {
      var c = get(it.name);
      if (!c) return;
      c.pack = p.name || 'Trip';
      if (!c.mac) c.mac = {cal: num(it.calories), p: num(it.protein), c: num(it.carbs), f: num(it.fat)};
    });
  });
  return Object.keys(m)
    .map(function (k) {
      var c = m[k];
      c.score =
        Math.min(c.count, 20) +
        (c.fav ? 3 + Math.min(c.uses, 20) * 0.4 : 0) +
        (c.pack ? 4 : 0) +
        (c.meals[meal] ? 2 + Math.min(c.meals[meal], 10) * 0.5 : 0) +
        (c.last && c.last >= recent ? 2 : 0);
      return c;
    })
    .filter(function (c) {
      return c.mac;
    });
}
var FS = {list: [], prodQ: '', prod: null, prodState: '', timer: 0};
function commonMatches(q) {
  var toks = q.split(/\s+/).filter(Boolean);
  if (!toks.length || !window.COMMON_FOODS) return [];
  return window.COMMON_FOODS.map(function (r) {
    var n = r[0].toLowerCase(),
      all = toks.every(function (t) {
        return n.indexOf(t) >= 0 || (t.length > 3 && n.indexOf(t.replace(/e?s$/, '')) >= 0);
      });
    return all
      ? {
          name: r[0],
          portion: r[1],
          mac: {cal: r[2], p: r[3], c: r[4], f: r[5]},
          rank:
            (n.indexOf(q) === 0 ? 10 : 0) +
            (n.split(/[ ,/(]+/).indexOf(toks[0]) >= 0 ? 4 : 0) +
            (n.indexOf('medium') >= 0 ? 1 : 0) -
            n.length / 40
        }
      : null;
  })
    .filter(Boolean)
    .sort(function (a, b) {
      return b.rank - a.rank;
    })
    .slice(0, 6);
}
function productSearchSoon(q) {
  clearTimeout(FS.timer);
  if (q.length < 3 || !window.FoodSearch || !window.FoodSearch.searchProducts) {
    FS.prodQ = '';
    FS.prod = null;
    FS.prodState = '';
    return;
  }
  if (q === FS.prodQ) return;
  FS.prodQ = q;
  FS.prod = null;
  FS.prodState = 'busy';
  FS.timer = setTimeout(function () {
    window.FoodSearch.searchProducts(q)
      .then(function (list) {
        if (FS.prodQ !== q) return;
        FS.prod = list;
        FS.prodState = 'done';
        showFoodSugg(true);
      })
      .catch(function () {
        if (FS.prodQ !== q) return;
        FS.prod = [];
        FS.prodState = navigator.onLine === false ? 'offline' : 'error';
        showFoodSugg(true);
      });
  }, 600);
}
function showFoodSugg(fromSearch) {
  var box = $('food-sugg'),
    raw = $('food-desc').value.trim(),
    q = raw.toLowerCase(),
    date = $('food-date').value || state.foodDate || todayStr(),
    meal = $('food-meal').value;
  if (fromSearch !== true && document.activeElement !== $('food-desc')) return;
  var all = foodCandidates(date, meal),
    toks = q.split(/\s+/).filter(Boolean),
    yours;
  if (toks.length)
    yours = all
      .filter(function (c) {
        var n = c.name.toLowerCase();
        return toks.every(function (t) {
          return n.indexOf(t) >= 0;
        });
      })
      .map(function (c) {
        var n = c.name.toLowerCase();
        c.rank = c.score + (n.indexOf(q) === 0 ? 6 : 0) + (n === q ? 10 : 0);
        return c;
      })
      .sort(function (a, b) {
        return b.rank - a.rank;
      })
      .slice(0, 5);
  else
    yours = all
      .sort(function (a, b) {
        return b.score - a.score;
      })
      .slice(0, 8);
  var common = toks.length ? commonMatches(q) : [];
  if (fromSearch !== true) productSearchSoon(q);
  var prods = toks.length && FS.prodQ === q && FS.prod ? FS.prod : [];
  FS.list = [];
  var mealName =
    {
      breakfast: 'breakfast',
      preworkout: 'pre-workout',
      postworkout: 'post-workout',
      lunch: 'lunch',
      dinner: 'dinner',
      snack: 'a snack'
    }[meal] || meal;
  function row(c, kind, extra) {
    var i = FS.list.push(Object.assign({kind: kind}, c)) - 1;
    var info =
      Math.round(c.mac.cal) +
      ' kcal · ' +
      Math.round(c.mac.p) +
      'P ' +
      Math.round(c.mac.c) +
      'C ' +
      Math.round(c.mac.f) +
      'F';
    return (
      '<div class="fs-row"><button type="button" role="option" data-fs="' +
      i +
      '">' +
      escapeHtml(c.name) +
      (extra || '') +
      '<small>' +
      (c.portion ? escapeHtml(c.portion) + ' · ' : '') +
      info +
      '</small></button>' +
      (kind === 'yours' && c.fav
        ? '<button type="button" class="fs-star" data-fsunfav="' +
          escapeHtml(slugify(c.name)) +
          '" aria-label="Remove from favourites">★</button>'
        : '') +
      '</div>'
    );
  }
  var h = '';
  if (yours.length)
    h +=
      '<div class="fs-h">' +
      (toks.length ? 'Yours' : 'Your usual foods for ' + escapeHtml(mealName)) +
      '</div>' +
      yours
        .map(function (c) {
          return row(
            c,
            'yours',
            (c.pack ? '<span class="tag trip">' + escapeHtml(c.pack) + '</span>' : '') +
              (c.count ? '<span class="cnt">' + c.count + '×</span>' : '')
          );
        })
        .join('');
  if (common.length)
    h +=
      '<div class="fs-h">Common foods</div>' +
      common
        .map(function (c) {
          return row(c, 'common');
        })
        .join('');
  if (toks.length && q.length >= 3) {
    h += '<div class="fs-h">Brands &amp; products</div>';
    if (prods.length)
      h += prods
        .map(function (c) {
          return row(c, 'product');
        })
        .join('');
    else
      h +=
        '<div class="fs-note">' +
        (FS.prodState === 'busy' || FS.prodQ !== q
          ? 'Searching…'
          : FS.prodState === 'offline'
            ? 'Offline: products need signal.'
            : FS.prodState === 'error'
              ? 'Product search didn’t respond.'
              : 'No products found.') +
        '</div>';
  }
  if (toks.length)
    h +=
      '<button type="button" class="fs-own" data-fsown>✏️ Enter “' + escapeHtml(raw) + '” with my own numbers</button>';
  if (!h) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.innerHTML = h;
  box.hidden = false;
}
function hideFoodSugg() {
  $('food-sugg').hidden = true;
  foodDetailsUi();
}
function pickFoodSugg(i) {
  var c = FS.list[i];
  if (!c) return;
  $('food-desc').value = c.kind === 'yours' ? c.name : c.name + (c.portion ? ' (' + c.portion + ')' : '');
  $('food-servings').value = 1;
  state.foodBase = {cal: c.mac.cal, p: c.mac.p, c: c.mac.c, f: c.mac.f};
  applyServings();
  $('food-sugg').hidden = true;
  $('food-desc').blur();
  foodDetailsUi();
}
$('food-desc').addEventListener('keydown', function (e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!$('food-sugg').hidden && FS.list.length) pickFoodSugg(0);
    else {
      $('food-sugg').hidden = true;
      $('food-desc').blur();
      foodDetailsUi();
    }
  }
});
document.addEventListener('click', function (e) {
  var u = e.target.closest('[data-fsunfav]');
  if (u) {
    var id = u.dataset.fsunfav,
      f = state.foods[id];
    if (!f) return;
    confirmDialog('Remove ' + f.name + ' from favourites?', 'Remove').then(function (ok) {
      if (!ok) return;
      DB.collection('foods').doc(id).delete();
      showToast(f.name + ' removed from favourites.', function () {
        DB.collection('foods').doc(id).set(f);
      });
      setTimeout(function () {
        showFoodSugg(true);
      }, 60);
    });
    return;
  }
  if (e.target.closest('[data-fsown]')) {
    state.foodBase = null;
    $('food-sugg').hidden = true;
    foodDetailsUi();
    setTimeout(function () {
      $('food-cal').focus();
    }, 50);
  }
});
$('food-desc').addEventListener('focus', showFoodSugg);
$('food-desc').addEventListener('input', function () {
  showFoodSugg();
  foodDetailsUi();
});
$('food-desc').addEventListener('blur', function () {
  setTimeout(function () {
    if (document.activeElement !== $('food-desc')) hideFoodSugg();
  }, 250);
});
$('food-desc').addEventListener('keydown', function (e) {
  if (e.key === 'Escape') hideFoodSugg();
});
$('food-sugg').addEventListener('pointerdown', function (e) {
  e.preventDefault();
});
$('food-sugg').addEventListener('click', function (e) {
  var b = e.target.closest('[data-fs]');
  if (b) pickFoodSugg(+b.dataset.fs);
});
document.addEventListener('click', function (e) {
  if (!e.target.closest('.fs-wrap')) hideFoodSugg();
});
var pasteParsed = [];
// One food per line: meal | description | kcal | P | C | F.  Optional line "date: YYYY-MM-DD" sets the day.
function parseFoodList(text) {
  var out = {items: [], skipped: 0, date: null};
  String(text || '')
    .split(/\r?\n/)
    .map(function (l) {
      return l.trim().replace(/^[-*•]\s*/, '');
    })
    .filter(Boolean)
    .forEach(function (line) {
      var dm = line.match(/^date\s*[:=]\s*(\d{4}-\d{2}-\d{2})$/i);
      if (dm) {
        out.date = dm[1];
        return;
      }
      if (/^```/.test(line)) return;
      var p = line.split('|').map(function (x) {
        return x.trim();
      });
      if (p.length < 3) {
        out.skipped++;
        return;
      }
      var meal = p[0].toLowerCase().replace(/[^a-z]/g, '');
      if (meal === 'pre') meal = 'preworkout';
      if (meal === 'post') meal = 'postworkout';
      if (meal === 'snacks') meal = 'snack';
      if (MEALS.indexOf(meal) < 0) meal = 'snack';
      if (!p[1] || !num(p[2])) {
        out.skipped++;
        return;
      }
      out.items.push({
        meal: meal,
        description: p[1],
        calories: num(p[2]),
        protein: num(p[3]),
        carbs: num(p[4]),
        fat: num(p[5])
      });
    });
  return out;
}
$('clip-add').addEventListener('click', function () {
  function openPaste(msg) {
    showMeals(true);
    var d = document.querySelector('#add-food-card details.more');
    if (d) {
      d.open = true;
      $('paste-text').focus();
    }
    showToast(msg);
  }
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    openPaste('Paste the list into the box below, then tap Preview.');
    return;
  }
  navigator.clipboard
    .readText()
    .then(function (text) {
      var r = parseFoodList(text);
      if (!r.items.length) {
        showToast('Nothing to add. Copy the food list first (one per line: meal | food | kcal | P | C | F).');
        return;
      }
      var date = r.date || state.foodDate,
        now = new Date().toISOString();
      Promise.all(
        r.items.map(function (p) {
          return DB.collection('food').add(Object.assign({}, p, {date: date, loggedAt: now}));
        })
      ).then(function (refs) {
        var kcal = r.items.reduce(function (s, p) {
          return s + p.calories;
        }, 0);
        state.foodDate = date;
        renderFood();
        showToast(
          r.items.length +
            ' item' +
            (r.items.length === 1 ? '' : 's') +
            ' added to ' +
            friendlyDate(date).toLowerCase() +
            ' (' +
            Math.round(kcal) +
            ' kcal).',
          function () {
            refs.forEach(function (x) {
              if (x && x.id) DB.collection('food').doc(x.id).delete();
            });
          }
        );
      });
    })
    .catch(function () {
      openPaste('Couldn’t read the clipboard. Paste the list into the box below, then tap Preview.');
    });
});
$('paste-preview-btn').addEventListener('click', function () {
  var parsed = parseFoodList($('paste-text').value),
    skipped = parsed.skipped;
  pasteParsed = parsed.items;
  pasteParsed.date = parsed.date;
  $('paste-preview').innerHTML = pasteParsed.length
    ? '<table class="preview-table"><tr><th>Meal</th><th>Item</th><th>kcal</th><th>P</th><th>C</th><th>F</th></tr>' +
      pasteParsed
        .map(function (p) {
          return (
            '<tr><td>' +
            MEAL_LABELS[p.meal] +
            '</td><td>' +
            escapeHtml(p.description) +
            '</td><td>' +
            p.calories +
            '</td><td>' +
            p.protein +
            '</td><td>' +
            p.carbs +
            '</td><td>' +
            p.fat +
            '</td></tr>'
          );
        })
        .join('') +
      '</table><button type="button" class="btn primary block" id="paste-add-all" style="margin-top:10px">Add all (' +
      pasteParsed.length +
      ')</button>'
    : '<div class="hint">No valid lines found' + (skipped ? ' (' + skipped + ' skipped)' : '') + '.</div>';
});
$('paste-preview').addEventListener('click', function (e) {
  if (!e.target.closest('#paste-add-all')) return;
  var now = new Date().toISOString();
  var pd = pasteParsed.date || state.foodDate;
  pasteParsed.forEach(function (p) {
    DB.collection('food').add(Object.assign({}, p, {date: pd, loggedAt: now}));
  });
  state.foodDate = pd;
  showToast(pasteParsed.length + ' items added.');
  $('paste-text').value = '';
  $('paste-preview').innerHTML = '';
  pasteParsed = [];
});
