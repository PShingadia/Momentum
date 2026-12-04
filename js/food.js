/* Momentum Coach · food.js: Food log, swipe gestures, Add food (Find a food, favourites, saved meals, paste a list).
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---------- FOOD ----------
function renderFood(){
  $('food-day-label').textContent = friendlyDate(state.foodDate);
  // which day new food goes to: quiet for today, a green chip on any other day so it isn't added there by mistake
  var fd = friendlyDate(state.foodDate), other = state.foodDate !== todayStr();
  $('add-to-label').classList.toggle('other', other); $('add-to-label').innerHTML = '<span class="add-to-w">Adding to </span><span class="add-to-d">' + escapeHtml(/^(Today|Yesterday|Tomorrow)$/.test(fd) ? fd.toLowerCase() : fd) + '</span>';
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
        '<div class="sub">' + (f.auto ? 'Auto · ' : '') + (num(f.servings) && num(f.servings) !== 1 ? '× ' + num(f.servings) + ' · ' : '') + [Math.round(num(f.protein)) + 'g P', Math.round(num(f.carbs)) + 'g C', Math.round(num(f.fat)) + 'g F'].join(' · ') + '</div></div></div>' +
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
  if (sm) { var mid = sm.dataset.skipMeal, d = state.foodDate, mn = (state.meals[mid] || {}).name || 'this meal';
    confirmDialog('Remove ' + mn.toLowerCase() + ' from ' + friendlyDate(d).toLowerCase() + '?', 'Remove').then(function(ok){ if (!ok) return;
      addSkip('meal', d, mid); showToast('Removed for ' + friendlyDate(d).toLowerCase() + '.', function(){ removeSkip('meal', d, mid); }); }); return; }
  var cm = e.target.closest('[data-copy-meal]');
  if (cm) { copyEntriesToToday(foodOn(state.foodDate).filter(function(f){ return f.meal === cm.dataset.copyMeal && !f.auto; })); return; }
  var row = e.target.closest('[data-edit-food]'); if (row) startEditFood(row.dataset.editFood);
});
function removeFood(id){
  var f = foodOn(state.foodDate).filter(function(x){ return x.id === id; })[0] || (state.food || []).filter(function(x){ return x.id === id; })[0], auto = id.indexOf('a|') === 0;
  var day = f ? friendlyDate(f.date).replace(/^(Today|Yesterday|Tomorrow)$/, function(w){ return w.toLowerCase(); }) : 'that day';
  confirmDialog((auto ? 'Remove ' : 'Delete ') + (f ? f.description : 'this entry') + ' from ' + day + '?', auto ? 'Remove' : 'Delete').then(function(ok){ if (!ok) return;
    if (auto) { var p = id.split('|'), key = p[2] + '.' + p[3]; addSkip('item', p[1], key); showToast('Removed for that day.', function(){ removeSkip('item', p[1], key); }); }
    else scheduleDelete(id, 'food', 'Entry removed.');
  });
}
function showMeals(open){ $('more-meals').hidden = !open; $('meals-toggle').setAttribute('aria-expanded', String(!!open)); $('meals-toggle').classList.toggle('on', !!open); }
$('meals-toggle').addEventListener('click', function(){ showMeals($('more-meals').hidden); });
function foodDetailsUi(){
  var has = !!(state.editingFoodId || state.editingAuto || ($('food-desc').value.trim() && $('food-sugg').hidden));
  $('food-details').hidden = !has;
  $('food-clear').hidden = !$('food-desc').value || !!(state.editingFoodId || state.editingAuto);
  var ml = { breakfast: 'breakfast', preworkout: 'pre-workout', postworkout: 'post-workout', lunch: 'lunch', dinner: 'dinner', snack: 'snacks' }[$('food-meal').value] || 'log';
  $('food-submit').textContent = state.editingFoodId || state.editingAuto ? 'Save changes' : 'Add to ' + ml;
  var fav = !!state.foods[slugify($('food-desc').value.trim())] && !!$('food-desc').value.trim();
  $('food-save-star').setAttribute('aria-pressed', String(fav)); $('food-save-star').setAttribute('aria-label', fav ? 'Remove from favourites' : 'Save to favourites'); $('food-save-star').classList.toggle('on', fav);
}
$('food-meal').addEventListener('change', foodDetailsUi);
$('food-clear').addEventListener('click', function(){ clearFoodForm(); $('food-desc').focus(); });
function startEditFood(id){
  var f = foodOn(state.foodDate).filter(function(x){ return x.id === id; })[0]; if (!f) return;
  state.editingRawId = id; state.editingFoodId = f.auto ? null : id; state.editingAuto = f.auto ? { date: f.date, key: f.mealId + '.' + f.idx } : null;
  $('food-date').value = f.date; $('food-meal').value = f.meal; $('food-desc').value = f.description;
  $('food-cal').value = f.calories || ''; $('food-protein').value = f.protein || ''; $('food-carbs').value = f.carbs || ''; $('food-fat').value = f.fat || '';
  // servings can be changed while editing (e.g. 1 → 0.5): scale from what one serving of this entry was
  var sv = num(f.servings) || 1;
  $('food-servings').value = sv; state.foodBase = { cal: num(f.calories) / sv, p: num(f.protein) / sv, c: num(f.carbs) / sv, f: num(f.fat) / sv }; updateFoodFormMode(true);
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
    protein: num($('food-protein').value), carbs: num($('food-carbs').value), fat: num($('food-fat').value), servings: servingsVal(), loggedAt: new Date().toISOString() };
  if (!data.description) return;
  var wasEdit = !!(state.editingFoodId || state.editingAuto), dk = data.description.trim().toLowerCase();
  var prevTimes = state.food.filter(function(f){ return String(f.description || '').trim().toLowerCase() === dk && !state.pendingDeletes[f.id] && !f.auto; }).length;
  if (state.editingFoodId) DB.collection('food').doc(state.editingFoodId).set(data);
  else { if (state.editingAuto) addSkip('item', state.editingAuto.date, state.editingAuto.key); DB.collection('food').add(data); }
  var addedMsg = wasEdit ? 'Entry updated.' : 'Added to ' + friendlyDate(data.date).toLowerCase() + '.';
  // favourites: keep them up to date, and offer to save foods you eat often
  var fid = slugify(data.description), fav = state.foods[fid], m = servingsVal();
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
/* Servings as typed: 0.5, 0,5 (a comma keypad) or 1/2. A text box, not a number box, because the iPhone's number box
   quietly drops what it can't read, so a half was lost. Anything unreadable counts as 1. */
function servingsVal(){
  var v = String($('food-servings').value || '').trim().replace(',', '.'), m = v.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  var n = m ? m[1] / m[2] : parseFloat(v);
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 1;
}
function applyServings(){
  if (!state.foodBase) return; var m = servingsVal();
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
  if (state.foods[id]) { confirmDialog('Remove ' + name + ' from favourites?', 'Remove').then(function(ok){ if (ok) { DB.collection('foods').doc(id).delete(); showToast('Removed from favourites.'); } }); }
  else { var b = state.foodBase, m = servingsVal();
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
  var u = e.target.closest('[data-fsunfav]'); if (u) { var id = u.dataset.fsunfav, f = state.foods[id]; if (!f) return;
    confirmDialog('Remove ' + f.name + ' from favourites?', 'Remove').then(function(ok){ if (!ok) return; DB.collection('foods').doc(id).delete();
      showToast(f.name + ' removed from favourites.', function(){ DB.collection('foods').doc(id).set(f); }); setTimeout(function(){ showFoodSugg(true); }, 60); }); return; }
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
  var toChanges = '<div class="to-changes"><span>Deleted something by mistake?</span><button type="button" class="pill-btn" data-to-changes>Recent changes</button></div>';
  if (!arr.length) { el.innerHTML = '<div class="hint">No saved meals yet.</div>' + toChanges; return; }
  el.innerHTML = arr.map(function(m){
    var items = m.items || [], cal = items.reduce(function(s, it){ return s + num(it.calories); }, 0), auto = m.auto && m.auto.days && m.auto.days.length, paused = auto && isAway(state.foodDate);
    return '<div class="swipe"><button type="button" class="swipe-del" data-delete-meal="' + escapeHtml(m.id) + '" tabindex="-1">Delete</button><div class="saved-meal-row swipe-row"><div class="name">' + escapeHtml(m.name) + '<div class="sub">' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' · ' + Math.round(cal) + ' kcal' +
      (paused ? ' · <span style="color:var(--accent)">paused while you’re away: tap Log if you had it</span>' : auto ? ' · <span style="color:var(--accent)">logs itself every day</span>' : '') + '</div></div><div class="actions">' +
      '<button type="button" class="btn small' + (auto ? ' primary' : '') + '" data-auto-meal="' + escapeHtml(m.id) + '">' + (auto ? 'Every day ✓' : 'Every day') + '</button>' +
      (auto && !paused ? '' : '<button type="button" class="btn small' + (paused ? ' primary' : '') + '" data-log-meal="' + escapeHtml(m.id) + '">Log</button>') +
      '<button type="button" class="btn small" data-edit-meal="' + escapeHtml(m.id) + '">Edit</button>' +
      '</div></div></div>';
  }).join('');
  el.innerHTML += toChanges;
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
    confirmDialog('Delete saved meal “' + (saved.name || 'meal') + '”?' + (saved.auto && saved.auto.days && saved.auto.days.length ? ' It stops logging itself and comes off every past day it was logged on.' : ''), 'Delete').then(function(ok){ if (!ok) return;
      DB.collection('meals').doc(mid).delete(); showToast('Meal deleted.', function(){ DB.collection('meals').doc(mid).set(saved); }); }); }
});
function renderMealBuilderRows(){
  $('meal-builder-rows').innerHTML = state.mealBuilderRows.map(function(r, i){
    return '<div class="meal-row"><input type="text" data-mb="description" data-i="' + i + '" placeholder="Item" value="' + escapeHtml(r.description || '') + '">' +
      '<select data-mb="meal" data-i="' + i + '">' + MEALS.map(function(m){ return '<option value="' + m + '"' + (r.meal === m ? ' selected' : '') + '>' + MEAL_LABELS[m] + '</option>'; }).join('') + '</select>' +
      '<label class="mb-n"><span>kcal</span><input type="number" data-mb="calories" data-i="' + i + '" value="' + (r.calories != null && r.calories !== '' ? r.calories : '') + '" inputmode="numeric"></label>' +
      '<label class="mb-n"><span>Protein</span><input type="number" data-mb="protein" data-i="' + i + '" value="' + (r.protein != null && r.protein !== '' ? r.protein : '') + '" inputmode="numeric"></label>' +
      '<label class="mb-n"><span>Carbs</span><input type="number" data-mb="carbs" data-i="' + i + '" value="' + (r.carbs != null && r.carbs !== '' ? r.carbs : '') + '" inputmode="numeric"></label>' +
      '<label class="mb-n"><span>Fat</span><input type="number" data-mb="fat" data-i="' + i + '" value="' + (r.fat != null && r.fat !== '' ? r.fat : '') + '" inputmode="numeric"></label>' +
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
  // a new meal never overwrites an existing one with the same name: it gets its own id ("usual-breakfast-2")
  if (!state.editingMealId) for (var k = 2; state.meals[mid]; k++) mid = slugify(name) + '-' + k;
  var doc = { name: name, items: items, createdAt: old.createdAt || new Date().toISOString() };
  if (old.auto) doc.auto = old.auto;
  // an automatic meal changes from today on; past days keep the items they had (see mealItemsOn)
  var today = todayStr(), hist = (old.history || []).slice();
  if (old.auto && old.items && JSON.stringify(old.items) !== JSON.stringify(items) && !(old.auto.start >= today) && !(hist.length && hist[hist.length - 1].until === today))
    hist.push({ until: today, items: old.items });
  if (hist.length) doc.history = hist;
  DB.collection('meals').doc(mid).set(doc);
  var wasEdit = !!state.editingMealId; state.editingMealId = null; $('meal-builder-form').querySelector('button[type=submit]').textContent = 'Save meal';
  $('meal-name').value = ''; state.mealBuilderRows = []; $('meal-builder-form').hidden = true; $('meal-builder-toggle').textContent = '+ New meal'; showToast(wasEdit ? (old.auto ? 'Meal updated from today. Past days stay as they were.' : 'Meal updated.') : 'Meal saved.');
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
