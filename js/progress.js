/* Momentum Coach · progress.js: Progress › Body & weight: weigh-ins, body readings, the verdict, charts with personal
   scales, the waist graph and All readings. (Progress › Food Insights is in insights.js.)
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- PROGRESS ----------
function datesInRange(start, n) {
  var a = [];
  for (var i = 0; i < n; i++) a.push(addDays(start, i));
  return a;
}
function avgWeighinField(dates, field) {
  var v = dates
    .map(function (d) {
      var r = state.weighins[d];
      return r && num(r[field]) > 0 ? num(r[field]) : null;
    })
    .filter(function (x) {
      return x != null;
    });
  return v.length
    ? v.reduce(function (a, b) {
        return a + b;
      }, 0) / v.length
    : null;
}
function avgFoodField(dates, field) {
  var v = dates
    .map(function (d) {
      var it = foodOn(d);
      return it.length
        ? it.reduce(function (s, f) {
            return s + num(f[field]);
          }, 0)
        : null;
    })
    .filter(function (x) {
      return x != null;
    });
  return v.length
    ? v.reduce(function (a, b) {
        return a + b;
      }, 0) / v.length
    : null;
}
/* Personal chart scales. Nothing is fixed to one person: each scale is centred on that person's early readings (the
   middle of their first five) with a band that suits the measure, so the app fits anyone who uses it. Weight also
   stretches to include the goal. A reading outside the band widens the scale to fit it. */
var SCALE_BANDS = {
  weightKg: {pct: 0.03, goal: true}, // ±3%, plus the goal weight
  waistCm: {pct: 0.1}, // ±10% (31 in → 28–34 in)
  bodyFatPct: {abs: 4}, // ±4 points (10% → 6–14%)
  skeletalMusclePct: {abs: 3}, // ±3 points
  visceralFat: {abs: 3, min: 1}, // ±3 on the scale's rating
  restingHr: {abs: 10, min: 30} // ±10 bpm
};
function fieldReadings(field) {
  // [{d, v}] oldest first, raw stored values
  return Object.keys(state.weighins)
    .filter(function (d) {
      var w = state.weighins[d];
      return w && !w.deleted && num(w[field]) > 0;
    })
    .sort()
    .map(function (d) {
      return {d: d, v: num(state.weighins[d][field])};
    });
}
/* {lo, hi, step} in display units: labels every step, faint lines every half step. 'shown' are the values on the chart;
   'step' can be fixed (the waist graph uses 1 in or 2 cm). */
function personalScale(field, toDisp, shown, step) {
  var band = SCALE_BANDS[field] || {pct: 0.1},
    first = fieldReadings(field)
      .slice(0, 5)
      .map(function (x) {
        return x.v;
      })
      .sort(function (a, b) {
        return a - b;
      });
  if (!first.length) return null;
  var base = toDisp(first[Math.floor((first.length - 1) / 2)]),
    w = band.abs != null ? band.abs : base * band.pct,
    lo = base - w,
    hi = base + w;
  var t = band.goal && state.goals && num(state.goals.targetWeight) ? toDisp(num(state.goals.targetWeight)) : null;
  if (t != null) {
    lo = Math.min(lo, t - w / 3);
    hi = Math.max(hi, t + w / 3);
  }
  if (band.min != null) lo = Math.max(lo, band.min);
  if (!step) {
    var r = hi - lo;
    step =
      [0.5, 1, 2, 5, 10, 20, 50].filter(function (x) {
        return r / x <= 8;
      })[0] || 100;
  }
  lo = Math.round(lo / step) * step;
  hi = Math.round(hi / step) * step;
  if (hi <= lo) hi = lo + step;
  if (t != null) {
    while (t > hi - step / 4) hi += step;
    while (t < lo + step / 4) lo -= step;
  } // the goal never sits on the edge
  (shown || []).forEach(function (v) {
    while (v < lo) lo -= step;
    while (v > hi) hi += step;
  });
  return {lo: lo, hi: hi, step: step};
}
/* A chart over the last 'days' days, or from the first reading if that's more recent (at least a week shown), so a
   new user's chart uses the full width from day one. */
function lineChart(field, days, H, toDisp) {
  var today = todayStr(),
    rs = fieldReadings(field);
  if (!rs.length) return null;
  var span = Math.min(days, Math.max(7, Math.round((parseDateStr(today) - parseDateStr(rs[0].d)) / 864e5) + 1)),
    start = addDays(today, -(span - 1)),
    pts = [];
  for (var i = 0; i < span; i++) {
    var r = state.weighins[addDays(start, i)];
    pts.push({i: i, v: r && !r.deleted && num(r[field]) > 0 ? toDisp(num(r[field])) : null});
  }
  var vals = pts.filter(function (p) {
    return p.v != null;
  });
  if (!vals.length) return null;
  var sc = personalScale(
      field,
      toDisp,
      vals.map(function (p) {
        return p.v;
      })
    ),
    mn = sc.lo,
    mx = sc.hi;
  var W = 280,
    L = 30,
    R = 6,
    T = 10,
    B = 14,
    pw = W - L - R,
    ph = H - T - B;
  function X(i) {
    return L + (i / (span - 1)) * pw;
  }
  function Y(v) {
    return T + (1 - (v - mn) / (mx - mn)) * ph;
  }
  return {
    pts: pts,
    vals: vals,
    X: X,
    Y: Y,
    W: W,
    H: H,
    L: L,
    T: T,
    pw: pw,
    ph: ph,
    mn: mn,
    mx: mx,
    step: sc.step,
    start: start,
    span: span
  };
}
/* horizontal lines for a chart's scale: a line every step and a faint one every half step; labels on every step
   ('all') or only the top and bottom ('ends', for the small charts) */
function scaleLines(c, labels) {
  var h = '';
  for (var g = c.mn; g <= c.mx + 1e-9; g += c.step / 2) {
    var lab = Math.abs(g / c.step - Math.round(g / c.step)) < 1e-9,
      y = c.Y(g).toFixed(1);
    h +=
      '<line x1="' +
      c.L +
      '" x2="' +
      (c.L + c.pw) +
      '" y1="' +
      y +
      '" y2="' +
      y +
      '" stroke="var(--border)" stroke-width="' +
      (lab ? 1 : 0.5) +
      '"' +
      (lab ? '' : ' opacity=".55"') +
      '/>' +
      (lab && (labels === 'all' || Math.abs(g - c.mn) < 1e-9 || Math.abs(g - c.mx) < 1e-9)
        ? '<text x="' +
          (c.L - 5) +
          '" y="' +
          (+y + 3) +
          '" text-anchor="end" font-size="9" fill="var(--muted)">' +
          +g.toFixed(1) +
          '</text>'
        : '');
  }
  return h;
}
function buildWeightChart() {
  var c = lineChart('weightKg', 56, 130, wDisp);
  if (!c)
    return '<div class="empty" style="padding:24px 8px">No weigh-ins yet. Log your weight above to start your trend.</div>';
  var avg = [];
  for (var k = 0; k < c.span; k++) {
    var w = [];
    for (var j = Math.max(0, k - 6); j <= k; j++) if (c.pts[j].v != null) w.push(c.pts[j].v);
    if (w.length >= 2)
      avg.push({
        i: k,
        v:
          w.reduce(function (a, b) {
            return a + b;
          }, 0) / w.length
      });
  }
  var path = avg
    .map(function (p, i) {
      return (i ? 'L' : 'M') + c.X(p.i).toFixed(1) + ' ' + c.Y(p.v).toFixed(1);
    })
    .join(' ');
  return (
    '<svg viewBox="0 0 ' +
    c.W +
    ' ' +
    c.H +
    '" style="width:100%;height:auto;display:block" role="img" aria-label="Weight trend">' +
    scaleLines(c, 'all') +
    c.vals
      .map(function (p) {
        return (
          '<circle cx="' +
          c.X(p.i).toFixed(1) +
          '" cy="' +
          c.Y(p.v).toFixed(1) +
          '" r="2.2" fill="var(--muted)" opacity=".55"/>'
        );
      })
      .join('') +
    (path
      ? '<path d="' +
        path +
        '" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
      : '') +
    '</svg>'
  );
}
function buildMiniChart(field) {
  var c = lineChart(field, 56, 68, function (v) {
    return v;
  });
  if (!c || c.vals.length < 2) return '';
  var path = c.vals
    .map(function (p, i) {
      return (i ? 'L' : 'M') + c.X(p.i).toFixed(1) + ' ' + c.Y(p.v).toFixed(1);
    })
    .join(' ');
  return (
    '<svg viewBox="0 0 ' +
    c.W +
    ' ' +
    c.H +
    '" style="width:100%;height:auto;display:block">' +
    scaleLines(c, 'ends') +
    '<path d="' +
    path +
    '" fill="none" stroke="var(--accent-bright)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    c.vals
      .map(function (p) {
        return (
          '<circle cx="' +
          c.X(p.i).toFixed(1) +
          '" cy="' +
          c.Y(p.v).toFixed(1) +
          '" r="2" fill="var(--accent-bright)"/>'
        );
      })
      .join('') +
    '</svg>'
  );
}
/* Progress › Milestones: the steps to the goal weight (weightMilestones in core.js), reached ones ticked with the day
   the 7-day average got there, the rest with a date at the current pace. A long road shows the last two reached,
   the next five and the goal. */
function buildRoadHtml() {
  var ms = weightMilestones();
  if (!ms) return '';
  var done = ms.items.filter(function (m) {
      return m.reached && !m.goal;
    }),
    ahead = ms.items.filter(function (m) {
      return !m.reached && !m.goal;
    }),
    goal = ms.items[ms.items.length - 1],
    shown = done.slice(-2).concat(ahead.slice(0, 5), [goal]),
    nextKg = ahead.length ? ahead[0].kg : goal.kg;
  var rows = shown
    .map(function (m) {
      var when = m.reached
        ? m.since
          ? 'Reached ' + shortDate(m.since)
          : 'Reached'
        : m.eta
          ? 'around ' + m.eta
          : 'not at this pace';
      var cls = m.reached ? ' reached' : m.kg === nextKg ? ' next' : '';
      return (
        '<div class="road-row' +
        cls +
        '"><span class="road-mark" aria-hidden="true"></span><b>' +
        wTxt(m.kg, 0) +
        (m.goal ? ' · goal' : '') +
        '</b><span class="eta">' +
        when +
        '</span></div>'
      );
    })
    .join('');
  var pace = ms.rr
    ? 'Dates at your current pace: ' +
      (ms.rr.rate >= 0 ? '+' : '') +
      wDisp(ms.rr.rate).toFixed(2) +
      ' ' +
      wUnit() +
      ' a week (' +
      ms.rr.basis +
      ').'
    : 'Dates appear after 2 weeks of weigh-ins.';
  return (
    '<div class="card" data-fold-sum="Next: ' +
    wTxt(nextKg, 0) +
    '"><h2>Milestones</h2><p class="subhead">From ' +
    wTxt(ms.start) +
    ' to your goal of ' +
    wTxt(ms.target) +
    '. ' +
    pace +
    '</p>' +
    rows +
    '</div>'
  );
}
function fmtDelta(v, unit) {
  if (v == null) return '';
  return ' <span class="delta ' + (v > 0 ? 'up' : 'down') + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + unit + '</span>';
}
function buildVerdict() {
  var today = todayStr(),
    tw = startOfWeek(today),
    thisD = datesInRange(tw, weekIdx(today) + 1),
    lastD = datesInRange(addDays(tw, -7), 7),
    prevD = datesInRange(addDays(tw, -14), 7);
  var wT = avgWeighinField(thisD, 'weightKg'),
    wL = avgWeighinField(lastD, 'weightKg'),
    wP = avgWeighinField(prevD, 'weightKg');
  var zT = avgWeighinField(thisD, 'waistCm'),
    zL = avgWeighinField(lastD, 'waistCm'),
    zP = avgWeighinField(prevD, 'waistCm');
  var ch = wT != null && wL != null ? wT - wL : null,
    ch2 = wL != null && wP != null ? wL - wP : null;
  var z2 = zT != null && zP != null ? zT - zP : zT != null && zL != null ? zT - zL : null;
  var t = goalTypeNow(),
    u = function (kg) {
      return wDisp(Math.abs(kg)).toFixed(2) + ' ' + wUnit();
    };
  var r = {text: '', pill: 'warn', label: 'Review', apply: null};
  if (ch == null || ch2 == null) {
    r.text =
      'Keep logging daily weigh-ins' +
      (isBuildGoal(t) ? ' and your Saturday waist' : '') +
      '. A trend-based suggestion needs at least two full weeks of data.';
    return r;
  }
  if (isBuildGoal(t)) {
    if (ch > 0.5) {
      r.text =
        'Gaining ' + u(ch) + ' a week, faster than muscle can grow, so much of it would be fat. Remove 150 kcal.';
      r.pill = 'critical';
      r.label = 'Ease off';
      r.apply = -150;
    } else if (z2 != null && z2 > 0.5) {
      r.text =
        'Waist up ' +
        zTxt(z2) +
        ' over two weeks. Trim 150 kcal (carbs) to keep belly fat coming down while you build.';
      r.pill = 'critical';
      r.label = 'Waist rising';
      r.apply = -150;
    } else if (z2 != null && z2 < -0.3 && ch > -0.3) {
      r.text =
        'Waist down ' +
        zTxt(Math.abs(z2)) +
        ' with weight steady: muscle in, belly fat out. Exactly what you want. No change needed.';
      r.pill = 'good';
      r.label = 'Recomp working';
    } else if (ch < 0.1 && ch2 < 0.1) {
      r.text =
        'Weight flat for 2 weeks' +
        (z2 != null ? ' and waist not shrinking' : '') +
        ': add 150 kcal (carbs) to keep building muscle.';
      r.label = 'Add fuel';
      r.apply = 150;
    } else {
      r.text =
        'Gaining ' + u(ch) + ' a week' + (z2 != null ? ' with a steady waist' : '') + ': on track, no change needed.';
      r.pill = 'good';
      r.label = 'On track';
    }
  } else if (t === 'lose') {
    if (ch > -0.2 && ch2 > -0.2) {
      r.text = 'Losing under 0.2 kg a week for 2 weeks: trim 150 kcal to restart progress.';
      r.label = 'Stalled';
      r.apply = -150;
    } else if (ch < -1) {
      r.text = 'Losing ' + u(ch) + ' a week, faster than ideal; you risk losing muscle. Add 150 kcal.';
      r.pill = 'critical';
      r.label = 'Too fast';
      r.apply = 150;
    } else {
      r.text = 'Losing ' + u(ch) + ' a week: a healthy pace. No change needed.';
      r.pill = 'good';
      r.label = 'On track';
    }
  } else {
    if (Math.abs(ch) > 0.3 && Math.abs(ch2) > 0.3 && ch > 0 === ch2 > 0) {
      r.apply = ch > 0 ? -150 : 150;
      r.text =
        (ch > 0 ? 'Gaining' : 'Losing') +
        ' over 0.3 kg a week for 2 weeks: ' +
        (ch > 0 ? 'remove' : 'add') +
        ' 150 kcal to hold steady.';
      r.label = 'Drifting';
    } else {
      r.text = 'Weight steady: on track, no change needed.';
      r.pill = 'good';
      r.label = 'On track';
    }
  }
  if (r.apply && state.goals && state.goals.lastAdjustWeek === tw) {
    r.text += ' Already adjusted this week; give it 7 days to show in your trend.';
    r.apply = null;
  }
  return r;
}
// ---------- Waist graph (Progress) ----------
/* Waist is measured on Saturdays. The graph shows it by week (each week's reading, last 12 weeks), by month (monthly
   average, last 12 months) or by year (yearly average), in inches or cm (the switch sets goals.waistUnit, the same
   setting as on the Goals screen). Scale: personal (SCALE_BANDS), labels every inch or 2 cm. Each view starts at the
   first reading and grows to its full length. */
var WAIST_PER_KEY = 'momentum-waist-period';
function waistPeriod() {
  try {
    var p = localStorage.getItem(WAIST_PER_KEY);
    return p === 'month' || p === 'year' ? p : 'week';
  } catch (e) {
    return 'week';
  }
}
function waistReadings() {
  // [{d, cm}] oldest first
  return Object.keys(state.weighins)
    .filter(function (d) {
      var w = state.weighins[d];
      return w && !w.deleted && num(w.waistCm) > 0;
    })
    .sort()
    .map(function (d) {
      return {d: d, cm: num(state.weighins[d].waistCm)};
    });
}
function waistSeries(per) {
  // [{label, cm|null}] for the chosen view, oldest first
  var all = waistReadings(),
    today = todayStr(),
    out = [],
    avg = function (a) {
      return a.length
        ? a.reduce(function (s, x) {
            return s + x.cm;
          }, 0) / a.length
        : null;
    };
  var short = function (d, o) {
    return parseDateStr(d).toLocaleDateString('en-GB', o);
  };
  var first = all.length ? all[0].d : today,
    t0 = parseDateStr(today),
    f0 = parseDateStr(first);
  var nW = Math.min(
      12,
      Math.max(2, Math.round((parseDateStr(startOfWeek(today)) - parseDateStr(startOfWeek(first))) / 6048e5) + 1)
    ),
    nM = Math.min(12, Math.max(2, (t0.getFullYear() - f0.getFullYear()) * 12 + t0.getMonth() - f0.getMonth() + 1));
  if (per === 'week')
    for (var k = nW - 1; k >= 0; k--) {
      var ws = addDays(startOfWeek(today), -7 * k),
        we = addDays(ws, 6),
        inW = all.filter(function (x) {
          return x.d >= ws && x.d <= we;
        });
      out.push({label: short(ws, {day: 'numeric', month: 'short'}), cm: inW.length ? inW[inW.length - 1].cm : null});
    }
  else if (per === 'month') {
    var t = parseDateStr(today);
    for (var m = nM - 1; m >= 0; m--) {
      var md = new Date(t.getFullYear(), t.getMonth() - m, 1),
        key = formatDate(md).slice(0, 7);
      out.push({
        label: md.toLocaleDateString('en-GB', {month: 'short'}),
        cm: avg(
          all.filter(function (x) {
            return x.d.slice(0, 7) === key;
          })
        )
      });
    }
  } else {
    var y0 = all.length ? +all[0].d.slice(0, 4) : +today.slice(0, 4),
      y1 = +today.slice(0, 4);
    for (var y = Math.max(y0, y1 - 9); y <= y1; y++)
      out.push({
        label: String(y),
        cm: avg(
          all.filter(function (x) {
            return +x.d.slice(0, 4) === y;
          })
        )
      });
  }
  return out;
}
function buildWaistCard() {
  var per = waistPeriod(),
    u = zUnit(),
    all = waistReadings(),
    ser = waistSeries(per),
    pts = [];
  ser.forEach(function (s, i) {
    if (s.cm != null) pts.push({i: i, v: zDisp(s.cm)});
  });
  var head =
    '<div class="card-head"><h2>Waist</h2><div class="useg" role="group" aria-label="Waist units">' +
    ['in', 'cm']
      .map(function (x) {
        return (
          '<button type="button" data-waist-unit="' +
          x +
          '"' +
          (x === u ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') +
          '>' +
          x +
          '</button>'
        );
      })
      .join('') +
    '</div></div>';
  var seg =
    '<div class="wkseg waist-seg">' +
    ['week', 'month', 'year']
      .map(function (p) {
        return (
          '<button type="button" data-waist-per="' +
          p +
          '"' +
          (p === per ? ' class="on"' : '') +
          '>' +
          p.charAt(0).toUpperCase() +
          p.slice(1) +
          '</button>'
        );
      })
      .join('') +
    '</div>';
  var last = all.length ? all[all.length - 1] : null,
    fmt = function (v) {
      return v.toFixed(1) + ' ' + u;
    };
  var sum = last
    ? fmt(zDisp(last.cm)) +
      ' · ' +
      parseDateStr(last.d).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'})
    : 'No waist readings yet';
  var top = '';
  if (last) {
    var first = pts.length ? pts[0].v : null,
      lv = pts.length ? pts[pts.length - 1].v : null,
      d = pts.length > 1 ? lv - first : 0;
    top =
      '<div class="waist-top"><div><b>' +
      fmt(zDisp(last.cm)) +
      '</b><small>Latest, ' +
      parseDateStr(last.d).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}) +
      '</small></div>' +
      (pts.length > 1 && Math.abs(d) >= 0.05
        ? '<span class="' +
          (d < 0 ? 'good' : 'bad') +
          '">' +
          (d > 0 ? '+' : '−') +
          Math.abs(d).toFixed(1) +
          ' ' +
          u +
          ' since ' +
          ser[pts[0].i].label +
          '</span>'
        : '') +
      '</div>';
  }
  // scale: personal to this user (see SCALE_BANDS); lines every 0.5 in or 1 cm, labels every inch or 2 cm
  var sc = personalScale(
      'waistCm',
      zDisp,
      pts.map(function (p) {
        return p.v;
      }),
      u === 'in' ? 1 : 2
    ) || {lo: u === 'in' ? 28 : 71, hi: u === 'in' ? 34 : 87, step: u === 'in' ? 1 : 2},
    lo = sc.lo,
    hi = sc.hi,
    gs = sc.step / 2,
    ls = sc.step;
  var W = 300,
    H = 190,
    L = 30,
    R = 10,
    T = 10,
    B = 22,
    pw = W - L - R,
    ph = H - T - B,
    n = ser.length;
  var X = function (i) {
      return L + (n > 1 ? i / (n - 1) : 0.5) * pw;
    },
    Y = function (v) {
      return T + (1 - (v - lo) / (hi - lo)) * ph;
    };
  var grid = '';
  for (var g = lo; g <= hi + 1e-9; g += gs) {
    var lab = Math.abs(g / ls - Math.round(g / ls)) < 1e-9,
      y = Y(g).toFixed(1);
    grid +=
      '<line x1="' +
      L +
      '" x2="' +
      (L + pw) +
      '" y1="' +
      y +
      '" y2="' +
      y +
      '" stroke="var(--border)" stroke-width="' +
      (lab ? 1 : 0.5) +
      '"' +
      (lab ? '' : ' opacity=".55"') +
      '/>' +
      (lab
        ? '<text x="' +
          (L - 6) +
          '" y="' +
          (+y + 3) +
          '" text-anchor="end" font-size="9" fill="var(--muted)">' +
          g +
          '</text>'
        : '');
  }
  var xl = (
    n > 6
      ? [0, Math.round((n - 1) / 2), n - 1]
      : ser.map(function (_, i) {
          return i;
        })
  )
    .map(function (i) {
      return (
        '<text x="' +
        X(i).toFixed(1) +
        '" y="' +
        (H - 6) +
        '" text-anchor="' +
        (n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle') +
        '" font-size="9" fill="var(--muted)">' +
        ser[i].label +
        '</text>'
      );
    })
    .join('');
  var path = pts
    .map(function (p, i) {
      return (i ? 'L' : 'M') + X(p.i).toFixed(1) + ' ' + Y(p.v).toFixed(1);
    })
    .join(' ');
  var svg =
    '<svg class="waist-chart" viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="img" aria-label="Waist by ' +
    per +
    ' in ' +
    u +
    '">' +
    grid +
    xl +
    (pts.length > 1
      ? '<path d="' +
        path +
        '" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
      : '') +
    pts
      .map(function (p) {
        return (
          '<circle cx="' +
          X(p.i).toFixed(1) +
          '" cy="' +
          Y(p.v).toFixed(1) +
          '" r="3.6" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.5"><title>' +
          ser[p.i].label +
          ': ' +
          fmt(p.v) +
          '</title></circle>'
        );
      })
      .join('') +
    '</svg>';
  var hint = !all.length
    ? 'Measure on Saturday mornings at the belly button, relaxed, after breathing out. Your graph starts here.'
    : pts.length < 2
      ? per === 'week'
        ? 'One reading so far: the line starts with your next Saturday measurement.'
        : 'The line grows as the ' + per + 's go by; Week shows each Saturday.'
      : '';
  return (
    '<div class="card waist-card" data-fold-sum="' +
    escapeHtml(sum) +
    '">' +
    head +
    seg +
    top +
    svg +
    (hint ? '<p class="hint" style="margin:8px 0 0">' + hint + '</p>' : '') +
    '</div>'
  );
}
document.addEventListener('click', function (e) {
  var p = e.target.closest('[data-waist-per]');
  if (p) {
    try {
      localStorage.setItem(WAIST_PER_KEY, p.dataset.waistPer);
    } catch (_) {}
    renderProgress();
    return;
  }
  var u = e.target.closest('[data-waist-unit]');
  if (u && state.goals && u.dataset.waistUnit !== zUnit()) {
    state.goals.waistUnit = u.dataset.waistUnit;
    renderProgress();
    if ($('g-waist-unit')) $('g-waist-unit').value = u.dataset.waistUnit; // show it straight away; saved with your goals
    DB.doc('goals/current').set(Object.assign({}, state.goals, {updatedAt: new Date().toISOString()}));
  }
});
function renderProgress() {
  if (!state.ready) return;
  $('pw-weight-label').textContent = 'Weight (' + wUnit() + ')';
  if ($('pw-waist-label')) $('pw-waist-label').textContent = 'Waist (' + zUnit() + ')';
  $('progress-weight-chart').innerHTML = buildWeightChart();
  $('progress-road').innerHTML = buildRoadHtml();
  $('progress-waist').innerHTML = buildWaistCard();
  $('progress-mini-charts').innerHTML =
    [
      {f: 'skeletalMusclePct', l: 'Skeletal muscle %'},
      {f: 'bodyFatPct', l: 'Body fat %'},
      {f: 'visceralFat', l: 'Visceral fat'},
      {f: 'restingHr', l: 'Resting heart rate (bpm)'}
    ]
      .map(function (m) {
        var ch = buildMiniChart(m.f);
        if (!ch) return '';
        var c = lineChart(m.f, 56, 68, function (v) {
            return v;
          }),
          first = c.vals[0].v,
          last = c.vals[c.vals.length - 1].v,
          dp = m.f === 'restingHr' ? 0 : 1,
          d = last - first;
        if (m.f === 'visceralFat') dp = 0;
        var good = m.f === 'skeletalMusclePct' ? d > 0 : d < 0,
          since = parseDateStr(addDays(c.start, c.vals[0].i)).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short'
          });
        return (
          '<div class="card mini-chart-card"><div class="mc-head"><h3>' +
          m.l +
          '</h3><div class="mc-val">' +
          last.toFixed(dp) +
          (Math.abs(d) >= Math.pow(10, -dp)
            ? '<small class="' +
              (good ? 'good' : 'bad') +
              '">' +
              (d > 0 ? '+' : '−') +
              Math.abs(d).toFixed(dp) +
              ' since ' +
              since +
              '</small>'
            : '<small>steady</small>') +
          '</div></div>' +
          ch +
          '</div>'
        );
      })
      .join('') + readingsLogHtml();
  var today = todayStr(),
    tw = startOfWeek(today),
    thisD = datesInRange(tw, weekIdx(today) + 1),
    lastD = datesInRange(addDays(tw, -7), 7);
  var foodD = thisD.filter(function (d) {
    return d !== today;
  });
  if (!foodD.length) foodD = thisD;
  var wT = avgWeighinField(thisD, 'weightKg'),
    wL = avgWeighinField(lastD, 'weightKg'),
    zT = avgWeighinField(thisD, 'waistCm'),
    zL = avgWeighinField(lastD, 'waistCm');
  var cal = avgFoodField(foodD, 'calories'),
    pr = avgFoodField(foodD, 'protein');
  $('progress-weekly-summary').innerHTML =
    '<div class="week-summary-grid">' +
    '<div class="week-stat"><div class="num">' +
    (wT != null ? wDisp(wT).toFixed(1) + wUnit() : '—') +
    fmtDelta(wT != null && wL != null ? wDisp(wT) - wDisp(wL) : null, wUnit()) +
    '</div><div class="label">avg weight</div></div>' +
    '<div class="week-stat"><div class="num">' +
    (zT != null ? zDisp(zT).toFixed(1) + zUnit() : '—') +
    fmtDelta(zT != null && zL != null ? zDisp(zT) - zDisp(zL) : null, zUnit()) +
    '</div><div class="label">waist</div></div>' +
    '<div class="week-stat"><div class="num">' +
    (cal != null ? Math.round(cal) : '—') +
    '</div><div class="label">avg kcal/day</div></div>' +
    '<div class="week-stat"><div class="num">' +
    (pr != null ? Math.round(pr) + 'g' : '—') +
    '</div><div class="label">avg protein/day</div></div>' +
    '<div class="week-stat"><div class="num">' +
    thisD.filter(function (d) {
      return state.weighins[d];
    }).length +
    ' / 7</div><div class="label">days weighed in</div></div>' +
    '<div class="week-stat"><div class="num">' +
    distinctDates(doneIn(tw, today)) +
    '</div><div class="label">sessions done</div></div></div>';
  var v = buildVerdict();
  $('progress-verdict').closest('.card').dataset.foldSum = v.label; // shown when the card is folded
  $('progress-verdict').innerHTML =
    '<div class="verdict-box"><span class="pill ' +
    v.pill +
    '">' +
    v.label +
    '</span><div class="vtext">' +
    v.text +
    (v.apply
      ? '<div style="margin-top:10px"><button type="button" class="btn primary" id="apply-weekly-adjust" data-delta="' +
        v.apply +
        '">Apply: ' +
        (v.apply > 0 ? '+' : '') +
        v.apply +
        ' kcal</button></div>'
      : '') +
    '</div></div>';
}
/* The weigh-in's day: ‹ and › step a day (not past today), and tapping the day opens the calendar, with a dot on
   days that have a weigh-in. Choosing a day fills the form with what was saved for it. */
function setWeighDay(d) {
  var t = todayStr();
  d = d > t ? t : d;
  $('pw-date').value = d;
  $('pw-day-label').textContent = friendlyDate(d);
  $('pw-next').disabled = d >= t;
  prefillWeighin();
}
$('pw-prev').addEventListener('click', function () {
  setWeighDay(addDays($('pw-date').value, -1));
});
$('pw-next').addEventListener('click', function () {
  setWeighDay(addDays($('pw-date').value, 1));
});
$('pw-day-label').addEventListener('click', function () {
  calToggle({
    label: this,
    sel: $('pw-date').value,
    mark: function (d) {
      return state.weighins[d] ? 'on' : '';
    },
    legend: '<div class="cal-key"><span><i class="cal-dot on"></i>Weighed in</span></div>',
    pick: setWeighDay
  });
});
setWeighDay(todayStr());
function prefillWeighin() {
  var d = $('pw-date').value || todayStr(),
    w = state.weighins[d] || {};
  $('pw-weight').value = num(w.weightKg) ? +wDisp(num(w.weightKg)).toFixed(1) : '';
  [
    ['pw-bodyfat', 'bodyFatPct'],
    ['pw-visceral', 'visceralFat'],
    ['pw-muscle', 'skeletalMusclePct'],
    ['pw-sleep', 'sleepHours'],
    ['pw-steps', 'steps'],
    ['pw-rhr', 'restingHr']
  ].forEach(function (p) {
    $(p[0]).value = num(w[p[1]]) ? w[p[1]] : '';
  });
  $('pw-waist').value = num(w.waistCm) ? +zDisp(num(w.waistCm)).toFixed(1) : '';
  if ($('pw-waist-label')) $('pw-waist-label').textContent = 'Waist (' + zUnit() + ')';
  $('pw-note').value = w.note || '';
}
$('pw-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var d = $('pw-date').value || todayStr(),
    w = num($('pw-weight').value);
  if (!w) return;
  var data = Object.assign({}, state.weighins[d] || {}, {
    date: d,
    weightKg: +wToKg(w).toFixed(2),
    loggedAt: new Date().toISOString()
  });
  [
    ['pw-bodyfat', 'bodyFatPct'],
    ['pw-visceral', 'visceralFat'],
    ['pw-muscle', 'skeletalMusclePct'],
    ['pw-waist', 'waistCm'],
    ['pw-sleep', 'sleepHours'],
    ['pw-steps', 'steps'],
    ['pw-rhr', 'restingHr']
  ].forEach(function (p) {
    if ($(p[0]).value)
      data[p[1]] = p[1] === 'waistCm' ? Math.round(zToCm(num($(p[0]).value)) * 10) / 10 : num($(p[0]).value);
  });
  if ($('pw-note').value.trim()) data.note = $('pw-note').value.trim();
  var old = state.weighins[d],
    save = function () {
      DB.collection('weighins').doc(d).set(data);
      showToast('Weigh-in saved.');
    };
  if (
    old &&
    !old.deleted &&
    num(old.weightKg) &&
    JSON.stringify(Object.assign({}, old, {loggedAt: 0})) !== JSON.stringify(Object.assign({}, data, {loggedAt: 0}))
  )
    confirmDialog('Replace the readings for ' + friendlyDate(d).replace(/^Today$/, 'today') + '?', 'Replace').then(
      function (ok) {
        if (ok) save();
      }
    );
  else save();
});
