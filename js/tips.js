/* Momentum Coach · tips.js: one-time tips for things that are easy to miss (folding, tap to edit, Food Insights).
   Each tab has a short list; the first tip not yet seen shows once in a small bar above the tab bar. "Got it" (or its
   action button) puts it away for good: seen tips are remembered on the phone. Add a tip by adding a line to TIPS.
   The app's scripts share one global scope; load order is set in index.html. */
'use strict';
var TIPS_KEY = 'momentum-tips';
var TIPS = {
  today: [
    {
      id: 'insights',
      text: 'Want the detail? Progress › Food Insights shows your calories and macros against target by day, week, month and year.',
      act: 'Show me',
      go: 'insights'
    },
    {id: 'fold', text: 'Tap any card’s heading to fold it to one line. The app remembers which cards you fold.'}
  ],
  food: [
    {
      id: 'edit',
      text: 'Tap an entry to change it: its meal, amount or macros. Swipe left to delete, or right to add it again.'
    }
  ],
  progress: [
    {
      id: 'readings',
      text: 'All readings can show each day, or monthly and yearly averages: use Day, Month and Year at the top of the card.'
    }
  ]
};
function tipsSeen() {
  try {
    return JSON.parse(localStorage.getItem(TIPS_KEY)) || {};
  } catch (e) {
    return {};
  }
}
function tipSeen(id) {
  var s = tipsSeen();
  s[id] = 1;
  try {
    localStorage.setItem(TIPS_KEY, JSON.stringify(s));
  } catch (e) {}
}
function tipsTab() {
  var v = document.querySelector('.view.active');
  return v ? v.id.replace('view-', '') : '';
}
// shows the first unseen tip for the screen you're on (none while signing in or before data has loaded)
function tipsShow() {
  var bar = $('tip-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'tip-bar';
    bar.className = 'tip-bar';
    bar.setAttribute('role', 'status');
    bar.hidden = true;
    document.body.appendChild(bar);
  }
  var seen = tipsSeen(),
    tip =
      state.ready && $('gate').hidden
        ? (TIPS[tipsTab()] || []).filter(function (t) {
            return !seen[t.id];
          })[0]
        : null;
  if (!tip) {
    bar.hidden = true;
    return;
  }
  bar.dataset.tip = tip.id;
  bar.innerHTML =
    '<p>' +
    escapeHtml(tip.text) +
    '</p><div class="tip-btns">' +
    (tip.act
      ? '<button type="button" class="btn small" data-tip-go="' + tip.go + '">' + escapeHtml(tip.act) + '</button>'
      : '') +
    '<button type="button" class="btn small primary" data-tip-ok>Got it</button></div>';
  bar.hidden = false;
}
document.addEventListener('click', function (e) {
  var b = e.target.closest('#tip-bar [data-tip-ok], #tip-bar [data-tip-go]');
  if (!b) return;
  tipSeen($('tip-bar').dataset.tip);
  if (b.dataset.tipGo) goToTab(b.dataset.tipGo);
  else tipsShow();
});
// show the right tip whenever you change tab
var tipsGoToTab = goToTab;
goToTab = function (name) {
  tipsGoToTab(name);
  tipsShow();
};
