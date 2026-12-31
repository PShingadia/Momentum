/* Momentum Coach · voice.js: the coach out loud. Replies read aloud with the phone's built-in voices, and talk mode:
   speak, hear the reply, then it listens again. Uses the browser's speech features only (free, nothing sent elsewhere
   but the words you say to the coach).
   The app's scripts share one global scope; load order is set in index.html (core first, main last). */
'use strict';
// ---- read replies aloud (built-in iPhone/Mac voices; free) ----
var SPEAK = {ref: null};
function coachSpeakOn() {
  return !!(state.goals && state.goals.coachSpeak);
}
function speechOk() {
  return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}
function pickVoice() {
  var v = speechOk() ? speechSynthesis.getVoices() : [];
  var gb = v.filter(function (x) {
    return /^en[-_]GB/i.test(x.lang);
  });
  var pref = [
    'Daniel',
    'Arthur',
    'Serena',
    'Kate',
    'Martha',
    'Oliver',
    'Google UK English Male',
    'Google UK English Female'
  ];
  for (var i = 0; i < pref.length; i++) {
    var f = gb.filter(function (x) {
      return x.name.indexOf(pref[i]) >= 0;
    })[0];
    if (f) return f;
  }
  return (
    gb[0] ||
    v.filter(function (x) {
      return /^en/i.test(x.lang);
    })[0] ||
    null
  );
}
function speakable(t) {
  return String(t || '')
    .replace(/\*\*/g, '')
    .replace(/^[-•*]\s+/gm, '')
    .replace(/(\d)\s?kcal/g, '$1 calories')
    .replace(/(\d)\s?g\b/g, '$1 grams')
    .replace(/(\d)\s?kg\b/g, '$1 kilos')
    .replace(/(\d)\s?cm\b/g, '$1 centimetres')
    .replace(/(\d)\s?in\b/g, '$1 inches')
    .replace(/→/g, ' to ')
    .replace(/~/g, 'about ')
    .replace(/\n+/g, '. ');
}
function stopSpeaking() {
  SPEAK.ref = null;
  SPEAK.token = (SPEAK.token || 0) + 1;
  if (speechOk()) {
    try {
      speechSynthesis.cancel();
    } catch (e) {}
  }
  refreshSpeakButtons();
}
function speak(text, ref, done) {
  if (!speechOk()) {
    showToast('Reading aloud isn’t available on this device.');
    return;
  }
  SPEAK.token = (SPEAK.token || 0) + 1;
  var token = SPEAK.token;
  try {
    speechSynthesis.cancel();
  } catch (e) {}
  var u = new SpeechSynthesisUtterance(speakable(text)),
    v = pickVoice();
  if (v) {
    u.voice = v;
    u.lang = v.lang;
  } else u.lang = 'en-GB';
  u.rate = 1.0;
  var finished = false;
  u.onend = u.onerror = function () {
    if (finished || token !== SPEAK.token) return;
    finished = true;
    SPEAK.ref = null;
    refreshSpeakButtons();
    if (done) setTimeout(done, 250);
  };
  SPEAK.ref = ref;
  refreshSpeakButtons();
  speechSynthesis.speak(u);
}
function unlockSpeech(force) {
  // iPhone only lets a page speak after a tap: start a silent line during the tap
  if ((!force && !coachSpeakOn() && !CONV.on) || !speechOk()) return;
  try {
    if (!speechSynthesis.speaking && !speechSynthesis.pending) {
      var u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  } catch (e) {}
}
function speakBtn(ref) {
  var on = SPEAK.ref === ref;
  return (
    '<button type="button" class="speak-btn' +
    (on ? ' on' : '') +
    '" data-coach-speak="' +
    ref +
    '" aria-label="' +
    (on ? 'Stop reading' : 'Read aloud') +
    '">' +
    (on ? '■ Stop' : '🔊 Listen') +
    '</button>'
  );
}
function refreshSpeakButtons() {
  document.querySelectorAll('[data-coach-speak]').forEach(function (b) {
    var on = SPEAK.ref === b.dataset.coachSpeak;
    b.classList.toggle('on', on);
    b.textContent = on ? '■ Stop' : '🔊 Listen';
    b.setAttribute('aria-label', on ? 'Stop reading' : 'Read aloud');
  });
}
if (speechOk() && speechSynthesis.onvoiceschanged !== undefined) speechSynthesis.onvoiceschanged = function () {};
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-coach-speak]');
  if (!b) return;
  var ref = b.dataset.coachSpeak;
  if (SPEAK.ref === ref) {
    stopSpeaking();
    return;
  }
  var text = ref === 'c' ? (coachDoc('checkin') || {}).text : (chatMessages()[+ref.slice(1)] || {}).text;
  if (text) speak(text, ref);
});

// ---- talk mode: speak to the coach, it answers aloud, then listens again ----
var CONV = {on: false, listening: false, rec: null, heard: '', status: ''};
function recCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}
function setConvStatus(t) {
  CONV.status = t;
  var el = $('conv-status');
  if (el) {
    el.textContent = t;
    el.hidden = !t;
  }
  var b = $('coach-talk');
  if (b) {
    b.classList.toggle('on', CONV.on);
    b.textContent = CONV.on ? '■ End' : '🎙 Talk';
    $('conv-reply').hidden = !CONV.on;
  }
}
function startConversation() {
  var R = recCtor();
  if (!R) {
    showToast('Talking isn’t supported here. Tap the message box and use the 🎤 on your keyboard instead.');
    return;
  }
  CONV.on = true;
  unlockSpeech(true);
  openCoach();
  listen();
}
function endConversation() {
  CONV.on = false;
  stopListening();
  stopSpeaking();
  setConvStatus('');
}
function stopListening() {
  var r = CONV.rec;
  CONV.rec = null;
  CONV.listening = false;
  clearTimeout(CONV.watch);
  if (r) {
    r.onresult = r.onerror = r.onend = null;
    try {
      r.abort();
    } catch (e) {}
  }
}
function listen() {
  var R = recCtor();
  if (!R || !CONV.on || COACH.busy || CONV.listening) return;
  if ((CONV.fails || 0) >= 2) {
    setConvStatus('Use the 🎤 on your keyboard to speak, then Send. Replies are read aloud.');
    return;
  }
  stopSpeaking();
  stopListening();
  var rec = new R();
  CONV.rec = rec;
  CONV.heard = '';
  CONV.listening = true;
  // if the phone never reports back (seen in home-screen apps), give up after 12 s so nothing hangs
  CONV.watch = setTimeout(function () {
    if (CONV.rec !== rec) return;
    var said = (CONV.heard || '').trim();
    stopListening();
    if (said && CONV.on) {
      if ($('coach-input')) $('coach-input').value = '';
      setConvStatus('Thinking…');
      sendToCoach('chat', said);
    } else {
      CONV.fails = (CONV.fails || 0) + 1;
      setConvStatus(
        CONV.fails >= 2
          ? 'Voice input isn’t working here. Use the 🎤 on your keyboard instead; replies will still be read aloud.'
          : 'Didn’t catch that. Tap 🎙 Reply to try again.'
      );
    }
  }, 12000);
  rec.lang = 'en-GB';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  rec.onresult = function (ev) {
    if (CONV.rec !== rec) return;
    var t = '';
    for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
    CONV.heard = t;
    if ($('coach-input')) $('coach-input').value = t;
    setConvStatus('Listening… “' + t + '”');
  };
  rec.onerror = function (ev) {
    if (CONV.rec !== rec) return;
    CONV.listening = false;
    clearTimeout(CONV.watch);
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      endConversation();
      showToast('Allow the microphone and Speech Recognition for Safari in iPhone Settings, then try again.');
    } else if (ev.error === 'no-speech') setConvStatus('Didn’t hear anything. Tap 🎙 Reply to speak.');
  };
  rec.onend = function () {
    if (CONV.rec !== rec) return;
    CONV.rec = null;
    CONV.listening = false;
    clearTimeout(CONV.watch);
    var said = (CONV.heard || '').trim();
    if (said) CONV.fails = 0;
    if (!CONV.on) return;
    if (/^(stop|end|goodbye|bye|that's all|thats all|thank you that's all)\.?$/i.test(said)) {
      endConversation();
      showToast('Conversation ended.');
      return;
    }
    if (said) {
      if ($('coach-input')) $('coach-input').value = '';
      setConvStatus('Thinking…');
      sendToCoach('chat', said);
    } else if (!CONV.status || /^Listening/.test(CONV.status)) setConvStatus('Tap 🎙 Reply to speak.');
  };
  setConvStatus('Listening… speak now');
  setTimeout(function () {
    if (CONV.rec !== rec) return;
    try {
      rec.start();
    } catch (e) {
      stopListening();
      setConvStatus('Tap 🎙 Reply to speak.');
    }
  }, 0);
}
function afterCoachReply(text, ref) {
  if (CONV.on) {
    setConvStatus('Speaking… (tap ■ End to finish)');
    speak(text, ref, function () {
      if (CONV.on) {
        setConvStatus('');
        listen();
      }
    });
  } else if (coachSpeakOn()) speak(text, ref);
}
document.addEventListener('click', function (e) {
  if (e.target.closest('#coach-talk')) {
    if (CONV.on) endConversation();
    else startConversation();
    return;
  }
  if (e.target.closest('#conv-reply')) {
    if (!CONV.on) {
      CONV.on = true;
      unlockSpeech(true);
    }
    CONV.fails = Math.min(CONV.fails || 0, 1);
    stopListening();
    listen();
    return;
  }
  if (e.target.closest('[data-coach-talk]')) {
    startConversation();
  }
});
