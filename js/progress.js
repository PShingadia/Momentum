/* Momentum Coach · progress.js: Progress (weigh-ins, body readings, charts) and Food Insights (everything there is
   built from the food log).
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
function buildRoadHtml() {
  var g = state.goals;
  if (!g || !num(g.targetWeight)) return '';
  var target = num(g.targetWeight),
    cur = currentWeight();
  if (!cur) return '';
  var up = target > cur,
    rr = weeklyRate(),
    start = num(g.startWeight) || cur,
    step = wUnit() === 'lb' ? 2 / 2.20462 : 1,
    steps = [];
  if (up) for (var m = start + step; m < target; m += step) steps.push(m);
  else for (var m2 = start - step; m2 > target; m2 -= step) steps.push(m2);
  steps.push(target);
  var rows = steps
    .map(function (s) {
      var reached = up ? cur >= s : cur <= s;
      return (
        '<div class="road-row' +
        (reached ? ' reached' : '') +
        '"><span>' +
        wTxt(s, 0) +
        '</span><span class="eta">' +
        (reached ? 'reached' : etaFor(s, cur, rr) || '—') +
        '</span></div>'
      );
    })
    .join('');
  var pace = rr
    ? (rr.rate >= 0 ? '+' : '') + wDisp(rr.rate).toFixed(2) + ' ' + wUnit() + '/week (' + rr.basis + ')'
    : 'Pace appears after 2 weeks of weigh-ins.';
  return (
    '<div class="card"><h2>Road to ' + wTxt(target, 0) + '</h2><p class="subhead">' + pace + '</p>' + rows + '</div>'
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
    distinctDates(sessionsIn(tw, today)) +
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
$('pw-date').value = todayStr();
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
$('pw-date').addEventListener('change', prefillWeighin);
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

// ---------- INSIGHTS: food analytics by day / week / month / year ----------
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
            escapeHtml(o.name) +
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
          escapeHtml(o.name) +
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
