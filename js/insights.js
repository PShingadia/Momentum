/* Momentum Coach · insights.js: Progress › Food Insights, everything built from the food log for a day, week, month
   or year: daily averages, Each day vs target, target vs actual and the biggest gap, macro split, by meal, by food
   type, where the macros came from, and the foods themselves.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
var INS = {period: 'week', anchor: null};
var FOOD_TYPES = [
  {
    key: 'alcohol',
    label: 'Alcohol',
    re: /beer|lager|guinness|peroni|wine|cider|vodka|gin\b|whisky|rum\b|prosecco|\bale\b/i
  },
  {
    key: 'treats',
    label: 'Treats',
    re: /chocolate|choc|haribo|star mix|sweets|fries|crisps|mcdonald|burger|pounder|cake|biscuit|ice cream|doughnut|pizza|kebab/i
  },
  {
    key: 'protein',
    label: 'Protein foods',
    re: /chicken|egg|whey|protein|pork|lamb|beef|steak|keema|turkey|fish|salmon|tuna|prawn|ham\b|yoghurt|yogurt|quark|cottage/i
  },
  {
    key: 'grains',
    label: 'Carbs & grains',
    re: /rice|oat|muesli|alpen|granola|bread|toast|bagel|pasta|noodle|potato|wrap|cereal|porridge|roll\b|ploughman/i
  },
  {
    key: 'fruit',
    label: 'Fruit & juice',
    re: /banana|grape|satsuma|peach|mango|apple|orange|berry|berries|melon|pear|plum|kiwi|pineapple|juice|raisin/i
  },
  {
    key: 'veg',
    label: 'Veg & soup',
    re: /broccoli|courgette|salad|veg|carrot|pepper|spinach|tomato|cucumber|lettuce|broth|soup|beans|peas|onion|mushroom/i
  },
  {key: 'dairy', label: 'Milk & dairy', re: /milk|cheese|butter|cream/i}
];
function foodType(desc) {
  for (var i = 0; i < FOOD_TYPES.length; i++) if (FOOD_TYPES[i].re.test(desc || '')) return FOOD_TYPES[i];
  return {key: 'other', label: 'Other'};
}
function insRange() {
  var a = INS.anchor || todayStr(),
    d = parseDateStr(a),
    s,
    e,
    label,
    o = {day: 'numeric', month: 'short'};
  if (INS.period === 'day') {
    s = e = a;
    label = friendlyDate(a);
  } else if (INS.period === 'week') {
    s = startOfWeek(a);
    e = addDays(s, 6);
    label = parseDateStr(s).toLocaleDateString('en-GB', o) + ' – ' + parseDateStr(e).toLocaleDateString('en-GB', o);
  } else if (INS.period === 'month') {
    s = formatDate(new Date(d.getFullYear(), d.getMonth(), 1));
    e = formatDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    label = d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
  } else {
    s = d.getFullYear() + '-01-01';
    e = d.getFullYear() + '-12-31';
    label = '' + d.getFullYear();
  }
  return {start: s, end: e, label: label};
}
function insShift(dir) {
  var d = parseDateStr(INS.anchor || todayStr());
  if (INS.period === 'day') d.setDate(d.getDate() + dir);
  else if (INS.period === 'week') d.setDate(d.getDate() + 7 * dir);
  else if (INS.period === 'month') d = new Date(d.getFullYear(), d.getMonth() + dir, 1);
  else d = new Date(d.getFullYear() + dir, 0, 1);
  INS.anchor = formatDate(d);
  renderInsights();
}
function insEntries(r) {
  // includes automatic meals (foodOn), only up to today
  var out = [],
    today = todayStr(),
    end = r.end < today ? r.end : today;
  for (var d = r.start; d <= end; d = addDays(d, 1)) out = out.concat(foodOn(d));
  return out;
}
function hbar(label, value, total, sub, color) {
  var pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    '<div class="ins-row"><div class="ins-row-top"><span>' +
    label +
    '</span><span><b>' +
    sub +
    '</b> · ' +
    pct +
    '%</span></div>' +
    '<div class="bar"><span style="width:' +
    pct +
    '%;' +
    (color ? 'background:' + color : '') +
    '"></span></div></div>'
  );
}
/* Vs target: for the chosen measure, how far each day (Week, Month) or the average day of each month (Year) was from
   its own target, as bars up (over) or down (under) from a target line, coloured on target / under / over, with the
   period's total and its gap. Tap a day's bar to open that day. Only counted days go into the totals. */
var INS_MEASURES = {
  cal: {label: 'Calories', unit: ' kcal', tk: 'cal'},
  p: {label: 'Protein', unit: 'g', tk: 'p'},
  c: {label: 'Carbs', unit: 'g', tk: 'c'},
  f: {label: 'Fat', unit: 'g', tk: 'f'}
};
function insMeasure() {
  try {
    var m = localStorage.getItem('momentum-ins-measure');
    return INS_MEASURES[m] ? m : 'cal';
  } catch (e) {
    return 'cal';
  }
}
function insVsTarget(r, byDate, days, partial, build) {
  var mk = insMeasure(),
    M = INS_MEASURES[mk],
    today = todayStr(),
    year = INS.period === 'year';
  // on target within 10% (calories on a build goal: up to 12% over); more protein than target is fine on a build goal
  function cls(v, t) {
    if (!v) return ' none';
    if (!t) return '';
    var x = v / t;
    if (x < 0.9) return ' under';
    if (x > (mk === 'cal' && build ? 1.12 : 1.1)) return mk === 'p' && build ? '' : ' over';
    return '';
  }
  var bars = [];
  if (year) {
    for (var mo = 0; mo < 12; mo++) {
      var ds = days.filter(function (d) {
        return parseDateStr(d).getMonth() === mo;
      });
      bars.push({
        label: new Date(2000, mo, 1).toLocaleDateString('en-GB', {month: 'narrow'}),
        n: ds.length,
        v: ds.length
          ? ds.reduce(function (s, d) {
              return s + byDate[d][mk];
            }, 0) / ds.length
          : 0,
        t: ds.length
          ? ds.reduce(function (s, d) {
              return s + dayTargetsFor(d)[M.tk];
            }, 0) / ds.length
          : 0
      });
    }
  } else {
    for (var d = r.start; d <= r.end; d = addDays(d, 1)) {
      var dd = parseDateStr(d),
        has = byDate[d] && d <= today;
      bars.push({
        day: d,
        label:
          INS.period === 'week'
            ? dd.toLocaleDateString('en-GB', {weekday: 'narrow'})
            : dd.getDate() % 5 === 1
              ? '' + dd.getDate()
              : '',
        v: has ? byDate[d][mk] : 0,
        t: has ? dayTargetsFor(d)[M.tk] : 0,
        sofar: has && (d === today || days.indexOf(d) < 0)
      });
    }
  }
  var sv = 0,
    st = 0;
  days.forEach(function (d) {
    sv += byDate[d][mk];
    st += dayTargetsFor(d)[M.tk];
  });
  var n = days.length,
    gap = sv - st,
    sign = function (x) {
      return (x >= 0 ? '+' : '−') + Math.abs(Math.round(x)).toLocaleString('en-GB');
    };
  var when = INS.period === 'week' ? 'This week' : INS.period === 'month' ? 'This month' : 'This year';
  if (r.end < today) when = INS.period === 'week' ? 'That week' : INS.period === 'month' ? 'That month' : 'That year';
  var sum =
    n && !partial
      ? '<div class="vt-sum ' +
        cls(sv, st).trim() +
        '"><b>' +
        when +
        ': ' +
        Math.round(sv).toLocaleString('en-GB') +
        M.unit +
        '</b> of ' +
        Math.round(st).toLocaleString('en-GB') +
        M.unit +
        ' target · <b>' +
        sign(gap) +
        M.unit +
        '</b><span>' +
        sign(gap / n) +
        M.unit +
        ' a day over ' +
        n +
        ' day' +
        (n === 1 ? '' : 's') +
        '</span></div>'
      : '<div class="vt-sum"><span>No finished days yet: the total starts once a day is over.</span></div>';
  // the chart shows only the gap: the line is the target, bars go up for over and down for under
  var gaps = bars.map(function (b) {
    return b.v && b.t ? b.v - b.t : 0;
  });
  var up = Math.max.apply(null, gaps.concat([0])),
    dn = -Math.min.apply(null, gaps.concat([0])),
    span = up + dn || 1,
    few = bars.length <= 12;
  var zero = Math.min(80, Math.max(20, (up / span) * 100)); // where the target line sits, % from the top
  var k = Math.min(up ? zero / up : Infinity, dn ? (100 - zero) / dn : Infinity);
  if (!isFinite(k)) k = 0; // % of height per unit
  var seg =
    '<div class="wkseg vt-seg">' +
    Object.keys(INS_MEASURES)
      .map(function (k) {
        return (
          '<button type="button" data-ins-measure="' +
          k +
          '"' +
          (k === mk ? ' class="on"' : '') +
          '>' +
          INS_MEASURES[k].label +
          '</button>'
        );
      })
      .join('') +
    '</div>';
  return (
    '<div class="card"><h2>' +
    (year ? 'Daily average vs target, by month' : 'Each day vs target') +
    '</h2>' +
    seg +
    sum +
    '<div class="vt-chart"><div class="vt-plot"><div class="vt-zero" style="top:' +
    zero.toFixed(1) +
    '%"></div>' +
    bars
      .map(function (b, i) {
        var g = gaps[i],
          c = cls(b.v, b.t),
          h = Math.abs(g) * k,
          pos = g >= 0 ? 'bottom:' + (100 - zero).toFixed(1) + '%' : 'top:' + zero.toFixed(1) + '%';
        var bar =
          b.v && b.t
            ? '<div class="vt-bar' +
              c +
              (b.sofar ? ' sofar' : '') +
              '" style="' +
              pos +
              ';height:' +
              Math.max(h, 1.5).toFixed(1) +
              '%">' +
              (few ? '<span class="ins-val' + c + (g < 0 ? ' dn' : '') + '">' + sign(g) + '</span>' : '') +
              '</div>'
            : '';
        return '<div class="vt-col"' + (b.day && b.v ? ' data-ins-day="' + b.day + '"' : '') + '>' + bar + '</div>';
      })
      .join('') +
    '</div><div class="vt-xs">' +
    bars
      .map(function (b) {
        return '<span>' + b.label + '</span>';
      })
      .join('') +
    '</div></div>' +
    '<div class="ins-legend"><span class="lg ok"></span>On target <span class="lg under"></span>Under <span class="lg over"></span>Over <span class="lg tl"></span>Target</div>' +
    '<p class="ins-note" style="margin:8px 0 0">' +
    (year
      ? 'Each bar is how far the average day in that month was from its target: up is over, down is under.'
      : 'Each bar is how far that day was from its target: up is over, down is under. Tap a day to see it.' +
        (bars.some(function (b) {
          return b.sofar;
        })
          ? ' Faded bars are not counted yet.'
          : '')) +
    '</p></div>'
  );
}
document.addEventListener('click', function (e) {
  var m = e.target.closest('[data-ins-measure]');
  if (m) {
    try {
      localStorage.setItem('momentum-ins-measure', m.dataset.insMeasure);
    } catch (_) {}
    renderInsights();
    return;
  }
  var d = e.target.closest('[data-ins-day]');
  if (d) {
    INS.period = 'day';
    INS.anchor = d.dataset.insDay;
    renderInsights();
    window.scrollTo(0, 0);
  }
});
/* A food's name for these lists: without "- estimate", and cut at the first comma when what comes before it names the
   food clearly ("Alpen muesli, no added sugar" → "Alpen muesli"). Foods are still counted by their full name. */
function shortFood(name) {
  var n = String(name || '')
      .replace(/\s*[-–]\s*estimate\s*$/i, '')
      .trim(),
    i = n.indexOf(',');
  return n.length > 24 && i >= 12 ? n.slice(0, i) : n;
}
function renderInsights() {
  var el = $('insights-content');
  if (!el) return;
  document.querySelectorAll('#ins-periods button').forEach(function (b) {
    b.classList.toggle('active', b.dataset.period === INS.period);
  });
  if (!state.ready || !state.goals) {
    el.innerHTML =
      '<div class="card"><div class="loading-note">' +
      (state.ready ? 'Set your goals first.' : 'Loading…') +
      '</div></div>';
    return;
  }
  var r = insRange();
  $('ins-label').textContent = r.label;
  var entries = insEntries(r),
    g = state.goals,
    build = isBuildGoal(g.goalType),
    today = todayStr();
  if (!entries.length) {
    el.innerHTML =
      '<div class="card"><div class="empty" style="padding:28px 8px">No food logged in this period.</div></div>';
    return;
  }
  var byDate = {};
  entries.forEach(function (f) {
    var t = byDate[f.date] || (byDate[f.date] = {cal: 0, p: 0, c: 0, f: 0});
    t.cal += num(f.calories);
    t.p += num(f.protein);
    t.c += num(f.carbs);
    t.f += num(f.fat);
  });
  // counted days: finished days with at least 1,000 kcal logged (today is still going, so it waits until tomorrow)
  var days = Object.keys(byDate)
      .filter(function (d) {
        return INS.period === 'day' || (byDate[d].cal >= 1000 && d < today);
      })
      .sort(),
    partial = false;
  if (!days.length) {
    days = Object.keys(byDate).sort();
    partial = true;
  }
  var counted =
    INS.period === 'day'
      ? entries
      : entries.filter(function (f) {
          return days.indexOf(f.date) >= 0;
        });
  var n = days.length || 1,
    sum = {cal: 0, p: 0, c: 0, f: 0, tcal: 0, tp: 0, tc: 0, tf: 0},
    onTarget = 0;
  days.forEach(function (d) {
    var t = byDate[d],
      tg = dayTargetsFor(d);
    sum.cal += t.cal;
    sum.p += t.p;
    sum.c += t.c;
    sum.f += t.f;
    sum.tcal += tg.cal;
    sum.tp += tg.p;
    sum.tc += tg.c;
    sum.tf += tg.f;
    var ratio = tg.cal ? t.cal / tg.cal : 0;
    if (build ? ratio >= 0.9 && ratio <= 1.12 : ratio >= 0.9 && ratio <= 1.05) onTarget++;
  });
  var avg = {
    cal: sum.cal / n,
    p: sum.p / n,
    c: sum.c / n,
    f: sum.f / n,
    tcal: sum.tcal / n,
    tp: sum.tp / n,
    tc: sum.tc / n,
    tf: sum.tf / n
  };
  function tile(label, v, t, unit) {
    var ratio = t ? v / t : 0,
      cls = ratio < 0.9 ? 'under' : ratio > 1.1 && !(label === 'Protein' && build) ? 'over' : 'ok'; // extra protein is fine when building
    return (
      '<div class="ins-tile ' +
      cls +
      '"><div class="ins-tile-label">' +
      label +
      '</div><div class="ins-tile-val">' +
      Math.round(v) +
      unit +
      '</div><div class="ins-tile-sub">of ' +
      Math.round(t) +
      unit +
      ' · ' +
      Math.round(ratio * 100) +
      '%</div></div>'
    );
  }
  var html =
    '<div class="card"><h2>' +
    (INS.period === 'day' ? 'This day' : 'Daily average') +
    '</h2><div class="ins-tiles">' +
    tile('Calories', avg.cal, avg.tcal, '') +
    tile('Protein', avg.p, avg.tp, 'g') +
    tile('Carbs', avg.c, avg.tc, 'g') +
    tile('Fat', avg.f, avg.tf, 'g') +
    '</div>' +
    (INS.period !== 'day'
      ? '<div class="ins-foot">' +
        (partial
          ? 'No finished days yet, so this is what you’ve logged so far.'
          : days.length +
            ' finished day' +
            (days.length === 1 ? '' : 's') +
            ' counted · ' +
            onTarget +
            ' on calorie target' +
            (byDate[today] && today >= r.start && today <= r.end ? ' · today counts from tomorrow' : '')) +
        '</div>'
      : '') +
    '</div>';
  if (INS.period === 'day') {
    var mb = MEALS.map(function (m) {
      return {
        label: MEAL_LABELS[m].replace('-workout', ''),
        v: entries
          .filter(function (f) {
            return f.meal === m;
          })
          .reduce(function (s, f) {
            return s + num(f.calories);
          }, 0)
      };
    }).filter(function (b) {
      return b.v;
    });
    var mmax =
      Math.max.apply(
        null,
        mb
          .map(function (b) {
            return b.v;
          })
          .concat([1])
      ) * 1.15;
    html +=
      '<div class="card"><h2>Calories by meal</h2><div class="ins-chart">' +
      mb
        .map(function (b) {
          return (
            '<div class="ins-col"><span class="ins-val">' +
            Math.round(b.v) +
            '</span><div class="ins-bar" style="height:' +
            ((b.v / mmax) * 100).toFixed(1) +
            '%"></div><div class="ins-x">' +
            b.label +
            '</div></div>'
          );
        })
        .join('') +
      '</div></div>';
  } else html += insVsTarget(r, byDate, days, partial, build);
  // target vs actual
  var rows = [
      ['Calories', avg.cal, avg.tcal, ' kcal'],
      ['Protein', avg.p, avg.tp, 'g'],
      ['Carbs', avg.c, avg.tc, 'g'],
      ['Fat', avg.f, avg.tf, 'g']
    ],
    worst = null;
  html +=
    '<div class="card"><h2>Target vs actual' +
    (INS.period === 'day' ? '' : ' (per day)') +
    '</h2><div class="tva"><div class="tva-h"><span></span><span>Ate</span><span>Target</span><span>Gap</span></div>' +
    rows
      .map(function (x) {
        var gap = x[1] - x[2],
          pct = x[2] ? gap / x[2] : 0,
          cls = Math.abs(pct) <= 0.1 || (x[0] === 'Protein' && build && gap > 0) ? 'ok' : gap < 0 ? 'under' : 'over';
        if (x[0] !== 'Calories' && Math.abs(pct) > 0.1 && (!worst || Math.abs(pct) > Math.abs(worst.pct)))
          worst = {name: x[0], gap: gap, pct: pct};
        return (
          '<div class="tva-r ' +
          cls +
          '"><span>' +
          x[0] +
          '</span><span>' +
          Math.round(x[1]) +
          x[3] +
          '</span><span>' +
          Math.round(x[2]) +
          x[3] +
          '</span><span class="gap">' +
          (gap >= 0 ? '+' : '−') +
          Math.abs(Math.round(gap)) +
          x[3] +
          '</span></div>'
        );
      })
      .join('') +
    '</div>';
  if (worst) {
    var fix = '';
    if (worst.name === 'Carbs' && worst.gap < 0) fix = foodFix(-worst.gap, CARB_FOODS, 'c', 'g carbs');
    else if (worst.name === 'Protein' && worst.gap < 0) fix = foodFix(-worst.gap, PROTEIN_FOODS, 'p', 'g protein');
    else if (worst.name === 'Protein')
      fix =
        'Protein is well covered. You could swap some protein for carbs, e.g. half the egg whites for 50g more oats.';
    else if (worst.name === 'Fat' && worst.gap > 0)
      fix = 'Cut back on the highest-fat items below, such as fast food, chocolate or fatty meat.';
    else if (worst.name === 'Carbs') fix = 'Carbs are above target; fine on training days, trim on rest days.';
    else fix = 'Fat is low; a handful of nuts or some olive oil would cover it.';
    html +=
      '<div class="tva-fix"><b>Biggest gap: ' +
      worst.name.toLowerCase() +
      ' ' +
      (worst.gap < 0 ? 'short by ' : 'over by ') +
      Math.abs(Math.round(worst.gap)) +
      'g' +
      (INS.period === 'day' ? '' : ' a day') +
      '.</b> ' +
      fix +
      '</div>';
  }
  html += '</div>';
  // macro split
  var tot = {p: 0, c: 0, f: 0, cal: 0};
  counted.forEach(function (f) {
    tot.p += num(f.protein);
    tot.c += num(f.carbs);
    tot.f += num(f.fat);
    tot.cal += num(f.calories);
  });
  var mk = tot.p * 4 + tot.c * 4 + tot.f * 9 || 1,
    tk = num(g.targetProtein) * 4 + num(g.targetCarbs) * 4 + num(g.targetFat) * 9 || 1;
  function seg(v, t) {
    return Math.round((v / t) * 100);
  }
  html +=
    '<div class="card"><h2>Macro split (% of calories)</h2><p class="ins-note">How your calories divide between protein, carbs and fat (protein and carbs have 4 kcal a gram, fat 9). The target is the same split worked out from your target grams.</p>' +
    '<div class="ins-split"><span class="sp p" style="width:' +
    seg(tot.p * 4, mk) +
    '%"></span><span class="sp c" style="width:' +
    seg(tot.c * 4, mk) +
    '%"></span><span class="sp f" style="width:' +
    seg(tot.f * 9, mk) +
    '%"></span></div>' +
    '<div class="ins-split-key"><span><i class="p"></i>Protein ' +
    seg(tot.p * 4, mk) +
    '% <em>(target ' +
    seg(num(g.targetProtein) * 4, tk) +
    '%)</em></span>' +
    '<span><i class="c"></i>Carbs ' +
    seg(tot.c * 4, mk) +
    '% <em>(target ' +
    seg(num(g.targetCarbs) * 4, tk) +
    '%)</em></span>' +
    '<span><i class="f"></i>Fat ' +
    seg(tot.f * 9, mk) +
    '% <em>(target ' +
    seg(num(g.targetFat) * 9, tk) +
    '%)</em></span></div></div>';
  // by meal
  var mealTot = {};
  counted.forEach(function (f) {
    mealTot[f.meal] = (mealTot[f.meal] || 0) + num(f.calories);
  });
  html +=
    '<div class="card"><h2>By meal</h2><p class="ins-note">Calories eaten at each meal' +
    (INS.period === 'day' ? '' : ', on average a day') +
    ', and its share of everything you ate.</p>' +
    MEALS.filter(function (m) {
      return mealTot[m];
    })
      .map(function (m) {
        return hbar(MEAL_LABELS[m], mealTot[m], tot.cal, Math.round(mealTot[m] / n) + ' kcal/day');
      })
      .join('') +
    '</div>';
  // by food type
  var typeTot = {},
    typeLbl = {};
  counted.forEach(function (f) {
    var t = foodType(f.description);
    typeTot[t.key] = (typeTot[t.key] || 0) + num(f.calories);
    typeLbl[t.key] = t.label;
  });
  var typeColors = {alcohol: 'var(--warn)', treats: 'var(--energy)'};
  html +=
    '<div class="card"><h2>By food type</h2><p class="ins-note">Calories from each kind of food' +
    (INS.period === 'day' ? '' : ', on average a day') +
    ', and its share of everything you ate.</p>' +
    Object.keys(typeTot)
      .sort(function (a, b) {
        return typeTot[b] - typeTot[a];
      })
      .map(function (k) {
        return hbar(typeLbl[k], typeTot[k], tot.cal, Math.round(typeTot[k] / n) + ' kcal/day', typeColors[k]);
      })
      .join('') +
    '</div>';
  // foods and what they provided
  var foods = {};
  counted.forEach(function (f) {
    var nm = (f.description || '').replace(/\s*\(.*?\)\s*/g, ' ').trim(),
      k = nm.toLowerCase();
    var o = foods[k] || (foods[k] = {name: nm, cal: 0, p: 0, c: 0, f: 0, count: 0});
    o.cal += num(f.calories);
    o.p += num(f.protein);
    o.c += num(f.carbs);
    o.f += num(f.fat);
    o.count++;
  });
  var list = Object.keys(foods).map(function (k) {
    return foods[k];
  });
  function sources(key, label, total) {
    var top = list
      .filter(function (o) {
        return o[key] > 0;
      })
      .sort(function (a, b) {
        return b[key] - a[key];
      })
      .slice(0, 4);
    return (
      '<div class="src"><div class="src-h">' +
      label +
      ' <span>' +
      Math.round(total) +
      'g total</span></div>' +
      top
        .map(function (o) {
          var pct = total ? Math.round((o[key] / total) * 100) : 0;
          return (
            '<div class="src-r"><span class="nm">' +
            escapeHtml(shortFood(o.name)) +
            '</span><span class="v">' +
            Math.round(o[key]) +
            'g · ' +
            pct +
            '%</span></div><div class="bar thin"><span style="width:' +
            pct +
            '%"></span></div>'
          );
        })
        .join('') +
      '</div>'
    );
  }
  html +=
    '<div class="card"><h2>Where your macros came from</h2><p class="ins-note">The foods that gave you the most of each, and their share of it.</p>' +
    sources('p', 'Protein', tot.p) +
    sources('c', 'Carbs', tot.c) +
    sources('f', 'Fat', tot.f) +
    '</div>';
  html +=
    '<div class="card"><h2>Foods and what they provided</h2><div class="fx"><div class="fx-h"><span>Food</span><span>kcal</span><span>P</span><span>C</span><span>F</span></div>' +
    list
      .sort(function (a, b) {
        return b.cal - a.cal;
      })
      .slice(0, 10)
      .map(function (o) {
        return (
          '<div class="fx-r"><span class="nm">' +
          escapeHtml(shortFood(o.name)) +
          (o.count > 1 ? ' <em>×' + o.count + '</em>' : '') +
          '</span><span>' +
          Math.round(o.cal) +
          '</span><span>' +
          Math.round(o.p) +
          '</span><span>' +
          Math.round(o.c) +
          '</span><span>' +
          Math.round(o.f) +
          '</span></div>'
        );
      })
      .join('') +
    '</div><div class="ins-foot">Totals for the ' +
    (INS.period === 'day' ? 'day' : 'days counted') +
    '. P, C, F in grams.</div></div>';
  el.innerHTML = html;
}
$('ins-periods').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-period]');
  if (!b) return;
  INS.period = b.dataset.period;
  INS.anchor = todayStr();
  renderInsights();
});
$('ins-prev').addEventListener('click', function () {
  insShift(-1);
});
$('ins-next').addEventListener('click', function () {
  insShift(1);
});
