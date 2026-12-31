/* Momentum Coach · gestures.js: phone gestures across the app: swipe the Food and Exercise
   cards for the previous or next day or week, pull down to refresh, drag a sheet down to close it, and swipe a row
   left for Delete or Skip (and Move) or, on food rows, right for Add again.
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
/* ---- phone gestures: swipe days/weeks, pull down to refresh, drag sheets down to close ---- */
(function () {
  function hswipe(card, go) {
    if (!card) return;
    var x0 = 0,
      y0 = 0,
      on = false,
      mode = '';
    card.addEventListener(
      'touchstart',
      function (e) {
        on = !e.target.closest('.swipe,button,input,select,textarea,a,.fsugg,.cal-pop');
        if (!on) return;
        x0 = e.touches[0].clientX;
        y0 = e.touches[0].clientY;
        mode = '';
      },
      {passive: true}
    );
    card.addEventListener(
      'touchmove',
      function (e) {
        if (!on) return;
        var dx = e.touches[0].clientX - x0,
          dy = e.touches[0].clientY - y0;
        if (!mode) {
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) mode = 'h';
          else if (Math.abs(dy) > 10) mode = 'v';
        }
        if (mode === 'h') {
          e.preventDefault();
          card.style.transition = 'none';
          card.style.transform = 'translateX(' + dx * 0.35 + 'px)';
        }
      },
      {passive: false}
    );
    card.addEventListener('touchend', function (e) {
      if (!on || mode !== 'h') return;
      on = false;
      var dx = e.changedTouches[0].clientX - x0;
      card.style.transition = 'transform .18s ease';
      card.style.transform = '';
      if (Math.abs(dx) > 60) {
        go(dx < 0 ? 1 : -1);
        card.animate &&
          card.animate(
            [
              {opacity: 0.4, transform: 'translateX(' + (dx < 0 ? 24 : -24) + 'px)'},
              {opacity: 1, transform: 'none'}
            ],
            {duration: 200, easing: 'ease-out'}
          );
      }
    });
  }
  hswipe($('food-list') && $('food-list').closest('.card'), function (d) {
    state.foodDate = addDays(state.foodDate, d);
    renderFood();
  });
  hswipe($('exercise-list') && $('exercise-list').closest('.card'), function (d) {
    state.exWeekStart = addDays(state.exWeekStart || startOfWeek(todayStr()), 7 * d);
    renderExercise();
  });
  // pull down at the top of a screen to sync
  var ptr = document.createElement('div');
  ptr.id = 'ptr';
  ptr.innerHTML = '<span></span>';
  document.body.appendChild(ptr);
  var py0 = 0,
    pull = false,
    pd = 0,
    busy = false;
  document.addEventListener(
    'touchstart',
    function (e) {
      pull =
        !busy &&
        window.scrollY <= 0 &&
        !e.target.closest('.overlay,.sheet,.am-ov,.swipe,input,textarea,select,.fsugg') &&
        !document.querySelector('.overlay:not([hidden])');
      if (pull) {
        py0 = e.touches[0].clientY;
        pd = 0;
      }
    },
    {passive: true}
  );
  document.addEventListener(
    'touchmove',
    function (e) {
      if (!pull) return;
      pd = e.touches[0].clientY - py0;
      if (pd <= 0 || window.scrollY > 0) {
        ptr.style.transform = '';
        ptr.classList.remove('show', 'ready');
        return;
      }
      var h = Math.min(90, pd * 0.5);
      ptr.classList.add('show');
      ptr.style.transform = 'translate(-50%,' + h + 'px) rotate(' + pd * 2 + 'deg)';
      ptr.classList.toggle('ready', pd > 130);
    },
    {passive: true}
  );
  document.addEventListener('touchend', function () {
    if (!pull) return;
    pull = false;
    if (pd > 130 && Store && Store.pull) {
      busy = true;
      ptr.classList.add('spin');
      ptr.style.transform = 'translate(-50%,56px)';
      Store.pull()
        .then(function () {
          showToast(Store.status === 'synced' ? 'Up to date.' : Store.statusMsg || 'Synced.');
        })
        .catch(function () {
          showToast('Couldn’t sync just now.');
        })
        .then(function () {
          busy = false;
          ptr.classList.remove('spin', 'show', 'ready');
          ptr.style.transform = '';
        });
    } else {
      ptr.classList.remove('show', 'ready');
      ptr.style.transform = '';
    }
  });
  // drag a pop-up sheet down to close it
  var sh = null,
    sy0 = 0,
    sdy = 0;
  document.addEventListener(
    'touchstart',
    function (e) {
      var t = e.target.closest('.sheet');
      sh = null;
      if (!t || !t.closest('.overlay,.am-ov')) return;
      // the coach's messages scroll inside its sheet, so only its header drags it closed
      if (t.classList.contains('coach-sheet') && !e.target.closest('.sheet-head')) return;
      if (!e.target.closest('.sheet-head,.am-grab') && t.scrollTop > 0) return;
      if (e.target.closest('input,textarea,select,.swipe')) return;
      sh = t;
      sy0 = e.touches[0].clientY;
      sdy = 0;
    },
    {passive: true}
  );
  document.addEventListener(
    'touchmove',
    function (e) {
      if (!sh) return;
      sdy = e.touches[0].clientY - sy0;
      if (sdy <= 0) {
        sh.style.transform = '';
        return;
      }
      if (sh.scrollTop > 0 && !e.target.closest('.sheet-head')) {
        sh = null;
        return;
      }
      e.preventDefault();
      sh.style.transition = 'none';
      sh.style.transform = 'translateY(' + sdy + 'px)';
    },
    {passive: false}
  );
  document.addEventListener('touchend', function () {
    if (!sh) return;
    var t = sh;
    sh = null;
    t.style.transition = 'transform .22s ease';
    if (sdy > 110) {
      t.style.transform = 'translateY(100%)';
      setTimeout(function () {
        t.style.transition = '';
        t.style.transform = '';
        var ov = t.closest('.overlay,.am-ov'),
          c = ov && ov.querySelector('[data-close],[data-am-close],.sheet-close');
        if (c) c.click();
        else if (ov) ov.hidden = true;
      }, 200);
    } else t.style.transform = '';
  });
})();
/* swipe a row left for Delete/Skip (and Move); food rows also swipe right for Add again */
(function () {
  var cur = null,
    x0 = 0,
    y0 = 0,
    dx = 0,
    mode = '',
    openEl = null,
    openX = 0,
    moved = false;
  function R_(el) {
    var a = el && (el.querySelector('.swipe-acts') || el.querySelector('.swipe-del'));
    return a ? a.offsetWidth : 0;
  }
  function L_(el) {
    var a = el && el.querySelector('.swipe-left');
    return a ? a.offsetWidth : 0;
  }
  function setX(el, x, anim) {
    var e = el.querySelector('.swipe-row');
    e.style.transition = anim ? 'transform .2s ease' : 'none';
    e.style.transform = x ? 'translateX(' + x + 'px)' : '';
    el.classList.toggle('open', x < 0);
    el.classList.toggle('open-l', x > 0);
  }
  function closeOpen(except) {
    if (openEl && openEl !== except) {
      setX(openEl, 0, true);
      openEl = null;
      openX = 0;
    }
  }
  document.addEventListener(
    'touchstart',
    function (e) {
      var s = e.target.closest('.swipe');
      if (!s || e.target.closest('.swipe-del,.swipe-acts,.swipe-left')) return;
      cur = s;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      dx = 0;
      mode = '';
      moved = false;
      closeOpen(s);
    },
    {passive: true}
  );
  document.addEventListener(
    'touchmove',
    function (e) {
      if (!cur) return;
      var tx = e.touches[0].clientX - x0,
        ty = e.touches[0].clientY - y0;
      if (!mode) {
        if (Math.abs(tx) > 8 && Math.abs(tx) > Math.abs(ty) * 1.3) mode = 'h';
        else if (Math.abs(ty) > 8) {
          mode = 'v';
        }
      }
      if (mode !== 'h') return;
      e.preventDefault();
      moved = true;
      var RW = R_(cur),
        LW = L_(cur),
        base = cur === openEl ? openX : 0;
      dx = Math.max(-RW * 1.3, Math.min(LW * 1.3, base + tx));
      setX(cur, dx, false);
    },
    {passive: false}
  );
  document.addEventListener('touchend', function () {
    if (!cur) return;
    var RW = R_(cur),
      LW = L_(cur);
    if (mode === 'h') {
      if (RW && dx < -RW / 2) {
        setX(cur, -RW, true);
        openEl = cur;
        openX = -RW;
      } else if (LW && dx > LW / 2) {
        setX(cur, LW, true);
        openEl = cur;
        openX = LW;
      } else {
        setX(cur, 0, true);
        if (openEl === cur) {
          openEl = null;
          openX = 0;
        }
      }
    }
    var c = cur;
    cur = null;
    if (moved) {
      c.dataset.justSwiped = '1';
      setTimeout(function () {
        delete c.dataset.justSwiped;
      }, 350);
    }
  });
  document.addEventListener(
    'click',
    function (e) {
      if (openEl && !e.target.closest('.swipe.open .swipe-del,.swipe.open .swipe-acts,.swipe.open-l .swipe-left')) {
        var was = openEl;
        closeOpen();
        if (e.target.closest('.swipe') === was) {
          e.stopPropagation();
          e.preventDefault();
        }
      }
    },
    true
  );
  window.__swipe = {
    open: function (el) {
      closeOpen(el);
      openX = -R_(el);
      setX(el, openX, true);
      openEl = el;
    },
    openLeft: function (el) {
      closeOpen(el);
      openX = L_(el);
      setX(el, openX, true);
      openEl = el;
    }
  };
})();
