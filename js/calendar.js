/* Momentum Coach · calendar.js: the month calendar that drops down when you tap the day on the Food tab or the week
   on the Exercise tab, to jump to another day or week without stepping one at a time. Tap the month name for a
   month-and-year picker. Food days carry a dot for how the day went against the user's own calorie target (green on
   target, amber over, blue well under, none when nothing was recorded); Exercise days carry a dot for a session.
   Weeks run Saturday to Friday, as everywhere else in the app (startOfWeek in core.js).
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
var CAL = {opts: null, year: 0, month: 0, view: 'month'};
var CAL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];
var CAL_DAYS = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'];

/* How a day of food went against that day's calorie target: 'on' (within 10%), 'over', 'under', '' (nothing
   recorded) or 'dot' (food but no goals set, so no target to compare). */
function calFoodMark(d) {
  var entries = foodOn(d);
  if (!entries.length) return '';
  if (!state.goals) return 'dot';
  var cal = entries.reduce(function (s, f) {
      return s + num(f.calories);
    }, 0),
    t = dayTargetsFor(d).cal;
  if (!t) return 'dot';
  return cal > t * 1.1 ? 'over' : cal < t * 0.9 ? 'under' : 'on';
}
var CAL_SAY = {on: 'on target', over: 'over target', under: 'well under target', dot: 'logged'};

/* A day with a session, up to today (routine sessions count once their day arrives, as on the Exercise tab). */
function calExMark(d) {
  return d <= todayStr() && sessionsOn(d).length ? 'dot' : '';
}

/* Opens (or, when already open from this label, closes) the calendar just under a day or week label.
   o: {label: the label button, sel: the chosen day, week: true to mark whole weeks, mark: fn(day) -> class,
   legend: html under the dates, pick: fn(day)}. A Today (or This week) button shows when away from today. */
function calToggle(o) {
  if (CAL.opts && CAL.opts.label === o.label) return calClose();
  calClose();
  // a week opens on the month that holds today when it's this week, else on the month it starts in
  var t = todayStr(),
    d = parseDateStr(o.week && o.sel <= t && t <= addDays(o.sel, 6) ? t : o.sel);
  CAL.opts = o;
  CAL.year = d.getFullYear();
  CAL.month = d.getMonth();
  CAL.view = 'month';
  var pop = document.createElement('div');
  pop.className = 'cal-pop';
  pop.id = 'cal-pop';
  var card = o.label.closest('.card');
  card.appendChild(pop);
  pop.style.top = o.label.getBoundingClientRect().bottom - card.getBoundingClientRect().top + 8 + 'px';
  o.label.setAttribute('aria-expanded', 'true');
  calDraw();
}
function calClose() {
  var pop = $('cal-pop');
  if (pop) pop.remove();
  if (CAL.opts) CAL.opts.label.setAttribute('aria-expanded', 'false');
  CAL.opts = null;
}
function calDraw() {
  var o = CAL.opts,
    pop = $('cal-pop'),
    month = CAL.view === 'month';
  var h =
    '<div class="cal-head"><button type="button" class="cal-title" data-cal="view">' +
    (month ? CAL_MONTHS[CAL.month] + ' ' + CAL.year : CAL.year) +
    '<span class="cal-chev' +
    (month ? '' : ' down') +
    '" aria-hidden="true">›</span></button>' +
    '<span class="cal-arrows"><button type="button" data-cal="-1" aria-label="Previous ' +
    (month ? 'month' : 'year') +
    '">‹</button><button type="button" data-cal="1" aria-label="Next ' +
    (month ? 'month' : 'year') +
    '">›</button></span></div>';
  h += month ? calMonthHtml(o) : calYearHtml();
  var foot = (month && o.legend) || '';
  if (calAway())
    foot +=
      '<button type="button" class="cal-today" data-cal="today">' + (o.week ? 'This week' : 'Today') + '</button>';
  if (foot) h += '<div class="cal-foot">' + foot + '</div>';
  pop.innerHTML = h;
  // keep all of it on screen, clear of the tab bar (scroll-margin in styles.css)
  pop.scrollIntoView({block: 'nearest', behavior: 'smooth'});
}
function calMonthHtml(o) {
  var today = todayStr(),
    first = formatDate(new Date(CAL.year, CAL.month, 1)),
    start = startOfWeek(first),
    selWeek = o.week ? startOfWeek(o.sel) : '';
  var h =
    '<div class="cal-grid cal-wd">' +
    CAL_DAYS.map(function (x) {
      return '<span>' + x + '</span>';
    }).join('') +
    '</div>';
  for (var ws = start; parseDateStr(ws).getMonth() === CAL.month || ws === start; ws = addDays(ws, 7)) {
    h += '<div class="cal-grid cal-week' + (ws === selWeek ? ' sel' : '') + '">';
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i),
        inMonth = parseDateStr(d).getMonth() === CAL.month,
        mark = o.mark(d),
        cls = (d === o.sel && !o.week ? ' sel' : '') + (d === today ? ' today' : '') + (inMonth ? '' : ' out');
      h +=
        '<button type="button" class="cal-day' +
        cls +
        '" data-cal-day="' +
        d +
        '" aria-label="' +
        escapeHtml(shortDate(d) + (mark ? ', ' + CAL_SAY[mark] : '') + (d === today ? ', today' : '')) +
        '"><span class="n">' +
        parseDateStr(d).getDate() +
        '</span><span class="cal-dot ' +
        mark +
        '"></span></button>';
    }
    h += '</div>';
  }
  return h;
}
/* Away from today: another day or week is chosen, or another month or the year picker is showing. */
function calAway() {
  var o = CAL.opts,
    t = todayStr(),
    now = parseDateStr(t);
  var chosen = o.week ? o.sel !== startOfWeek(t) : o.sel !== t;
  return chosen || CAL.view !== 'month' || CAL.year !== now.getFullYear() || CAL.month !== now.getMonth();
}
function calYearHtml() {
  return (
    '<div class="cal-months">' +
    CAL_MONTHS.map(function (m, i) {
      return (
        '<button type="button" data-cal-month="' +
        i +
        '"' +
        (i === CAL.month ? ' class="sel"' : '') +
        '>' +
        m.slice(0, 3) +
        '</button>'
      );
    }).join('') +
    '</div>'
  );
}
document.addEventListener('click', function (e) {
  if (!CAL.opts) return;
  var pop = $('cal-pop');
  if (!pop || !pop.contains(e.target)) {
    // a tap outside closes it; a tap on its own label is handled by that label
    if (!CAL.opts.label.contains(e.target)) calClose();
    return;
  }
  var b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.calDay || b.dataset.cal === 'today') {
    var pick = CAL.opts.pick,
      d = b.dataset.calDay || todayStr();
    calClose();
    pick(d);
    return;
  }
  if (b.dataset.calMonth) {
    CAL.month = +b.dataset.calMonth;
    CAL.view = 'month';
  } else if (b.dataset.cal === 'view') CAL.view = CAL.view === 'month' ? 'year' : 'month';
  else if (CAL.view === 'year') CAL.year += +b.dataset.cal;
  else {
    var m = new Date(CAL.year, CAL.month + +b.dataset.cal, 1);
    CAL.year = m.getFullYear();
    CAL.month = m.getMonth();
  }
  calDraw();
});
