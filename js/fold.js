/* Momentum Coach · fold.js: every card with a heading can be folded to one line, and the app remembers which.
   Works on any card, however it was drawn: after each render it finds cards whose first element is a heading row
   (an h2, or .card-head / .brief-head / .wk-top holding one), adds a chevron button there, and hides the rest of the
   card while folded. Tapping the heading row (not its own buttons) or the chevron folds and opens it.
   A card can set data-fold (a fixed name to remember it by; otherwise its heading, minus days and numbers) and
   data-fold-sum (a line shown under the heading while folded). The day lists with ‹ › stay open: they are the
   screen.
   A card stays open while you're editing something in it (its .edit-note shows), then goes back to how you left it.
   The app's scripts share one global scope; load order is set in index.html. */
'use strict';
var FOLD_KEY = 'momentum-folds';
function foldSaved() {
  try {
    return JSON.parse(localStorage.getItem(FOLD_KEY)) || {};
  } catch (e) {
    return {};
  }
}
function foldSave(s) {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(s));
  } catch (e) {}
}
function foldHead(card) {
  var h = card.firstElementChild;
  if (!h) return null;
  if (h.tagName === 'H2') return h;
  return /\b(card-head|brief-head|wk-top)\b/.test(h.className) && h.querySelector('h2') ? h : null;
}
// "Thursday’s plan" keeps its fold when the day changes: days, numbers and units are left out of the name
function foldName(card, head) {
  if (card.dataset.fold) return card.dataset.fold;
  var h = head.tagName === 'H2' ? head : head.querySelector('h2');
  return h.textContent
    .toLowerCase()
    .replace(/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|[\d.,]+|\b(kg|lb|st)\b|[’'()%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function foldSet(card, folded) {
  var head = foldHead(card);
  if (!head) return;
  card.classList.toggle('folded', folded);
  var b = head.querySelector('.fold-btn');
  if (b) b.setAttribute('aria-expanded', String(!folded));
  // the summary line goes just under the heading row
  var sum = card.querySelector(':scope > .fold-sum'),
    text = folded ? card.dataset.foldSum || '' : '';
  if (text && !sum) {
    sum = document.createElement('div');
    sum.className = 'fold-sum';
    head.after(sum);
  }
  if (sum) {
    if (sum.textContent !== text) sum.textContent = text;
    sum.hidden = !text;
  }
}
// adds the chevron to new cards and puts back each card's fold (renders redraw cards from scratch)
function foldApply() {
  var saved = foldSaved();
  document.querySelectorAll('.card').forEach(function (card) {
    var head = foldHead(card);
    if (!head) return;
    if (!head.querySelector('.fold-btn')) {
      head.classList.add('fold-head');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'fold-btn';
      b.setAttribute(
        'aria-label',
        'Fold or open ' + (head.tagName === 'H2' ? head : head.querySelector('h2')).textContent
      );
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
      head.appendChild(b);
    }
    var editing = card.querySelector('.edit-note:not([hidden])');
    foldSet(card, !!saved[foldName(card, head)] && !editing);
  });
}
document.addEventListener('click', function (e) {
  var head = e.target.closest('.fold-head');
  if (!head) return;
  // the row's own buttons and links (Edit, a period switch) do their own thing
  var ctl = e.target.closest('button, a, input, select, label, [data-goto-coach]');
  if (ctl && !ctl.classList.contains('fold-btn') && head.contains(ctl)) return;
  var card = head.closest('.card'),
    name = foldName(card, head),
    s = foldSaved(),
    folded = !card.classList.contains('folded');
  if (folded) s[name] = 1;
  else delete s[name];
  foldSave(s);
  foldSet(card, folded);
});
// renders replace cards often: re-apply once per frame after any change to the page
var foldQueued = false;
new MutationObserver(function () {
  if (foldQueued) return;
  foldQueued = true;
  requestAnimationFrame(function () {
    foldQueued = false;
    foldApply();
  });
}).observe(document.body, {childList: true, subtree: true});
foldApply();
