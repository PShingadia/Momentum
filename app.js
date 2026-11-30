/* Momentum Coach — app logic */
(function(){
'use strict';
var $ = function(id){ return document.getElementById(id); };
var Store = window.MomentumStore, DB = window.MomentumDB, Cfg = window.MomentumConfig;

var MEALS = ['breakfast','preworkout','postworkout','lunch','dinner','snack'];
var MEAL_LABELS = {breakfast:'Breakfast', preworkout:'Pre-workout', postworkout:'Post-workout', lunch:'Lunch', dinner:'Dinner', snack:'Snack'};
var DAY_KEYS = ['mon','tue','wed','thu','fri','sat','sun'];
var DAY_LABELS = {mon:'Mon', tue:'Tue', wed:'Wed', thu:'Thu', fri:'Fri', sat:'Sat', sun:'Sun'};
var WEEK_ORDER = ['sat','sun','mon','tue','wed','thu','fri']; // training week runs Saturday to Friday
var DEFAULT_SESSION_MIN = 90;
var GOAL_LABELS = {lose:'Lean Cut', maintain:'Maintain', recomp:'Lean Build', gain:'Muscle Build', fitness:'Fitness'};

var state = {
  foodpacks: {},
  db: null, ready: false, goals: null, food: [], exercise: [], plan: null, weighins: {}, foods: {}, meals: {}, skips: {}, away: {}, coach: {},
  foodDate: todayStr(), editingFoodId: null, editingAuto: null, editingExerciseId: null, editingVirtual: null,
  pendingDeletes: {}, foodBase: null, mealBuilderRows: [], exSetsRows: [], exWeekStart: null, reportText: '', goalsFormTouched: false
};

// ---------- helpers ----------
function pad(n){ return n < 10 ? '0' + n : '' + n; }
function formatDate(d){ return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()); }
function todayStr(){ return formatDate(new Date()); }
function parseDateStr(s){ var p = s.split('-'); return new Date(+p[0], +p[1]-1, +p[2]); }
function addDays(s, n){ var d = parseDateStr(s); d.setDate(d.getDate() + n); return formatDate(d); }
function weekdayMon0(s){ return (parseDateStr(s).getDay() + 6) % 7; }
function weekIdx(s){ return (parseDateStr(s).getDay() + 1) % 7; }
function startOfWeek(s){ return addDays(s, -weekIdx(s)); }
function clamp(n, lo, hi){ return Math.max(lo, Math.min(hi, n)); }
function num(v){ var n = parseFloat(v); return isFinite(n) ? n : 0; }
function slugify(s){ return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 80) || 'item'; }
function escapeHtml(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function distinctDates(arr){ var s = {}; arr.forEach(function(x){ s[x.date] = 1; }); return Object.keys(s).length; }
function shortDate(s){ return parseDateStr(s).toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short'}); }
function friendlyDate(s){
  var t = todayStr();
  if (s === t) return 'Today'; if (s === addDays(t, -1)) return 'Yesterday'; if (s === addDays(t, 1)) return 'Tomorrow';
  return shortDate(s);
}
function defaultMeal(){ var h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : h < 21 ? 'dinner' : 'snack'; }

// weight units: everything is stored in kg, shown in the chosen unit
function wUnit(){ return state.goals && state.goals.units === 'lb' ? 'lb' : 'kg'; }
function wDisp(kg){ return wUnit() === 'lb' ? kg * 2.20462 : kg; }
function wToKg(v){ return wUnit() === 'lb' ? v / 2.20462 : v; }
function zUnit(){ return state.goals && state.goals.waistUnit === 'cm' ? 'cm' : 'in'; }
function zDisp(cm){ return zUnit() === 'in' ? cm / 2.54 : cm; }
function zToCm(v){ return zUnit() === 'in' ? v * 2.54 : v; }
function zTxt(cm, d){ return zDisp(cm).toFixed(d == null ? 1 : d) + ' ' + zUnit(); }
function wTxt(kg, d){ return wDisp(kg).toFixed(d == null ? 1 : d) + ' ' + wUnit(); }

// ---------- toast ----------
var toastTimer = null, toastUndoFn = null;
function showToast(msg, onUndo, label){
  $('toast-msg').textContent = msg;
  $('toast-undo').style.display = onUndo ? '' : 'none'; $('toast-undo').textContent = label || 'Undo';
  $('toast').hidden = false; toastUndoFn = onUndo || null;
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ $('toast').hidden = true; toastUndoFn = null; }, label ? 8000 : 5000);
}
$('toast-undo').addEventListener('click', function(){ clearTimeout(toastTimer); $('toast').hidden = true; if (toastUndoFn) toastUndoFn(); toastUndoFn = null; });

// ---------- icons ----------
var ICONS = {
  strength: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7v10M19 7v10M2 12h3M19 12h3M8 12h8M5 9.5v5M19 9.5v5"/></svg>',
  run: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="4.5" r="1.5" fill="currentColor" stroke="none"/><path d="M16 7.5l-3 3-4.5 1.2M16 7.5l2.5 2-1 4.3M8.5 11.7l2.3 4-2 4.8M12.8 15.7l2.4 1-1 3.8"/></svg>',
  cycle: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="3.2"/><circle cx="18.5" cy="17.5" r="3.2"/><path d="M5.5 17.5L10 8h4l4.5 9.5M10 8l2 4h5M12 12l-2.3 5.3"/></svg>',
  walk: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 4a1.8 1.8 0 110 3.6A1.8 1.8 0 0113 4z"/><path d="M12 9l-3 2-1 4M12 9l1 5 3 2M13 14l-2 7M16 16l1 5"/></svg>',
  activity: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2-7 4 14 2-7h6"/></svg>',
  breakfast: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h12v5a4 4 0 01-4 4H8a4 4 0 01-4-4V8z"/><path d="M16 9h2a2 2 0 010 4h-2M8 2v2M12 2v2"/></svg>',
  lunch: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11h18a9 6.5 0 01-9 7 9 6.5 0 01-9-7z"/><path d="M12 11V4"/></svg>',
  dinner: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v8a2 2 0 002 2 2 2 0 002-2V2M8 12v10M16 2c-1.5 1.5-2 3-2 5s.5 3 2 4v11"/></svg>',
  snack: '<svg class="exicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8c-3 0-5 2.6-5 6.2S9.2 21 11.7 21c1 0 1.5-.5 2.3-.5s1.3.5 2.3.5c2.5 0 4.7-4.2 4.7-7.8 0-1.9-1-3.4-2.5-4.1"/><path d="M12 8c0-2 1-3 2.5-3"/></svg>'
};
var TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l5 5L20 6"/></svg>';
function getExerciseIcon(type){
  var t = (type || '').toLowerCase();
  if (/run/.test(t)) return ICONS.run;
  if (/cycl|bike|ride/.test(t)) return ICONS.cycle;
  if (/walk|hike/.test(t)) return ICONS.walk;
  if (/back|arm|leg|chest|shoulder|strength|gym|lift|upper|lower|full ?body|push|pull|core|weights/.test(t)) return ICONS.strength;
  return ICONS.activity;
}
function getMealIcon(m){ return ICONS[m] || (m === 'preworkout' ? ICONS.breakfast : m === 'postworkout' ? (ICONS.strength || ICONS.snack) : ICONS.snack); }

// ---------- routine: sessions, auto meals, skips, away ----------
function isAway(d){ var a = state.away; return Object.keys(a).some(function(k){ return d >= a[k].from && d <= a[k].to; }); }
function skipId(kind, d, key){ return kind + '|' + d + '|' + key; }
function isSkipped(kind, d, key){ return !!state.skips[skipId(kind, d, key)]; }
function addSkip(kind, d, key, extra){ return DB.collection('skips').doc(skipId(kind, d, key)).set(Object.assign({ date: d, kind: kind, key: key }, extra || {})); }
function removeSkip(kind, d, key){ return DB.collection('skips').doc(skipId(kind, d, key)).delete(); }

function planFor(d){ return state.plan ? (state.plan[DAY_KEYS[weekdayMon0(d)]] || []) : null; }
function defaultDetails(type){
  var t = (type || '').toLowerCase();
  if (/run/.test(t)) return { durationMin: 30, intensity: 'moderate', caloriesBurned: 300 };
  if (/cycl|bike|ride/.test(t)) return { durationMin: 90, intensity: 'moderate', caloriesBurned: 600 };
  if (/walk|hike/.test(t)) return { durationMin: 90, intensity: 'light', caloriesBurned: 400 };
  return { durationMin: DEFAULT_SESSION_MIN, intensity: 'moderate', caloriesBurned: 0 };
}
function planDetails(type){ var det = (state.plan && state.plan.details) || {}; return det[type] || defaultDetails(type); }
function sameType(a, b){ return (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase(); }
function realSessionsOn(d){ return state.exercise.filter(function(x){ return x.date === d && !state.pendingDeletes[x.id]; }); }
function sessionsOn(d){
  var out = realSessionsOn(d).map(function(x){ return Object.assign({}, x, { virtual: false }); });
  var p = planFor(d), start = state.plan && state.plan.startDate;
  if (p && p.length && (!start || d >= start) && !isAway(d)) {
    p.forEach(function(type){
      var key = slugify(type);
      if (isSkipped('ex', d, key)) return;
      if (out.some(function(r){ return sameType(r.type, type); })) return;
      var det = planDetails(type);
      out.push({ id: 'v|' + d + '|' + key, key: key, date: d, type: type, durationMin: num(det.durationMin) || DEFAULT_SESSION_MIN,
        intensity: det.intensity || 'moderate', caloriesBurned: num(det.caloriesBurned), notes: 'From routine', virtual: true });
    });
  }
  return out;
}
function sessionsIn(a, b){ var out = []; for (var d = a; d <= b; d = addDays(d, 1)) out = out.concat(sessionsOn(d)); return out; }
function sessionById(id){
  if (id.indexOf('v|') === 0) { var d = id.split('|')[1]; return sessionsOn(d).filter(function(s){ return s.id === id; })[0] || null; }
  var x = state.exercise.filter(function(e){ return e.id === id; })[0]; return x ? Object.assign({}, x, { virtual: false }) : null;
}

function autoMeals(){ return Object.keys(state.meals).map(function(id){ return Object.assign({ id: id }, state.meals[id]); }).filter(function(m){ return m.auto && m.auto.days && m.auto.days.length; }); }
function baseName(s){ return String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[~\s]+/g, ' ').trim(); }
function foodOn(d){
  var real = state.food.filter(function(f){ return f.date === d && !state.pendingDeletes[f.id]; });
  if (d > todayStr() || isAway(d)) return real;
  var out = real.slice();
  autoMeals().forEach(function(m){
    if (m.auto.start && d < m.auto.start) return;
    if (m.auto.days.indexOf(DAY_KEYS[weekdayMon0(d)]) < 0) return;
    if (isSkipped('meal', d, m.id)) return;
    (m.items || []).forEach(function(it, idx){
      var meal = it.meal || 'breakfast';
      if (isSkipped('item', d, m.id + '.' + idx)) return;
      if (real.some(function(r){ return baseName(r.description) === baseName(it.description); })) return;
      out.push({ id: 'a|' + d + '|' + m.id + '|' + idx, date: d, meal: meal, description: it.description, calories: num(it.calories),
        protein: num(it.protein), carbs: num(it.carbs), fat: num(it.fat), auto: true, mealId: m.id, mealName: m.name, idx: idx });
    });
  });
  return out;
}

// ---------- targets & totals ----------
function goalTypeNow(){ return state.goals ? (state.goals.goalType || 'maintain') : 'maintain'; }
function isBuildGoal(t){ return t === 'gain' || t === 'recomp'; }
function heroTitle(){
  if (!state.goals) return 'Momentum Coach';
  var n = (state.goals.name || '').trim(), l = GOAL_LABELS[state.goals.goalType] || 'Coach';
  return n ? n + ' · ' + l : l;
}
function dayTargetsFor(d){
  var g = state.goals || {}, ss = sessionsOn(d);
  var rest = !!state.plan && ss.length === 0;
  var burned = ss.reduce(function(s, x){ return s + num(x.caloriesBurned); }, 0);
  var extra = Math.round(burned * num(g.eatBack));
  return { cal: (rest ? Math.max(0, num(g.targetCalories) - 200) : num(g.targetCalories)) + extra, p: num(g.targetProtein),
    c: (rest ? Math.max(0, num(g.targetCarbs) - 50) : num(g.targetCarbs)) + Math.round(extra / 4), f: num(g.targetFat), rest: rest, burned: burned, extra: extra };
}
function readingsLogHtml(){
  var ds = Object.keys(state.weighins).filter(function(d){ var w = state.weighins[d]; return w && !w.deleted && (num(w.weightKg) || num(w.bodyFatPct) || num(w.restingHr) || num(w.waistCm)); }).sort().reverse();
  if (!ds.length) return '';
  var lim = state.readingsAll ? ds.length : 14, f = function(v, dp){ return num(v) ? (+num(v)).toFixed(dp) : '<span class="muted">–</span>'; };
  return '<div class="card"><h2>All readings</h2><div class="subhead" style="margin:-6px 0 10px">Every weigh-in you’ve logged, newest first. Tap a row to edit it.</div><div class="rl-wrap"><table class="rl"><thead><tr><th>Date</th><th>Weight</th><th>Fat %</th><th>Visc.</th><th>Muscle %</th><th>RHR</th><th>Waist</th></tr></thead><tbody>' +
    ds.slice(0, lim).map(function(d){ var w = state.weighins[d];
      return '<tr data-rl="' + d + '"><td>' + parseDateStr(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + '</td><td>' + (num(w.weightKg) ? wDisp(num(w.weightKg)).toFixed(1) : '<span class="muted">–</span>') + '</td><td>' + f(w.bodyFatPct, 1) + '</td><td>' + f(w.visceralFat, 0) + '</td><td>' + f(w.skeletalMusclePct, 1) + '</td><td>' + f(w.restingHr, 0) + '</td><td>' + (num(w.waistCm) ? zDisp(num(w.waistCm)).toFixed(1) : '<span class="muted">–</span>') + '</td></tr>'; }).join('') +
    '</tbody></table></div>' + (ds.length > lim ? '<button type="button" class="btn small" data-rl-all style="margin-top:10px">Show all ' + ds.length + '</button>' : '') + '</div>';
}
document.addEventListener('click', function(e){
  if (e.target.closest('[data-rl-all]')) { state.readingsAll = true; renderProgress(); return; }
  var r = e.target.closest('tr[data-rl]'); if (r) { $('pw-date').value = r.dataset.rl; prefillWeighin(); $('pw-form').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  var p = e.target.closest('[data-wkp]'); if (p) { try { localStorage.setItem('momentum-wk-period', p.dataset.wkp); } catch(_){} renderToday(); }
});
function periodSoFarHtml(today){
  var per = 'week'; try { per = localStorage.getItem('momentum-wk-period') || 'week'; } catch(e){}
  var td = parseDateStr(today), y = td.getFullYear(), m = td.getMonth(), start, end, fmt = function(n){ return Math.round(n).toLocaleString('en-GB'); };
  if (per === 'month') { start = today.slice(0, 8) + '01'; end = addDays(m === 11 ? (y + 1) + '-01-01' : y + '-' + String(m + 2).padStart(2, '0') + '-01', -1); }
  else if (per === 'year') { start = y + '-01-01'; end = y + '-12-31'; }
  else { per = 'week'; start = startOfWeek(today); end = addDays(start, 6); }
  var groups = [], gi = {}, eat = 0, tgt = 0, run = 0, prot = 0, logged = 0, first = null;
  for (var d = start; d <= today; d = addDays(d, 1)) {
    var key, label, dt = parseDateStr(d);
    if (per === 'week') { key = d; label = dt.toLocaleDateString('en-GB', { weekday: 'short' }); }
    else if (per === 'month') { var wk = startOfWeek(d); key = wk; label = 'w/c ' + parseDateStr(wk < start ? start : wk).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
    else { key = d.slice(0, 7); label = dt.toLocaleDateString('en-GB', { month: 'short' }); }
    if (!gi[key]) { gi[key] = { label: label, eat: 0, tg: 0, n: 0, today: false }; groups.push(gi[key]); }
    var G = gi[key]; if (d === today) G.today = true;
    var t = dayTotalsFor(d); if (!t.n) continue;
    if (!first) first = d;
    var g = dayTargetsFor(d); G.eat += t.cal; G.tg += g.cal; G.n++; eat += t.cal; tgt += g.cal; prot += t.p; logged++;
  }
  if (!logged || !(tgt > 0)) return '';
  groups.forEach(function(G){ if (G.n) { G.diff = G.eat - G.tg; run += G.diff; G.run = run; } });
  if (per !== 'week') groups = groups.filter(function(G){ return G.n || G.today; });
  var remTg = 0, remDays = 0; for (var dd = addDays(today, 1); dd <= end; dd = addDays(dd, 1)) { if (isAway(dd)) continue; remTg += dayTargetsFor(dd).cal; remDays++; }
  var tolFor = function(t){ return Math.max(150, t * 0.03); }, cumT = 0, tol = tolFor(tgt), st = Math.abs(run) <= tol ? 'on' : run < 0 ? 'under' : 'over';
  var sign = function(n){ return (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n)); };
  var unit = { week: 'Day', month: 'Week', year: 'Month' }[per];
  var head = st === 'on' ? 'On track for the ' + per : run < 0 ? 'Under for the ' + per + ' so far' : 'Over for the ' + per + ' so far';
  var range = per === 'week' ? parseDateStr(start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' – ' + parseDateStr(end).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
    : per === 'month' ? td.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : String(y);
  var seg = '<div class="wkseg">' + ['week','month','year'].map(function(p){ return '<button type="button" data-wkp="' + p + '"' + (p === per ? ' class="on"' : '') + '>' + p.charAt(0).toUpperCase() + p.slice(1) + '</button>'; }).join('') + '</div>';
  return '<div class="card wk-card"><div class="wk-top"><h2>This ' + per + ' so far</h2>' + seg + '</div><div class="subhead" style="margin:-2px 0 12px">' + range + ' · ' + unit.toLowerCase() + 's add up as you go' + (per !== 'week' && first > start ? ' · logging since ' + parseDateStr(first).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '') + '</div>' +
    '<div class="wk-head ' + st + '"><div class="wk-big">' + sign(run) + '<small>kcal</small></div><div><b>' + head + '</b><span>' + fmt(eat) + ' eaten of ' + fmt(tgt) + ' target · ' + logged + ' day' + (logged === 1 ? '' : 's') + ' logged</span></div></div>' +
    '<div class="wk-table"><div class="wk-row wk-th"><span>' + unit + '</span><span>Eaten</span><span>Target</span><span>' + unit + '</span><span>Running</span></div>' +
    groups.map(function(G){ if (!G.n) return '<div class="wk-row muted"><span>' + G.label + (G.today ? ' (today)' : '') + '</span><span class="wk-none">Nothing logged</span></div>';
      cumT += G.tg; var dt = tolFor(G.tg / G.n) * Math.sqrt(G.n), rt = tolFor(cumT);
      return '<div class="wk-row' + (G.today ? ' today' : '') + '"><span>' + G.label + (G.today ? ' <em>so far</em>' : '') + '</span><span>' + fmt(G.eat) + '</span><span>' + fmt(G.tg) + '</span><span class="' + (G.diff < -dt ? 'u' : G.diff > dt ? 'o' : 'k') + '">' + sign(G.diff) + '</span><span class="run ' + (Math.abs(G.run) <= rt ? 'k' : G.run < 0 ? 'u' : 'o') + '">' + sign(G.run) + '</span></div>'; }).join('') + '</div>' +
    '<p class="hint" style="margin:10px 0 0">Protein: ' + fmt(prot / logged) + ' g a day on average (target ' + fmt(num((state.goals || {}).targetProtein)) + ' g).' +
    ' Average ' + fmt(eat / logged) + ' kcal a day against ' + fmt(tgt / logged) + '.' +
    (remDays ? (Math.abs(run / remDays) <= 500 ? ' To finish the ' + per + ' on target, aim for about <b>' + fmt((remTg - run) / remDays) + ' kcal</b> a day on the ' + remDays + ' day' + (remDays === 1 ? '' : 's') + ' left.'
      : ' That’s too much to make up safely, so just hit each day’s target from here.') : '') + '</p></div>';
}
function weekSoFarHtml(today){
  var ws = startOfWeek(today), rows = [], eat = 0, tgt = 0, run = 0, prot = 0, logged = 0, fmt = function(n){ return Math.round(n).toLocaleString('en-GB'); };
  for (var i = 0; i < 7; i++) { var d = addDays(ws, i); if (d > today) break;
    var t = dayTotalsFor(d), g = dayTargetsFor(d), dn = parseDateStr(d).toLocaleDateString('en-GB', { weekday: 'short' });
    if (!t.n) { rows.push({ d: dn, none: true, today: d === today }); continue; }
    var diff = t.cal - g.cal; eat += t.cal; tgt += g.cal; run += diff; prot += t.p; logged++;
    rows.push({ d: dn, eat: t.cal, tg: g.cal, diff: diff, run: run, today: d === today }); }
  if (!logged || !(tgt > 0)) return '';
  var remTg = 0, remDays = 0; for (var j = 0; j < 7; j++) { var dd = addDays(ws, j); if (dd > today) { remTg += dayTargetsFor(dd).cal; remDays++; } }
  var tol = Math.max(150, tgt * 0.03), state_ = Math.abs(run) <= tol ? 'on' : run < 0 ? 'under' : 'over';
  var sign = function(n){ return (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n)); };
  var head = state_ === 'on' ? 'On track for the week' : run < 0 ? 'Under for the week so far' : 'Over for the week so far';
  var html = '<div class="card wk-card"><h2>This week so far</h2><div class="subhead" style="margin:-6px 0 12px">' + parseDateStr(ws).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' – ' +
    parseDateStr(addDays(ws, 6)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · days add up as you go</div>' +
    '<div class="wk-head ' + state_ + '"><div class="wk-big">' + sign(run) + '<small>kcal</small></div><div><b>' + head + '</b><span>' + fmt(eat) + ' eaten of ' + fmt(tgt) + ' target · ' + logged + ' day' + (logged === 1 ? '' : 's') + '</span></div></div>' +
    '<div class="wk-table"><div class="wk-row wk-th"><span>Day</span><span>Eaten</span><span>Target</span><span>Day</span><span>Running</span></div>' +
    rows.map(function(r){ return r.none ? '<div class="wk-row muted"><span>' + r.d + (r.today ? ' (today)' : '') + '</span><span class="wk-none">Nothing logged</span></div>'
      : '<div class="wk-row' + (r.today ? ' today' : '') + '"><span>' + r.d + (r.today ? ' <em>so far</em>' : '') + '</span><span>' + fmt(r.eat) + '</span><span>' + fmt(r.tg) + '</span><span class="' + (r.diff < -tol / 2 ? 'u' : r.diff > tol / 2 ? 'o' : 'k') + '">' + sign(r.diff) + '</span><span class="run ' + (Math.abs(r.run) <= tol ? 'k' : r.run < 0 ? 'u' : 'o') + '">' + sign(r.run) + '</span></div>'; }).join('') + '</div>' +
    '<p class="hint" style="margin:10px 0 0">Protein: ' + fmt(prot / logged) + ' g a day on average (target ' + fmt(num((state.goals || {}).targetProtein)) + ' g).' +
    (remDays ? ' To finish the week on target, aim for about <b>' + fmt((remTg - run) / remDays) + ' kcal</b> a day on the ' + remDays + ' day' + (remDays === 1 ? '' : 's') + ' left.' : '') + '</p></div>';
  return html;
}
function dayTotalsFor(d){
  var items = foodOn(d), meals = {};
  items.forEach(function(f){ meals[f.meal] = 1; });
  function sum(k){ return items.reduce(function(s, f){ return s + num(f[k]); }, 0); }
  return { n: items.length, meals: Object.keys(meals).length, cal: sum('calories'), p: sum('protein'), c: sum('carbs'), f: sum('fat') };
}
function weightAvgEnding(end, days){
  var v = [];
  for (var i = 0; i < days; i++) { var r = state.weighins[addDays(end, -i)]; if (r && num(r.weightKg) > 0) v.push(num(r.weightKg)); }
  return { n: v.length, avg: v.length ? v.reduce(function(a, b){ return a + b; }, 0) / v.length : null };
}
function currentWeight(){
  var a = weightAvgEnding(todayStr(), 7); if (a.n) return a.avg;
  var keys = Object.keys(state.weighins).sort();
  for (var i = keys.length - 1; i >= 0; i--) if (num(state.weighins[keys[i]].weightKg) > 0) return num(state.weighins[keys[i]].weightKg);
  return state.goals ? num(state.goals.currentWeight) : 0;
}
function weeklyRate(){
  var t = todayStr(), a = weightAvgEnding(t, 7), b = weightAvgEnding(addDays(t, -21), 7);
  if (a.n >= 2 && b.n >= 2) return { rate: (a.avg - b.avg) / 3, basis: '4-week trend' };
  var c = weightAvgEnding(addDays(t, -7), 7);
  if (a.n >= 2 && c.n >= 2) return { rate: a.avg - c.avg, basis: '2-week trend' };
  return null;
}
function etaFor(targetKg, cur, rr){
  if (!rr || !rr.rate) return null;
  var weeks = (targetKg - cur) / rr.rate;
  if (!isFinite(weeks) || weeks <= 0 || weeks > 104) return null;
  var d = parseDateStr(todayStr()); d.setDate(d.getDate() + Math.round(weeks * 7));
  return d.toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'});
}

// ---------- tabs ----------
$('tabbar').addEventListener('click', function(e){
  var btn = e.target.closest('button[data-tab]'); if (!btn) return;
  goToTab(btn.dataset.tab);
});
function goToTab(name){
  var navName = name === 'insights' ? 'progress' : name;
  document.querySelectorAll('nav.tabbar button').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === navName); });
  document.querySelectorAll('.view').forEach(function(v){ v.classList.toggle('active', v.id === 'view-' + name); });
  window.scrollTo(0, 0);
  if (name === 'food' && !state.editingFoodId) { state.foodDate = todayStr(); $('food-date').value = todayStr(); $('food-meal').value = defaultMeal(); renderFood(); }
  if (name === 'exercise' && !state.editingExerciseId) $('ex-date').value = todayStr();
  if (name === 'progress') { $('pw-date').value = todayStr(); prefillWeighin(); renderProgress(); }
  if (name === 'insights') renderInsights();
  if (name === 'coach') renderCoachTab();
}
document.addEventListener('click', function(e){ var sb = e.target.closest('[data-sub]'); if (sb) { goToTab(sb.dataset.sub); return; }
  if (e.target.closest('#gear-btn')) { goToTab('goals'); return; } if (e.target.closest('[data-back-today]')) { goToTab('coach'); return; }
  if (e.target.closest('[data-goto-coach]')) { goToTab('coach'); return; } });

// ---------- hero ----------
function setGreeting(){
  var h = new Date().getHours(), text = h < 12 ? 'Good morning' : (h < 18 ? 'Good afternoon' : 'Good evening');
  var nm = state.goals && state.goals.name ? ', ' + state.goals.name : '';
  $('greeting-h1').textContent = heroTitle();
  $('greeting-eyebrow').textContent = text + nm + ' · ' + new Date().toLocaleDateString('en-GB', {weekday:'long', day:'numeric', month:'long'});
}
function setHeroStats(html){ $('hero-stats').innerHTML = html; }
function renderHeroGoal(){
  var el = $('hero-goal'), g = state.goals;
  if (!g || !num(g.targetWeight)) { el.innerHTML = ''; return; }
  var target = num(g.targetWeight), start = num(g.startWeight) || num(g.currentWeight), cur = currentWeight();
  if (!start || !cur) { el.innerHTML = ''; return; }
  var span = target - start, pct = span ? clamp((cur - start) / span, 0, 1) * 100 : 100, eta = etaFor(target, cur, weeklyRate());
  el.innerHTML = '<div class="hero-road"><div class="hero-road-row"><span>' + wTxt(start) + '</span><b>' + wTxt(cur) + ' now</b><span>' + wTxt(target) + '</span></div>' +
    '<div class="hero-bar"><span style="width:' + Math.max(3, pct).toFixed(0) + '%"></span></div>' +
    (eta ? '<div class="hero-eta">On pace to reach ' + wTxt(target, 0) + ' around ' + eta + '</div>' : '') + '</div>';
}

// ---------- TODAY ----------
function rhrBaseline(day){ // median resting heart rate over the 14 days before 'day' (needs 4+ readings)
  var v = [];
  for (var i = 1; i <= 14; i++) { var r = state.weighins[addDays(day, -i)]; if (r && num(r.restingHr) > 0) v.push(num(r.restingHr)); }
  if (v.length < 4) return 0; v.sort(function(a, b){ return a - b; }); var m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function quickWeighForm(){
  return '<form class="qw-form" id="qw-form"><div class="qw-row"><input type="number" id="qw-weight" step="0.1" min="0" placeholder="Weight ' + wUnit() + '" inputmode="decimal" required>' +
    '<button type="submit" class="btn primary">Save</button></div></form>';
}
function sessionActions(s){ // revealed by swiping the row left
  return '<div class="swipe-acts"><button type="button" class="sa-move" data-move="' + escapeHtml(s.id) + '" tabindex="-1">Move</button>' +
    '<button type="button" class="sa-del" data-skip="' + escapeHtml(s.id) + '" tabindex="-1">' + (!s.virtual ? 'Delete' : s.date < todayStr() ? 'I skipped it' : 'Skip') + '</button></div>';
}
function buildChecklistHtml(p){
  var hour = new Date().getHours(), today = todayStr(), w = p.weighinToday, build = isBuildGoal(p.goalType), items = [];
  var wk = w && num(w.weightKg) > 0;
  if (!p.noReadings) {
  items.push({ label: 'Weigh in', done: wk, msg: wk ? wTxt(num(w.weightKg)) + ' logged.' : 'First thing, after the bathroom, before food.', custom: wk ? '' : quickWeighForm() });
  var rh = w && num(w.restingHr) > 0 ? num(w.restingHr) : 0, rb = rhrBaseline(today);
  items.push({ label: 'Resting heart rate', done: !!rh,
    msg: rh ? rh + ' bpm logged' + (rb ? (rh >= rb + 5 ? '. That’s ' + Math.round(rh - rb) + ' above your usual ' + Math.round(rb) + ': take it easier today if you feel run down.' : ' (your usual is about ' + Math.round(rb) + ').') : '.') : 'On waking, sitting up, before coffee. Use your heart rate app.',
    custom: rh ? '' : '<form class="qw-form" data-quick-field="restingHr"><div class="qw-row"><input type="number" step="1" min="30" max="120" placeholder="Resting HR (bpm)" inputmode="numeric"><button type="submit" class="btn primary">Save</button></div></form>' });
  if (weekIdx(today) === 0) {
    var waistLogged = p.weekWeighins.some(function(x){ return x.waistCm; });
    items.push({ label: 'Measure your waist', done: waistLogged,
      msg: waistLogged ? 'Done. This is your best measure of belly fat.' : 'Saturday check-in: tape at the navel, relaxed, before food.',
      custom: waistLogged ? '' : '<form class="qw-form" data-quick-field="waistCm"><div class="qw-row"><input type="number" step="0.1" min="0" placeholder="Waist (' + zUnit() + ')" inputmode="decimal"><button type="submit" class="btn primary">Save</button></div></form>' });
  }
  }
  var ss = p.sessions;
  if (!ss.length) {
    var planned = planFor(today) || [];
    items.push({ label: 'Rest day', done: true, msg: planned.length ? 'Session skipped or moved. Your calorie target is 200 lower today.' : 'Rest and recover. Your calorie target is 200 lower today.' });
  } else {
    ss.forEach(function(s){
      var msg = s.virtual ? 'Counts as done from your routine.' : 'Logged.';
      if (build && s.virtual && hour < 17 && !/walk/i.test(s.type)) msg += ' Have some carbs 1–2 hours before, like a banana and 50g oats.';
      if (/cycl|bike|ride/i.test(s.type)) msg += ' Bike ride today: eat a bit more, such as a bagel and a banana.';
      if (!s.virtual && s.notes && /^Moved/.test(s.notes)) msg += ' (' + escapeHtml(s.notes) + ')';
      items.push({ label: escapeHtml(s.type), done: true, msg: msg, acts: sessionActions(s) });
    });
  }
  var eaten = Math.round(p.consumedCal), target = Math.round(p.targetCal), diff = target - eaten;
  var calDone = build ? (diff <= 100 && diff >= -250) : Math.abs(diff) <= 100;
  var proteinGap = Math.round(p.targetProtein - p.consumedProtein), calMsg;
  if (eaten === 0) calMsg = 'Log meals as you eat and I’ll tell you if you’re under or over.';
  else if (calDone) calMsg = 'On target.' + (proteinGap > 15 ? ' Still ' + proteinGap + 'g protein short: add a scoop of whey.' : '');
  else if (diff > 0) {
    var opts = (proteinGap > 15 ? [{n:'a scoop of whey', k:116}] : []).concat(build ?
      [{n:'80g oats', k:300}, {n:'150g cooked rice', k:195}, {n:'a bagel', k:250}, {n:'a banana', k:105}, {n:'150g grapes', k:100}] :
      [{n:'150g chicken breast', k:250}, {n:'200g Greek yoghurt', k:130}, {n:'a banana', k:105}]);
    var picks = [], tot = 0;
    for (var i = 0; i < opts.length && tot < diff * 0.85 && picks.length < 4; i++) { picks.push(opts[i].n); tot += opts[i].k; }
    var fix = (picks.length > 1 ? picks.slice(0, -1).join(', ') + ' and ' + picks[picks.length - 1] : picks[0]) + ' (about ' + tot + ' kcal).';
    calMsg = '<b>' + diff + ' kcal under.</b> ' + (hour >= 21 ? 'Too late to fix tonight. Tomorrow, add: ' + fix : 'Fix: ' + fix) + (proteinGap > 15 ? ' (You’re also ' + proteinGap + 'g short on protein.)' : '');
  } else calMsg = '<b>' + (-diff) + ' kcal over.</b> ' + (build ? 'A little over is fine for building muscle; just don’t add more today.' : 'Fix: skip your next snack or have a lighter dinner.');
  items.push({ label: 'Calories: ' + eaten + ' of ' + target, done: calDone && eaten > 0, msg: calMsg, go: calDone ? null : 'food' });

  if (p.extraDone) items = p.extraDone.concat(items);
  var doneCount = items.filter(function(x){ return x.done; }).length, pc = doneCount / items.length, r = 18, c = 2 * Math.PI * r;
  var html = '<div class="card"><h2>' + parseDateStr(today).toLocaleDateString('en-GB', {weekday:'long'}) + '’s plan</h2>' +
    '<div class="plan-ring"><svg width="46" height="46" viewBox="0 0 46 46"><circle cx="23" cy="23" r="' + r + '" fill="none" stroke="var(--surface-2)" stroke-width="6"/>' +
    '<circle cx="23" cy="23" r="' + r + '" fill="none" stroke="var(--accent)" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + (pc * c).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 23 23)"/></svg>' +
    '<div><div class="pct">' + Math.round(pc * 100) + '%</div><div class="sub">' + doneCount + ' of ' + items.length + ' done today</div></div></div><div class="checklist">';
  var show = p.collapseDone ? items.filter(function(it){ return !it.done; }) : items, hid = p.collapseDone ? items.filter(function(it){ return it.done; }) : [];
  if (p.collapseDone && !show.length) html += '<p class="hint" style="margin:6px 0 0">All done for today. Nice work.</p>';
  function wrapAct(it, h){ return it.acts ? '<div class="swipe">' + it.acts + h.replace('class="check-item', 'class="check-item swipe-row') + '</div>' : h; }
  show.forEach(function(it){
    html += wrapAct(it, '<div class="check-item' + (it.done ? ' done' : '') + '"' + (it.go ? ' data-goto-tab="' + it.go + '"' : '') + '>' +
      '<div class="check-dot">' + (it.done ? TICK : '') + '</div><div class="check-body"><div class="check-label">' + it.label + '</div>' +
      (it.msg ? '<div class="check-msg">' + it.msg + '</div>' : '') + (it.go ? '<div class="check-go">Open Food ›</div>' : '') + (it.custom || '') + '</div></div>');
  });
  if (hid.length) html += '<details class="done-fold"><summary>✓ ' + hid.length + ' done: ' + hid.map(function(it){ return String(it.label).replace(/<[^>]+>/g, ''); }).join(', ') + '</summary>' +
    hid.map(function(it){ return wrapAct(it, '<div class="check-item done"><div class="check-dot">' + TICK + '</div><div class="check-body"><div class="check-label">' + it.label + '</div>' + (it.msg ? '<div class="check-msg">' + it.msg + '</div>' : '') + (it.custom || '') + '</div></div>'); }).join('') + '</details>';
  return html + '</div></div>';
}

function welcomeHtml(){
  return '<div class="card"><div class="empty"><div class="display">Welcome to Momentum Coach</div>' +
    'Moving from the old version? Import your backup file and everything comes straight back.' +
    '<div class="btn-row" style="justify-content:center;margin-top:16px"><button type="button" class="btn primary" data-action="import">Import backup</button>' +
    '<button type="button" class="btn" data-action="goals">Start fresh</button></div></div></div>';
}

function renderToday(){
  var el = $('today-content');
  if (!state.ready) { el.innerHTML = '<div class="card"><div class="loading-note">Loading your plan…</div></div>'; setHeroStats(''); return; }
  setGreeting(); renderHeroGoal();
  if (!state.goals) {
    el.innerHTML = Store.isEmpty() ? welcomeHtml() : '<div class="card"><div class="empty"><div class="display">Set up your goals</div>Tell Momentum Coach what you’re working toward and it will build your daily targets.<div style="margin-top:16px"><button class="btn primary" data-action="goals">Set goals</button></div></div></div>';
    setHeroStats('<div class="hero-stat"><div class="num">—</div><div class="label">set your goals</div></div>');
    return;
  }
  var g = state.goals, today = todayStr(), tot = dayTotalsFor(today), tg = dayTargetsFor(today);
  var remaining = tg.cal - tot.cal, ws = startOfWeek(today);
  var sessionsDone = distinctDates(sessionsIn(ws, today)), weeklyGoal = num(g.weeklyExerciseGoal);
  setHeroStats('<div class="hero-stat"><div class="num">' + Math.round(Math.abs(remaining)) + '</div><div class="label">' + (remaining >= 0 ? 'kcal left' : 'kcal over') + '</div></div>' +
    '<div class="hero-stat"><div class="num">' + sessionsDone + (weeklyGoal ? '/' + weeklyGoal : '') + '</div><div class="label">sessions this week</div></div>');
  var weekWeighins = [];
  for (var i = 0; i <= weekIdx(today); i++) { var wd = addDays(ws, i); if (state.weighins[wd]) weekWeighins.push(state.weighins[wd]); }
  var html = '';

  var pct = tg.cal > 0 ? clamp(tot.cal / tg.cal, 0, 1.3) : 0, good = pct <= 0.9;
  var ringColor = good ? 'url(#ringGrad)' : (pct <= 1 ? 'var(--warn)' : 'var(--critical)'), R = 50, C = 2 * Math.PI * R;
  html += '<div class="card"><h2>Calories today</h2>' + (tg.rest ? '<div class="subhead" style="margin:-6px 0 12px">Rest day: target lowered by 200 kcal (carbs).</div>' : '') +
    '<div class="ring-wrap"><svg class="ring" width="124" height="124" viewBox="0 0 124 124"><defs><linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#C6F432"/><stop offset="100%" stop-color="#DBFF6A"/></linearGradient></defs>' +
    '<circle cx="62" cy="62" r="' + R + '" fill="none" stroke="var(--surface-2)" stroke-width="11"/>' +
    '<circle cx="62" cy="62" r="' + R + '" fill="none" stroke="' + ringColor + '" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + (Math.min(pct, 1) * C).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 62 62)"' +
    (good ? ' style="filter:drop-shadow(0 0 7px rgba(198,244,50,.45))"' : '') + '/></svg>' +
    '<div class="ring-stat"><div class="num">' + Math.round(Math.abs(remaining)) + '</div><div class="label">' + (remaining >= 0 ? 'calories left' : 'over target') + '</div>' +
    '<div class="label">' + Math.round(tot.cal) + ' of ' + Math.round(tg.cal) + ' kcal</div></div></div>' +
    (tg.extra ? '<div class="earned">+' + tg.extra + ' kcal added for today’s training</div>' : '') +
    macroBar('Protein', tot.p, tg.p, false) + macroBar('Carbs', tot.c, tg.c) + macroBar('Fat', tot.f, tg.f) + '</div>';
  html += periodSoFarHtml(today);
  var keep = $('qw-weight') ? $('qw-weight').value : '';
  el.innerHTML = html;
  if (keep && $('qw-weight')) $('qw-weight').value = keep;
}
function macroBar(label, consumed, target, warnOnOver){
  if (warnOnOver == null) warnOnOver = true;
  var over = consumed - target, isOver = target > 0 && over > 0 && warnOnOver, pct = target > 0 ? clamp(consumed / target, 0, 1) * 100 : 0;
  return '<div class="macro"><div class="macro-row"><span>' + label + '</span><span><b>' + Math.round(consumed) + 'g</b> / ' + Math.round(target) + 'g' +
    (isOver ? ' <span class="over-label">+' + Math.round(over) + 'g over</span>' : '') + '</span></div><div class="bar"><span class="' + (isOver ? 'over' : '') + '" style="width:' + pct.toFixed(0) + '%"></span></div></div>';
}

// ---------- coaching engine ----------
var CARB_FOODS = [{n:'80g oats at breakfast', c:52}, {n:'a bagel or 2 slices of toast', c:48}, {n:'150g cooked rice at dinner', c:43}, {n:'a banana before training', c:27}, {n:'150g grapes', c:27}];
var PROTEIN_FOODS = [{n:'150g chicken breast', p:47}, {n:'a scoop of whey', p:24}, {n:'200g Greek yoghurt', p:20}, {n:'3 eggs', p:18}];
function foodFix(gap, list, key, unit){
  var picks = [], sum = 0;
  for (var i = 0; i < list.length && picks.length < 3 && sum < gap * 0.9; i++) { picks.push(list[i]); sum += list[i][key]; }
  var txt = picks.map(function(p){ return p.n + ' (' + p[key] + unit + ')'; }).join(', ');
  return sum < gap * 0.8 ? 'Add ' + txt + ' = +' + sum + unit + ' a day. That closes most of the ' + Math.round(gap) + unit + ' gap; build up the rest over two weeks.' : 'Add ' + txt + ' = +' + sum + unit + ' a day.';
}
function analyzeWeek(){
  var t = goalTypeNow(), today = todayStr(), g = state.goals || {}, days = [];
  for (var i = 1; i <= 7; i++) { var d = addDays(today, -i), tot = dayTotalsFor(d); if (tot.n >= 2 && tot.meals >= 2) days.push({ d: d, tot: tot, tg: dayTargetsFor(d) }); }
  var n = days.length, flags = [], wins = [], need = n >= 7 ? 4 : Math.max(2, Math.ceil(n * 0.6));
  function stat(fn){ return days.filter(fn).length; }
  function avg(fn){ return n ? days.reduce(function(s, x){ return s + fn(x); }, 0) / n : 0; }
  if (n >= 3) {
    if (t !== 'lose' && t !== 'maintain') {
      var cl = stat(function(x){ return x.tot.c < x.tg.c * 0.85; }), ca = avg(function(x){ return x.tot.c; }), ct = avg(function(x){ return x.tg.c; });
      if (cl >= need) flags.push({ sev: (ct - ca) / ct * cl / n, title: 'Carbs are running low', evidence: 'Short on ' + cl + ' of your last ' + n + ' logged days: average ' + Math.round(ca) + 'g vs ' + Math.round(ct) + 'g target.',
        fix: foodFix(ct - ca, CARB_FOODS, 'c', 'g carbs'), why: 'Carbs fuel your training and spare protein for building muscle instead of being burned for energy.' });
      else if (n - cl >= 5) wins.push('Carbs on target ' + (n - cl) + ' of ' + n + ' days.');
    }
    if (isBuildGoal(t)) {
      var kl = stat(function(x){ return x.tot.cal < x.tg.cal * 0.9; }), ka = avg(function(x){ return x.tot.cal; }), kt = avg(function(x){ return x.tg.cal; });
      if (kl >= need) flags.push({ sev: (kt - ka) / kt * kl / n, title: 'Not eating enough to grow', evidence: 'Under target on ' + kl + ' of ' + n + ' days: average ' + Math.round(ka) + ' vs ' + Math.round(kt) + ' kcal.',
        fix: 'Add about ' + Math.round(kt - ka) + ' kcal a day, mostly from carbs: ' + CARB_FOODS[0].n + ' and ' + CARB_FOODS[2].n + '.', why: 'Muscle needs a small surplus; below target your body has nothing spare to build with.' });
    } else if (t === 'lose' || t === 'maintain') {
      var kh = stat(function(x){ return x.tot.cal > x.tg.cal * 1.05; }), kha = avg(function(x){ return x.tot.cal; }), kht = avg(function(x){ return x.tg.cal; });
      if (kh >= need) flags.push({ sev: (kha - kht) / kht * kh / n, title: 'Calories running over', evidence: 'Over target on ' + kh + ' of ' + n + ' days: average ' + Math.round(kha) + ' vs ' + Math.round(kht) + ' kcal.',
        fix: 'Trim about ' + Math.round(kha - kht) + ' kcal a day: start with the highest-calorie snack you log most often.', why: 'Fat loss only happens below your maintenance calories.' });
    }
    var pl = stat(function(x){ return x.tot.p < x.tg.p * 0.9; }), pa = avg(function(x){ return x.tot.p; }), pt = avg(function(x){ return x.tg.p; });
    if (pl >= need) flags.push({ sev: (pt - pa) / pt * pl / n * 1.2, title: 'Protein is short', evidence: 'Under target on ' + pl + ' of ' + n + ' days: average ' + Math.round(pa) + 'g vs ' + Math.round(pt) + 'g.',
      fix: foodFix(pt - pa, PROTEIN_FOODS, 'p', 'g protein'), why: 'Protein repairs and builds muscle after training.' });
    else if (n - pl >= 5) wins.push('Protein on target ' + (n - pl) + ' of ' + n + ' days.');
  }
  var goalS = num(g.weeklyExerciseGoal), sess = distinctDates(sessionsIn(addDays(today, -6), today));
  var history = (state.plan && state.plan.startDate && state.plan.startDate <= addDays(today, -7)) || state.exercise.some(function(x){ return x.date <= addDays(today, -7); });
  if (goalS && sess < goalS && history) flags.push({ sev: (goalS - sess) / goalS * 0.8, title: 'Training sessions are behind', evidence: sess + ' of ' + goalS + ' sessions in the last 7 days.',
    fix: 'Fit the next planned session in today, or move a skipped one to a free day.', why: 'Consistent training is the signal that tells your body to build muscle.' });
  else if (goalS && sess >= goalS) wins.push(sess + ' training sessions in the last 7 days.');
  var sl = [], wc = 0;
  for (var k = 0; k < 7; k++) { var w = state.weighins[addDays(today, -k)]; if (w) { wc++; if (num(w.sleepHours) > 0) sl.push(num(w.sleepHours)); } }
  if (sl.length >= 3) { var sa = sl.reduce(function(a, b){ return a + b; }, 0) / sl.length;
    if (sa < 7) flags.push({ sev: (7 - sa) / 7 * 1.5, title: 'Sleep is short', evidence: 'Averaging ' + sa.toFixed(1) + ' hours over ' + sl.length + ' nights.', fix: 'Lights out 30 minutes earlier this week.', why: 'Muscle repair and appetite control both depend on 7+ hours.' }); }
  var rN = null; for (var q = 0; q < 2 && !rN; q++) { var rw = state.weighins[addDays(today, -q)]; if (rw && num(rw.restingHr) > 0) rN = { v: num(rw.restingHr), d: addDays(today, -q) }; }
  if (rN) { var rB = rhrBaseline(rN.d);
    if (rB && rN.v >= rB + 5) flags.push({ sev: 0.9 + (rN.v - rB - 5) * 0.1, title: 'Resting heart rate is up', evidence: rN.v + ' bpm ' + (rN.d === today ? 'this morning' : 'yesterday') + ' vs your usual ' + Math.round(rB) + ' bpm.',
      fix: 'Swap today’s hardest session for an easy walk, drink more water and get to bed earlier. If it stays up for 3+ days or you feel unwell, rest.', why: 'A raised morning heart rate often means poor sleep, stress, illness coming on or not recovering from training.' });
    else if (rB && rN.v <= rB - 2) wins.push('Resting heart rate ' + rN.v + ' bpm, below your usual ' + Math.round(rB) + '.'); }
  if (wc < 3) flags.push({ sev: 0.12, title: 'Weigh in more often', evidence: wc + ' weigh-in' + (wc === 1 ? '' : 's') + ' in the last 7 days.', fix: 'Weigh in each morning after the bathroom, before food. It takes ten seconds.', why: 'Daily readings make the weekly trend reliable, so target changes are based on fact.' });
  var a7 = weightAvgEnding(today, 7), b7 = weightAvgEnding(addDays(today, -21), 7);
  if (a7.n >= 3 && b7.n >= 3) {
    if (isBuildGoal(t) && a7.avg - b7.avg < 0.2) flags.push({ sev: 0.6, title: 'Weight has stalled for 3 weeks', evidence: '7-day average ' + wTxt(a7.avg) + ' vs ' + wTxt(b7.avg) + ' three weeks ago.',
      fix: 'If your waist isn’t shrinking either, add 150 kcal a day from carbs (about 40g more rice at dinner) and recheck in two weeks.', why: 'If weight and waist are both flat, the surplus has gone and muscle growth slows with it.' });
    if (t === 'lose' && a7.avg - b7.avg > -0.2) flags.push({ sev: 0.6, title: 'Weight loss has stalled', evidence: '7-day average ' + wTxt(a7.avg) + ' vs ' + wTxt(b7.avg) + ' three weeks ago.', fix: 'Trim 150 kcal a day and add 2,000 steps.', why: 'Your body adapts; small adjustments restart progress.' });
  }
  flags.sort(function(a, b){ return b.sev - a.sev; });
  return { days: n, flags: flags, wins: wins };
}
function scoreCell(label, val, sub, hit){
  return '<div class="score ' + (hit === true ? 'hit' : (hit === false ? 'miss' : '')) + '"><div class="score-label">' + label + '</div><div class="score-val">' + val + '</div><div class="score-target">' + sub + '</div></div>';
}
function buildWeekReport(an){
  var ls = addDays(startOfWeek(todayStr()), -7), dates = datesInRange(ls, 7), lines = [];
  var aw = avgWeighinField(dates, 'weightKg'), pw = avgWeighinField(datesInRange(addDays(ls, -7), 7), 'weightKg');
  var wa = avgWeighinField(dates, 'waistCm'), pwa = avgWeighinField(datesInRange(addDays(ls, -7), 7), 'waistCm');
  lines.push('Week of ' + parseDateStr(ls).toLocaleDateString('en-GB', {day:'numeric', month:'short'}));
  if (aw != null) lines.push('Weight: ' + wTxt(aw) + ' avg' + (pw != null ? ' (' + (aw - pw >= 0 ? '+' : '') + wDisp(aw - pw).toFixed(2) + ' ' + wUnit() + ')' : ''));
  if (wa != null) lines.push('Waist: ' + zTxt(wa) + (pwa != null ? ' (' + (wa - pwa >= 0 ? '+' : '') + zDisp(wa - pwa).toFixed(1) + ' ' + zUnit() + ')' : ''));
  var cal = avgFoodField(dates, 'calories'), p = avgFoodField(dates, 'protein'), c = avgFoodField(dates, 'carbs');
  if (cal != null) lines.push('Food: ' + Math.round(cal) + ' kcal, ' + Math.round(p) + 'g protein, ' + Math.round(c) + 'g carbs a day');
  lines.push('Training: ' + distinctDates(sessionsIn(ls, addDays(ls, 6))) + ' sessions');
  if (an.wins.length) lines.push('Keep: ' + an.wins[0]);
  if (an.flags.length) lines.push('Fix: ' + an.flags[0].title + ' — ' + an.flags[0].fix);
  return lines.join('\n');
}
function buildBriefingHtml(){
  if (!state.goals) return '';
  var t = goalTypeNow(), today = todayStr(), y = addDays(today, -1), yt = dayTotalsFor(y), tg = dayTargetsFor(y);
  var html = '<div class="card"><div class="brief-head"><h2>Morning briefing</h2><span class="brief-date">' + escapeHtml(shortDate(today)) + '</span></div><div class="brief-sub">Yesterday</div>';
  if (!yt.n) html += '<div class="brief-empty">Nothing logged yesterday. Log today so I can coach you properly.</div>';
  else {
    var calHit = isBuildGoal(t) ? (yt.cal >= tg.cal * 0.9 && yt.cal <= tg.cal * 1.15) : (yt.cal <= tg.cal * 1.05 && yt.cal >= tg.cal * 0.8);
    var carbHit = isBuildGoal(t) ? yt.c >= tg.c * 0.85 : yt.c <= tg.c * 1.15;
    var ys = sessionsOn(y), planned = planFor(y) || [], trained = ys.length > 0, restY = !trained && planned.length === 0;
    html += '<div class="score-grid">' + scoreCell('Calories', Math.round(yt.cal), 'of ' + Math.round(tg.cal), calHit) +
      scoreCell('Protein', Math.round(yt.p) + 'g', 'of ' + Math.round(tg.p) + 'g', yt.p >= tg.p * 0.9) +
      scoreCell('Carbs', Math.round(yt.c) + 'g', 'of ' + Math.round(tg.c) + 'g', carbHit) +
      scoreCell('Training', trained ? 'Done' : (restY ? 'Rest' : 'Missed'), trained ? escapeHtml(ys[0].type) : (planned.length ? escapeHtml(planned[0]) : 'rest day'), trained || restY) + '</div>';
  }
  var an = analyzeWeek();
  if (an.flags.length) {
    var f = an.flags[0];
    html += '<div class="focus-box"><div class="focus-kicker">Focus this week</div><div class="focus-title">' + f.title + '</div><div class="focus-evidence">' + f.evidence + '</div>' +
      '<div class="focus-fix"><b>Fix:</b> ' + f.fix + '</div><div class="focus-why">Why: ' + f.why + '</div></div>';
    an.flags.slice(1, 3).forEach(function(w){ html += '<div class="watch"><b>Also watch:</b> ' + w.title + '. ' + w.evidence + '</div>'; });
  } else if (an.days < 3) html += '<div class="tip">Log at least 3 full days and I’ll start spotting patterns and telling you what to fix.</div>';
  else html += '<div class="tip"><b>No recurring gaps this week.</b> Keep doing exactly what you’re doing.</div>';
  if (an.wins.length) html += '<div class="win">Win: ' + an.wins[0] + '</div>';
  var ts = sessionsOn(today).filter(function(s){ return !/walk/i.test(s.type); });
  if (ts.length && isBuildGoal(t) && new Date().getHours() < 17) html += '<div class="tip"><b>Fuel today’s session</b> (' + escapeHtml(ts.map(function(s){ return s.type; }).join(' + ')) + '): 40–60g carbs 1–2 hours before, e.g. a banana and 50g oats. Carbs power the session so protein goes to muscle.</div>';
  var wt = state.weighins[today], av = weightAvgEnding(y, 7);
  if (wt && num(wt.weightKg) && av.n >= 3) {
    var diff = num(wt.weightKg) - av.avg;
    if (diff >= 0.5) html += '<div class="tip">Scale is up ' + wDisp(diff).toFixed(1) + ' ' + wUnit() + ' on your 7-day average. That’s water and food (more carbs hold more water), not fat. The trend is what counts.</div>';
    else if (diff <= -0.6) html += '<div class="tip">Scale is down ' + wDisp(-diff).toFixed(1) + ' ' + wUnit() + ' on your average, most likely water. One reading doesn’t change the plan.</div>';
  }
  if (weekIdx(today) === 0) {
    state.reportText = buildWeekReport(an);
    html += '<div class="brief-sub">Last week</div><div class="report">' + escapeHtml(state.reportText) + '</div><button type="button" class="btn small" id="copy-report" style="margin-top:8px">Copy report</button>';
  }
  return html + '</div>';
}

// Today interactions
document.addEventListener('click', function(e){
  var go = e.target.closest('.check-item[data-goto-tab]');
  if (go && !e.target.closest('form,button')) { goToTab(go.dataset.gotoTab); return; }
  var act = e.target.closest('[data-action]');
  if (act) { if (act.dataset.action === 'import') $('import-file').click(); if (act.dataset.action === 'goals') goToTab('goals'); return; }
  if (e.target.closest('#copy-report') && state.reportText) {
    try { navigator.clipboard.writeText(state.reportText).then(function(){ showToast('Report copied.'); }, function(){ showToast('Couldn’t copy here; select the text instead.'); }); }
    catch (err) { showToast('Couldn’t copy here; select the text instead.'); }
    return;
  }
  var mv = e.target.closest('[data-move]'); if (mv) { openMove(mv.dataset.move); return; }
  var sk = e.target.closest('[data-skip]'); if (sk) { skipSession(sk.dataset.skip); return; }
  var ap = e.target.closest('#apply-weekly-adjust');
  if (ap && state.goals) {
    var delta = num(ap.dataset.delta); ap.disabled = true;
    DB.doc('goals/current').update({ targetCalories: Math.round(Math.max(0, num(state.goals.targetCalories) + delta)), targetCarbs: Math.round(Math.max(0, num(state.goals.targetCarbs) + delta / 4)), lastAdjustWeek: startOfWeek(todayStr()) })
      .then(function(){ showToast('Targets updated: ' + (delta > 0 ? '+' : '') + delta + ' kcal from carbs.'); });
  }
});
document.addEventListener('submit', function(e){
  var f = e.target;
  if (f.id === 'qw-form') {
    e.preventDefault();
    var v = num($('qw-weight').value); if (!v) return;
    var t = todayStr();
    DB.collection('weighins').doc(t).set(Object.assign({}, state.weighins[t] || {}, { date: t, weightKg: +wToKg(v).toFixed(2), loggedAt: new Date().toISOString() }));
    showToast('Weight saved.');
  } else if (f.dataset && f.dataset.quickField) {
    e.preventDefault();
    var val = num(f.querySelector('input').value); if (!val) return;
    if (f.dataset.quickField === 'restingHr' && (val < 30 || val > 120)) { showToast('That doesn’t look like a resting heart rate (30–120 bpm).'); return; }
    var d = todayStr(), data = Object.assign({}, state.weighins[d] || {}, { date: d }); data[f.dataset.quickField] = f.dataset.quickField === 'waistCm' ? Math.round(zToCm(val) * 10) / 10 : val;
    DB.collection('weighins').doc(d).set(data); showToast('Saved.');
  }
});

// ---------- sessions: skip & move ----------
function skipSession(id){
  var s = sessionById(id); if (!s) return;
  if (s.virtual) {
    addSkip('ex', s.date, s.key, { type: s.type });
    showToast(s.type + ' skipped on ' + shortDate(s.date) + '.', function(){ removeSkip('ex', s.date, s.key); });
  } else scheduleDelete(id, 'exercise', s.type + ' removed.');
}
var moveOverlay = null;
function openMove(id){
  var s = sessionById(id); if (!s) return;
  if (!moveOverlay) { moveOverlay = document.createElement('div'); moveOverlay.className = 'overlay'; document.body.appendChild(moveOverlay);
    moveOverlay.addEventListener('click', function(e){ if (e.target === moveOverlay || e.target.closest('[data-close]')) moveOverlay.hidden = true; }); }
  var base = s.date < todayStr() ? todayStr() : s.date, d1 = addDays(base, 1), d2 = addDays(base, 2);
  moveOverlay.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-head"><h2>Move ' + escapeHtml(s.type) + '</h2><button type="button" class="sheet-close" data-close aria-label="Close">×</button></div>' +
    '<p class="hint" style="margin-top:-6px">Planned for ' + shortDate(s.date) + '. Calories follow the session to its new day.</p>' +
    '<div class="btn-row">' + (s.date !== todayStr() ? '<button type="button" class="btn" data-to="' + todayStr() + '">Today</button>' : '') +
    '<button type="button" class="btn" data-to="' + d1 + '">' + shortDate(d1) + '</button><button type="button" class="btn" data-to="' + d2 + '">' + shortDate(d2) + '</button></div>' +
    '<div class="row2 field" style="margin-top:14px"><div><label for="move-date">Or pick a date</label><input type="date" id="move-date" value="' + d1 + '"></div><div style="display:flex;align-items:flex-end"><button type="button" class="btn primary block" data-to-pick>Move</button></div></div></div>';
  moveOverlay.hidden = false;
  moveOverlay.querySelectorAll('[data-to]').forEach(function(b){ b.addEventListener('click', function(){ doMove(s, b.dataset.to); }); });
  moveOverlay.querySelector('[data-to-pick]').addEventListener('click', function(){ var v = $('move-date').value; if (v) doMove(s, v); });
}
function doMove(s, to){
  if (moveOverlay) moveOverlay.hidden = true;
  if (to === s.date) return;
  var note = 'Moved from ' + parseDateStr(s.date).toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short'});
  if (s.virtual) {
    var rec = { date: to, type: s.type, durationMin: s.durationMin, intensity: s.intensity, caloriesBurned: s.caloriesBurned, notes: note, loggedAt: new Date().toISOString() };
    addSkip('ex', s.date, s.key, { type: s.type, reason: 'moved', movedTo: to });
    DB.collection('exercise').add(rec).then(function(r){
      showToast(s.type + ' moved to ' + shortDate(to) + '.', function(){ DB.collection('exercise').doc(r.id).delete(); removeSkip('ex', s.date, s.key); });
    });
  } else {
    var orig = state.exercise.filter(function(x){ return x.id === s.id; })[0]; if (!orig) return;
    var upd = Object.assign({}, orig); delete upd.id; var before = Object.assign({}, upd);
    upd.date = to; upd.notes = note;
    DB.collection('exercise').doc(s.id).set(upd);
    showToast(s.type + ' moved to ' + shortDate(to) + '.', function(){ DB.collection('exercise').doc(s.id).set(before); });
  }
}
function scheduleDelete(id, col, label){
  state.pendingDeletes[id] = true; renderAll();
  var timer = setTimeout(function(){ if (!state.pendingDeletes[id]) return; delete state.pendingDeletes[id]; DB.collection(col).doc(id).delete(); }, 4500);
  showToast(label, function(){ clearTimeout(timer); delete state.pendingDeletes[id]; renderAll(); });
}
addEventListener('pagehide', function(){ Object.keys(state.pendingDeletes).forEach(function(id){
  ['food','exercise'].forEach(function(c){ if ((Store.cache[c] || {})[id]) DB.collection(c).doc(id).delete(); }); }); });

// ---------- FOOD ----------
function renderFood(){
  $('food-day-label').textContent = friendlyDate(state.foodDate);
  $('add-to-label').textContent = 'Adding to ' + (state.foodDate === todayStr() ? 'today' : friendlyDate(state.foodDate));
  var el = $('food-list'); if (!state.ready) { el.innerHTML = '<div class="loading-note">Loading…</div>'; return; }
  var entries = foodOn(state.foodDate), notToday = state.foodDate !== todayStr(), tg = state.goals ? dayTargetsFor(state.foodDate) : null;
  var totals = { cal: 0, p: 0, c: 0, f: 0 };
  entries.forEach(function(f){ totals.cal += num(f.calories); totals.p += num(f.protein); totals.c += num(f.carbs); totals.f += num(f.fat); });
  $('food-day-total').innerHTML = '<div class="day-total"><span><b>' + Math.round(totals.cal) + '</b>' + (tg ? ' of ' + Math.round(tg.cal) + ' kcal' : ' kcal') + '</span><span>' +
    Math.round(totals.p) + 'P · ' + Math.round(totals.c) + 'C · ' + Math.round(totals.f) + 'F</span></div>';
  $('food-copy-day').innerHTML = (notToday && entries.some(function(f){ return !f.auto; })) ? '<button type="button" class="btn block" id="copy-day-btn" style="margin-top:10px">Copy this day to today</button>' : '';
  if (isAway(state.foodDate)) $('food-copy-day').innerHTML += '<p class="hint">You’re marked as away on this day, so automatic meals are paused.</p>';
  if (!entries.length) { el.innerHTML = '<div class="empty" style="padding:20px 8px">Nothing logged for this day yet. Add food below.</div>'; return; }
  var html = '', setGroups = {}, setLast = {};
  MEALS.forEach(function(meal){ entries.forEach(function(f){ if (f.auto && f.meal === meal) { (setGroups[f.mealId] = setGroups[f.mealId] || []).indexOf(meal) < 0 && setGroups[f.mealId].push(meal); setLast[f.mealId] = meal; } }); });
  MEALS.forEach(function(meal){
    var items = entries.filter(function(f){ return f.meal === meal; }); if (!items.length) return;
    var mc = items.reduce(function(s, f){ return s + num(f.calories); }, 0), autoIds = {};
    items.forEach(function(f){ if (f.auto) autoIds[f.mealId] = f.mealName; });
    html += '<div class="meal-group"><div class="meal-group-head"><h3>' + getMealIcon(meal) + MEAL_LABELS[meal] + '</h3><span class="totals">' + Math.round(mc) + ' kcal</span></div>';
    items.forEach(function(f){
      html += '<div class="swipe"><button type="button" class="swipe-left" data-again-food="' + escapeHtml(f.id) + '" tabindex="-1">Add again</button><button type="button" class="swipe-del" data-delete-food="' + escapeHtml(f.id) + '" tabindex="-1">' + (f.auto ? 'Skip today' : 'Delete') + '</button><div class="entry swipe-row" data-edit-food="' + escapeHtml(f.id) + '"><div class="desc"><div class="desc-text">' + escapeHtml(f.description) +
        '<div class="sub">' + (f.auto ? 'Auto · ' : '') + [Math.round(num(f.protein)) + 'g P', Math.round(num(f.carbs)) + 'g C', Math.round(num(f.fat)) + 'g F'].join(' · ') + '</div></div></div>' +
        '<div class="nums">' + Math.round(num(f.calories)) + ' kcal</div></div></div>';
    });
    Object.keys(autoIds).forEach(function(mid){ if (setLast[mid] !== meal) return; var gs = setGroups[mid] || [meal];
      html += '<button type="button" class="btn small meal-skip" data-skip-meal="' + escapeHtml(mid) + '">Didn’t have ' + escapeHtml((autoIds[mid] || 'this meal').toLowerCase()) + ' today' +
        (gs.length > 1 ? ' <span>(' + gs.map(function(g){ return MEAL_LABELS[g].toLowerCase(); }).join(' + ') + ')</span>' : '') + '</button>'; });
    if (notToday && items.some(function(f){ return !f.auto; })) html += '<button type="button" class="btn small" data-copy-meal="' + meal + '" style="margin-top:6px">Copy ' + MEAL_LABELS[meal].toLowerCase() + ' to today</button>';
    html += '</div>';
  });
  el.innerHTML = html + '<p class="hint">Tap an item to edit it. Swipe left to delete, or right to add it again. “Auto” items come from a saved meal set to every day.</p>';
  try { renderSavedMeals(); } catch (e) {}
  try { foodDetailsUi(); } catch (e) {}
}
function copyEntriesToToday(entries){
  var now = new Date().toISOString();
  entries.forEach(function(f){ DB.collection('food').add({ date: todayStr(), meal: f.meal, description: f.description, calories: num(f.calories), protein: num(f.protein), carbs: num(f.carbs), fat: num(f.fat), loggedAt: now }); });
  showToast('Copied to today.');
}
$('food-copy-day').addEventListener('click', function(e){ if (e.target.closest('#copy-day-btn')) copyEntriesToToday(foodOn(state.foodDate).filter(function(f){ return !f.auto; })); });
$('food-prev').addEventListener('click', function(){ state.foodDate = addDays(state.foodDate, -1); renderFood(); });
$('food-next').addEventListener('click', function(){ state.foodDate = addDays(state.foodDate, 1); renderFood(); });
/* ---- phone gestures: swipe days/weeks, pull down to refresh, drag sheets down to close ---- */
(function(){
  function hswipe(card, go){ if (!card) return; var x0 = 0, y0 = 0, on = false, mode = '';
    card.addEventListener('touchstart', function(e){ on = !e.target.closest('.swipe,button,input,select,textarea,a,.fsugg'); if (!on) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; mode = ''; }, { passive: true });
    card.addEventListener('touchmove', function(e){ if (!on) return; var dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if (!mode) { if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) mode = 'h'; else if (Math.abs(dy) > 10) mode = 'v'; }
      if (mode === 'h') { e.preventDefault(); card.style.transition = 'none'; card.style.transform = 'translateX(' + dx * 0.35 + 'px)'; } }, { passive: false });
    card.addEventListener('touchend', function(e){ if (!on || mode !== 'h') return; on = false; var dx = e.changedTouches[0].clientX - x0;
      card.style.transition = 'transform .18s ease'; card.style.transform = '';
      if (Math.abs(dx) > 60) { go(dx < 0 ? 1 : -1); card.animate && card.animate([{ opacity: .4, transform: 'translateX(' + (dx < 0 ? 24 : -24) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' }); } }); }
  hswipe($('food-list') && $('food-list').closest('.card'), function(d){ state.foodDate = addDays(state.foodDate, d); renderFood(); });
  hswipe($('exercise-list') && $('exercise-list').closest('.card'), function(d){ state.exWeekStart = addDays(state.exWeekStart || startOfWeek(todayStr()), 7 * d); renderExercise(); });
  // pull down at the top of a screen to sync
  var ptr = document.createElement('div'); ptr.id = 'ptr'; ptr.innerHTML = '<span></span>'; document.body.appendChild(ptr);
  var py0 = 0, pull = false, pd = 0, busy = false;
  document.addEventListener('touchstart', function(e){ pull = !busy && window.scrollY <= 0 && !e.target.closest('.overlay,.sheet,.am-ov,.swipe,input,textarea,select,.fsugg') && !document.querySelector('.overlay:not([hidden])'); if (pull) { py0 = e.touches[0].clientY; pd = 0; } }, { passive: true });
  document.addEventListener('touchmove', function(e){ if (!pull) return; pd = e.touches[0].clientY - py0; if (pd <= 0 || window.scrollY > 0) { ptr.style.transform = ''; ptr.classList.remove('show', 'ready'); return; }
    var h = Math.min(90, pd * 0.5); ptr.classList.add('show'); ptr.style.transform = 'translate(-50%,' + h + 'px) rotate(' + pd * 2 + 'deg)'; ptr.classList.toggle('ready', pd > 130); }, { passive: true });
  document.addEventListener('touchend', function(){ if (!pull) return; pull = false;
    if (pd > 130 && Store && Store.pull) { busy = true; ptr.classList.add('spin'); ptr.style.transform = 'translate(-50%,56px)';
      Store.pull().then(function(){ showToast(Store.status === 'synced' ? 'Up to date.' : (Store.statusMsg || 'Synced.')); }).catch(function(){ showToast('Couldn’t sync just now.'); })
        .then(function(){ busy = false; ptr.classList.remove('spin', 'show', 'ready'); ptr.style.transform = ''; }); }
    else { ptr.classList.remove('show', 'ready'); ptr.style.transform = ''; } });
  // drag a pop-up sheet down to close it
  var sh = null, sy0 = 0, sdy = 0;
  document.addEventListener('touchstart', function(e){ var t = e.target.closest('.sheet'); sh = null; if (!t || !t.closest('.overlay,.am-ov')) return;
    if (!e.target.closest('.sheet-head,.am-grab') && t.scrollTop > 0) return; if (e.target.closest('input,textarea,select,.swipe')) return; sh = t; sy0 = e.touches[0].clientY; sdy = 0; }, { passive: true });
  document.addEventListener('touchmove', function(e){ if (!sh) return; sdy = e.touches[0].clientY - sy0; if (sdy <= 0) { sh.style.transform = ''; return; } if (sh.scrollTop > 0 && !e.target.closest('.sheet-head')) { sh = null; return; }
    e.preventDefault(); sh.style.transition = 'none'; sh.style.transform = 'translateY(' + sdy + 'px)'; }, { passive: false });
  document.addEventListener('touchend', function(){ if (!sh) return; var t = sh; sh = null; t.style.transition = 'transform .22s ease';
    if (sdy > 110) { t.style.transform = 'translateY(100%)'; setTimeout(function(){ t.style.transition = ''; t.style.transform = ''; var ov = t.closest('.overlay,.am-ov'), c = ov && ov.querySelector('[data-close],[data-am-close],.sheet-close');
      if (c) c.click(); else if (ov) ov.hidden = true; }, 200); }
    else t.style.transform = ''; });
})();
/* swipe a row left for Delete/Skip (and Move); food rows also swipe right for Add again */
(function(){
  var cur = null, x0 = 0, y0 = 0, dx = 0, mode = '', openEl = null, openX = 0, moved = false;
  function R_(el){ var a = el && (el.querySelector('.swipe-acts') || el.querySelector('.swipe-del')); return a ? a.offsetWidth : 0; }
  function L_(el){ var a = el && el.querySelector('.swipe-left'); return a ? a.offsetWidth : 0; }
  function setX(el, x, anim){ var e = el.querySelector('.swipe-row'); e.style.transition = anim ? 'transform .2s ease' : 'none'; e.style.transform = x ? 'translateX(' + x + 'px)' : ''; el.classList.toggle('open', x < 0); el.classList.toggle('open-l', x > 0); }
  function closeOpen(except){ if (openEl && openEl !== except) { setX(openEl, 0, true); openEl = null; openX = 0; } }
  document.addEventListener('touchstart', function(e){ var s = e.target.closest('.swipe'); if (!s || e.target.closest('.swipe-del,.swipe-acts,.swipe-left')) return; cur = s; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; mode = ''; moved = false; closeOpen(s); }, { passive: true });
  document.addEventListener('touchmove', function(e){ if (!cur) return; var tx = e.touches[0].clientX - x0, ty = e.touches[0].clientY - y0;
    if (!mode) { if (Math.abs(tx) > 8 && Math.abs(tx) > Math.abs(ty) * 1.3) mode = 'h'; else if (Math.abs(ty) > 8) { mode = 'v'; } }
    if (mode !== 'h') return; e.preventDefault(); moved = true;
    var RW = R_(cur), LW = L_(cur), base = cur === openEl ? openX : 0; dx = Math.max(-RW * 1.3, Math.min(LW * 1.3, base + tx)); setX(cur, dx, false); }, { passive: false });
  document.addEventListener('touchend', function(){ if (!cur) return; var RW = R_(cur), LW = L_(cur);
    if (mode === 'h') { if (RW && dx < -RW / 2) { setX(cur, -RW, true); openEl = cur; openX = -RW; } else if (LW && dx > LW / 2) { setX(cur, LW, true); openEl = cur; openX = LW; } else { setX(cur, 0, true); if (openEl === cur) { openEl = null; openX = 0; } } }
    var c = cur; cur = null; if (moved) { c.dataset.justSwiped = '1'; setTimeout(function(){ delete c.dataset.justSwiped; }, 350); } });
  document.addEventListener('click', function(e){ if (openEl && !e.target.closest('.swipe.open .swipe-del,.swipe.open .swipe-acts,.swipe.open-l .swipe-left')) { var was = openEl; closeOpen(); if (e.target.closest('.swipe') === was) { e.stopPropagation(); e.preventDefault(); } } }, true);
  window.__swipe = { open: function(el){ closeOpen(el); openX = -R_(el); setX(el, openX, true); openEl = el; }, openLeft: function(el){ closeOpen(el); openX = L_(el); setX(el, openX, true); openEl = el; } };
})();
$('food-list').addEventListener('click', function(e){
  var ag = e.target.closest('[data-again-food]');
  if (ag) { var f0 = foodOn(state.foodDate).filter(function(x){ return x.id === ag.dataset.againFood; })[0]; if (!f0) return;
    DB.collection('food').add({ date: state.foodDate, meal: f0.meal, description: f0.description, calories: num(f0.calories), protein: num(f0.protein), carbs: num(f0.carbs), fat: num(f0.fat), loggedAt: new Date().toISOString() })
      .then(function(r){ showToast(f0.description + ' added again.', function(){ DB.collection('food').doc(r.id).delete(); }); }); return; }
  var del = e.target.closest('[data-delete-food]');
  if (del) { removeFood(del.dataset.deleteFood); return; }
  var sw = e.target.closest('.swipe'); if (sw && sw.dataset.justSwiped) return;
  var sm = e.target.closest('[data-skip-meal]');
  if (sm) { var mid = sm.dataset.skipMeal, d = state.foodDate; addSkip('meal', d, mid); showToast('Skipped for ' + friendlyDate(d).toLowerCase() + '.', function(){ removeSkip('meal', d, mid); }); return; }
  var cm = e.target.closest('[data-copy-meal]');
  if (cm) { copyEntriesToToday(foodOn(state.foodDate).filter(function(f){ return f.meal === cm.dataset.copyMeal && !f.auto; })); return; }
  var row = e.target.closest('[data-edit-food]'); if (row) startEditFood(row.dataset.editFood);
});
function removeFood(id){
  if (id.indexOf('a|') === 0) { var p = id.split('|'), key = p[2] + '.' + p[3]; addSkip('item', p[1], key); showToast('Skipped for that day.', function(){ removeSkip('item', p[1], key); }); }
  else scheduleDelete(id, 'food', 'Entry removed.');
}
function showMeals(open){ $('more-meals').hidden = !open; $('meals-toggle').setAttribute('aria-expanded', String(!!open)); $('meals-toggle').classList.toggle('on', !!open); }
$('meals-toggle').addEventListener('click', function(){ showMeals($('more-meals').hidden); });
function foodDetailsUi(){
  var has = !!(state.editingFoodId || state.editingAuto || ($('food-desc').value.trim() && $('food-sugg').hidden));
  $('food-details').hidden = !has;
  var ml = { breakfast: 'breakfast', preworkout: 'pre-workout', postworkout: 'post-workout', lunch: 'lunch', dinner: 'dinner', snack: 'snacks' }[$('food-meal').value] || 'log';
  $('food-submit').textContent = state.editingFoodId || state.editingAuto ? 'Save changes' : 'Add to ' + ml;
  var fav = !!state.foods[slugify($('food-desc').value.trim())] && !!$('food-desc').value.trim();
  $('food-save-star').textContent = fav ? '★' : '☆'; $('food-save-star').setAttribute('aria-pressed', String(fav)); $('food-save-star').classList.toggle('on', fav);
}
$('food-meal').addEventListener('change', foodDetailsUi);
$('food-clear').addEventListener('click', function(){ clearFoodForm(); $('food-desc').focus(); });
function startEditFood(id){
  var f = foodOn(state.foodDate).filter(function(x){ return x.id === id; })[0]; if (!f) return;
  state.editingRawId = id; state.editingFoodId = f.auto ? null : id; state.editingAuto = f.auto ? { date: f.date, key: f.mealId + '.' + f.idx } : null;
  $('food-date').value = f.date; $('food-meal').value = f.meal; $('food-desc').value = f.description;
  $('food-cal').value = f.calories || ''; $('food-protein').value = f.protein || ''; $('food-carbs').value = f.carbs || ''; $('food-fat').value = f.fat || '';
  $('food-servings').value = 1; state.foodBase = null; updateFoodFormMode(true);
  foodDetailsUi(); $('add-food-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function clearFoodForm(){
  ['food-desc','food-cal','food-protein','food-carbs','food-fat'].forEach(function(i){ $(i).value = ''; });
  $('food-servings').value = 1; state.foodBase = null; state.editingFoodId = null; state.editingAuto = null; $('food-date').value = state.foodDate; updateFoodFormMode(false);
}
function updateFoodFormMode(editing){ $('food-edit-note').hidden = !editing; foodDetailsUi(); }
$('food-edit-cancel').addEventListener('click', clearFoodForm);
$('food-edit-del').addEventListener('click', function(){ var id = state.editingRawId; if (!id) return; clearFoodForm(); removeFood(id); });
$('food-form').addEventListener('submit', function(e){
  e.preventDefault();
  var data = { date: $('food-date').value || todayStr(), meal: $('food-meal').value, description: $('food-desc').value.trim(), calories: num($('food-cal').value),
    protein: num($('food-protein').value), carbs: num($('food-carbs').value), fat: num($('food-fat').value), loggedAt: new Date().toISOString() };
  if (!data.description) return;
  var wasEdit = !!(state.editingFoodId || state.editingAuto), dk = data.description.trim().toLowerCase();
  var prevTimes = state.food.filter(function(f){ return String(f.description || '').trim().toLowerCase() === dk && !state.pendingDeletes[f.id] && !f.auto; }).length;
  if (state.editingFoodId) DB.collection('food').doc(state.editingFoodId).set(data);
  else { if (state.editingAuto) addSkip('item', state.editingAuto.date, state.editingAuto.key); DB.collection('food').add(data); }
  var addedMsg = wasEdit ? 'Entry updated.' : 'Added to ' + friendlyDate(data.date).toLowerCase() + '.';
  // favourites: keep them up to date, and offer to save foods you eat often
  var fid = slugify(data.description), fav = state.foods[fid], m = num($('food-servings').value) || 1;
  var per = { name: data.description, calories: Math.round(data.calories / m), protein: Math.round(data.protein / m), carbs: Math.round(data.carbs / m), fat: Math.round(data.fat / m) };
  if (fav) {
    var changed = ['calories', 'protein', 'carbs', 'fat'].some(function(k){ return Math.abs(num(fav[k]) - per[k]) >= 1; });
    if (!wasEdit) DB.collection('foods').doc(fid).update({ useCount: num(fav.useCount) + 1, lastUsed: new Date().toISOString() });
    if (changed) showToast(addedMsg + ' Your favourite has different numbers.', function(){ DB.collection('foods').doc(fid).update({ calories: per.calories, protein: per.protein, carbs: per.carbs, fat: per.fat }); showToast('Favourite updated.'); }, 'Update favourite');
    else showToast(addedMsg);
  } else if (!wasEdit) {
    var times = prevTimes + 1;
    if (times >= 3) showToast(addedMsg + ' You’ve had this ' + times + ' times.', function(){ saveFavourite(per); showToast('Saved to favourites.'); }, '☆ Save as favourite');
    else showToast(addedMsg);
  } else showToast(addedMsg);
  state.foodDate = data.date; clearFoodForm(); renderFood();
});
$('food-desc').addEventListener('input', function(){
  var v = this.value.trim().toLowerCase(), match = null;
  Object.keys(state.foods).forEach(function(id){ if ((state.foods[id].name || '').toLowerCase() === v) match = state.foods[id]; });
  if (match) state.foodBase = { cal: num(match.calories), p: num(match.protein), c: num(match.carbs), f: num(match.fat) };
  else { var h = v && foodCandidates($('food-date').value || todayStr(), $('food-meal').value).filter(function(c){ return c.name.toLowerCase() === v; })[0];
    state.foodBase = h ? { cal: h.mac.cal, p: h.mac.p, c: h.mac.c, f: h.mac.f } : null; }
  applyServings();
});
function applyServings(){
  if (!state.foodBase) return; var m = num($('food-servings').value) || 1;
  $('food-cal').value = Math.round(state.foodBase.cal * m); $('food-protein').value = Math.round(state.foodBase.p * m); $('food-carbs').value = Math.round(state.foodBase.c * m); $('food-fat').value = Math.round(state.foodBase.f * m);
}
$('food-servings').addEventListener('input', applyServings);
function saveFavourite(f){
  var id = slugify(f.name), ex = state.foods[id];
  return DB.collection('foods').doc(id).set({ name: f.name, servingLabel: f.servingLabel || (ex && ex.servingLabel) || '', calories: num(f.calories), protein: num(f.protein), carbs: num(f.carbs), fat: num(f.fat),
    useCount: ex ? num(ex.useCount) + 1 : 1, lastUsed: new Date().toISOString() });
}
$('food-save-star').addEventListener('click', function(){
  var name = $('food-desc').value.trim(); if (!name) { showToast('Find or type a food first.'); return; }
  var id = slugify(name);
  if (state.foods[id]) { DB.collection('foods').doc(id).delete(); showToast('Removed from favourites.'); }
  else { var b = state.foodBase, m = num($('food-servings').value) || 1;
    saveFavourite({ name: name, calories: b ? b.cal : num($('food-cal').value) / m, protein: b ? b.p : num($('food-protein').value) / m, carbs: b ? b.c : num($('food-carbs').value) / m, fat: b ? b.f : num($('food-fat').value) / m }); showToast('Saved to favourites.'); }
  setTimeout(foodDetailsUi, 50);
});
function renderFoodSuggestions(){ if (document.activeElement === $('food-desc')) showFoodSugg(); }
/* ---- Food suggestions: your frequent foods, favourites and trip foods, with macros ---- */
function packActive(p, date){ if (!p) return false; if (!p.from && !p.to) return true; return (!p.from || date >= addDays(p.from, -1)) && (!p.to || date <= addDays(p.to, 1)); }
function foodCandidates(date, meal){
  var m = {}, since = addDays(date, -120), recent = addDays(date, -7);
  function key(n){ return String(n || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  function get(n){ var k = key(n); if (!k) return null; return m[k] || (m[k] = { name: String(n).trim(), count: 0, meals: {}, fav: false, uses: 0, pack: '', mac: null, last: '' }); }
  state.food.forEach(function(f){ // newest first, so the first one seen gives the latest macros
    if (!f.description || f.date < since || f.date > date || state.pendingDeletes[f.id]) return; var c = get(f.description); if (!c) return;
    c.count++; c.meals[f.meal] = (c.meals[f.meal] || 0) + 1; if (!c.last) c.last = f.date;
    if (!c.mac) c.mac = { cal: num(f.calories), p: num(f.protein), c: num(f.carbs), f: num(f.fat) };
  });
  Object.keys(state.foods).forEach(function(id){ var x = state.foods[id], c = get(x.name); if (!c) return;
    c.fav = true; c.uses = num(x.useCount); c.mac = { cal: num(x.calories), p: num(x.protein), c: num(x.carbs), f: num(x.fat) }; if (x.servingLabel) c.serving = x.servingLabel; });
  Object.keys(state.foodpacks || {}).forEach(function(id){ var p = state.foodpacks[id]; if (!packActive(p, date)) return;
    (p.items || []).forEach(function(it){ var c = get(it.name); if (!c) return; c.pack = p.name || 'Trip';
      if (!c.mac) c.mac = { cal: num(it.calories), p: num(it.protein), c: num(it.carbs), f: num(it.fat) }; }); });
  return Object.keys(m).map(function(k){ var c = m[k]; c.score = Math.min(c.count, 20) + (c.fav ? 3 + Math.min(c.uses, 20) * 0.4 : 0) + (c.pack ? 4 : 0)
    + (c.meals[meal] ? 2 + Math.min(c.meals[meal], 10) * 0.5 : 0) + (c.last && c.last >= recent ? 2 : 0); return c; }).filter(function(c){ return c.mac; });
}
var FS = { list: [], prodQ: '', prod: null, prodState: '', timer: 0 };
function commonMatches(q){
  var toks = q.split(/\s+/).filter(Boolean); if (!toks.length || !window.COMMON_FOODS) return [];
  return window.COMMON_FOODS.map(function(r){ var n = r[0].toLowerCase(), all = toks.every(function(t){ return n.indexOf(t) >= 0 || (t.length > 3 && n.indexOf(t.replace(/e?s$/, '')) >= 0); });
    return all ? { name: r[0], portion: r[1], mac: { cal: r[2], p: r[3], c: r[4], f: r[5] }, rank: (n.indexOf(q) === 0 ? 10 : 0) + (n.split(/[ ,/(]+/).indexOf(toks[0]) >= 0 ? 4 : 0) + (n.indexOf('medium') >= 0 ? 1 : 0) - n.length / 40 } : null; })
    .filter(Boolean).sort(function(a, b){ return b.rank - a.rank; }).slice(0, 6);
}
function productSearchSoon(q){
  clearTimeout(FS.timer);
  if (q.length < 3 || !window.FoodSearch || !window.FoodSearch.searchProducts) { FS.prodQ = ''; FS.prod = null; FS.prodState = ''; return; }
  if (q === FS.prodQ) return;
  FS.prodQ = q; FS.prod = null; FS.prodState = 'busy';
  FS.timer = setTimeout(function(){
    window.FoodSearch.searchProducts(q).then(function(list){ if (FS.prodQ !== q) return; FS.prod = list; FS.prodState = 'done'; showFoodSugg(true); })
      .catch(function(){ if (FS.prodQ !== q) return; FS.prod = []; FS.prodState = navigator.onLine === false ? 'offline' : 'error'; showFoodSugg(true); });
  }, 600);
}
function showFoodSugg(fromSearch){
  var box = $('food-sugg'), raw = $('food-desc').value.trim(), q = raw.toLowerCase(), date = $('food-date').value || state.foodDate || todayStr(), meal = $('food-meal').value;
  if (fromSearch !== true && document.activeElement !== $('food-desc')) return;
  var all = foodCandidates(date, meal), toks = q.split(/\s+/).filter(Boolean), yours;
  if (toks.length) yours = all.filter(function(c){ var n = c.name.toLowerCase(); return toks.every(function(t){ return n.indexOf(t) >= 0; }); })
    .map(function(c){ var n = c.name.toLowerCase(); c.rank = c.score + (n.indexOf(q) === 0 ? 6 : 0) + (n === q ? 10 : 0); return c; })
    .sort(function(a, b){ return b.rank - a.rank; }).slice(0, 5);
  else yours = all.sort(function(a, b){ return b.score - a.score; }).slice(0, 8);
  var common = toks.length ? commonMatches(q) : [];
  if (fromSearch !== true) productSearchSoon(q);
  var prods = toks.length && FS.prodQ === q && FS.prod ? FS.prod : [];
  FS.list = [];
  var mealName = { breakfast: 'breakfast', preworkout: 'pre-workout', postworkout: 'post-workout', lunch: 'lunch', dinner: 'dinner', snack: 'a snack' }[meal] || meal;
  function row(c, kind, extra){ var i = FS.list.push(Object.assign({ kind: kind }, c)) - 1;
    var info = Math.round(c.mac.cal) + ' kcal · ' + Math.round(c.mac.p) + 'P ' + Math.round(c.mac.c) + 'C ' + Math.round(c.mac.f) + 'F';
    return '<div class="fs-row"><button type="button" role="option" data-fs="' + i + '">' + escapeHtml(c.name) + (extra || '') + '<small>' + (c.portion ? escapeHtml(c.portion) + ' · ' : '') + info + '</small></button>' +
      (kind === 'yours' && c.fav ? '<button type="button" class="fs-star" data-fsunfav="' + escapeHtml(slugify(c.name)) + '" aria-label="Remove from favourites">★</button>' : '') + '</div>'; }
  var h = '';
  if (yours.length) h += '<div class="fs-h">' + (toks.length ? 'Yours' : 'Your usual foods for ' + escapeHtml(mealName)) + '</div>' + yours.map(function(c){
    return row(c, 'yours', (c.pack ? '<span class="tag trip">' + escapeHtml(c.pack) + '</span>' : '') + (c.count ? '<span class="cnt">' + c.count + '×</span>' : '')); }).join('');
  if (common.length) h += '<div class="fs-h">Common foods</div>' + common.map(function(c){ return row(c, 'common'); }).join('');
  if (toks.length && q.length >= 3) {
    h += '<div class="fs-h">Brands &amp; products</div>';
    if (prods.length) h += prods.map(function(c){ return row(c, 'product'); }).join('');
    else h += '<div class="fs-note">' + (FS.prodState === 'busy' || FS.prodQ !== q ? 'Searching…' : FS.prodState === 'offline' ? 'Offline: products need signal.' : FS.prodState === 'error' ? 'Product search didn’t respond.' : 'No products found.') + '</div>';
  }
  if (toks.length) h += '<button type="button" class="fs-own" data-fsown>✏️ Enter “' + escapeHtml(raw) + '” with my own numbers</button>';
  if (!h) { box.hidden = true; box.innerHTML = ''; return; }
  box.innerHTML = h; box.hidden = false;
}
function hideFoodSugg(){ $('food-sugg').hidden = true; foodDetailsUi(); }
function pickFoodSugg(i){ var c = FS.list[i]; if (!c) return;
  $('food-desc').value = c.kind === 'yours' ? c.name : c.name + (c.portion ? ' (' + c.portion + ')' : '');
  $('food-servings').value = 1; state.foodBase = { cal: c.mac.cal, p: c.mac.p, c: c.mac.c, f: c.mac.f }; applyServings();
  $('food-sugg').hidden = true; $('food-desc').blur(); foodDetailsUi(); }
$('food-desc').addEventListener('keydown', function(e){ if (e.key === 'Enter') { e.preventDefault(); if (!$('food-sugg').hidden && FS.list.length) pickFoodSugg(0); else { $('food-sugg').hidden = true; $('food-desc').blur(); foodDetailsUi(); } } });
document.addEventListener('click', function(e){
  var u = e.target.closest('[data-fsunfav]'); if (u) { var id = u.dataset.fsunfav, f = state.foods[id]; if (!f) return; DB.collection('foods').doc(id).delete();
    showToast(f.name + ' removed from favourites.', function(){ DB.collection('foods').doc(id).set(f); }); setTimeout(function(){ showFoodSugg(true); }, 60); return; }
  if (e.target.closest('[data-fsown]')) { state.foodBase = null; $('food-sugg').hidden = true; foodDetailsUi(); setTimeout(function(){ $('food-cal').focus(); }, 50); }
});
$('food-desc').addEventListener('focus', showFoodSugg);
$('food-desc').addEventListener('input', function(){ showFoodSugg(); foodDetailsUi(); });
$('food-desc').addEventListener('blur', function(){ setTimeout(function(){ if (document.activeElement !== $('food-desc')) hideFoodSugg(); }, 250); });
$('food-desc').addEventListener('keydown', function(e){ if (e.key === 'Escape') hideFoodSugg(); });
$('food-sugg').addEventListener('pointerdown', function(e){ e.preventDefault(); });
$('food-sugg').addEventListener('click', function(e){ var b = e.target.closest('[data-fs]'); if (b) pickFoodSugg(+b.dataset.fs); });
document.addEventListener('click', function(e){ if (!e.target.closest('.fs-wrap')) hideFoodSugg(); });
function renderQuickAdd(){ /* favourites now live in the Find a food dropdown */ }
function renderSavedMeals(){
  var el = $('saved-meals-list'), arr = Object.keys(state.meals).map(function(id){ return Object.assign({ id: id }, state.meals[id]); });
  if (!arr.length) { el.innerHTML = '<div class="hint">No saved meals yet.</div>'; return; }
  el.innerHTML = arr.map(function(m){
    var items = m.items || [], cal = items.reduce(function(s, it){ return s + num(it.calories); }, 0), auto = m.auto && m.auto.days && m.auto.days.length, paused = auto && isAway(state.foodDate);
    return '<div class="swipe"><button type="button" class="swipe-del" data-delete-meal="' + escapeHtml(m.id) + '" tabindex="-1">Delete</button><div class="saved-meal-row swipe-row"><div class="name">' + escapeHtml(m.name) + '<div class="sub">' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' · ' + Math.round(cal) + ' kcal' +
      (paused ? ' · <span style="color:var(--accent)">paused while you’re away: tap Log if you had it</span>' : auto ? ' · <span style="color:var(--accent)">logs itself every day</span>' : '') + '</div></div><div class="actions">' +
      '<button type="button" class="btn small' + (auto ? ' primary' : '') + '" data-auto-meal="' + escapeHtml(m.id) + '">' + (auto ? 'Every day ✓' : 'Every day') + '</button>' +
      (auto && !paused ? '' : '<button type="button" class="btn small' + (paused ? ' primary' : '') + '" data-log-meal="' + escapeHtml(m.id) + '">Log</button>') +
      '<button type="button" class="btn small" data-edit-meal="' + escapeHtml(m.id) + '">Edit</button>' +
      '</div></div></div>';
  }).join('');
}
$('saved-meals-list').addEventListener('click', function(e){
  var lb = e.target.closest('[data-log-meal]');
  if (lb) { var m = state.meals[lb.dataset.logMeal]; if (!m) return; var now = new Date().toISOString();
    (m.items || []).forEach(function(it){ DB.collection('food').add({ date: state.foodDate, meal: it.meal || 'breakfast', description: it.description, calories: num(it.calories), protein: num(it.protein), carbs: num(it.carbs), fat: num(it.fat), loggedAt: now }); });
    showToast(m.name + ' logged for ' + (state.foodDate === todayStr() ? 'today' : friendlyDate(state.foodDate)) + '.'); return; }
  var eb = e.target.closest('[data-edit-meal]');
  if (eb) { var em = state.meals[eb.dataset.editMeal]; if (!em) return;
    state.editingMealId = eb.dataset.editMeal;
    state.mealBuilderRows = (em.items || []).map(function(it){ return Object.assign({}, it); });
    if (!state.mealBuilderRows.length) state.mealBuilderRows = [{ meal: 'breakfast' }];
    $('meal-name').value = em.name || ''; renderMealBuilderRows();
    $('meal-builder-form').hidden = false; $('meal-builder-toggle').textContent = 'Cancel';
    $('meal-builder-form').querySelector('button[type=submit]').textContent = 'Save changes';
    $('meal-builder-form').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  var ab = e.target.closest('[data-auto-meal]');
  if (ab) { var id = ab.dataset.autoMeal, mm = state.meals[id], on = mm.auto && mm.auto.days && mm.auto.days.length;
    DB.collection('meals').doc(id).update({ auto: on ? null : { days: DAY_KEYS.slice(), start: todayStr() } });
    showToast(on ? mm.name + ' will no longer log itself.' : mm.name + ' will now log itself every day. Skip it on days you miss it, or set an away period in Goals.'); return; }
  var db2 = e.target.closest('[data-delete-meal]');
  if (db2) { var mid = db2.dataset.deleteMeal, saved = state.meals[mid];
    DB.collection('meals').doc(mid).delete(); showToast('Meal removed.', function(){ DB.collection('meals').doc(mid).set(saved); }); }
});
function renderMealBuilderRows(){
  $('meal-builder-rows').innerHTML = state.mealBuilderRows.map(function(r, i){
    return '<div class="meal-row"><input type="text" data-mb="description" data-i="' + i + '" placeholder="Item" value="' + escapeHtml(r.description || '') + '">' +
      '<select data-mb="meal" data-i="' + i + '">' + MEALS.map(function(m){ return '<option value="' + m + '"' + (r.meal === m ? ' selected' : '') + '>' + MEAL_LABELS[m] + '</option>'; }).join('') + '</select>' +
      '<input type="number" data-mb="calories" data-i="' + i + '" placeholder="kcal" value="' + (r.calories || '') + '" inputmode="numeric">' +
      '<input type="number" data-mb="protein" data-i="' + i + '" placeholder="P" value="' + (r.protein || '') + '" inputmode="numeric">' +
      '<input type="number" data-mb="carbs" data-i="' + i + '" placeholder="C" value="' + (r.carbs || '') + '" inputmode="numeric">' +
      '<button type="button" data-mb-remove="' + i + '" class="btn danger" aria-label="Remove item">×</button></div>';
  }).join('');
}
$('meal-add-row').addEventListener('click', function(){ state.mealBuilderRows.push({ meal: 'breakfast' }); renderMealBuilderRows(); });
$('meal-builder-rows').addEventListener('input', function(e){ var t = e.target.closest('[data-mb]'); if (t) state.mealBuilderRows[+t.dataset.i][t.dataset.mb] = t.value; });
$('meal-builder-rows').addEventListener('click', function(e){ var r = e.target.closest('[data-mb-remove]'); if (r) { state.mealBuilderRows.splice(+r.dataset.mbRemove, 1); renderMealBuilderRows(); } });
$('meal-builder-toggle').addEventListener('click', function(){
  var f = $('meal-builder-form'), show = f.hidden; f.hidden = !show; this.textContent = show ? 'Cancel' : '+ New meal';
  state.editingMealId = null; f.querySelector('button[type=submit]').textContent = 'Save meal';
  if (show) { state.mealBuilderRows = [{ meal: 'breakfast' }]; renderMealBuilderRows(); }
});
$('meal-builder-form').addEventListener('submit', function(e){
  e.preventDefault();
  var name = $('meal-name').value.trim(); if (!name) return;
  var items = state.mealBuilderRows.filter(function(r){ return r.description && num(r.calories) > 0; }).map(function(r){ return { meal: r.meal || 'breakfast', description: r.description, calories: num(r.calories), protein: num(r.protein), carbs: num(r.carbs), fat: num(r.fat) }; });
  if (!items.length) { showToast('Add at least one item with calories.'); return; }
  var mid = state.editingMealId || slugify(name), old = state.editingMealId ? (state.meals[mid] || {}) : {};
  var doc = { name: name, items: items, createdAt: old.createdAt || new Date().toISOString() };
  if (old.auto) doc.auto = old.auto;
  DB.collection('meals').doc(mid).set(doc);
  var wasEdit = !!state.editingMealId; state.editingMealId = null; $('meal-builder-form').querySelector('button[type=submit]').textContent = 'Save meal';
  $('meal-name').value = ''; state.mealBuilderRows = []; $('meal-builder-form').hidden = true; $('meal-builder-toggle').textContent = '+ New meal'; showToast(wasEdit ? 'Meal updated.' : 'Meal saved.');
});
var pasteParsed = [];
// One food per line: meal | description | kcal | P | C | F.  Optional line "date: YYYY-MM-DD" sets the day.
function parseFoodList(text){
  var out = { items: [], skipped: 0, date: null };
  String(text || '').split(/\r?\n/).map(function(l){ return l.trim().replace(/^[-*•]\s*/, ''); }).filter(Boolean).forEach(function(line){
    var dm = line.match(/^date\s*[:=]\s*(\d{4}-\d{2}-\d{2})$/i); if (dm) { out.date = dm[1]; return; }
    if (/^```/.test(line)) return;
    var p = line.split('|').map(function(x){ return x.trim(); }); if (p.length < 3) { out.skipped++; return; }
    var meal = p[0].toLowerCase().replace(/[^a-z]/g, ''); if (meal === 'pre') meal = 'preworkout'; if (meal === 'post') meal = 'postworkout'; if (meal === 'snacks') meal = 'snack';
    if (MEALS.indexOf(meal) < 0) meal = 'snack';
    if (!p[1] || !num(p[2])) { out.skipped++; return; }
    out.items.push({ meal: meal, description: p[1], calories: num(p[2]), protein: num(p[3]), carbs: num(p[4]), fat: num(p[5]) });
  });
  return out;
}
$('clip-add').addEventListener('click', function(){
  function openPaste(msg){ showMeals(true); var d = document.querySelector('#add-food-card details.more'); if (d) { d.open = true; $('paste-text').focus(); } showToast(msg); }
  if (!navigator.clipboard || !navigator.clipboard.readText) { openPaste('Paste the list into the box below, then tap Preview.'); return; }
  navigator.clipboard.readText().then(function(text){
    var r = parseFoodList(text);
    if (!r.items.length) { showToast('Nothing to add. Copy the food list first (one per line: meal | food | kcal | P | C | F).'); return; }
    var date = r.date || state.foodDate, now = new Date().toISOString();
    Promise.all(r.items.map(function(p){ return DB.collection('food').add(Object.assign({}, p, { date: date, loggedAt: now })); })).then(function(refs){
      var kcal = r.items.reduce(function(s, p){ return s + p.calories; }, 0);
      state.foodDate = date; renderFood();
      showToast(r.items.length + ' item' + (r.items.length === 1 ? '' : 's') + ' added to ' + friendlyDate(date).toLowerCase() + ' (' + Math.round(kcal) + ' kcal).', function(){ refs.forEach(function(x){ if (x && x.id) DB.collection('food').doc(x.id).delete(); }); });
    });
  }).catch(function(){ openPaste('Couldn’t read the clipboard. Paste the list into the box below, then tap Preview.'); });
});
$('paste-preview-btn').addEventListener('click', function(){
  var parsed = parseFoodList($('paste-text').value), skipped = parsed.skipped;
  pasteParsed = parsed.items; pasteParsed.date = parsed.date;
  $('paste-preview').innerHTML = pasteParsed.length ? '<table class="preview-table"><tr><th>Meal</th><th>Item</th><th>kcal</th><th>P</th><th>C</th><th>F</th></tr>' +
    pasteParsed.map(function(p){ return '<tr><td>' + MEAL_LABELS[p.meal] + '</td><td>' + escapeHtml(p.description) + '</td><td>' + p.calories + '</td><td>' + p.protein + '</td><td>' + p.carbs + '</td><td>' + p.fat + '</td></tr>'; }).join('') +
    '</table><button type="button" class="btn primary block" id="paste-add-all" style="margin-top:10px">Add all (' + pasteParsed.length + ')</button>'
    : '<div class="hint">No valid lines found' + (skipped ? ' (' + skipped + ' skipped)' : '') + '.</div>';
});
$('paste-preview').addEventListener('click', function(e){
  if (!e.target.closest('#paste-add-all')) return;
  var now = new Date().toISOString();
  var pd = pasteParsed.date || state.foodDate; pasteParsed.forEach(function(p){ DB.collection('food').add(Object.assign({}, p, { date: pd, loggedAt: now })); }); state.foodDate = pd;
  showToast(pasteParsed.length + ' items added.'); $('paste-text').value = ''; $('paste-preview').innerHTML = ''; pasteParsed = [];
});

// ---------- EXERCISE ----------
function renderExercise(){
  try { fillActivityList(); updateCalEstimate(); } catch (e) {}
  var today = todayStr(), thisWeek = startOfWeek(today), ws = state.exWeekStart || thisWeek, we = addDays(ws, 6);
  $('ex-week-label').textContent = ws === thisWeek ? 'This week' : ws === addDays(thisWeek, -7) ? 'Last week' : ws === addDays(thisWeek, 7) ? 'Next week' : 'Week of ' + parseDateStr(ws).toLocaleDateString('en-GB', {day:'numeric', month:'short'});
  var items = sessionsIn(ws, we).sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  var done = items.filter(function(x){ return x.date <= today; }), goal = state.goals ? num(state.goals.weeklyExerciseGoal) : 0;
  var mins = done.reduce(function(s, x){ return s + num(x.durationMin); }, 0);
  $('exercise-summary').innerHTML = '<div class="ring-stat"><div class="num">' + distinctDates(done) + (goal ? ' / ' + goal : '') + '</div><div class="label">days trained · ' + mins + ' min</div></div>' +
    '<p class="hint">Sessions come from your routine and count as done once the day arrives. Tap a session to edit it, or <b>⋯</b> to move or skip it.</p>';
  if (!items.length) { $('exercise-list').innerHTML = '<div class="empty" style="padding:16px 8px">No sessions this week.</div>'; return; }
  function rank(x){ var t = (x.type || '').toLowerCase();
    if ((x.sets || []).length || /back|arm|leg|chest|shoulder|strength|gym|lift|weight|core|abs|push|pull|upper|lower|full ?body|glute|squat|deadlift|bench/.test(t)) return 0;
    if (/run|jog|cycl|bike|ride|walk|hike|swim|row|cardio|spin|elliptical/.test(t)) return 1; return 2; }
  var html = '';
  for (var di = 0; di < 7; di++) {
    var d = addDays(ws, di), day = items.filter(function(x){ return x.date === d; })
      .sort(function(a, b){ return rank(a) - rank(b) || String(a.type).localeCompare(String(b.type)); });
    var dt = parseDateStr(d), long = dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    var name = d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : d === addDays(today, -1) ? 'Yesterday' : dt.toLocaleDateString('en-GB', { weekday: 'long' });
    var dm = day.reduce(function(s, x){ return s + num(x.durationMin); }, 0), dk = day.reduce(function(s, x){ return s + num(x.caloriesBurned); }, 0);
    var cls = 'exday' + (d === today ? ' today' : '') + (d > today ? ' future' : '') + (!day.length ? ' rest' : '');
    html += '<section class="' + cls + '"><div class="exday-head"><b>' + name + '</b>' +
      '<div class="exday-tot">' + long + ' · ' + (day.length ? day.length + ' session' + (day.length === 1 ? '' : 's') + ' · ' + dm + ' min' + (dk ? ' · ' + Math.round(dk) + ' kcal' : '') : 'Rest day') + '</div></div>';
    html += day.map(function(x){
      var future = x.date > today, id = escapeHtml(x.id), sets = (x.sets || []).map(function(s){ return escapeHtml(s.exercise) + ' ' + num(s.weightKg) + 'kg × ' + num(s.reps); }).join(' · ');
      var note = x.notes && x.notes !== 'From routine' ? escapeHtml(String(x.notes).replace(/^Milestone \(GPX\): /, 'Milestone · ').replace(/^Milestone: /, 'Milestone · ')) : '';
      var sub = [future ? 'Planned' : '', note, sets].filter(Boolean).join(' · ');
      return '<div class="swipe"><div class="swipe-acts"><button type="button" class="sa-move" data-move="' + id + '" tabindex="-1">Move</button><button type="button" class="sa-del" data-skip="' + id + '" tabindex="-1">' + (x.virtual ? 'Skip' : 'Delete') + '</button></div><div class="exrow swipe-row' + (future ? ' planned' : '') + '" data-edit-ex="' + id + '"><span class="exic">' + getExerciseIcon(x.type) + '</span>' +
        '<div class="exmain"><div class="exname">' + escapeHtml(x.type) + (future ? '' : '<span class="exok" aria-label="Done">✓</span>') + '</div>' + (sub ? '<div class="exsub">' + sub + '</div>' : '') + '</div>' +
        '<div class="exnums">' + num(x.durationMin) + ' min' + (num(x.caloriesBurned) ? '<small>' + Math.round(x.caloriesBurned) + ' kcal</small>' : '') + '</div>' +
        '</div></div>';
    }).join('') + '</section>';
  }
  $('exercise-list').innerHTML = html;
}
$('ex-week-prev').addEventListener('click', function(){ state.exWeekStart = addDays(state.exWeekStart || startOfWeek(todayStr()), -7); renderExercise(); });
$('ex-week-next').addEventListener('click', function(){ state.exWeekStart = addDays(state.exWeekStart || startOfWeek(todayStr()), 7); renderExercise(); });
$('exercise-list').addEventListener('click', function(e){
  var mb = e.target.closest('[data-exmenu]');
  if (mb) { var m = document.querySelector('[data-exmenu-for="' + mb.dataset.exmenu + '"]'), open = m && m.hidden;
    document.querySelectorAll('.exmenu').forEach(function(x){ x.hidden = true; }); document.querySelectorAll('.exmore').forEach(function(x){ x.setAttribute('aria-expanded', 'false'); });
    if (m && open) { m.hidden = false; mb.setAttribute('aria-expanded', 'true'); } return; }
  if (e.target.closest('button')) return;
  var sw = e.target.closest('.swipe'); if (sw && sw.dataset.justSwiped) return;
  var row = e.target.closest('[data-edit-ex]'); if (row) startEditExercise(row.dataset.editEx);
});
function oneRM(w, r){ return w * (1 + r / 30); }
function findExerciseHistory(name, excludeId){
  var n = (name || '').trim().toLowerCase(); if (!n) return null;
  var byDate = {};
  state.exercise.forEach(function(x){ if (excludeId && x.id === excludeId) return;
    (x.sets || []).forEach(function(s){ if ((s.exercise || '').trim().toLowerCase() === n) (byDate[x.date] = byDate[x.date] || []).push(s); }); });
  var dates = Object.keys(byDate).sort(); if (!dates.length) return null;
  function best(arr){ return arr.reduce(function(b, s){ return (!b || oneRM(num(s.weightKg), num(s.reps)) > oneRM(num(b.weightKg), num(b.reps))) ? s : b; }, null); }
  var all = []; dates.forEach(function(d){ all = all.concat(byDate[d]); });
  return { lastDate: dates[dates.length - 1], lastTop: best(byDate[dates[dates.length - 1]]), bestEver: best(all) };
}
function updateSetFeedback(i){
  var r = state.exSetsRows[i], el = document.querySelector('[data-es-feedback="' + i + '"]'); if (!el || !r) return;
  if (!r.exercise || !r.exercise.trim()) { el.textContent = ''; el.className = 'set-note'; return; }
  var h = findExerciseHistory(r.exercise, state.editingExerciseId);
  if (!h || !h.lastTop) { el.textContent = 'New exercise: no history yet.'; el.className = 'set-note'; return; }
  var w = num(r.weightKg), rp = num(r.reps), text = 'Last (' + friendlyDate(h.lastDate) + '): ' + num(h.lastTop.weightKg) + 'kg × ' + num(h.lastTop.reps), pr = false;
  if (w > 0 && rp > 0) { var c1 = oneRM(w, rp), l1 = oneRM(num(h.lastTop.weightKg), num(h.lastTop.reps));
    text += ' ' + (Math.abs(c1 - l1) < 0.5 ? '→' : (c1 > l1 ? '↑' : '↓'));
    if (h.bestEver && c1 > oneRM(num(h.bestEver.weightKg), num(h.bestEver.reps)) + 0.01) { text += ' · New personal best'; pr = true; } }
  el.textContent = text; el.className = 'set-note' + (pr ? ' pr' : '');
}
function renderExSetsRows(){
  $('ex-sets-rows').innerHTML = state.exSetsRows.map(function(r, i){
    return '<div class="meal-row"><input type="text" data-es="exercise" data-i="' + i + '" placeholder="Exercise" value="' + escapeHtml(r.exercise || '') + '">' +
      '<input type="number" data-es="weightKg" data-i="' + i + '" placeholder="Kg" step="0.5" value="' + (r.weightKg || '') + '" inputmode="decimal">' +
      '<input type="number" data-es="reps" data-i="' + i + '" placeholder="Reps" value="' + (r.reps || '') + '" inputmode="numeric">' +
      '<button type="button" data-es-remove="' + i + '" class="btn danger" aria-label="Remove set">×</button></div><div class="set-note" data-es-feedback="' + i + '"></div>';
  }).join('');
  state.exSetsRows.forEach(function(r, i){ updateSetFeedback(i); });
}
$('ex-sets-rows').addEventListener('input', function(e){ var t = e.target.closest('[data-es]'); if (!t) return; state.exSetsRows[+t.dataset.i][t.dataset.es] = t.value; updateSetFeedback(+t.dataset.i); });
$('ex-sets-rows').addEventListener('click', function(e){ var r = e.target.closest('[data-es-remove]'); if (r) { state.exSetsRows.splice(+r.dataset.esRemove, 1); renderExSetsRows(); } });
$('ex-add-set').addEventListener('click', function(){ state.exSetsRows.push({}); renderExSetsRows(); });
$('ex-repeat-last').addEventListener('click', function(){
  var tv = $('ex-type').value.trim().toLowerCase(); if (!tv) { showToast('Choose an activity first.'); return; }
  var m = state.exercise.filter(function(x){ return (x.type || '').trim().toLowerCase() === tv && x.sets && x.sets.length && x.id !== state.editingExerciseId; }).sort(function(a, b){ return a.date < b.date ? 1 : -1; });
  if (!m.length) { showToast('No previous session with sets found for “' + $('ex-type').value + '”.'); return; }
  state.exSetsRows = m[0].sets.map(function(s){ return { exercise: s.exercise, weightKg: s.weightKg, reps: s.reps }; }); renderExSetsRows();
});
function startEditExercise(id){
  var x = sessionById(id); if (!x) return;
  state.editingExerciseId = x.virtual ? null : id; state.editingVirtual = x.virtual ? { date: x.date, key: x.key, type: x.type } : null;
  $('ex-date').value = x.date; $('ex-type').value = x.type; $('ex-duration').value = x.durationMin || ''; $('ex-intensity').value = x.intensity || 'moderate';
  syncTypeSelect(x.type); $('ex-cal').value = x.caloriesBurned || ''; exCalAuto = !x.caloriesBurned; $('ex-notes').value = x.notes && x.notes !== 'From routine' ? x.notes : '';
  state.exSetsRows = (x.sets || []).map(function(s){ return { exercise: s.exercise, weightKg: s.weightKg, reps: s.reps }; }); renderExSetsRows();
  $('ex-edit-note').hidden = false; document.querySelector('#exercise-form button[type=submit]').textContent = 'Save changes'; $('ex-form-title').textContent = 'Edit session';
  $('exercise-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// ---- calories burned: estimated from activity, minutes, intensity and your weight (MET × kg × hours) ----
var METS = [
  [/run|jog|parkrun/i, [7, 9.8, 11.5]], [/cycl|bike|ride|spin|peloton/i, [5.8, 8, 10]], [/swim/i, [6, 8, 10]],
  [/hike|walk|ramble|trek/i, [3, 4.3, 6]], [/yoga|stretch|pilates|mobility/i, [2.5, 3, 4]], [/row/i, [4.8, 7, 8.5]],
  [/football|tennis|squash|badminton|netball|rugby|hockey|basketball|padel/i, [5, 7, 8]], [/hiit|circuit|crossfit|bootcamp/i, [6, 8, 10]],
  [/back|arm|leg|chest|shoulder|strength|gym|weight|lift|full body|upper|lower|core|abs|push|pull/i, [3.5, 5, 6]]
];
var exCalAuto = true;
function estimateBurn(type, minutes, intensity){
  var t = String(type || '').trim(); if (!t || !(minutes > 0)) return null;
  var row = null; for (var i = 0; i < METS.length; i++) if (METS[i][0].test(t)) { row = METS[i][1]; break; }
  var met = (row || [3.5, 5, 7])[{ light: 0, moderate: 1, intense: 2 }[intensity] || 1];
  var kg = currentWeight() || num(state.goals && state.goals.currentWeight) || 75;
  return { kcal: Math.round(met * kg * minutes / 60 / 5) * 5, kg: kg, guessed: !row };
}
function updateCalEstimate(){
  var e = estimateBurn($('ex-type').value, num($('ex-duration').value), $('ex-intensity').value), hint = $('ex-cal-hint');
  if (!e) { if (exCalAuto) $('ex-cal').value = ''; hint.textContent = 'Calories fill in automatically once you enter the activity and minutes.'; return; }
  if (exCalAuto) $('ex-cal').value = e.kcal;
  var h = exCalAuto
    ? 'Calculated: ' + e.kcal + ' kcal for ' + escapeHtml(wTxt(e.kg)) + (e.guessed ? ' (general activity)' : '') + '. Or type your own number (e.g. from your watch).'
    : 'Using your number. <button type="button" class="linkbtn" id="ex-use-est">Use calculated ' + e.kcal + ' kcal</button>';
  if (hint.innerHTML !== h) hint.innerHTML = h;   // don't redraw under a finger mid-tap
}
['ex-type', 'ex-duration', 'ex-intensity'].forEach(function(id){ $(id).addEventListener('input', updateCalEstimate); $(id).addEventListener('change', updateCalEstimate); });
$('ex-cal').addEventListener('input', function(){ exCalAuto = !$('ex-cal').value; updateCalEstimate(); });
document.addEventListener('click', function(e){ if (e.target.closest('#ex-use-est')) { exCalAuto = true; updateCalEstimate(); } });
// Activity dropdown: your routine sessions first, then common activities, then "Other…" to type your own
var COMMON_ACTS = ['Walk', 'Hike', 'Run', 'Cycle Ride', 'Swim', 'Gym (weights)', 'Yoga', 'HIIT', 'Football', 'Tennis', 'Rowing'];
function fillActivityList(){
  var sel = $('ex-type-sel'), cur = $('ex-type').value, routine = {};
  DAY_KEYS.forEach(function(k){ ((state.plan && state.plan[k]) || []).forEach(function(n){ routine[n] = 1; }); });
  var r = Object.keys(routine), c = COMMON_ACTS.filter(function(n){ return !r.some(function(x){ return sameType(x, n); }); });
  var opt = function(n){ return '<option value="' + escapeHtml(n) + '">' + escapeHtml(n) + '</option>'; };
  var html = '<option value="">Choose an activity…</option>' + (r.length ? '<optgroup label="Your routine">' + r.map(opt).join('') + '</optgroup>' : '') +
    '<optgroup label="Other activities">' + c.map(opt).join('') + '</optgroup><option value="__other">Other… (type it)</option>';
  if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
  syncTypeSelect(cur);
}
function syncTypeSelect(v){
  var sel = $('ex-type-sel'), inp = $('ex-type'); v = v == null ? inp.value : v;
  var match = [].slice.call(sel.options).filter(function(o){ return o.value && o.value !== '__other' && o.value.toLowerCase() === String(v).trim().toLowerCase(); })[0];
  if (!v) { sel.value = inp.hidden ? '' : '__other'; }
  else if (match) { sel.value = match.value; inp.hidden = true; inp.value = match.value; }
  else { sel.value = '__other'; inp.hidden = false; inp.value = v; }
}
$('ex-type-sel').addEventListener('change', function(){
  var v = this.value, inp = $('ex-type');
  if (v === '__other') { inp.hidden = false; inp.value = ''; inp.focus(); }
  else { inp.hidden = true; inp.value = v; }
  updateCalEstimate();
});
function cancelEditExercise(){
  state.editingExerciseId = null; state.editingVirtual = null;
  $('ex-type').value = ''; $('ex-duration').value = DEFAULT_SESSION_MIN; $('ex-cal').value = ''; exCalAuto = true; $('ex-notes').value = ''; $('ex-date').value = todayStr();
  $('ex-type').hidden = true; syncTypeSelect(''); state.exSetsRows = []; renderExSetsRows(); updateCalEstimate(); $('ex-edit-note').hidden = true; document.querySelector('#exercise-form button[type=submit]').textContent = 'Add session'; $('ex-form-title').textContent = 'Log a session';
}
$('ex-edit-cancel').addEventListener('click', cancelEditExercise);
$('exercise-form').addEventListener('submit', function(e){
  e.preventDefault();
  var data = { date: $('ex-date').value || todayStr(), type: $('ex-type').value.trim(), durationMin: num($('ex-duration').value), intensity: $('ex-intensity').value,
    caloriesBurned: num($('ex-cal').value), notes: $('ex-notes').value.trim(),
    sets: state.exSetsRows.filter(function(r){ return r.exercise && r.exercise.trim() && num(r.weightKg) > 0 && num(r.reps) > 0; }).map(function(r){ return { exercise: r.exercise.trim(), weightKg: num(r.weightKg), reps: num(r.reps) }; }),
    loggedAt: new Date().toISOString() };
  if (!data.type) { showToast('Choose an activity first.'); return; }
  if (state.editingExerciseId) DB.collection('exercise').doc(state.editingExerciseId).set(data);
  else {
    var v = state.editingVirtual;
    if (v && (v.date !== data.date || !sameType(v.type, data.type))) addSkip('ex', v.date, v.key, { type: v.type, reason: 'edited' });
    DB.collection('exercise').add(data);
  }
  showToast(state.editingExerciseId || state.editingVirtual ? 'Session updated.' : 'Session logged.');
  cancelEditExercise(); renderExercise();
});
function renderPlan(){
  var plan = state.plan || {}, today = todayStr(), tk = DAY_KEYS[weekdayMon0(today)], ws = startOfWeek(today);
  $('plan-view').innerHTML = WEEK_ORDER.map(function(k, i){
    var w = plan[k] || [], d = addDays(ws, i);
    return '<div class="plan-row"><div class="day' + (k === tk ? ' today' : '') + '">' + DAY_LABELS[k] + '</div><div class="workout' + (w.length ? '' : ' rest') + '">' +
      (w.length ? getExerciseIcon(w[0]) + '<span>' + escapeHtml(w.join(' + ')) + '</span>' : 'Rest') + '</div></div>';
  }).join('') + (state.plan ? '' : '<div class="hint">No routine yet. Tap Edit to add your weekly schedule; sessions will then appear automatically each week.</div>');
}
$('plan-edit-toggle').addEventListener('click', function(){
  var f = $('plan-edit-form'), show = f.hidden; f.hidden = !show; $('plan-view').hidden = show; this.textContent = show ? 'Cancel' : 'Edit';
  if (show) { var plan = state.plan || {};
    $('plan-edit-rows').innerHTML = DAY_KEYS.map(function(k){ return '<div class="plan-edit-row"><label for="plan-' + k + '">' + DAY_LABELS[k] + '</label><input type="text" id="plan-' + k + '" value="' + escapeHtml((plan[k] || []).join(', ')) + '" placeholder="Rest"></div>'; }).join(''); }
});
$('plan-edit-form').addEventListener('submit', function(e){
  e.preventDefault();
  var old = state.plan || {}, details = Object.assign({}, old.details || {}), data = { updatedAt: new Date().toISOString(), startDate: old.startDate || todayStr() };
  DAY_KEYS.forEach(function(k){ data[k] = $('plan-' + k).value.split(',').map(function(s){ return s.trim(); }).filter(Boolean);
    data[k].forEach(function(t){ if (!details[t]) details[t] = defaultDetails(t); }); });
  data.details = details;
  DB.doc('plan/weekly').set(data); $('plan-edit-toggle').click(); showToast('Routine saved. Future weeks now follow it.');
});

// ---------- PROGRESS ----------
function datesInRange(start, n){ var a = []; for (var i = 0; i < n; i++) a.push(addDays(start, i)); return a; }
function avgWeighinField(dates, field){
  var v = dates.map(function(d){ var r = state.weighins[d]; return r && num(r[field]) > 0 ? num(r[field]) : null; }).filter(function(x){ return x != null; });
  return v.length ? v.reduce(function(a, b){ return a + b; }, 0) / v.length : null;
}
function avgFoodField(dates, field){
  var v = dates.map(function(d){ var it = foodOn(d); return it.length ? it.reduce(function(s, f){ return s + num(f[field]); }, 0) : null; }).filter(function(x){ return x != null; });
  return v.length ? v.reduce(function(a, b){ return a + b; }, 0) / v.length : null;
}
function lineChart(field, days, H, toDisp, dots){
  var today = todayStr(), start = addDays(today, -(days - 1)), pts = [];
  for (var i = 0; i < days; i++) { var r = state.weighins[addDays(start, i)]; pts.push({ i: i, v: r && num(r[field]) > 0 ? toDisp(num(r[field])) : null }); }
  var vals = pts.filter(function(p){ return p.v != null; }); if (!vals.length) return null;
  var mn = Math.min.apply(null, vals.map(function(p){ return p.v; })), mx = Math.max.apply(null, vals.map(function(p){ return p.v; }));
  if (mn === mx) { mn -= 1; mx += 1; } var pd = (mx - mn) * 0.18; mn -= pd; mx += pd;
  var W = 280, L = 30, R = 6, T = 10, B = 14, pw = W - L - R, ph = H - T - B;
  function X(i){ return L + i / (days - 1) * pw; } function Y(v){ return T + (1 - (v - mn) / (mx - mn)) * ph; }
  return { pts: pts, vals: vals, X: X, Y: Y, W: W, H: H, L: L, T: T, pw: pw, ph: ph, mn: mn, mx: mx };
}
function buildWeightChart(){
  var c = lineChart('weightKg', 56, 130, wDisp); if (!c) return '<div class="empty" style="padding:24px 8px">No weigh-ins yet. Log your weight above to start your trend.</div>';
  var avg = [];
  for (var k = 0; k < 56; k++) { var w = []; for (var j = Math.max(0, k - 6); j <= k; j++) if (c.pts[j].v != null) w.push(c.pts[j].v);
    if (w.length >= 2) avg.push({ i: k, v: w.reduce(function(a, b){ return a + b; }, 0) / w.length }); }
  var path = avg.map(function(p, i){ return (i ? 'L' : 'M') + c.X(p.i).toFixed(1) + ' ' + c.Y(p.v).toFixed(1); }).join(' ');
  return '<svg viewBox="0 0 ' + c.W + ' ' + c.H + '" style="width:100%;height:auto;display:block" role="img" aria-label="Weight trend">' +
    '<line x1="' + c.L + '" y1="' + (c.T + c.ph) + '" x2="' + (c.L + c.pw) + '" y2="' + (c.T + c.ph) + '" stroke="var(--border)"/>' +
    '<text x="2" y="' + (c.T + 4) + '" font-size="9" fill="var(--muted)">' + c.mx.toFixed(1) + '</text><text x="2" y="' + (c.T + c.ph) + '" font-size="9" fill="var(--muted)">' + c.mn.toFixed(1) + '</text>' +
    c.vals.map(function(p){ return '<circle cx="' + c.X(p.i).toFixed(1) + '" cy="' + c.Y(p.v).toFixed(1) + '" r="2.2" fill="var(--muted)" opacity=".55"/>'; }).join('') +
    (path ? '<path d="' + path + '" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' : '') + '</svg>';
}
function buildMiniChart(field){
  var c = lineChart(field, 56, 68, field === 'waistCm' ? zDisp : function(v){ return v; }); if (!c || c.vals.length < 2) return '';
  var path = c.vals.map(function(p, i){ return (i ? 'L' : 'M') + c.X(p.i).toFixed(1) + ' ' + c.Y(p.v).toFixed(1); }).join(' ');
  return '<svg viewBox="0 0 ' + c.W + ' ' + c.H + '" style="width:100%;height:auto;display:block"><path d="' + path + '" fill="none" stroke="var(--accent-bright)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    c.vals.map(function(p){ return '<circle cx="' + c.X(p.i).toFixed(1) + '" cy="' + c.Y(p.v).toFixed(1) + '" r="2" fill="var(--accent-bright)"/>'; }).join('') + '</svg>';
}
function buildRoadHtml(){
  var g = state.goals; if (!g || !num(g.targetWeight)) return '';
  var target = num(g.targetWeight), cur = currentWeight(); if (!cur) return '';
  var up = target > cur, rr = weeklyRate(), start = num(g.startWeight) || cur, step = wUnit() === 'lb' ? 2 / 2.20462 : 1, steps = [];
  if (up) for (var m = start + step; m < target; m += step) steps.push(m); else for (var m2 = start - step; m2 > target; m2 -= step) steps.push(m2);
  steps.push(target);
  var rows = steps.map(function(s){ var reached = up ? cur >= s : cur <= s;
    return '<div class="road-row' + (reached ? ' reached' : '') + '"><span>' + wTxt(s, 0) + '</span><span class="eta">' + (reached ? 'reached' : (etaFor(s, cur, rr) || '—')) + '</span></div>'; }).join('');
  var pace = rr ? ((rr.rate >= 0 ? '+' : '') + wDisp(rr.rate).toFixed(2) + ' ' + wUnit() + '/week (' + rr.basis + ')') : 'Pace appears after 2 weeks of weigh-ins.';
  return '<div class="card"><h2>Road to ' + wTxt(target, 0) + '</h2><p class="subhead">' + pace + '</p>' + rows + '</div>';
}
function fmtDelta(v, unit){ if (v == null) return ''; return ' <span class="delta ' + (v > 0 ? 'up' : 'down') + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + unit + '</span>'; }
function buildVerdict(){
  var today = todayStr(), tw = startOfWeek(today), thisD = datesInRange(tw, weekIdx(today) + 1), lastD = datesInRange(addDays(tw, -7), 7), prevD = datesInRange(addDays(tw, -14), 7);
  var wT = avgWeighinField(thisD, 'weightKg'), wL = avgWeighinField(lastD, 'weightKg'), wP = avgWeighinField(prevD, 'weightKg');
  var zT = avgWeighinField(thisD, 'waistCm'), zL = avgWeighinField(lastD, 'waistCm'), zP = avgWeighinField(prevD, 'waistCm');
  var ch = wT != null && wL != null ? wT - wL : null, ch2 = wL != null && wP != null ? wL - wP : null;
  var z2 = zT != null && zP != null ? zT - zP : (zT != null && zL != null ? zT - zL : null);
  var t = goalTypeNow(), u = function(kg){ return wDisp(Math.abs(kg)).toFixed(2) + ' ' + wUnit(); };
  var r = { text: '', pill: 'warn', label: 'Review', apply: null };
  if (ch == null || ch2 == null) { r.text = 'Keep logging daily weigh-ins' + (isBuildGoal(t) ? ' and your Saturday waist' : '') + '. A trend-based suggestion needs at least two full weeks of data.'; return r; }
  if (isBuildGoal(t)) {
    if (ch > 0.5) { r.text = 'Gaining ' + u(ch) + ' a week, faster than muscle can grow, so much of it would be fat. Remove 150 kcal.'; r.pill = 'critical'; r.label = 'Ease off'; r.apply = -150; }
    else if (z2 != null && z2 > 0.5) { r.text = 'Waist up ' + zTxt(z2) + ' over two weeks. Trim 150 kcal (carbs) to keep belly fat coming down while you build.'; r.pill = 'critical'; r.label = 'Waist rising'; r.apply = -150; }
    else if (z2 != null && z2 < -0.3 && ch > -0.3) { r.text = 'Waist down ' + zTxt(Math.abs(z2)) + ' with weight steady: muscle in, belly fat out. Exactly what you want. No change needed.'; r.pill = 'good'; r.label = 'Recomp working'; }
    else if (ch < 0.1 && ch2 < 0.1) { r.text = 'Weight flat for 2 weeks' + (z2 != null ? ' and waist not shrinking' : '') + ': add 150 kcal (carbs) to keep building muscle.'; r.label = 'Add fuel'; r.apply = 150; }
    else { r.text = 'Gaining ' + u(ch) + ' a week' + (z2 != null ? ' with a steady waist' : '') + ': on track, no change needed.'; r.pill = 'good'; r.label = 'On track'; }
  } else if (t === 'lose') {
    if (ch > -0.2 && ch2 > -0.2) { r.text = 'Losing under 0.2 kg a week for 2 weeks: trim 150 kcal to restart progress.'; r.label = 'Stalled'; r.apply = -150; }
    else if (ch < -1) { r.text = 'Losing ' + u(ch) + ' a week, faster than ideal; you risk losing muscle. Add 150 kcal.'; r.pill = 'critical'; r.label = 'Too fast'; r.apply = 150; }
    else { r.text = 'Losing ' + u(ch) + ' a week: a healthy pace. No change needed.'; r.pill = 'good'; r.label = 'On track'; }
  } else {
    if (Math.abs(ch) > 0.3 && Math.abs(ch2) > 0.3 && (ch > 0) === (ch2 > 0)) { r.apply = ch > 0 ? -150 : 150; r.text = (ch > 0 ? 'Gaining' : 'Losing') + ' over 0.3 kg a week for 2 weeks: ' + (ch > 0 ? 'remove' : 'add') + ' 150 kcal to hold steady.'; r.label = 'Drifting'; }
    else { r.text = 'Weight steady: on track, no change needed.'; r.pill = 'good'; r.label = 'On track'; }
  }
  if (r.apply && state.goals && state.goals.lastAdjustWeek === tw) { r.text += ' Already adjusted this week; give it 7 days to show in your trend.'; r.apply = null; }
  return r;
}
function renderProgress(){
  if (!state.ready) return;
  $('pw-weight-label').textContent = 'Weight (' + wUnit() + ')'; if ($('pw-waist-label')) $('pw-waist-label').textContent = 'Waist (' + zUnit() + ')';
  $('progress-weight-chart').innerHTML = buildWeightChart();
  $('progress-road').innerHTML = buildRoadHtml();
  $('progress-mini-charts').innerHTML = [{f:'waistCm', l:'Waist (' + zUnit() + ')'}, {f:'bodyFatPct', l:'Body fat %'}, {f:'skeletalMusclePct', l:'Skeletal muscle %'}, {f:'visceralFat', l:'Visceral fat'}, {f:'restingHr', l:'Resting heart rate (bpm)'}].map(function(m){
    var ch = buildMiniChart(m.f); if (!ch) return '';
    var c = lineChart(m.f, 56, 68, m.f === 'waistCm' ? zDisp : function(v){ return v; }), first = c.vals[0].v, last = c.vals[c.vals.length - 1].v, dp = m.f === 'restingHr' ? 0 : 1, d = last - first;
    if (m.f === 'visceralFat') dp = 0;
    var good = m.f === 'skeletalMusclePct' ? d > 0 : d < 0, wks = Math.max(1, Math.round((c.vals[c.vals.length - 1].i - c.vals[0].i) / 7));
    return '<div class="card mini-chart-card"><div class="mc-head"><h3>' + m.l + '</h3><div class="mc-val">' + last.toFixed(dp) + (Math.abs(d) >= Math.pow(10, -dp) ? '<small class="' + (good ? 'good' : 'bad') + '">' + (d > 0 ? '+' : '−') + Math.abs(d).toFixed(dp) + ' in ' + wks + ' wk' + (wks === 1 ? '' : 's') + '</small>' : '<small>steady</small>') + '</div></div>' + ch + '</div>'; }).join('') + readingsLogHtml();
  var today = todayStr(), tw = startOfWeek(today), thisD = datesInRange(tw, weekIdx(today) + 1), lastD = datesInRange(addDays(tw, -7), 7);
  var foodD = thisD.filter(function(d){ return d !== today; }); if (!foodD.length) foodD = thisD;
  var wT = avgWeighinField(thisD, 'weightKg'), wL = avgWeighinField(lastD, 'weightKg'), zT = avgWeighinField(thisD, 'waistCm'), zL = avgWeighinField(lastD, 'waistCm');
  var cal = avgFoodField(foodD, 'calories'), pr = avgFoodField(foodD, 'protein');
  $('progress-weekly-summary').innerHTML = '<div class="week-summary-grid">' +
    '<div class="week-stat"><div class="num">' + (wT != null ? wDisp(wT).toFixed(1) + wUnit() : '—') + fmtDelta(wT != null && wL != null ? wDisp(wT) - wDisp(wL) : null, wUnit()) + '</div><div class="label">avg weight</div></div>' +
    '<div class="week-stat"><div class="num">' + (zT != null ? zDisp(zT).toFixed(1) + zUnit() : '—') + fmtDelta(zT != null && zL != null ? zDisp(zT) - zDisp(zL) : null, zUnit()) + '</div><div class="label">waist</div></div>' +
    '<div class="week-stat"><div class="num">' + (cal != null ? Math.round(cal) : '—') + '</div><div class="label">avg kcal/day</div></div>' +
    '<div class="week-stat"><div class="num">' + (pr != null ? Math.round(pr) + 'g' : '—') + '</div><div class="label">avg protein/day</div></div>' +
    '<div class="week-stat"><div class="num">' + thisD.filter(function(d){ return state.weighins[d]; }).length + ' / 7</div><div class="label">days weighed in</div></div>' +
    '<div class="week-stat"><div class="num">' + distinctDates(sessionsIn(tw, today)) + '</div><div class="label">sessions done</div></div></div>';
  var v = buildVerdict();
  $('progress-verdict').innerHTML = '<div class="verdict-box"><span class="pill ' + v.pill + '">' + v.label + '</span><div class="vtext">' + v.text +
    (v.apply ? '<div style="margin-top:10px"><button type="button" class="btn primary" id="apply-weekly-adjust" data-delta="' + v.apply + '">Apply: ' + (v.apply > 0 ? '+' : '') + v.apply + ' kcal</button></div>' : '') + '</div></div>';
}
$('pw-date').value = todayStr();
function prefillWeighin(){ var d = $('pw-date').value || todayStr(), w = state.weighins[d] || {};
  $('pw-weight').value = num(w.weightKg) ? +wDisp(num(w.weightKg)).toFixed(1) : '';
  [['pw-bodyfat','bodyFatPct'],['pw-visceral','visceralFat'],['pw-muscle','skeletalMusclePct'],['pw-sleep','sleepHours'],['pw-steps','steps'],['pw-rhr','restingHr']].forEach(function(p){ $(p[0]).value = num(w[p[1]]) ? w[p[1]] : ''; });
  $('pw-waist').value = num(w.waistCm) ? +zDisp(num(w.waistCm)).toFixed(1) : ''; if ($('pw-waist-label')) $('pw-waist-label').textContent = 'Waist (' + zUnit() + ')';
  $('pw-note').value = w.note || ''; }
$('pw-date').addEventListener('change', prefillWeighin);
$('pw-form').addEventListener('submit', function(e){
  e.preventDefault();
  var d = $('pw-date').value || todayStr(), w = num($('pw-weight').value); if (!w) return;
  var data = Object.assign({}, state.weighins[d] || {}, { date: d, weightKg: +wToKg(w).toFixed(2), loggedAt: new Date().toISOString() });
  [['pw-bodyfat','bodyFatPct'],['pw-visceral','visceralFat'],['pw-muscle','skeletalMusclePct'],['pw-waist','waistCm'],['pw-sleep','sleepHours'],['pw-steps','steps'],['pw-rhr','restingHr']].forEach(function(p){ if ($(p[0]).value) data[p[1]] = p[1] === 'waistCm' ? Math.round(zToCm(num($(p[0]).value)) * 10) / 10 : num($(p[0]).value); });
  if ($('pw-note').value.trim()) data.note = $('pw-note').value.trim();
  DB.collection('weighins').doc(d).set(data);
  showToast('Weigh-in saved.');
});

// ---------- INSIGHTS: food analytics by day / week / month / year ----------
var INS = { period: 'week', anchor: null };
var FOOD_TYPES = [
  { key: 'alcohol', label: 'Alcohol', re: /beer|lager|guinness|peroni|wine|cider|vodka|gin\b|whisky|rum\b|prosecco|\bale\b/i },
  { key: 'treats', label: 'Treats', re: /chocolate|choc|haribo|star mix|sweets|fries|crisps|mcdonald|burger|pounder|cake|biscuit|ice cream|doughnut|pizza|kebab/i },
  { key: 'protein', label: 'Protein foods', re: /chicken|egg|whey|protein|pork|lamb|beef|steak|keema|turkey|fish|salmon|tuna|prawn|ham\b|yoghurt|yogurt|quark|cottage/i },
  { key: 'grains', label: 'Carbs & grains', re: /rice|oat|muesli|alpen|granola|bread|toast|bagel|pasta|noodle|potato|wrap|cereal|porridge|roll\b|ploughman/i },
  { key: 'fruit', label: 'Fruit & juice', re: /banana|grape|satsuma|peach|mango|apple|orange|berry|berries|melon|pear|plum|kiwi|pineapple|juice|raisin/i },
  { key: 'veg', label: 'Veg & soup', re: /broccoli|courgette|salad|veg|carrot|pepper|spinach|tomato|cucumber|lettuce|broth|soup|beans|peas|onion|mushroom/i },
  { key: 'dairy', label: 'Milk & dairy', re: /milk|cheese|butter|cream/i }
];
function foodType(desc){
  for (var i = 0; i < FOOD_TYPES.length; i++) if (FOOD_TYPES[i].re.test(desc || '')) return FOOD_TYPES[i];
  return { key: 'other', label: 'Other' };
}
function insRange(){
  var a = INS.anchor || todayStr(), d = parseDateStr(a), s, e, label, o = {day:'numeric', month:'short'};
  if (INS.period === 'day') { s = e = a; label = friendlyDate(a); }
  else if (INS.period === 'week') { s = startOfWeek(a); e = addDays(s, 6); label = parseDateStr(s).toLocaleDateString('en-GB', o) + ' – ' + parseDateStr(e).toLocaleDateString('en-GB', o); }
  else if (INS.period === 'month') { s = formatDate(new Date(d.getFullYear(), d.getMonth(), 1)); e = formatDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)); label = d.toLocaleDateString('en-GB', {month:'long', year:'numeric'}); }
  else { s = d.getFullYear() + '-01-01'; e = d.getFullYear() + '-12-31'; label = '' + d.getFullYear(); }
  return { start: s, end: e, label: label };
}
function insShift(dir){
  var d = parseDateStr(INS.anchor || todayStr());
  if (INS.period === 'day') d.setDate(d.getDate() + dir);
  else if (INS.period === 'week') d.setDate(d.getDate() + 7 * dir);
  else if (INS.period === 'month') d = new Date(d.getFullYear(), d.getMonth() + dir, 1);
  else d = new Date(d.getFullYear() + dir, 0, 1);
  INS.anchor = formatDate(d); renderInsights();
}
function insEntries(r){
  // includes automatic meals (foodOn), only up to today
  var out = [], today = todayStr(), end = r.end < today ? r.end : today;
  for (var d = r.start; d <= end; d = addDays(d, 1)) out = out.concat(foodOn(d));
  return out;
}
function hbar(label, value, total, sub, color){
  var pct = total > 0 ? Math.round(value / total * 100) : 0;
  return '<div class="ins-row"><div class="ins-row-top"><span>' + label + '</span><span><b>' + sub + '</b> · ' + pct + '%</span></div>' +
    '<div class="bar"><span style="width:' + pct + '%;' + (color ? 'background:' + color : '') + '"></span></div></div>';
}
function renderInsights(){
  var el = $('insights-content'); if (!el) return;
  document.querySelectorAll('#ins-periods button').forEach(function(b){ b.classList.toggle('active', b.dataset.period === INS.period); });
  if (!state.ready || !state.goals) { el.innerHTML = '<div class="card"><div class="loading-note">' + (state.ready ? 'Set your goals first.' : 'Loading…') + '</div></div>'; return; }
  var r = insRange(); $('ins-label').textContent = r.label;
  var entries = insEntries(r), g = state.goals, build = isBuildGoal(g.goalType), today = todayStr();
  if (!entries.length) { el.innerHTML = '<div class="card"><div class="empty" style="padding:28px 8px">No food logged in this period.</div></div>'; return; }
  var byDate = {};
  entries.forEach(function(f){ var t = byDate[f.date] || (byDate[f.date] = { cal: 0, p: 0, c: 0, f: 0 }); t.cal += num(f.calories); t.p += num(f.protein); t.c += num(f.carbs); t.f += num(f.fat); });
  var days = Object.keys(byDate).filter(function(d){ return INS.period === 'day' || byDate[d].cal >= 1000; }).sort(), partial = false;
  if (!days.length) { days = Object.keys(byDate).sort(); partial = true; }
  var n = days.length || 1, sum = { cal: 0, p: 0, c: 0, f: 0, tcal: 0, tp: 0, tc: 0, tf: 0 }, onTarget = 0;
  days.forEach(function(d){
    var t = byDate[d], tg = dayTargetsFor(d);
    sum.cal += t.cal; sum.p += t.p; sum.c += t.c; sum.f += t.f; sum.tcal += tg.cal; sum.tp += tg.p; sum.tc += tg.c; sum.tf += tg.f;
    var ratio = tg.cal ? t.cal / tg.cal : 0;
    if (build ? (ratio >= 0.9 && ratio <= 1.12) : (ratio >= 0.9 && ratio <= 1.05)) onTarget++;
  });
  var avg = { cal: sum.cal / n, p: sum.p / n, c: sum.c / n, f: sum.f / n, tcal: sum.tcal / n, tp: sum.tp / n, tc: sum.tc / n, tf: sum.tf / n };
  function tile(label, v, t, unit){
    var ratio = t ? v / t : 0, cls = ratio < 0.9 ? 'under' : (ratio > 1.1 ? 'over' : 'ok');
    return '<div class="ins-tile ' + cls + '"><div class="ins-tile-label">' + label + '</div><div class="ins-tile-val">' + Math.round(v) + unit + '</div><div class="ins-tile-sub">of ' + Math.round(t) + unit + ' · ' + Math.round(ratio * 100) + '%</div></div>';
  }
  var html = '<div class="card"><h2>' + (INS.period === 'day' ? 'This day' : 'Daily average') + '</h2><div class="ins-tiles">' +
    tile('Calories', avg.cal, avg.tcal, '') + tile('Protein', avg.p, avg.tp, 'g') + tile('Carbs', avg.c, avg.tc, 'g') + tile('Fat', avg.f, avg.tf, 'g') + '</div>' +
    (INS.period !== 'day' ? '<div class="ins-foot">' + (partial ? 'Only part-logged days so far, including today.' : days.length + ' day' + (days.length === 1 ? '' : 's') + ' logged · ' + onTarget + ' on calorie target') + '</div>' : '') + '</div>';
  // calories chart
  var buckets = [];
  if (INS.period === 'day') {
    MEALS.forEach(function(m){ var c = entries.filter(function(f){ return f.meal === m; }).reduce(function(s, f){ return s + num(f.calories); }, 0); if (c) buckets.push({ label: MEAL_LABELS[m].replace('-workout', ''), v: c, t: null }); });
  } else if (INS.period === 'year') {
    for (var mo = 0; mo < 12; mo++) {
      var ds = days.filter(function(d){ return parseDateStr(d).getMonth() === mo; });
      buckets.push({ label: new Date(2000, mo, 1).toLocaleDateString('en-GB', {month:'narrow'}),
        v: ds.length ? ds.reduce(function(s, d){ return s + byDate[d].cal; }, 0) / ds.length : 0,
        t: ds.length ? ds.reduce(function(s, d){ return s + dayTargetsFor(d).cal; }, 0) / ds.length : 0 });
    }
  } else {
    for (var d = r.start; d <= r.end; d = addDays(d, 1)) {
      var dd = parseDateStr(d), has = byDate[d] && d <= today;
      buckets.push({ label: INS.period === 'week' ? dd.toLocaleDateString('en-GB', {weekday:'narrow'}) : (dd.getDate() % 5 === 1 ? '' + dd.getDate() : ''),
        v: has ? byDate[d].cal : 0, t: has ? dayTargetsFor(d).cal : null });
    }
  }
  var maxV = Math.max.apply(null, buckets.map(function(b){ return Math.max(b.v, b.t || 0); }).concat([1])) * 1.1, tLine = INS.period === 'day' ? 0 : avg.tcal;
  html += '<div class="card"><h2>' + (INS.period === 'day' ? 'Calories by meal' : (INS.period === 'year' ? 'Average calories by month' : 'Calories by day')) + '</h2>' +
    '<div class="ins-chart">' + (tLine ? '<div class="ins-target" style="bottom:' + (tLine / maxV * 100).toFixed(1) + '%"><span>Target ' + Math.round(tLine) + '</span></div>' : '') +
    buckets.map(function(b){
      var h = b.v / maxV * 100, cls = !b.v ? ' none' : !b.t ? '' : (b.v < b.t * 0.9 ? ' under' : (b.v > b.t * 1.12 ? ' over' : ''));
      return '<div class="ins-col"><div class="ins-bar' + cls + '" style="height:' + h.toFixed(1) + '%" title="' + Math.round(b.v) + ' kcal"></div><div class="ins-x">' + b.label + '</div></div>';
    }).join('') + '</div>' +
    (INS.period === 'day' ? '' : '<div class="ins-legend"><span class="lg ok"></span>On target <span class="lg under"></span>Under <span class="lg over"></span>Over</div>') + '</div>';
  // target vs actual
  var rows = [['Calories', avg.cal, avg.tcal, ' kcal'], ['Protein', avg.p, avg.tp, 'g'], ['Carbs', avg.c, avg.tc, 'g'], ['Fat', avg.f, avg.tf, 'g']], worst = null;
  html += '<div class="card"><h2>Target vs actual' + (INS.period === 'day' ? '' : ' (per day)') + '</h2><div class="tva"><div class="tva-h"><span></span><span>Ate</span><span>Target</span><span>Gap</span></div>' +
    rows.map(function(x){
      var gap = x[1] - x[2], pct = x[2] ? gap / x[2] : 0, cls = Math.abs(pct) <= 0.1 ? 'ok' : (gap < 0 ? 'under' : 'over');
      if (x[0] !== 'Calories' && Math.abs(pct) > 0.1 && (!worst || Math.abs(pct) > Math.abs(worst.pct))) worst = { name: x[0], gap: gap, pct: pct };
      return '<div class="tva-r ' + cls + '"><span>' + x[0] + '</span><span>' + Math.round(x[1]) + x[3] + '</span><span>' + Math.round(x[2]) + x[3] + '</span><span class="gap">' + (gap >= 0 ? '+' : '−') + Math.abs(Math.round(gap)) + x[3] + '</span></div>';
    }).join('') + '</div>';
  if (worst) {
    var fix = '';
    if (worst.name === 'Carbs' && worst.gap < 0) fix = foodFix(-worst.gap, CARB_FOODS, 'c', 'g carbs');
    else if (worst.name === 'Protein' && worst.gap < 0) fix = foodFix(-worst.gap, PROTEIN_FOODS, 'p', 'g protein');
    else if (worst.name === 'Protein') fix = 'Protein is well covered. You could swap some protein for carbs, e.g. half the egg whites for 50g more oats.';
    else if (worst.name === 'Fat' && worst.gap > 0) fix = 'Cut back on the highest-fat items below, such as fast food, chocolate or fatty meat.';
    else if (worst.name === 'Carbs') fix = 'Carbs are above target; fine on training days, trim on rest days.';
    else fix = 'Fat is low; a handful of nuts or some olive oil would cover it.';
    html += '<div class="tva-fix"><b>Biggest gap: ' + worst.name.toLowerCase() + ' ' + (worst.gap < 0 ? 'short by ' : 'over by ') + Math.abs(Math.round(worst.gap)) + 'g' + (INS.period === 'day' ? '' : ' a day') + '.</b> ' + fix + '</div>';
  }
  html += '</div>';
  // macro split
  var tot = { p: 0, c: 0, f: 0, cal: 0 };
  entries.forEach(function(f){ tot.p += num(f.protein); tot.c += num(f.carbs); tot.f += num(f.fat); tot.cal += num(f.calories); });
  var mk = tot.p * 4 + tot.c * 4 + tot.f * 9 || 1, tk = num(g.targetProtein) * 4 + num(g.targetCarbs) * 4 + num(g.targetFat) * 9 || 1;
  function seg(v, t){ return Math.round(v / t * 100); }
  html += '<div class="card"><h2>Macro split (% of calories)</h2>' +
    '<div class="ins-split"><span class="sp p" style="width:' + seg(tot.p * 4, mk) + '%"></span><span class="sp c" style="width:' + seg(tot.c * 4, mk) + '%"></span><span class="sp f" style="width:' + seg(tot.f * 9, mk) + '%"></span></div>' +
    '<div class="ins-split-key"><span><i class="p"></i>Protein ' + seg(tot.p * 4, mk) + '% <em>(target ' + seg(num(g.targetProtein) * 4, tk) + '%)</em></span>' +
    '<span><i class="c"></i>Carbs ' + seg(tot.c * 4, mk) + '% <em>(target ' + seg(num(g.targetCarbs) * 4, tk) + '%)</em></span>' +
    '<span><i class="f"></i>Fat ' + seg(tot.f * 9, mk) + '% <em>(target ' + seg(num(g.targetFat) * 9, tk) + '%)</em></span></div></div>';
  // by meal
  var mealTot = {}; entries.forEach(function(f){ mealTot[f.meal] = (mealTot[f.meal] || 0) + num(f.calories); });
  html += '<div class="card"><h2>By meal</h2>' + MEALS.filter(function(m){ return mealTot[m]; }).map(function(m){ return hbar(MEAL_LABELS[m], mealTot[m], tot.cal, Math.round(mealTot[m] / n) + ' kcal/day'); }).join('') + '</div>';
  // by food type
  var typeTot = {}, typeLbl = {};
  entries.forEach(function(f){ var t = foodType(f.description); typeTot[t.key] = (typeTot[t.key] || 0) + num(f.calories); typeLbl[t.key] = t.label; });
  var typeColors = { alcohol: 'var(--warn)', treats: 'var(--energy)' };
  html += '<div class="card"><h2>By food type</h2>' + Object.keys(typeTot).sort(function(a, b){ return typeTot[b] - typeTot[a]; }).map(function(k){
    return hbar(typeLbl[k], typeTot[k], tot.cal, Math.round(typeTot[k] / n) + ' kcal/day', typeColors[k]); }).join('') + '</div>';
  // foods and what they provided
  var foods = {};
  entries.forEach(function(f){
    var nm = (f.description || '').replace(/\s*\(.*?\)\s*/g, ' ').trim(), k = nm.toLowerCase();
    var o = foods[k] || (foods[k] = { name: nm, cal: 0, p: 0, c: 0, f: 0, count: 0 });
    o.cal += num(f.calories); o.p += num(f.protein); o.c += num(f.carbs); o.f += num(f.fat); o.count++;
  });
  var list = Object.keys(foods).map(function(k){ return foods[k]; });
  function sources(key, label, total){
    var top = list.filter(function(o){ return o[key] > 0; }).sort(function(a, b){ return b[key] - a[key]; }).slice(0, 4);
    return '<div class="src"><div class="src-h">' + label + ' <span>' + Math.round(total) + 'g total</span></div>' + top.map(function(o){
      var pct = total ? Math.round(o[key] / total * 100) : 0;
      return '<div class="src-r"><span class="nm">' + escapeHtml(o.name) + '</span><span class="v">' + Math.round(o[key]) + 'g · ' + pct + '%</span></div><div class="bar thin"><span style="width:' + pct + '%"></span></div>';
    }).join('') + '</div>';
  }
  html += '<div class="card"><h2>Where your macros came from</h2>' + sources('p', 'Protein', tot.p) + sources('c', 'Carbs', tot.c) + sources('f', 'Fat', tot.f) + '</div>';
  html += '<div class="card"><h2>Foods and what they provided</h2><div class="fx"><div class="fx-h"><span>Food</span><span>kcal</span><span>P</span><span>C</span><span>F</span></div>' +
    list.sort(function(a, b){ return b.cal - a.cal; }).slice(0, 10).map(function(o){
      return '<div class="fx-r"><span class="nm">' + escapeHtml(o.name) + (o.count > 1 ? ' <em>×' + o.count + '</em>' : '') + '</span><span>' + Math.round(o.cal) + '</span><span>' + Math.round(o.p) + '</span><span>' + Math.round(o.c) + '</span><span>' + Math.round(o.f) + '</span></div>';
    }).join('') + '</div><div class="ins-foot">Totals for the period. P, C, F in grams.</div></div>';
  el.innerHTML = html;
}
$('ins-periods').addEventListener('click', function(e){ var b = e.target.closest('button[data-period]'); if (!b) return; INS.period = b.dataset.period; INS.anchor = todayStr(); renderInsights(); });
$('ins-prev').addEventListener('click', function(){ insShift(-1); });
$('ins-next').addEventListener('click', function(){ insShift(1); });

// ---------- GOALS ----------
var formUnits = 'kg';
['g-name','g-type','g-units','g-current-weight','g-target-weight','g-height','g-height-unit','g-age','g-sex','g-calories','g-protein','g-carbs','g-fat','g-weekly-exercise','g-notes','g-eatback','g-waist-unit','g-coach-limit','g-coach-speak'].forEach(function(id){
  $(id).addEventListener('input', function(){ state.goalsFormTouched = true; });
});
['g-type','g-current-weight','g-height','g-height-unit','g-age','g-sex'].forEach(function(id){ $(id).addEventListener('input', renderSuggestion); });
$('g-units').addEventListener('change', function(){
  var to = this.value; if (to === formUnits) return;
  ['g-current-weight','g-target-weight'].forEach(function(id){ var v = num($(id).value); if (v) $(id).value = (to === 'lb' ? v * 2.20462 : v / 2.20462).toFixed(1); });
  formUnits = to; $('g-cw-label').textContent = 'Current weight (' + to + ')'; $('g-tw-label').textContent = 'Target weight (' + to + ')'; renderSuggestion();
});
function formKg(id){ var v = num($(id).value); return formUnits === 'lb' ? v / 2.20462 : v; }
function calcSuggestions(){
  var wkg = formKg('g-current-weight'), h = num($('g-height').value), age = num($('g-age').value);
  if (!wkg || !h || !age) return null;
  var hcm = $('g-height-unit').value === 'in' ? h * 2.54 : h, sex = $('g-sex').value, type = $('g-type').value;
  var bmr = sex === 'female' ? 10 * wkg + 6.25 * hcm - 5 * age - 161 : 10 * wkg + 6.25 * hcm - 5 * age + 5;
  var days = state.plan ? DAY_KEYS.filter(function(k){ return (state.plan[k] || []).length; }).length : null;
  var mult = days == null ? 1.375 : days <= 1 ? 1.2 : days <= 3 ? 1.375 : days <= 5 ? 1.55 : 1.725, maint = bmr * mult;
  var cal = maint + ({lose:-500, maintain:0, recomp:175, gain:250, fitness:0}[type] || 0), prot = wkg * (type === 'maintain' || type === 'fitness' ? 1.8 : 2.2), fat = cal * 0.25 / 9;
  return { maint: maint, cal: cal, prot: prot, fat: fat, carbs: (cal - prot * 4 - fat * 9) / 4, days: days };
}
function renderSuggestion(){
  var s = calcSuggestions(), box = $('suggest-box');
  if (!s) { box.innerHTML = '<div class="hint" style="margin:0">Fill in weight, height and age for a calculated daily target.</div>'; return; }
  box.innerHTML = '<div class="suggest-row"><span>Estimated maintenance</span><b>' + Math.round(s.maint) + ' kcal</b></div><div class="suggest-row"><span>Suggested target</span><b>' + Math.round(s.cal) + ' kcal</b></div>' +
    '<div class="suggest-row"><span>Protein / fat / carbs</span><b>' + Math.round(s.prot) + 'g / ' + Math.round(s.fat) + 'g / ' + Math.round(s.carbs) + 'g</b></div>' +
    '<div class="hint" style="margin:6px 0 10px">Based on ' + (s.days == null ? 'an assumed activity level' : s.days + ' training days a week') + '. Re-check every few weeks.</div><button type="button" class="btn primary block" id="apply-suggested">Use these numbers</button>';
  $('apply-suggested').addEventListener('click', function(){ $('g-calories').value = Math.round(s.cal); $('g-protein').value = Math.round(s.prot); $('g-fat').value = Math.round(s.fat); $('g-carbs').value = Math.round(s.carbs); state.goalsFormTouched = true; });
}
function populateGoalsForm(g){
  formUnits = g.units || 'kg';
  var d = function(kg){ return kg ? (formUnits === 'lb' ? kg * 2.20462 : kg).toFixed(1).replace(/\.0$/, '') : ''; };
  $('g-name').value = g.name || ''; $('g-type').value = g.goalType || 'maintain'; $('g-units').value = formUnits;
  $('g-cw-label').textContent = 'Current weight (' + formUnits + ')'; $('g-tw-label').textContent = 'Target weight (' + formUnits + ')';
  $('g-current-weight').value = d(num(g.currentWeight)); $('g-target-weight').value = d(num(g.targetWeight));
  $('g-height').value = g.height || ''; $('g-height-unit').value = g.heightUnit || 'cm'; $('g-waist-unit').value = g.waistUnit === 'cm' ? 'cm' : 'in'; $('g-age').value = g.age || ''; $('g-sex').value = g.sex || 'male';
  $('g-calories').value = g.targetCalories || ''; $('g-protein').value = g.targetProtein || ''; $('g-carbs').value = g.targetCarbs || ''; $('g-fat').value = g.targetFat || '';
  $('g-weekly-exercise').value = g.weeklyExerciseGoal || ''; $('g-notes').value = g.notes || ''; $('g-eatback').value = String(num(g.eatBack)); $('g-coach-limit').value = String(num(g.coachLimit) || 10); $('g-coach-speak').value = g.coachSpeak ? '1' : '0';
  renderSuggestion();
}
$('goals-form').addEventListener('submit', function(e){
  e.preventDefault();
  var keep = function(id, old){ var v = formKg(id); return old && Math.abs(v - num(old)) < 0.06 ? num(old) : +v.toFixed(2); };
  var cur = keep('g-current-weight', state.goals && state.goals.currentWeight);
  DB.doc('goals/current').set({
    name: $('g-name').value.trim(), goalType: $('g-type').value, units: formUnits, currentWeight: cur, targetWeight: keep('g-target-weight', state.goals && state.goals.targetWeight),
    startWeight: (state.goals && num(state.goals.startWeight)) || cur, lastAdjustWeek: (state.goals && state.goals.lastAdjustWeek) || '',
    height: num($('g-height').value), heightUnit: $('g-height-unit').value, waistUnit: $('g-waist-unit').value, age: num($('g-age').value), sex: $('g-sex').value,
    targetCalories: num($('g-calories').value), targetProtein: num($('g-protein').value), targetCarbs: num($('g-carbs').value), targetFat: num($('g-fat').value),
    weeklyExerciseGoal: num($('g-weekly-exercise').value), eatBack: num($('g-eatback').value), coachLimit: num($('g-coach-limit').value) || 10, coachSpeak: $('g-coach-speak').value === '1', notes: $('g-notes').value.trim(), updatedAt: new Date().toISOString()
  });
  state.goalsFormTouched = false; showToast('Goals saved.');
});

// ---------- away / holidays ----------
var awayCard = document.createElement('div'); awayCard.className = 'card'; awayCard.id = 'away-card';
$('view-goals').insertBefore(awayCard, $('account-card'));
function renderPacksHtml(){
  var ids = Object.keys(state.foodpacks || {}), t = todayStr();
  return '<h3 style="margin:22px 0 4px">Trip foods</h3><p class="subhead">Local foods and hotel breakfasts with typical calories and macros. They show when you search in Add food (tagged) around your trip dates. Ask the coach, e.g. “Add Polish foods for my trip 12–19 Dec”.</p>' +
    (ids.length ? ids.map(function(id){ var p = state.foodpacks[id], when = p.from || p.to ? shortDate(p.from || p.to) + ' – ' + shortDate(p.to || p.from) : 'No dates: always shown';
      var st = packActive(p, t) ? ' · showing now' : (p.from && p.from > t ? ' · shows from ' + shortDate(addDays(p.from, -1)) : ' · trip over');
      return '<div class="swipe"><button type="button" class="swipe-del" data-del-pack="' + escapeHtml(id) + '" tabindex="-1">Delete</button><div class="acct-row swipe-row"><div>' + escapeHtml(p.name || 'Trip') + ' · ' + (p.items || []).length + ' foods<small>' + when + st + '</small></div></div></div>'; }).join('')
     : '<div class="loading-note" style="text-align:left">No trip foods yet.</div>');
}
function renderAway(){
  var list = Object.keys(state.away).map(function(id){ return Object.assign({ id: id }, state.away[id]); }).sort(function(a, b){ return a.from < b.from ? -1 : 1; })
    .filter(function(a){ return a.to >= addDays(todayStr(), -30); });
  awayCard.innerHTML = '<h2>Away &amp; holidays</h2><p class="subhead">Pauses your automatic meals and routine sessions for these dates.</p>' +
    (list.length ? list.map(function(a){ return '<div class="swipe"><button type="button" class="swipe-del" data-del-away="' + escapeHtml(a.id) + '" tabindex="-1">Delete</button><div class="acct-row swipe-row"><div>' + escapeHtml(a.label || 'Away') + '<small>' + shortDate(a.from) + ' – ' + shortDate(a.to) + '</small></div></div></div>'; }).join('') : '') +
    '<div class="row2 field" style="margin-top:10px"><div><label for="away-from">From</label><input type="date" id="away-from" value="' + todayStr() + '"></div><div><label for="away-to">To</label><input type="date" id="away-to" value="' + addDays(todayStr(), 6) + '"></div></div>' +
    '<div class="field"><label for="away-label">Label</label><input type="text" id="away-label" placeholder="e.g. Holiday in Spain"></div><button type="button" class="btn block" id="away-add">Add away dates</button>' + renderPacksHtml();
}
awayCard.addEventListener('click', function(e){
  if (e.target.closest('#away-add')) {
    var f = $('away-from').value, t = $('away-to').value; if (!f || !t || t < f) { showToast('Choose a start and end date.'); return; }
    DB.collection('away').add({ from: f, to: t, label: $('away-label').value.trim() }); showToast('Away dates added. Automatic meals and sessions are paused.'); return;
  }
  var d = e.target.closest('[data-del-away]'); if (d) DB.collection('away').doc(d.dataset.delAway).delete();
  var dp = e.target.closest('[data-del-pack]'); if (dp) { var pk = state.foodpacks[dp.dataset.delPack]; if (!pk) return;
    if (dp.dataset.armed !== '1') { dp.dataset.armed = '1'; dp.textContent = 'Tap again to remove'; return; }
    DB.collection('foodpacks').doc(dp.dataset.delPack).delete(); showToast((pk.name || 'Trip') + ' foods removed. Anything you already logged stays in your diary.'); }
});

// ---------- account ----------
function shareOrDownload(name, text, type){
  var file; try { file = new File([text], name, { type: type }); } catch (e) {}
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: name }).catch(function(){});
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
$('backup-btn').addEventListener('click', function(){ shareOrDownload('momentum-backup-' + todayStr() + '.json', JSON.stringify(Store.exportAll()), 'application/json'); });
$('import-btn').addEventListener('click', function(){ $('import-file').click(); });
$('import-file').addEventListener('change', function(){
  var f = this.files && this.files[0]; if (!f) return; var input = this;
  f.text().then(function(t){ return Store.importAll(JSON.parse(t)); }).then(function(n){ showToast('Imported ' + n + ' items. Welcome back!'); goToTab('today'); })
    .catch(function(err){ showToast(err && err.message ? err.message : 'Couldn’t read that file.'); }).then(function(){ input.value = ''; });
});
$('sync-now').addEventListener('click', function(){ Store.pull().then(function(){ showToast(Store.status === 'synced' ? 'Up to date.' : (Store.statusMsg || 'Sync attempted.')); }); });
$('signout-btn').addEventListener('click', function(){ Store.client.auth.signOut().then(function(){ location.reload(); }); });
$('reset-config-btn').addEventListener('click', function(){
  var b = this; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to confirm'; return; }
  Cfg.clear(); Store.client.auth.signOut().then(function(){ location.reload(); });
});
$('sync-pill').addEventListener('click', function(){ goToTab('goals'); setTimeout(function(){ $('account-card').scrollIntoView({ behavior: 'smooth' }); }, 50); });
var lastStatus = '';
Store.onStatus(function(s, msg){
  var t = { synced: 'Saved', syncing: 'Syncing', offline: 'Offline', error: 'Sync issue', idle: 'Saved' }[s] || 'Saved';
  $('sync-pill').className = 'sync ' + s; $('sync-text').textContent = t;
  $('acct-sync').textContent = s === 'synced' ? 'Everything saved to the cloud.' : s === 'syncing' ? 'Syncing…' : s === 'offline' ? 'Offline. ' + (msg || 'Changes will sync later.') : s === 'error' ? msg : '—';
  if (s === 'error' && lastStatus !== 'error') showToast(msg || 'Couldn’t save to the cloud. Your entries are safe on this phone; tap Sync now later.');
  lastStatus = s;
});

// ---------- food search hookup ----------
if (window.FoodSearch) window.FoodSearch.init({
  getDate: function(){ return state.foodDate; }, getMeal: defaultMeal, toast: showToast,
  onAdd: function(entry, fav){
    DB.collection('food').add(entry).then(function(r){ showToast(entry.description + ' added.', function(){ DB.collection('food').doc(r.id).delete(); }); });
    if (fav) saveFavourite({ name: entry.description, servingLabel: entry.servingLabel, calories: entry.calories, protein: entry.protein, carbs: entry.carbs, fat: entry.fat });
    state.foodDate = entry.date; renderFood();
  }
});

// ---------- AI COACH (Claude, via the Supabase "coach" function) ----------
var COACH = { busy: false, usage: null, error: null, overlay: null };
function coachLimit(){ return Math.min(25, Math.max(1, num(state.goals && state.goals.coachLimit) || 10)); }
function coachDoc(id){ return (state.coach && state.coach[id]) || null; }
function coachSummary(){
  var t = todayStr(), g = state.goals || {}, r1 = function(v){ return Math.round(num(v)); };
  var days = [];
  for (var i = 27; i >= 0; i--) {
    var d = addDays(t, -i), tot = dayTotalsFor(d), tg = dayTargetsFor(d), ss = sessionsOn(d);
    if (!tot.n && !ss.length && !state.weighins[d]) continue;
    days.push({ date: d, day: DAY_KEYS[weekdayMon0(d)], kcal: r1(tot.cal), protein: r1(tot.p), carbs: r1(tot.c), fat: r1(tot.f), items_logged: tot.n,
      target: { kcal: r1(tg.cal), protein: r1(tg.p), carbs: r1(tg.c), fat: r1(tg.f) }, rest_day: !!tg.rest, away: isAway(d),
      sessions: ss.map(function(s){ return s.type + (s.virtual ? ' (routine, assumed done)' : '') + (s.notes && /^Moved/.test(s.notes) ? ' (' + s.notes + ')' : ''); }) });
  }
  var foods = [];
  for (var j = 6; j >= 0; j--) { var dd = addDays(t, -j);
    foodOn(dd).forEach(function(f){ foods.push({ date: dd, meal: f.meal, food: f.description, kcal: r1(f.calories), protein: r1(f.protein), carbs: r1(f.carbs), fat: r1(f.fat), auto: !!f.auto }); }); }
  var weighins = Object.keys(state.weighins).filter(function(d){ return d >= addDays(t, -56); }).sort().map(function(d){
    var w = state.weighins[d], o = { date: d };
    ['weightKg','waistCm','bodyFatPct','visceralFat','skeletalMusclePct','sleepHours','steps','restingHr'].forEach(function(k){ if (num(w[k])) o[k] = num(w[k]); });
    return o; });
  var next7 = [];
  for (var k = 0; k <= 7; k++) { var nd = addDays(t, k); next7.push({ date: nd, day: DAY_KEYS[weekdayMon0(nd)], sessions: sessionsOn(nd).map(function(s){ return s.type; }), away: isAway(nd) }); }
  var an = analyzeWeek(), v = buildVerdict(), rr = weeklyRate();
  var plan = state.plan || {}, routine = {}; DAY_KEYS.forEach(function(dk){ routine[dk] = plan[dk] || []; });
  return {
    today: t, note: 'Weights are stored in kg and waist in cm; show them in goals.units / goals.waistUnit.',
    goals: { name: g.name, goalType: g.goalType, units: g.units || 'kg', waistUnit: g.waistUnit || 'in', currentWeightKg: g.currentWeight, targetWeightKg: g.targetWeight, startWeightKg: g.startWeight,
      height: g.height, heightUnit: g.heightUnit, age: g.age, sex: g.sex, targetCalories: g.targetCalories, targetProtein: g.targetProtein, targetCarbs: g.targetCarbs, targetFat: g.targetFat,
      sessionsPerWeek: g.weeklyExerciseGoal, addExerciseCalories: num(g.eatBack), notes: g.notes || '' },
    rules: 'Rest days: target 200 kcal (50 g carbs) lower. Training week runs Saturday to Friday. Routine sessions count as done unless skipped or moved.',
    routine: routine, routine_details: plan.details || {}, next_7_days: next7, last_28_days: days, foods_last7: foods, weighins_last_56_days: weighins,
    trend: { current_weight_kg: +currentWeight().toFixed(2), weekly_rate_kg: rr ? +rr.rate.toFixed(2) : null, basis: rr ? rr.basis : 'not enough weigh-ins yet' },
    app_analysis: { days_fully_logged_last7: an.days, issues: an.flags.slice(0, 4).map(function(f){ return { title: f.title, evidence: f.evidence, fix: f.fix }; }), wins: an.wins, verdict: v.label + ': ' + v.text },
    away_periods: Object.keys(state.away).map(function(id){ var a = state.away[id]; return { from: a.from, to: a.to, label: a.label || '' }; }),
    automatic_meals: autoMeals().map(function(m){ return { name: m.name, items: (m.items || []).map(function(it){ return it.description + ' (' + it.meal + ', ' + it.calories + ' kcal)'; }) }; })
  };
}
function coachCall(body){
  if (!Store.client || !Store.client.functions) return Promise.reject({ message: 'Not connected. Check your signal and try again.' });
  body.summary = coachSummary(); body.limit = coachLimit(); body.today = todayStr();
  return Store.client.functions.invoke('coach', { body: body }).then(function(res){
    if (!res.error) { COACH.error = null; if (res.data && res.data.kind === 'message') COACH.usage = { date: todayStr(), used: res.data.used, limit: res.data.limit }; return res.data; }
    var ctx = res.error.context;
    var parse = ctx && typeof ctx.json === 'function' ? ctx.json().catch(function(){ return {}; }) : Promise.resolve({});
    return parse.then(function(j){
      var e = { code: j.error || 'error', message: j.message || 'The coach isn’t reachable yet. If you haven’t finished the coach setup, see COACH-SETUP.md.' };
      if (!j.error && ctx && ctx.status === 404) { e.code = 'not_configured'; e.message = 'The coach isn’t set up yet (the “coach” function isn’t in Supabase). See COACH-SETUP.md.'; }
      if (j.error === 'limit' && j.limit) COACH.usage = { date: todayStr(), used: j.limit, limit: j.limit };
      COACH.error = e; throw e;
    });
  });
}
function coachFormat(text){
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n+/).map(function(l){
    l = l.trim(); if (!l) return '';
    return /^[-•*]\s+/.test(l) ? '<div class="cb-li">' + l.replace(/^[-•*]\s+/, '') + '</div>' : '<p>' + l + '</p>';
  }).join('');
}
function actionLabel(a){
  var sd = function(d){ return friendlyDate(d) === 'Today' || friendlyDate(d) === 'Tomorrow' || friendlyDate(d) === 'Yesterday' ? friendlyDate(d).toLowerCase() : shortDate(d); };
  if (a.type === 'set_targets') return 'Set targets: ' + [a.calories ? a.calories + ' kcal' : '', a.protein ? a.protein + 'g protein' : '', a.carbs ? a.carbs + 'g carbs' : '', a.fat ? a.fat + 'g fat' : ''].filter(Boolean).join(' · ');
  if (a.type === 'move_session') return 'Move ' + a.type_name + ': ' + sd(a.from) + ' → ' + sd(a.to);
  if (a.type === 'skip_session') return 'Skip ' + a.type_name + ' ' + sd(a.date);
  if (a.type === 'add_food_pack') return 'Add ' + (a.items || []).length + ' ' + a.name + ' foods' + (a.from ? ' (' + sd(a.from) + ' – ' + sd(a.to || a.from) + ')' : '');
  if (a.type === 'add_away') return 'Away ' + sd(a.from) + ' – ' + sd(a.to) + (a.label && a.label !== 'Away' ? ': ' + a.label : '');
  if (a.type === 'set_routine_day') return 'Routine ' + DAY_LABELS[a.day] + ': ' + (a.sessions.length ? a.sessions.join(' + ') : 'Rest');
  if (a.type === 'log_weighin') return 'Log ' + sd(a.date) + ': ' + [a.weightKg ? wTxt(a.weightKg) : '', a.bodyFatPct ? a.bodyFatPct + '% fat' : '', a.visceralFat ? 'visceral ' + a.visceralFat : '', a.skeletalMusclePct ? 'muscle ' + a.skeletalMusclePct + '%' : '', a.restingHr ? a.restingHr + ' bpm' : '', a.waistIn ? 'waist ' + a.waistIn + ' in' : ''].filter(Boolean).join(' · ');
  if (a.type === 'log_session') return 'Log ' + a.type_name + ' (' + a.durationMin + ' min) ' + sd(a.date);
  if (a.type === 'add_food') { var k = a.items.reduce(function(s, i){ return s + num(i.calories); }, 0); return 'Add ' + a.items.length + ' food' + (a.items.length === 1 ? '' : 's') + ' to ' + sd(a.date) + ' (' + Math.round(k) + ' kcal)'; }
  return 'Apply';
}
function actionsHtml(actions, applied, ref){
  if (!actions || !actions.length) return '';
  return '<div class="cb-actions">' + actions.map(function(a, i){
    var done = applied && applied[i];
    return '<button type="button" class="btn small' + (done ? ' done' : ' primary') + '" data-coach-act="' + ref + '|' + i + '"' + (done ? ' disabled' : '') + '>' + (done ? '✓ ' : '') + escapeHtml(actionLabel(a)) + '</button>' +
      (a.type === 'add_food' && !done ? '<div class="cb-items">' + a.items.map(function(it){ return escapeHtml(it.description) + ' · ' + it.calories + ' kcal'; }).join('<br>') + '</div>' : '') +
      (a.reason && !done ? '<div class="cb-why">' + escapeHtml(a.reason) + '</div>' : '');
  }).join('') + '</div>';
}
function findSession(date, typeName){ return sessionsOn(date).filter(function(s){ return sameType(s.type, typeName); })[0] || null; }
function applyCoachAction(a){
  var now = new Date().toISOString();
  if (a.type === 'set_targets') {
    var u = {}; if (a.calories) u.targetCalories = a.calories; if (a.protein) u.targetProtein = a.protein; if (a.carbs) u.targetCarbs = a.carbs; if (a.fat) u.targetFat = a.fat;
    var before = {}; Object.keys(u).forEach(function(k){ before[k] = state.goals[k]; });
    DB.doc('goals/current').update(u); showToast('Targets updated.', function(){ DB.doc('goals/current').update(before); }); return true;
  }
  if (a.type === 'move_session') { var s = findSession(a.from, a.type_name); if (!s) { showToast('Couldn’t find ' + a.type_name + ' on ' + shortDate(a.from) + '.'); return false; } doMove(s, a.to); return true; }
  if (a.type === 'skip_session') { var s2 = findSession(a.date, a.type_name); if (!s2) { showToast('Couldn’t find ' + a.type_name + ' on ' + shortDate(a.date) + '.'); return false; } skipSession(s2.id); return true; }
  if (a.type === 'log_weighin') { var prev = state.weighins[a.date] || {}, wd = Object.assign({}, prev, { date: a.date, loggedAt: now });
    [['weightKg','weightKg'],['bodyFatPct','bodyFatPct'],['visceralFat','visceralFat'],['skeletalMusclePct','skeletalMusclePct'],['restingHr','restingHr']].forEach(function(p){ if (a[p[0]] != null) wd[p[1]] = +a[p[0]]; });
    if (a.waistIn) wd.waistCm = Math.round(a.waistIn * 2.54 * 10) / 10;
    DB.collection('weighins').doc(a.date).set(wd); showToast('Saved to ' + (friendlyDate(a.date) === 'Today' ? 'today’s' : shortDate(a.date) + '’s') + ' weigh-in.', function(){ if (prev.date) DB.collection('weighins').doc(a.date).set(prev); else DB.collection('weighins').doc(a.date).delete(); }); return true; }
  if (a.type === 'add_food_pack') { if (!a.name || !(a.items || []).length) return false;
    var pid = slugify(a.name + (a.from ? '-' + a.from : ''));
    DB.collection('foodpacks').doc(pid).set({ name: a.name, from: a.from || '', to: a.to || '', items: a.items, addedAt: new Date().toISOString() }).then(function(){
      showToast(a.items.length + ' ' + a.name + ' foods added. Search for them in Add food.', function(){ DB.collection('foodpacks').doc(pid).delete(); }); }); return true; }
  if (a.type === 'add_away') { if (!a.from || !a.to || a.from > a.to) return false;
    DB.collection('away').add({ from: a.from, to: a.to, label: a.label || 'Away' }).then(function(r){
      showToast('Away ' + shortDate(a.from) + ' – ' + shortDate(a.to) + ' added. Sessions and automatic meals are paused.', function(){ DB.collection('away').doc(r.id).delete(); }); }); return true; }
  if (a.type === 'set_routine_day') { var p = {}; p[a.day] = a.sessions; var old = {}; old[a.day] = (state.plan && state.plan[a.day]) || [];
    DB.doc('plan/weekly').update(p); showToast('Routine updated.', function(){ DB.doc('plan/weekly').update(old); }); return true; }
  if (a.type === 'log_session') { DB.collection('exercise').add({ date: a.date, type: a.type_name, durationMin: a.durationMin, intensity: a.intensity, caloriesBurned: a.caloriesBurned, notes: 'Logged by coach', loggedAt: now })
    .then(function(r){ showToast(a.type_name + ' logged.', function(){ DB.collection('exercise').doc(r.id).delete(); }); }); return true; }
  if (a.type === 'add_food') { Promise.all(a.items.map(function(it){ return DB.collection('food').add(Object.assign({}, it, { date: a.date, loggedAt: now })); })).then(function(refs){
      state.foodDate = a.date; renderFood(); showToast(a.items.length + ' foods added.', function(){ refs.forEach(function(r){ DB.collection('food').doc(r.id).delete(); }); }); }); return true; }
  return false;
}
function coachUsageText(){
  var u = COACH.usage && COACH.usage.date === todayStr() ? COACH.usage : null, lim = coachLimit();
  return u ? Math.max(0, u.limit - u.used) + ' of ' + u.limit + ' coach messages left today' : lim + ' coach messages a day';
}
// ---- read replies aloud (built-in iPhone/Mac voices; free) ----
var SPEAK = { ref: null };
function coachSpeakOn(){ return !!(state.goals && state.goals.coachSpeak); }
function speechOk(){ return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'; }
function pickVoice(){
  var v = speechOk() ? speechSynthesis.getVoices() : [];
  var gb = v.filter(function(x){ return /^en[-_]GB/i.test(x.lang); });
  var pref = ['Daniel', 'Arthur', 'Serena', 'Kate', 'Martha', 'Oliver', 'Google UK English Male', 'Google UK English Female'];
  for (var i = 0; i < pref.length; i++) { var f = gb.filter(function(x){ return x.name.indexOf(pref[i]) >= 0; })[0]; if (f) return f; }
  return gb[0] || v.filter(function(x){ return /^en/i.test(x.lang); })[0] || null;
}
function speakable(t){
  return String(t || '').replace(/\*\*/g, '').replace(/^[-•*]\s+/gm, '').replace(/(\d)\s?kcal/g, '$1 calories').replace(/(\d)\s?g\b/g, '$1 grams')
    .replace(/(\d)\s?kg\b/g, '$1 kilos').replace(/(\d)\s?cm\b/g, '$1 centimetres').replace(/(\d)\s?in\b/g, '$1 inches').replace(/→/g, ' to ').replace(/~/g, 'about ').replace(/\n+/g, '. ');
}
function stopSpeaking(){ SPEAK.ref = null; SPEAK.token = (SPEAK.token || 0) + 1; if (speechOk()) { try { speechSynthesis.cancel(); } catch (e) {} } refreshSpeakButtons(); }
function speak(text, ref, done){
  if (!speechOk()) { showToast('Reading aloud isn’t available on this device.'); return; }
  SPEAK.token = (SPEAK.token || 0) + 1; var token = SPEAK.token; try { speechSynthesis.cancel(); } catch (e) {}
  var u = new SpeechSynthesisUtterance(speakable(text)), v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
  u.rate = 1.0;
  var finished = false;
  u.onend = u.onerror = function(){ if (finished || token !== SPEAK.token) return; finished = true; SPEAK.ref = null; refreshSpeakButtons(); if (done) setTimeout(done, 250); };
  SPEAK.ref = ref; refreshSpeakButtons(); speechSynthesis.speak(u);
}
function unlockSpeech(force){ // iPhone only lets a page speak after a tap: start a silent line during the tap
  if ((!force && !coachSpeakOn() && !CONV.on) || !speechOk()) return;
  try { if (!speechSynthesis.speaking && !speechSynthesis.pending) { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) {}
}
function speakBtn(ref){ var on = SPEAK.ref === ref;
  return '<button type="button" class="speak-btn' + (on ? ' on' : '') + '" data-coach-speak="' + ref + '" aria-label="' + (on ? 'Stop reading' : 'Read aloud') + '">' + (on ? '■ Stop' : '🔊 Listen') + '</button>'; }
function refreshSpeakButtons(){ document.querySelectorAll('[data-coach-speak]').forEach(function(b){ var on = SPEAK.ref === b.dataset.coachSpeak;
  b.classList.toggle('on', on); b.textContent = on ? '■ Stop' : '🔊 Listen'; b.setAttribute('aria-label', on ? 'Stop reading' : 'Read aloud'); }); }
if (speechOk() && speechSynthesis.onvoiceschanged !== undefined) speechSynthesis.onvoiceschanged = function(){};
document.addEventListener('click', function(e){
  var b = e.target.closest('[data-coach-speak]'); if (!b) return;
  var ref = b.dataset.coachSpeak; if (SPEAK.ref === ref) { stopSpeaking(); return; }
  var text = ref === 'c' ? (coachDoc('checkin') || {}).text : (chatMessages()[+ref.slice(1)] || {}).text;
  if (text) speak(text, ref);
});

// ---- talk mode: speak to the coach, it answers aloud, then listens again ----
var CONV = { on: false, listening: false, rec: null, heard: '', status: '' };
function recCtor(){ return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
function setConvStatus(t){ CONV.status = t; var el = $('conv-status'); if (el) { el.textContent = t; el.hidden = !t; } var b = $('coach-talk'); if (b) { b.classList.toggle('on', CONV.on); b.textContent = CONV.on ? '■ End' : '🎙 Talk'; } }
function startConversation(){
  var R = recCtor();
  if (!R) { showToast('Talking isn’t supported here. Tap the message box and use the 🎤 on your keyboard instead.'); return; }
  CONV.on = true; unlockSpeech(true); openCoach(); listen();
}
function endConversation(){ CONV.on = false; stopListening(); stopSpeaking(); setConvStatus(''); }
function stopListening(){ var r = CONV.rec; CONV.rec = null; CONV.listening = false; clearTimeout(CONV.watch); if (r) { r.onresult = r.onerror = r.onend = null; try { r.abort(); } catch (e) {} } }
function listen(){
  var R = recCtor(); if (!R || !CONV.on || COACH.busy || CONV.listening) return;
  if ((CONV.fails || 0) >= 2) { setConvStatus('Use the 🎤 on your keyboard to speak, then Send. Replies are read aloud.'); return; }
  stopSpeaking(); stopListening();
  var rec = new R(); CONV.rec = rec; CONV.heard = ''; CONV.listening = true;
  // if the phone never reports back (seen in home-screen apps), give up after 12 s so nothing hangs
  CONV.watch = setTimeout(function(){ if (CONV.rec !== rec) return; var said = (CONV.heard || '').trim(); stopListening();
    if (said && CONV.on) { if ($('coach-input')) $('coach-input').value = ''; setConvStatus('Thinking…'); sendToCoach('chat', said); }
    else { CONV.fails = (CONV.fails || 0) + 1; setConvStatus(CONV.fails >= 2 ? 'Voice input isn’t working here. Use the 🎤 on your keyboard instead; replies will still be read aloud.' : 'Didn’t catch that. Tap 🎙 Reply to try again.'); } }, 12000);
  rec.lang = 'en-GB'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  rec.onresult = function(ev){ if (CONV.rec !== rec) return; var t = ''; for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; CONV.heard = t; if ($('coach-input')) $('coach-input').value = t; setConvStatus('Listening… “' + t + '”'); };
  rec.onerror = function(ev){
    if (CONV.rec !== rec) return; CONV.listening = false; clearTimeout(CONV.watch);
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { endConversation(); showToast('Allow the microphone and Speech Recognition for Safari in iPhone Settings, then try again.'); }
    else if (ev.error === 'no-speech') setConvStatus('Didn’t hear anything. Tap 🎙 Reply to speak.');
  };
  rec.onend = function(){
    if (CONV.rec !== rec) return; CONV.rec = null; CONV.listening = false; clearTimeout(CONV.watch); var said = (CONV.heard || '').trim(); if (said) CONV.fails = 0;
    if (!CONV.on) return;
    if (/^(stop|end|goodbye|bye|that's all|thats all|thank you that's all)\.?$/i.test(said)) { endConversation(); showToast('Conversation ended.'); return; }
    if (said) { if ($('coach-input')) $('coach-input').value = ''; setConvStatus('Thinking…'); sendToCoach('chat', said); }
    else if (!CONV.status || /^Listening/.test(CONV.status)) setConvStatus('Tap 🎙 Reply to speak.');
  };
  setConvStatus('Listening… speak now');
  setTimeout(function(){ if (CONV.rec !== rec) return; try { rec.start(); } catch (e) { stopListening(); setConvStatus('Tap 🎙 Reply to speak.'); } }, 0);
}
function afterCoachReply(text, ref){
  if (CONV.on) { setConvStatus('Speaking… (tap ■ End to finish)'); speak(text, ref, function(){ if (CONV.on) { setConvStatus(''); listen(); } }); }
  else if (coachSpeakOn()) speak(text, ref);
}
document.addEventListener('click', function(e){
  if (e.target.closest('#coach-talk')) { if (CONV.on) endConversation(); else startConversation(); return; }
  if (e.target.closest('#conv-reply')) { if (!CONV.on) { CONV.on = true; unlockSpeech(true); } CONV.fails = Math.min(CONV.fails || 0, 1); stopListening(); listen(); return; }
  if (e.target.closest('[data-coach-talk]')) { startConversation(); }
});

function bodyGridHtml(){ var h = bodyTodayHtml(); var i = h.indexOf('<div class="body-am-grid">'), j = h.indexOf('<div class="body-am-btns">'); return i < 0 ? '' : h.slice(i, j); }
function bodyTodayHtml(){
  var t = todayStr(), w = state.weighins[t] || {}, prevD = Object.keys(state.weighins).filter(function(d){ return d < t && !state.weighins[d].deleted; }).sort().pop(), p = prevD ? state.weighins[prevD] : {};
  var F = [['weightKg','Weight',function(v){ return wTxt(v); },1,false],['bodyFatPct','Body fat',function(v){ return v + '%'; },1,false],['visceralFat','Visceral',function(v){ return '' + v; },0,false],['skeletalMusclePct','Muscle',function(v){ return v + '%'; },1,true],['restingHr','Resting HR',function(v){ return v + ' bpm'; },0,false]];
  var got = F.filter(function(f){ return num(w[f[0]]) > 0; });
  var h = '<div class="body-am"><div class="body-am-h"><b>This morning</b><span>' + (got.length ? 'logged ' + (w.loggedAt ? new Date(w.loggedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '') : 'scale &amp; heart rate not logged yet') + '</span></div>';
  if (got.length) h += '<div class="body-am-grid">' + got.map(function(f){ var v = num(w[f[0]]), pv = num(p[f[0]]), d = pv ? v - pv : 0, dTxt = '';
      if (pv && Math.abs(d) >= (f[3] ? 0.1 : 1)) { var dv = f[0] === 'weightKg' ? wDisp(Math.abs(d)).toFixed(1) : Math.abs(d).toFixed(f[3]); dTxt = '<small class="' + ((f[4] ? d > 0 : d < 0) ? 'good' : 'bad') + '">' + (d > 0 ? '▲' : '▼') + dv + '</small>'; }
      return '<div><span>' + f[1] + '</span><b>' + f[2](f[0] === 'weightKg' ? v : +v.toFixed(f[3])) + '</b>' + dTxt + '</div>'; }).join('') + '</div>';
  var missing = F.filter(function(f){ return !(num(w[f[0]]) > 0); }).map(function(f){ return f[1].toLowerCase(); });
  h += '<div class="body-am-btns"><button type="button" class="btn small" data-coach-photo="body">📷 ' + (got.length ? 'Add from screenshots' : 'Read my scale screenshots') + '</button><button type="button" class="btn small" data-body-manual>✏️ Enter by hand</button></div>';
  if (got.length && missing.length) h += '<p class="hint" style="margin:6px 0 0">Not logged: ' + missing.join(', ') + '.</p>';
  return h + '</div>';
}
function coachLineHtml(){
  var ci = coachDoc('checkin'), has = ci && ci.date === todayStr() && ci.text && !/^Sorry, I couldn/.test(ci.text), line = '';
  if (has) { var plain = String(ci.text).replace(/\*\*/g, '').split(/\n+/).map(function(x){ return x.replace(/^[-•*\s]+/, '').trim(); }).filter(Boolean);
    line = (plain.filter(function(x){ return /^today\b/i.test(x) || /most important|focus/i.test(x); })[0] || plain[1] || plain[0] || '').slice(0, 140); }
  var w = state.weighins[todayStr()] || {}, body = num(w.weightKg) ? wTxt(num(w.weightKg)) + (num(w.bodyFatPct) ? ' · ' + w.bodyFatPct + '% fat' : '') + (num(w.restingHr) ? ' · ' + w.restingHr + ' bpm' : '') : '';
  return '<button type="button" class="card coach-line" data-goto-coach><span class="ai-badge">Coach</span><span class="cl-text">' + (line ? escapeHtml(line) : (COACH.busy === 'checkin' ? 'Your coach is looking at your week…' : 'Get today’s check-in from your coach')) +
    (body ? '<small>This morning: ' + escapeHtml(body) + '</small>' : '') + '</span><span class="cl-go">›</span></button>';
}
var COACH_TYPING = false;
function renderCoachTab(){
  var el = $('coach-content'); if (!el) return;
  if (!state.ready) { el.innerHTML = '<div class="card"><div class="loading-note">Loading…</div></div>'; return; }
  if (!state.goals) { el.innerHTML = '<div class="card"><div class="empty"><div class="display">Set up your goals</div>Tell your coach what you’re working toward and it will build your plan.<div style="margin-top:16px"><button class="btn primary" data-action="goals">Set goals</button></div></div></div>'; return; }
  if (COACH_TYPING && el.contains(document.activeElement)) return;
  var t = todayStr(), s = amState(), all = s.rhr && s.scale && s.waist, g = state.goals, tot = dayTotalsFor(t), tg = dayTargetsFor(t), ws = startOfWeek(t), weekWeighins = [];
  for (var i = 0; i <= weekIdx(t); i++) { var wd = addDays(ws, i); if (state.weighins[wd]) weekWeighins.push(state.weighins[wd]); }
  var h = parseDateStr(t).toLocaleDateString('en-GB', { weekday: 'long' }), readings;
  if (all) readings = '<div class="card"><div class="card-head"><h2>This morning</h2><button type="button" class="btn small" data-body-manual>Edit</button></div>' + bodyGridHtml() + '</div>';
  else readings = '<div class="card coach-todo"><div class="card-head"><h2>' + (s.rhr || s.scale ? 'Finish today’s readings' : 'Start with today’s readings') + '</h2><span class="ai-badge">Coach</span></div>' +
    '<p class="hint" style="margin:-4px 0 6px">' + (new Date().getHours() >= 11 ? 'Missed this morning? No problem: log them now and I’ll still use them.' : 'Two minutes, then I’ll give you today’s plan.') + '</p>' + readingsStepsHtml(s, 1) + '</div>';
  var plan = buildChecklistHtml({ weighinToday: state.weighins[t], consumedCal: tot.cal, targetCal: tg.cal, consumedProtein: tot.p, targetProtein: tg.p, sessions: sessionsOn(t), goalType: g.goalType, weekWeighins: weekWeighins, noReadings: true, collapseDone: true })
    .replace('’s plan</h2>', '’s to-do</h2>');
  var msgs = chatMessages().filter(function(m){ return !m.error; }), recent = msgs.slice(-3);
  var conv = '<div class="card"><div class="card-head"><h2>Conversation</h2>' + (msgs.length ? '<span class="hint" style="margin:0">' + msgs.length + ' messages</span>' : '') + '</div>' +
    (recent.length ? '<div class="cb-list cb-inline">' + recent.map(function(m){ return '<div class="cb-msg ' + m.role + '">' + (m.photo ? '<div class="cb-photo">📷 Photo</div>' : '') + coachFormat(String(m.text || '').slice(0, 500)) + '</div>'; }).join('') + '</div>'
      : '<p class="hint">Ask anything about your training, food or progress, or send a photo of a plate or a menu.</p>') +
    '<button type="button" class="btn block" data-coach-open style="margin-top:10px">' + (msgs.length ? 'Open conversation' : 'Start a conversation') + '</button></div>';
  el.innerHTML = readings + buildCoachCardHtml() + plan + conv + buildBriefingHtml();
}
function buildCoachCardHtml(){
  if (!state.goals) return '';
  var ci = coachDoc('checkin'), today = todayStr(), has = ci && ci.date === today && ci.text && !/^Sorry, I couldn/.test(ci.text);
  var html = '<div class="card coach-card"><div class="card-head"><h2>Today’s check-in</h2><span class="ai-badge">AI</span></div>';
  if (has) html += '<div class="cb-text">' + coachFormat(ci.text) + '</div>' + speakBtn('c') + actionsHtml(ci.actions, ci.applied, 'c');
  else if (COACH.busy === 'checkin') html += '<div class="loading-note" style="text-align:left">Your coach is looking at your week…</div>';
  else if (COACH.error && COACH.error.code === 'not_configured') html += '<p class="hint" style="margin:0 0 10px">' + escapeHtml(COACH.error.message) + '</p>';
  else html += '<p class="hint" style="margin:0 0 10px">A personal-trainer review of yesterday and the one thing to focus on today.</p><button type="button" class="btn primary block" id="coach-checkin">Get today’s check-in</button>';
  if (COACH.error && COACH.error.code !== 'not_configured' && !has && COACH.busy !== 'checkin') html += '<p class="hint" style="color:var(--warn)">' + escapeHtml(COACH.error.message) + '</p>';
  html += '<div class="coach-actions"><button type="button" class="btn" data-coach-open>💬 Ask</button><button type="button" class="btn" data-coach-talk>🎙 Talk</button><button type="button" class="btn" data-coach-photo>📷 Photo</button></div>' +
    '<p class="hint" style="margin:8px 0 0">' + coachUsageText() + '</p></div>';
  return html;
}
function chatMessages(){ var c = coachDoc('chat'); return (c && c.messages) || []; }
function saveChat(msgs){ DB.doc('coach/chat').set({ messages: msgs.slice(-40), updatedAt: new Date().toISOString() }); }
function openCoach(){
  if (!COACH.overlay) {
    COACH.overlay = document.createElement('div'); COACH.overlay.className = 'overlay'; document.body.appendChild(COACH.overlay);
    COACH.overlay.addEventListener('click', function(e){ if (e.target === COACH.overlay || e.target.closest('[data-close]')) { COACH.overlay.hidden = true; endConversation(); } });
  }
  COACH.overlay.hidden = false; renderCoachSheet(true);
}
function renderCoachSheet(focus){
  if (!COACH.overlay || COACH.overlay.hidden) return;
  var msgs = chatMessages(), keep = $('coach-input') ? $('coach-input').value : '';
  COACH.overlay.innerHTML = '<div class="sheet coach-sheet" role="dialog" aria-modal="true" aria-label="Your coach"><div class="sheet-head"><h2>Your coach</h2><button type="button" class="sheet-close" data-close aria-label="Close">×</button></div>' +
    '<div class="cb-list" id="coach-list">' + (msgs.length ? msgs.map(function(m, i){
      return '<div class="cb-msg ' + m.role + (m.error ? ' err' : '') + '">' + (m.photo ? '<div class="cb-photo">📷 Photo</div>' : '') + coachFormat(m.text || '') + (m.role === 'assistant' && !m.error ? speakBtn('m' + i) + actionsHtml(m.actions, m.applied, 'm' + i) : '') + '</div>';
    }).join('') : '<p class="hint">Ask anything about your training, food or progress. For example: “It’s raining Friday, when should I ride?”, “Why isn’t my waist moving?” or “Plan tomorrow’s food.” You can also send an MFP screenshot or a photo of your plate.</p>') +
    (COACH.busy ? '<div class="cb-msg assistant"><div class="typing"><span></span><span></span><span></span></div></div>' : '') + '</div>' +
    '<div class="conv-bar"><button type="button" class="btn conv-talk' + (CONV.on ? ' on' : '') + '" id="coach-talk">' + (CONV.on ? '■ End' : '🎙 Talk') + '</button>' +
    (CONV.on ? '<button type="button" class="btn" id="conv-reply">🎙 Reply</button>' : '') + '<span class="hint" id="conv-status"' + (CONV.status ? '' : ' hidden') + '>' + escapeHtml(CONV.status) + '</span></div>' +
    '<form id="coach-form" class="coach-form"><button type="button" class="btn icon" data-coach-photo aria-label="Send a photo">📷</button>' +
    '<textarea id="coach-input" rows="1" placeholder="Message your coach" ' + (COACH.busy ? 'disabled' : '') + '></textarea>' +
    '<button type="submit" class="btn primary" ' + (COACH.busy ? 'disabled' : '') + '>Send</button></form><p class="hint" style="margin:6px 0 0">' + coachUsageText() + ' · Replies can be wrong; not medical advice.</p></div>';
  if ($('coach-input')) $('coach-input').value = keep;
  var list = $('coach-list'); if (list) list.scrollTop = list.scrollHeight;
  if (focus && $('coach-input') && !('ontouchstart' in window)) $('coach-input').focus();
}
function sendToCoach(mode, text, image){
  if (COACH.busy) return;
  var msgs = chatMessages().slice(), history = msgs.filter(function(m){ return !m.error; }).map(function(m){
    // photos aren't re-sent, so tell the coach what it read from them and what was applied
    var t = (m.photo ? '[I sent a photo here; it is not re-sent now. Trust what you read from it below.] ' : '') + (m.text || '');
    if (m.role === 'assistant' && m.actions && m.actions.length) t += '\n[Your proposed actions from that reply: ' + m.actions.map(function(a, i){
      return actionLabel(a) + (a.type === 'add_food' ? ' = ' + a.items.map(function(it){ return it.meal + ': ' + it.description + ' ' + it.calories + ' kcal, P' + it.protein + ' C' + it.carbs + ' F' + it.fat; }).join('; ') : '') +
        ((m.applied || [])[i] ? ' (APPLIED by Pravin)' : ' (NOT applied yet; if he asks to add/update, propose it again, corrected if needed)'); }).join(' | ') + ']';
    return { role: m.role, text: t }; });
  msgs.push({ role: 'user', text: text || (image ? 'Please read this photo.' : ''), photo: !!image, at: new Date().toISOString() });
  saveChat(msgs); COACH.busy = mode; unlockSpeech(); openCoach();
  coachCall(Object.assign({ mode: mode, text: text, messages: history }, Array.isArray(image) ? { images: image } : { image: image })).then(function(r){
    var acts = r.actions || [], applied = [];
    if (mode === 'photo') acts.forEach(function(a, i){ if (a.type === 'log_weighin' && applyCoachAction(a)) applied[i] = true; });
    msgs.push({ role: 'assistant', text: r.text, actions: acts, applied: applied, at: new Date().toISOString() });
    var ref = 'm' + (msgs.length - 1); setTimeout(function(){ afterCoachReply(r.text, ref); }, 60);
  }).catch(function(e){
    msgs.push({ role: 'assistant', text: e.message || 'Something went wrong.', error: true, at: new Date().toISOString() });
  }).then(function(){ COACH.busy = false; saveChat(msgs); renderCoachSheet(); renderToday();
    var last = msgs[msgs.length - 1]; if (CONV.on && last && last.error) { speak(last.text, 'm' + (msgs.length - 1), function(){ endConversation(); }); }
  });
}
function getCheckin(){
  if (COACH.busy) return; COACH.busy = 'checkin'; unlockSpeech(); renderToday(); renderCoachTab();
  coachCall({ mode: 'checkin' }).then(function(r){
    if (!r || !r.text || !r.text.trim()) return;
    if (coachSpeakOn()) setTimeout(function(){ speak(r.text, 'c'); }, 50);
    DB.doc('coach/checkin').set({ date: todayStr(), text: r.text, actions: r.actions || [], applied: [], at: new Date().toISOString() });
  }).catch(function(){}).then(function(){ COACH.busy = false; renderToday(); });
}
function readPhoto(file){
  return new Promise(function(resolve, reject){
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function(){
      var max = 1500, w = img.naturalWidth, h = img.naturalHeight, sc = Math.min(1, max / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.round(w * sc); c.height = Math.round(h * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      resolve({ type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82).split(',')[1] });
    };
    img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('Couldn’t read that image.')); };
    img.src = url;
  });
}
var coachFile = document.createElement('input'); coachFile.type = 'file'; coachFile.accept = 'image/*'; coachFile.multiple = true; coachFile.hidden = true; var COACH_PHOTO_FOR = ''; document.body.appendChild(coachFile);
coachFile.addEventListener('change', function(){
  var fs = [].slice.call(coachFile.files || [], 0, 4); coachFile.value = ''; if (!fs.length) return;
  var note = $('coach-input') && $('coach-input').value.trim(); if ($('coach-input')) $('coach-input').value = '';
  var forBody = COACH_PHOTO_FOR === 'body'; COACH_PHOTO_FOR = '';
  Promise.all(fs.map(readPhoto)).then(function(imgs){ sendToCoach('photo', note || (forBody ? 'These are this morning\'s scale / heart-rate screenshots (' + todayStr() + '). Log them.' : 'Add these to ' + friendlyDate(state.foodDate).toLowerCase() + ' (' + state.foodDate + ').'), imgs.length === 1 ? imgs[0] : imgs); })
    .catch(function(e){ showToast(e.message); });
});
document.addEventListener('click', function(e){
  if (e.target.closest('#coach-checkin')) { getCheckin(); return; }
  if (e.target.closest('[data-coach-open]')) { openCoach(); return; }
  var cp = e.target.closest('[data-coach-photo]'); if (cp) { COACH_PHOTO_FOR = cp.dataset.coachPhoto || ''; coachFile.click(); return; }
  if (e.target.closest('[data-body-manual]')) { goToTab('progress'); prefillWeighin(); setTimeout(function(){ var f = $('pw-form'); f.scrollIntoView({ behavior: 'smooth', block: 'start' }); $('pw-weight').focus(); }, 80); return; }
  var b = e.target.closest('[data-coach-act]'); if (!b || b.disabled) return;
  var parts = b.dataset.coachAct.split('|'), ref = parts[0], idx = +parts[1];
  if (ref === 'c') { var ci = coachDoc('checkin'); if (!ci || !ci.actions[idx]) return;
    if (applyCoachAction(ci.actions[idx])) { var ap = (ci.applied || []).slice(); ap[idx] = true; DB.doc('coach/checkin').update({ applied: ap }); } return; }
  var mi = +ref.slice(1), msgs = chatMessages().slice(), m = msgs[mi]; if (!m || !m.actions || !m.actions[idx]) return;
  if (applyCoachAction(m.actions[idx])) { m = Object.assign({}, m); m.applied = (m.applied || []).slice(); m.applied[idx] = true; msgs[mi] = m; saveChat(msgs); }
});
document.addEventListener('submit', function(e){
  if (e.target.id !== 'coach-form') return; e.preventDefault();
  var t = $('coach-input').value.trim(); if (!t) return; $('coach-input').value = ''; sendToCoach('chat', t);
});
document.addEventListener('keydown', function(e){
  if (e.target && e.target.id === 'coach-input' && e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); $('coach-form').requestSubmit(); }
});

// ---------- render all ----------
function renderAll(){
  if (!state.ready) { renderToday(); return; }
  renderToday(); renderFood(); renderExercise(); renderPlan(); renderProgress(); renderQuickAdd(); renderFoodSuggestions(); renderSavedMeals(); renderAway(); renderCoachSheet(); renderCoachTab(); renderMorning();
  if ($('view-insights').classList.contains('active')) renderInsights();
}

/* ---------- Morning routine panel (6–11am, disappears when done) ---------- */
var AM = { ov: null, closedAt: 0, entering: false };
function amKey(){ return 'momentum-am-' + todayStr(); }
function amState(){ var t = todayStr(), w = state.weighins[t] || {}, ci = coachDoc('checkin'), sat = parseDateStr(t).getDay() === 6;
  return { t: t, w: w, sat: sat, rhr: num(w.restingHr) > 0, scale: num(w.weightKg) > 0, waist: !sat || num(w.waistCm) > 0,
    check: !!(ci && ci.date === t && ci.text && !/^Sorry, I couldn/.test(ci.text)) }; }
function amDue(){ if (!state.ready || !state.goals) return false; var h = window.__amHour != null ? window.__amHour : new Date().getHours(), s = amState();
  if (h < 6 || h >= 11 || isAway(s.t)) return false; try { if (localStorage.getItem(amKey())) return false; } catch(e){}
  return !(s.rhr && s.scale && s.waist && s.check); }
function readingsStepsHtml(s, n0){
  var w = s.w, n = n0 || 1, step = function(done, title, sub, body){ return '<div class="am-step' + (done ? ' done' : '') + '"><div class="am-n">' + (done ? '✓' : n++) + '</div><div class="am-b"><b>' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + (done ? '' : body) + '</div></div>'; };
  var h = step(s.rhr, 'Resting heart rate', s.rhr ? w.restingHr + ' bpm' : 'Best on waking, sitting up, before coffee',
    '<form class="am-row" data-am="rhr"><input type="number" name="v" min="30" max="120" inputmode="numeric" placeholder="bpm"><button class="btn primary" type="submit">Save</button></form>');
  h += step(s.scale, 'Weigh in', s.scale ? [wTxt(num(w.weightKg)), num(w.bodyFatPct) ? w.bodyFatPct + '% fat' : '', num(w.visceralFat) ? 'visceral ' + w.visceralFat : '', num(w.skeletalMusclePct) ? 'muscle ' + w.skeletalMusclePct + '%' : ''].filter(Boolean).join(' · ') : 'Best after the bathroom, before food',
    '<button type="button" class="btn primary block" data-coach-photo="body">📷 Read my scale screenshots</button>' +
    '<details class="am-hand"><summary>Or type them in</summary><form class="am-grid" data-am="scale">' +
    '<label>Weight (' + wUnit() + ')<input name="weightKg" type="number" step="0.1" inputmode="decimal" required></label><label>Body fat %<input name="bodyFatPct" type="number" step="0.1" inputmode="decimal"></label>' +
    '<label>Visceral fat<input name="visceralFat" type="number" step="0.1" inputmode="decimal"></label><label>Skeletal muscle %<input name="skeletalMusclePct" type="number" step="0.1" inputmode="decimal"></label>' +
    '<button class="btn primary block" type="submit" style="grid-column:1/-1">Save weigh-in</button></form></details>');
  if (s.sat) h += step(s.waist, 'Waist (Saturday)', s.waist ? +zDisp(num(w.waistCm)).toFixed(1) + ' ' + zUnit() : 'At the belly button, relaxed, after breathing out',
    '<form class="am-row" data-am="waist"><input type="number" name="v" step="0.1" inputmode="decimal" placeholder="' + zUnit() + '"><button class="btn primary" type="submit">Save</button></form>');
  return h;
}
function renderMorning(force){
  if (!AM.ov) { AM.ov = document.createElement('div'); AM.ov.className = 'overlay am-ov'; AM.ov.hidden = true; document.body.appendChild(AM.ov);
    AM.ov.addEventListener('click', amClick); AM.ov.addEventListener('focusin', function(e){ if (e.target.matches('input')) AM.entering = true; }); }
  var due = amDue(); if (!due) { if (!AM.ov.hidden) { var s0 = amState(); if (s0.rhr && s0.scale && s0.waist && s0.check) { AM.ov.hidden = true; showToast('Morning routine done. Have a great day!'); } else AM.ov.hidden = true; } return; }
  if (AM.ov.hidden && !force) { if (Date.now() - AM.closedAt < 30 * 60e3) return; }
  if (AM.entering && !AM.ov.hidden) { amUpdateTicks(); return; }
  var s = amState(), step = function(done, n, title, sub, body){ return '<div class="am-step' + (done ? ' done' : '') + '"><div class="am-n">' + (done ? '✓' : n) + '</div><div class="am-b"><b>' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + (done ? '' : body) + '</div></div>'; };
  var w = s.w, n = 1;
  var html = '<div class="sheet am-sheet" role="dialog" aria-label="Morning routine"><div class="sheet-head"><h2>Good morning</h2><button type="button" class="sheet-close" data-am-close aria-label="Close">×</button></div>' +
    '<p class="hint" style="margin:-6px 0 12px">Your morning check, about two minutes. This closes by itself once it’s done.</p>';
  html += readingsStepsHtml(s, 1); n = s.sat ? 4 : 3;
  html += step(s.check, n++, 'Your coach’s check-in', s.check ? 'Ready on the Coach tab' : (s.scale ? 'Your coach will include this morning’s numbers' : 'Best after you’ve weighed in'),
    '<button type="button" class="btn ' + (s.scale && s.rhr ? 'primary' : '') + ' block" data-am-checkin>' + (COACH.busy === 'checkin' ? 'Your coach is looking at your week…' : 'Get my check-in') + '</button>');
  html += '<div class="am-foot"><button type="button" class="linkbtn" data-am-skip>Not today</button><span class="hint" style="margin:0">Missed something? It stays on Today’s checklist.</span></div></div>';
  AM.ov.innerHTML = html; AM.ov.hidden = false;
}
function amUpdateTicks(){ var s = amState(); AM.ov.querySelectorAll('.am-step').forEach(function(el, i){ var k = ['rhr','scale'].concat(s.sat ? ['waist'] : []).concat(['check'])[i]; if (s[k]) el.classList.add('done'); }); }
function amClick(e){
  if (e.target === AM.ov || e.target.closest('[data-am-close]')) { AM.ov.hidden = true; AM.closedAt = Date.now(); return; }
  if (e.target.closest('[data-am-skip]')) { try { localStorage.setItem(amKey(), '1'); } catch(_){} AM.ov.hidden = true; showToast('Hidden until tomorrow morning.'); return; }
  if (e.target.closest('[data-am-checkin]')) { getCheckin(); AM.ov.hidden = true; goToTab('coach'); return; }
  var d = e.target.closest('details.am-hand'); if (d) AM.entering = true;
}
function amSubmit(e){
  var f = e.target.closest('form[data-am]'); if (!f) return; e.preventDefault(); AM.entering = false;
  var t = todayStr(), w = Object.assign({ date: t }, state.weighins[t] || {}), kind = f.dataset.am, v;
  if (kind === 'rhr') { v = num(f.v.value); if (v < 30 || v > 120) { showToast('That doesn’t look like a resting heart rate (30–120).'); return; } w.restingHr = Math.round(v); }
  else if (kind === 'waist') { v = num(f.v.value); if (!v) return; w.waistCm = Math.round(zToCm(v) * 10) / 10; }
  else { v = num(f.weightKg.value); if (!v) return; w.weightKg = +wToKg(v).toFixed(2);
    ['bodyFatPct','visceralFat','skeletalMusclePct'].forEach(function(k){ if (num(f[k].value)) w[k] = num(f[k].value); }); }
  w.loggedAt = new Date().toISOString(); DB.collection('weighins').doc(t).set(w); showToast('Saved.');
  COACH_TYPING = false; setTimeout(function(){ renderMorning(true); renderCoachTab(); }, 120);
}
document.addEventListener('visibilitychange', function(){ if (document.visibilityState === 'visible') setTimeout(function(){ renderMorning(); }, 300); });
document.addEventListener('submit', amSubmit);
document.addEventListener('focusin', function(e){ if (e.target.closest && e.target.closest('#coach-content form[data-am]')) COACH_TYPING = true; });
document.addEventListener('click', function(e){ if (e.target.closest('#coach-content [data-am-checkin]')) getCheckin(); });
var renderTimer = null;
function scheduleRender(){ clearTimeout(renderTimer); renderTimer = setTimeout(renderAll, 30); }

function attach(){
  state.db = DB;
  DB.doc('goals/current').onSnapshot(function(s){ state.goals = s.exists ? s.data() : null; if (state.goals && !state.goalsFormTouched) populateGoalsForm(state.goals); scheduleRender(); });
  DB.doc('plan/weekly').onSnapshot(function(s){ state.plan = s.exists ? s.data() : null; scheduleRender(); });
  DB.collection('food').orderBy('date', 'desc').onSnapshot(function(s){ state.food = s.docs.map(function(d){ return Object.assign(d.data(), { id: d.id }); }); scheduleRender(); });
  DB.collection('exercise').orderBy('date', 'desc').onSnapshot(function(s){ state.exercise = s.docs.map(function(d){ return Object.assign(d.data(), { id: d.id }); }); scheduleRender(); });
  function mapCol(name, key){ DB.collection(name).onSnapshot(function(s){ var m = {}; s.docs.forEach(function(d){ m[d.id] = d.data(); }); state[key] = m; scheduleRender(); }); }
  mapCol('weighins', 'weighins'); mapCol('foods', 'foods'); mapCol('meals', 'meals'); mapCol('skips', 'skips'); mapCol('away', 'away'); mapCol('coach', 'coach'); mapCol('foodpacks', 'foodpacks');
  state.ready = true; scheduleRender();
}

// ---------- sign-in gate ----------
var authMode = 'signin';
function gate(view, msg){
  $('gate').hidden = !view;
  ['setup','auth','error'].forEach(function(v){ $('gate-' + v).hidden = v !== view; });
  if (view === 'error') $('gate-error-msg').textContent = msg || '';
}
function setAuthMode(m){
  authMode = m;
  $('auth-submit').textContent = m === 'signup' ? 'Create account' : m === 'newpass' ? 'Set new password' : 'Sign in';
  $('auth-switch').textContent = m === 'signup' ? 'Already have an account? Sign in' : 'New here? Create an account';
  $('auth-switch').hidden = m === 'newpass'; $('auth-forgot').hidden = m !== 'signin';
  $('auth-email').closest('.field').hidden = m === 'newpass';
  $('auth-pass').setAttribute('autocomplete', m === 'signin' ? 'current-password' : 'new-password');
  $('auth-intro').textContent = m === 'signup' ? 'Create your account. Use any email and a password of 6+ characters.' : m === 'newpass' ? 'Choose a new password.' : 'Sign in to load your plan. Your data syncs to your own database.';
  $('auth-msg').textContent = ''; $('auth-msg').className = 'msg';
}
function authMsg(t, ok){ $('auth-msg').textContent = t; $('auth-msg').className = 'msg ' + (ok ? 'ok' : 'err'); }
$('auth-switch').addEventListener('click', function(){ setAuthMode(authMode === 'signup' ? 'signin' : 'signup'); });
$('auth-forgot').addEventListener('click', function(){
  var em = $('auth-email').value.trim(); if (!em) { authMsg('Type your email first, then tap Forgot password.'); return; }
  Store.client.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname }).then(function(r){ authMsg(r.error ? r.error.message : 'Check your email for a reset link.', !r.error); });
});
$('auth-form').addEventListener('submit', function(e){
  e.preventDefault();
  var em = $('auth-email').value.trim(), pw = $('auth-pass').value, a = Store.client.auth, btn = $('auth-submit'); btn.disabled = true;
  var p = authMode === 'signup' ? a.signUp({ email: em, password: pw, options: { emailRedirectTo: location.origin + location.pathname } })
    : authMode === 'newpass' ? a.updateUser({ password: pw }) : a.signInWithPassword({ email: em, password: pw });
  p.then(function(r){
    btn.disabled = false;
    if (r.error) { var bad = /api key|apikey|jwt/i.test(r.error.message);
      authMsg(r.error.message === 'Invalid login credentials' ? 'Email or password not recognised.' : bad ? 'The database key isn’t right. Tap “Database settings” below and paste the anon key again.' : r.error.message); return; }
    if (authMode === 'signup' && !r.data.session) { authMsg('Account created. Check your email and tap the confirmation link, then come back and sign in.', true); setAuthMode('signin'); return; }
    if (authMode === 'newpass') showToast('Password updated.');
    signedIn(r.data.user || (r.data.session && r.data.session.user));
  }).catch(function(err){ btn.disabled = false; authMsg(navigator.onLine === false ? 'You’re offline. Connect to sign in for the first time.' : (err.message || 'Something went wrong.')); });
});
$('auth-dbsettings').addEventListener('click', function(){ var c = Cfg.get() || {}; $('cfg-url').value = c.url || ''; $('cfg-key').value = ''; gate('setup'); });
$('cfg-save').addEventListener('click', function(){
  var url = $('cfg-url').value.trim(), key = $('cfg-key').value.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url)) { $('cfg-msg').textContent = 'That doesn’t look like a Supabase project URL (https://xxxx.supabase.co).'; $('cfg-msg').className = 'msg err'; return; }
  if (key.length < 40) { $('cfg-msg').textContent = 'Paste the full anon public key; it’s very long.'; $('cfg-msg').className = 'msg err'; return; }
  Cfg.save(url, key); location.reload();
});
function signedIn(user){
  if (!user) return;
  Store.user = user; $('acct-email').textContent = user.email || '—';
  gate(null); Store.loadCache();
  if (!state.db) attach(); else { Store.emit(); }
  Store.pull().then(scheduleRender);
}
function start(){
  if (!window.supabase) { gate('error', 'Couldn’t load the sign-in library. Check your connection and reopen the app.'); return; }
  if (!Cfg.get()) { gate('setup'); return; }
  if (!Store.init()) { gate('setup'); return; }
  Store.client.auth.onAuthStateChange(function(ev, session){
    if (ev === 'PASSWORD_RECOVERY') { gate('auth'); setAuthMode('newpass'); }
    else if (ev === 'SIGNED_OUT') { Store.user = null; gate('auth'); setAuthMode('signin'); }
  });
  Store.client.auth.getSession().then(function(r){
    var s = r && r.data && r.data.session;
    if (s && !/type=recovery/.test(location.hash)) signedIn(s.user); else if (!s) { gate('auth'); setAuthMode('signin'); }
  }).catch(function(){ gate('auth'); setAuthMode('signin'); });
}

// ---------- init ----------
$('food-date').value = todayStr(); $('ex-date').value = todayStr(); $('ex-duration').value = DEFAULT_SESSION_MIN; $('food-meal').value = defaultMeal();
renderToday(); renderSuggestion(); renderExSetsRows(); renderAway();
setInterval(function(){ if (state.ready && document.visibilityState === 'visible') { renderToday(); renderMorning(); } }, 60000);
window.__mc = { goToTab: goToTab, renderMorning: renderMorning, amDue: amDue };
start();
})();
