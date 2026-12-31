/* Momentum tests · sync.js: the data layer (db.js) on its own, with made-up accounts, a pretend phone store that can
   fill up, and a pretend server that, like the real one, only lets the signed-in person touch their own rows. No
   browser and no network. A "restart" is a new copy of db.js over the same store. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DB_JS = fs.readFileSync(path.resolve(__dirname, '..', 'db.js'), 'utf8');
const A = {id: 'user-a', email: 'a@example.com'};
const B = {id: 'user-b', email: 'b@example.com'};
const settle = () => new Promise(r => setTimeout(r, 5));

/* The phone's storage, shared by every tab. `step` (if set) is called before each use of it, so a test can have
   another tab act at exactly that moment; each stored value is announced to the tabs, as the browser does. */
function makePhone() {
  const kept = new Map();
  const step = () => phone.step && phone.step();
  const phone = {
    full: false, // true: nothing new can be stored, as when the quota is used up
    tabs: [],
    locks: makeLocks(),
    get length() {
      step();
      return kept.size;
    },
    key(i) {
      step();
      return [...kept.keys()][i] ?? null;
    },
    getItem(k) {
      step();
      return kept.has(k) ? kept.get(k) : null;
    },
    setItem(k, v) {
      step();
      if (this.full) throw new Error('QuotaExceededError');
      kept.set(k, String(v));
      phone.tabs.forEach(tell => setTimeout(() => tell({key: k, newValue: String(v)}), 0));
    },
    removeItem(k) {
      step();
      kept.delete(k);
    },
    // a new key ahead of the rest: a browser may keep them in any order
    addFirst(k, v) {
      const rest = [...kept];
      kept.clear();
      [[k, v], ...rest].forEach(([key, value]) => kept.set(key, value));
    }
  };
  return phone;
}

/* navigator.locks: one holder of a name at a time, the rest wait their turn. */
function makeLocks() {
  const last = {};
  return {
    request: (name, work) => {
      const mine = (last[name] || Promise.resolve()).then(work);
      last[name] = mine.catch(() => {});
      return mine;
    }
  };
}

/* The server. `who` is whose sign-in the library holds; like the real library, a request uses it unless it was given
   an Authorization header, and each one is noted in `asked`. With `open` on, it lets
   anyone fetch any row, as if its rules were missing. With `hold` on, each request waits in `waiting`: it is
   carried out when the test calls run(), and the app hears back when it calls answer(). */
function makeServer() {
  const s = {rows: new Map(), who: null, hold: false, waiting: [], writes: [], asked: []};
  const key = r => [r.user_id, r.col, r.id].join('/');
  // sent only when it's waited for, as the library does
  const request = (kind, act, ids) => {
    let given;
    const r = {
      setHeader: (name, value) => ((given = value), r),
      then: (yes, no) => send(kind, act, ids, given).then(yes, no)
    };
    return r;
  };
  const send = (kind, act, ids, given) => {
    const who = given ? given.replace('Bearer key-', '') : s.who;
    const work = () => act(who);
    s.asked.push(kind + ' as ' + who);
    if (!s.hold) return Promise.resolve(work());
    return new Promise((done, fail) => {
      let result;
      s.waiting.push({
        kind,
        ids,
        run: () => (result = work()),
        answer: () => done(result || work()),
        ignore: () => done({error: null}),
        fail: () => fail(new Error('Failed to fetch'))
      });
    });
  };
  s.table = () => {
    let given, only;
    const q = {
      select: () => q,
      eq: (col, id) => ((only = id), q),
      order: () => q,
      setHeader: (name, value) => ((given = value), q),
      range: (from, to) =>
        request('fetch', who => ({
          error: null,
          data: [...s.rows.values()]
            .filter(r => (s.open || r.user_id === who) && (!only || r.user_id === only))
            .slice(from, to + 1)
        })).setHeader('Authorization', given),
      upsert: rows =>
        request(
          'save',
          who => {
            if (rows.some(r => r.user_id !== who)) return {error: {message: 'row-level security'}};
            rows.forEach(r => {
              s.rows.set(key(r), JSON.parse(JSON.stringify(r)));
              s.writes.push(key(r));
            });
            return {error: null};
          },
          rows.map(r => r.id)
        ),
      delete: () => ({
        match: m =>
          request('delete', who => {
            [...s.rows.values()]
              .filter(r => r.user_id === who && Object.keys(m).every(k => r[k] === m[k]))
              .forEach(r => s.rows.delete(key(r)));
            return {error: null};
          })
      })
    };
    return q;
  };
  s.has = (user, id) => s.rows.has([user.id, 'food', id].join('/'));
  s.next = kind =>
    s.waiting.splice(
      s.waiting.findIndex(w => w.kind === kind),
      1
    )[0];
  return s;
}

/* db.js started on a phone, in a tab of its own; `clock` (optional) fixes the time in ms, `tabs` gives it news of
   what other tabs store, and `locks: false` makes it an old browser without them. */
const phoneOf = new WeakMap(); // which phone a tab is on
function start(phone, server, {clock, tabs, locks = true} = {}) {
  const heard = {};
  const on = (name, fn) => (heard[name] = fn);
  const FixedDate = class extends Date {
    constructor(...a) {
      super(...(a.length ? a : [FixedDate.now()]));
    }
    static now() {
      return clock || Date.now();
    }
  };
  const box = {
    localStorage: phone,
    navigator: {onLine: true, locks: locks ? phone.locks : undefined},
    console,
    Date: FixedDate,
    document: {addEventListener: on, visibilityState: 'visible'},
    addEventListener: on,
    MOMENTUM_CONFIG: {supabaseUrl: 'https://made-up', supabaseAnonKey: 'made-up'},
    supabase: {
      createClient: () => ({
        from: server.table,
        auth: {
          getSession: async () => {
            if (server.reading) await server.reading();
            if (server.authError) return {data: {session: null}, error: server.authError};
            const mine = {data: {session: server.who && {user: {id: server.who}, access_token: 'key-' + server.who}}};
            if (server.swap) server.who = server.swap; // the sign-in changes just after it was read
            return mine;
          }
        }
      })
    }
  };
  box.window = box;
  vm.runInNewContext(DB_JS, box);
  if (tabs) phone.tabs.push(e => heard.storage && heard.storage(e));
  const store = box.MomentumStore;
  store.init();
  const app = {
    store,
    db: box.MomentumDB,
    online(yes) {
      box.navigator.onLine = yes;
      heard[yes ? 'online' : 'offline']();
    },
    // as main.js does it
    signIn(user) {
      server.who = user.id;
      store.user = user;
      store.loadCache();
      return store.pull();
    },
    signOut() {
      server.who = null;
      store.user = null;
    },
    log: (id, calories = 1) => box.MomentumDB.doc('food/' + id).set({date: '2026-12-04', calories}),
    shows: id => !!(store.cache.food || {})[id],
    hide() {
      box.document.visibilityState = 'hidden';
      heard.visibilitychange();
    }
  };
  phoneOf.set(app, phone);
  return app;
}

/* Logs an entry and returns its save, still on its way (its undo history may go in a save of its own first). */
async function saveInFlight(app, server, id, calories) {
  server.hold = true;
  app.log(id, calories);
  await settle(); // its turn to send comes a moment later when tabs share
  let save = server.next('save');
  if (!save.ids.includes(id)) {
    save.answer();
    await settle();
    save = server.next('save');
  }
  return save;
}

module.exports = (test, check) => {
  test('sync MO-DL01-RESIDUAL-DURABILITY: full and offline is never called saved, and is stored or sent as soon as it can be', async () => {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    app.online(false);
    phone.full = true;
    await app.log('one');
    const s = app.store;
    check(
      s.unsaved() === 1 && s.status === 'error' && /1 change isn’t saved yet/.test(s.statusMsg),
      'says one change isn’t saved, not “waiting”',
      [s.unsaved(), s.status, s.statusMsg]
    );
    phone.full = false;
    await s.flush(); // still offline, but there is room again
    check(
      s.unsaved() === 0 && s.status === 'offline',
      'once there’s room it is stored, and only then “waiting”',
      s.status
    );
    const again = start(phone, server);
    again.online(false);
    await again.signIn(A);
    check(again.shows('one') && again.store.queue().length === 2, 'after a restart, still offline: shown and queued');
    again.online(true);
    await settle();
    check(server.has(A, 'one') && !again.store.queue().length, 'online: sent');
    // no room at any point, but online: sent from memory
    phone.full = true;
    await again.log('two');
    await settle();
    check(server.has(A, 'two') && !again.store.unsaved() && again.store.status === 'synced', 'full but online: sent');
  });

  test('sync MO-DL01-V3-RESTART-LOSS: with no room at all a restart does lose the change, so it must say so and be recoverable first', async () => {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    app.online(false);
    phone.full = true;
    await app.log('one');
    const s = app.store;
    check(
      s.unsaved() === 1 &&
        s.status === 'error' &&
        /isn’t saved yet/.test(s.statusMsg) &&
        /Back up data/.test(s.statusMsg),
      'before closing: says it isn’t saved, and how to keep a copy',
      s.statusMsg
    );
    const backup = JSON.parse(JSON.stringify(s.exportAll()));
    const again = start(phone, server);
    again.online(false);
    await again.signIn(A);
    // not a pass for durability: this records the known loss, so nobody mistakes it for fixed
    check(!again.shows('one') && !again.store.queue().length, 'KNOWN LOSS, still open: after a restart it is gone');
    phone.full = false;
    await again.store.importAll(backup);
    again.online(true);
    await settle();
    check(again.shows('one') && server.has(A, 'one'), 'the backup brings it back, and it is sent');
  });

  test('sync MO-DEL-X003/X004: a backup can’t carry an unsaved deletion, and the warning says so', async () => {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    await app.log('bin');
    await settle();
    app.online(false);
    phone.full = true;
    await app.db.doc('food/bin').delete();
    await app.log('new');
    const msg = app.store.statusMsg;
    check(
      app.store.unsaved() === 2 && /keeps entries, not deletions/.test(msg) && /only for this account/.test(msg),
      'the warning: entries are kept, deletions aren’t, and whose it is',
      msg
    );
    const backup = JSON.parse(JSON.stringify(app.store.exportAll()));
    check(
      backup.docs.food.new && !backup.docs.food.bin && !backup.deletes,
      'the backup has the new entry, no deletion'
    );
    phone.full = false;
    const again = start(phone, server);
    await again.signIn(A);
    await again.store.importAll(backup);
    await settle();
    // not a pass for deletions: this records the known gap the warning is about
    check(
      server.has(A, 'new') && server.has(A, 'bin'),
      'KNOWN GAP, still open: the entry is back, the deletion is not'
    );
    backup.deletes = {food: ['bin']};
    await again.store.importAll(backup);
    await settle();
    check(!server.has(A, 'bin'), 'X005/X006 control: a backup that did list the deletion would carry it');
  });

  test('sync DL-04: when only the big copy doesn’t fit, a restart still shows and sends the change', async () => {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    app.online(false);
    const set = phone.setItem;
    phone.setItem = function (k, v) {
      if (/^mc-cache/.test(k)) throw new Error('QuotaExceededError');
      set.call(this, k, v);
    };
    await app.log('one');
    check(app.store.unsaved() === 0 && app.store.status === 'offline', 'stored and waiting', app.store.status);
    const again = start(phone, server);
    again.online(false);
    await again.signIn(A);
    check(again.shows('one'), 'shown after an offline restart');
  });

  test('sync MO-DL03-CANDIDATE: A’s unsent changes are never shown to B or sent as B, and go when A is back', async () => {
    for (const restart of [false, true]) {
      const phone = makePhone(),
        server = makeServer();
      let app = start(phone, server);
      const next = () => restart && (app = start(phone, server));
      const how = restart ? ' (app restarted between)' : ' (same page)';
      await app.signIn(A);
      app.online(false);
      await app.log('a1');
      app.signOut();
      next();
      app.online(false);
      await app.signIn(B);
      check(!app.shows('a1') && !app.store.queue().length, 'B offline: A’s entry not shown or queued' + how);
      await app.log('b1');
      app.online(true);
      await app.store.pull();
      await settle();
      check(
        !app.shows('a1') && !server.has(B, 'a1') && !server.has(A, 'a1') && server.has(B, 'b1'),
        'B online: only B’s own entry is sent' + how,
        server.writes
      );
      app.signOut();
      next();
      await app.signIn(A);
      await settle();
      check(
        app.shows('a1') && !app.shows('b1') && server.has(A, 'a1') && !server.has(A, 'b1'),
        'back as A: A’s entry is shown and sent, B’s isn’t there' + how,
        server.writes
      );
    }
  });

  test('sync DL-05: changes made while signed out are refused', async () => {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    app.signOut();
    const refused = await app.log('late').then(
      () => false,
      () => true
    );
    await app.signIn(B);
    check(refused && !app.shows('late') && !server.has(B, 'late'), 'refused, and not there for the next person');
  });

  test('sync DL-06: signing out while a save, delete or fetch is on its way', async () => {
    // save: the server took it, but the answer arrives after B has signed in
    let phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    const save = await saveInFlight(app, server, 'a1');
    save.run();
    app.signOut();
    server.hold = false;
    await app.signIn(B);
    await app.log('b1');
    await settle();
    check(server.has(B, 'b1'), 'B isn’t held up by A’s unfinished save');
    const before = app.store.status;
    save.answer();
    await settle();
    check(app.store.status === before && !app.shows('a1'), 'A’s late answer changes nothing for B');
    app.signOut();
    await app.signIn(A);
    await settle();
    check(server.has(A, 'a1') && !app.store.queue().length, 'back as A: sent again harmlessly, and the queue empties');

    // save failing after sign-out, with A already signed in again: retried
    const lost = await saveInFlight(app, server, 'a2');
    app.signOut();
    server.hold = false;
    await app.signIn(A);
    lost.fail();
    await settle();
    check(server.has(A, 'a2') && !app.store.queue().length, 'A → out → A with a failed save: sent on the retry');

    // delete: must not touch B's row of the same name, and must still reach A's
    await app.log('same');
    await settle();
    app.signOut();
    await app.signIn(B);
    await app.log('same');
    await settle();
    app.signOut();
    await app.signIn(A);
    server.hold = true;
    app.log('other'); // a save first, so the delete waits behind it
    await settle();
    const first = server.next('save');
    app.db.doc('food/same').delete();
    app.db.doc('food/other').delete();
    app.signOut();
    server.hold = false;
    await app.signIn(B);
    first.answer();
    await settle();
    check(server.has(B, 'same') && server.has(A, 'same'), 'A’s delete isn’t carried out while B is signed in');
    app.signOut();
    await app.signIn(A);
    await settle();
    check(!server.has(A, 'same') && server.has(B, 'same'), 'back as A: A’s goes, B’s stays');
    server.hold = true;
    await app.db.doc('food/a1').delete();
    await settle();
    const change = server.next('save'); // its undo history goes first
    change.answer();
    await settle();
    const gone = server.next('delete');
    app.signOut();
    gone.ignore(); // the server says fine, but nothing was deleted
    await settle();
    server.hold = false;
    await app.signIn(A);
    await settle();
    check(!server.has(A, 'a1'), 'a delete the server ignored after sign-out is tried again');

    // fetch: A's rows arrive after B has signed in
    server.hold = true;
    app.store.pull();
    await settle(); // whose sign-in it is gets checked first
    const fetch = server.next('fetch');
    fetch.run();
    app.signOut();
    server.hold = false;
    await app.signIn(B);
    fetch.answer();
    await settle();
    check(
      !app.shows('a2') && app.shows('b1'),
      'A’s fetch arriving late isn’t shown to B, or saved on the phone as B’s'
    );
    const again = start(phone, server);
    again.online(false);
    await again.signIn(B);
    check(!again.shows('a2'), 'nor after a restart');
  });

  test('sync DL-07: two edits to one entry in the same millisecond both count', async () => {
    const server = makeServer(),
      app = start(makePhone(), server, {clock: Date.parse('2026-12-04T11:00:00Z')});
    await app.signIn(A);
    const first = await saveInFlight(app, server, 'one', 100);
    app.log('one', 200);
    server.hold = false;
    first.answer();
    await settle();
    const row = server.rows.get('user-a/food/one');
    check(
      row && row.data.calories === 200 && !app.store.queue().length,
      'the second edit is sent too',
      row && row.data
    );
  });

  test('sync DL-08: with two fetches at once, an older answer arriving last doesn’t win', async () => {
    const server = makeServer(),
      app = start(makePhone(), server);
    await app.signIn(A);
    server.hold = true;
    const pulls = [app.store.pull()];
    await settle(); // whose sign-in it is gets checked first
    const older = server.next('fetch');
    older.run();
    await settle();
    server.rows.set('user-a/food/ride', {user_id: 'user-a', col: 'food', id: 'ride', data: {calories: 1}}); // another phone
    pulls.push(app.store.pull());
    await settle();
    const newer = server.next('fetch');
    newer.answer();
    await pulls[1];
    older.answer();
    await pulls[0];
    check(app.shows('ride'), 'the newer copy stays');
  });

  test('sync MO-DL03-LEGACY: the old shared queue is kept apart until claimed', async () => {
    const phone = makePhone(),
      server = makeServer();
    const op = (id, data) => ({col: 'food', id, data, at: '2026-12-01T08:00:00.000Z'});
    phone.setItem('mc-queue', JSON.stringify([op('old', {calories: 1}), op('gone', null)]));
    server.rows.set('user-a/food/gone', {user_id: 'user-a', col: 'food', id: 'gone', data: {calories: 1}});
    let app = start(phone, server);
    await app.signIn(B);
    await settle();
    check(
      !app.shows('old') && !server.writes.length && app.store.oldChanges() === 2,
      'B: not shown, not sent, still there',
      server.writes
    );
    app = start(phone, server);
    app.online(false);
    await app.signIn(A);
    phone.full = true;
    check(app.store.claimOldQueue() === false && phone.getItem('mc-queue'), 'claimed with no room: the old copy stays');
    phone.full = false;
    check(app.store.claimOldQueue() === true && !phone.getItem('mc-queue'), 'claimed with room: moved to A’s queue');
    app.online(true);
    await settle();
    check(server.has(A, 'old') && !server.has(A, 'gone') && !server.has(B, 'old'), 'then sent as A', server.writes);
  });

  test('sync DL-09: ordinary use: offline adds, edits and deletes all arrive once back online', async () => {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    await app.signIn(A);
    await app.log('keep');
    await app.log('bin');
    await settle();
    app.online(false);
    for (let i = 0; i < 150; i++) app.log('n' + i); // with their undo history, more than one batch of 200
    app.log('keep', 5);
    app.db.doc('food/bin').delete();
    check(app.store.status === 'offline', 'offline: waiting', app.store.status);
    app.online(true);
    await settle();
    const sent = [...Array(150).keys()].every(i => server.has(A, 'n' + i));
    check(
      sent && !server.has(A, 'bin') && server.rows.get('user-a/food/keep').data.calories === 5,
      'all 150 adds, the edit and the delete arrive'
    );
    check(app.store.status === 'synced' && !app.store.queue().length, 'nothing left waiting');
  });

  /* Runs `act` in one tab over and over, each time with `other` (in the other tab) cutting in one storage step later,
     until every step has been tried. `check1` returns what is wrong, or nothing. */
  async function everyMoment(setUp, act, other, check1) {
    const wrong = [];
    let at = 0;
    for (let reached = true; reached; at++) {
      const phone = makePhone(),
        server = makeServer(),
        one = start(phone, server, {tabs: true}),
        two = start(phone, server, {tabs: true});
      await one.signIn(A);
      await two.signIn(A);
      await setUp(one, two, server);
      let n = 0;
      reached = false;
      phone.step = () => {
        if (n++ !== at) return;
        phone.step = null;
        reached = true;
        other(two);
      };
      const acting = act(one, server);
      await acting;
      await settle();
      phone.step = null;
      const problem = reached && (await check1(phone, server, one, two));
      if (problem) wrong.push([at, problem]);
    }
    return {moments: at - 1, wrong};
  }
  const offline = async (one, two) => {
    one.online(false);
    two.online(false);
  };
  const reopen = async (phone, server, isOnline) => {
    const app = start(phone, server);
    app.online(isOnline);
    await app.signIn(A);
    await settle();
    return app;
  };

  test('sync MO-DL11-V2-SAME-ACCOUNT-TABS: two tabs saving at once, offline, never lose either change', async () => {
    let r = await everyMoment(
      offline,
      one => one.log('tab1-entry'),
      two => two.log('tab2-entry'),
      async (phone, server) => {
        const app = await reopen(phone, server, false);
        const queued = app.store.queue().filter(o => o.col === 'food').length;
        const shown = app.shows('tab1-entry') && app.shows('tab2-entry');
        app.online(true);
        await settle();
        const sent = server.has(A, 'tab1-entry') && server.has(A, 'tab2-entry');
        return queued === 2 && shown && sent ? null : {queued, shown, sent};
      }
    );
    check(
      r.moments > 5 && !r.wrong.length,
      `different entries: both kept, shown and sent, at all ${r.moments} moments`,
      r.wrong
    );

    r = await everyMoment(
      offline,
      one => one.log('same', 1),
      two => two.log('same', 2),
      async (phone, server) => {
        const app = await reopen(phone, server, false);
        const kept = app.store.queue().filter(o => o.id === 'same');
        const before = kept.length === 1 && kept[0].data.calories;
        app.online(true);
        await settle();
        const row = server.rows.get('user-a/food/same');
        return row && row.data.calories === before && !app.store.stored(app.store.account()).length
          ? null
          : {before, row};
      }
    );
    check(
      r.moments > 5 && !r.wrong.length,
      `the same entry: one edit wins, here and in the cloud, at all ${r.moments} moments`,
      r.wrong
    );

    // tab 1's save is accepted, and while it clears up its queue tab 2 edits the same entry
    let save;
    r = await everyMoment(
      async (one, two, server) => {
        save = await saveInFlight(one, server, 'same', 1);
        server.hold = false;
      },
      async () => {
        save.answer();
        await settle();
      },
      two => two.log('same', 2),
      async (phone, server) => {
        await settle();
        const row = server.rows.get('user-a/food/same');
        return row && row.data.calories === 2 ? null : row;
      }
    );
    check(
      r.moments > 2 && !r.wrong.length,
      `an edit while the other tab clears what it sent still goes, at all ${r.moments} moments`,
      r.wrong
    );
  });

  test('sync DL-12: two tabs sending: an older save never lands after a newer one', async () => {
    const phone = makePhone(),
      server = makeServer(),
      one = start(phone, server, {tabs: true}),
      two = start(phone, server, {tabs: true});
    await one.signIn(A);
    await two.signIn(A);
    const older = await saveInFlight(one, server, 'same', 1);
    server.hold = false;
    two.log('same', 2);
    await settle();
    check(!server.has(A, 'same'), 'the second tab waits for the first');
    older.answer(); // carried out only now
    await settle();
    const row = server.rows.get('user-a/food/same');
    check(row.data.calories === 2 && two.store.status === 'synced', 'then the newer edit is what the cloud has', row);
    check(one.store.cache.food.same.calories === 2, 'and what the first tab shows');
  });

  test('sync MO-DL12-V3-NO-WEBLOCKS: without the browser’s locks nothing is sent until the person says this is the only tab', async () => {
    const phone = makePhone(),
      server = makeServer(),
      one = start(phone, server, {tabs: true, locks: false}),
      two = start(phone, server, {tabs: true, locks: false});
    await one.signIn(A);
    await two.signIn(A);
    await one.log('same', 1);
    await two.log('same', 2);
    await settle();
    const s = two.store;
    check(
      !server.writes.length && s.queue().some(o => o.id === 'same') && !s.unsaved(),
      'neither tab sends; the change stays stored',
      server.writes
    );
    check(
      s.status === 'error' && /^Stored on this phone, but not sent yet/.test(s.statusMsg),
      'and it says so',
      s.statusMsg
    );
    s.onlyTab = true;
    await s.pull();
    await settle();
    const calories = () => (server.rows.get('user-a/food/same') || {data: {}}).data.calories;
    check(calories() === 2 && s.status === 'synced', 'once confirmed: the newer edit is sent', calories());
    await one.log('same', 3);
    await settle();
    await two.log('other');
    await settle();
    check(!s.onlyTab && calories() === 2 && !server.has(A, 'other'), 'another tab turns up: it stops sending again');
    s.onlyTab = true;
    two.hide();
    check(!s.onlyTab, 'and after being hidden it needs confirming again');
    s.onlyTab = true;
    two.signOut();
    check(!s.onlyTab, 'or after signing out');
    const app = await reopen(phone, server, true); // a browser with locks
    check(
      calories() === 3 && server.has(A, 'other') && !app.store.queue().length,
      'an updated browser sends what was waiting'
    );
  });

  test('sync MO-DL14-V3-ENUMERATION: keys removed or added by another tab mid-scan never stop a save or hide a change', async () => {
    const food = app =>
      app.store
        .queue()
        .filter(o => o.col === 'food')
        .map(o => o.id)
        .sort()
        .join();
    // each stored key in turn is removed at each moment of a fresh save
    const wrong = [];
    let tried = 0;
    for (let which = 0; which < 4; which++) {
      const r = await everyMoment(
        async (one, two) => {
          await offline(one, two);
          await one.log('q1');
          await one.log('q2');
        },
        one => one.log('fresh'),
        two => {
          const op = two.store.stored(two.store.account())[which];
          phoneOf.get(two).removeItem(two.store.opKey(two.store.account(), op));
        },
        async (phone, server) => {
          const got = food(await reopen(phone, server, false));
          const want = ['fresh,q1,q2', 'fresh,q2', 'fresh,q1'];
          return want.includes(got) ? null : got;
        }
      );
      tried += r.moments;
      wrong.push(...r.wrong);
    }
    check(
      tried > 40 && !wrong.length,
      `MO-DL14-V3-SAVE-DURING-REMOVAL: the fresh save is always stored (${tried} cases)`,
      wrong
    );

    // the first key goes while the list is being read: the rest shift down one, and none may be skipped
    const r = {tried: 0, wrong: []};
    for (const change of ['removed', 'added']) {
      for (let at = 0, reached = true; reached; at++) {
        const phone = makePhone();
        phone.setItem('another', '1');
        const app = start(phone, makeServer());
        app.online(false);
        await app.signIn(A);
        for (const id of ['q1', 'q2', 'q3']) await app.log(id);
        let n = 0;
        reached = false;
        phone.step = () => {
          if (n++ !== at) return;
          phone.step = null;
          reached = true;
          if (change === 'removed') phone.removeItem('another');
          else phone.addFirst('another2', '1');
        };
        let got;
        try {
          got = food(app);
        } catch (e) {
          got = e.message;
        }
        phone.step = null;
        r.tried++;
        if (got !== 'q1,q2,q3') r.wrong.push([change, at, got]);
      }
    }
    check(
      !r.wrong.length,
      `MO-DL14-V3-ENUMERATION-NULL-KEY: every waiting change is found (${r.tried} cases)`,
      r.wrong
    );
  });

  test('sync DL-13: two tabs changing different parts of one record keep both', async () => {
    const phone = makePhone(),
      server = makeServer(),
      one = start(phone, server, {tabs: true}),
      two = start(phone, server, {tabs: true});
    await one.signIn(A);
    await two.signIn(A);
    await offline(one, two);
    one.db.doc('goals/current').update({targetWeight: 75});
    two.db.doc('goals/current').update({units: 'lb'}); // before any news of the first
    const app = await reopen(phone, server, true);
    const g = server.rows.get('user-a/goals/current').data;
    check(
      g.targetWeight === 75 && g.units === 'lb' && app.store.cache.goals.current.units === 'lb',
      'both parts kept',
      g
    );
  });

  /* ---------- another tab signs in as someone else, and this page hasn't been told yet ---------- */
  // a phone showing A's data with one entry of each account's in the cloud
  async function twoAccounts() {
    const phone = makePhone(),
      server = makeServer(),
      app = start(phone, server);
    for (const [who, text] of [
      [A, 'A only'],
      [B, 'B only']
    ])
      server.rows.set(who.id + '/coach/chat', {user_id: who.id, col: 'coach', id: 'chat', data: {text}});
    server.rows.set('user-a/food/old', {user_id: 'user-a', col: 'food', id: 'old', data: {calories: 1}});
    await app.signIn(A);
    server.asked = [];
    const kept = () => phone.getItem('mc-cache-user-a') || '';
    return {phone, server, app, s: app.store, kept};
  }
  const chat = s => ((s.cache.coach || {}).chat || {}).text;

  test('sync SY-09: nothing is fetched with another account’s sign-in, or with none', async () => {
    for (const [who, authError, status] of [
      ['user-b', null, 'error'],
      [null, null, 'error'],
      [null, {message: 'Failed to fetch'}, 'offline']
    ]) {
      const {server, app, s, kept} = await twoAccounts();
      const before = kept(),
        name = authError ? 'sign-in can’t be renewed offline' : who ? 'B’s sign-in' : 'no sign-in';
      server.who = who;
      server.authError = authError;
      await s.pull();
      check(!server.asked.length, name + ': nothing asked for', server.asked);
      check(
        chat(s) === 'A only' && app.shows('old') && kept() === before && s.status === status,
        name + ': A’s data stays on screen and on the phone, and it isn’t called synced',
        [chat(s), s.status, s.statusMsg]
      );
      server.who = 'user-a';
      server.authError = null;
      await s.pull();
      check(s.status === 'synced' && chat(s) === 'A only', name + ': A again, synced as usual', s.status);
    }
  });

  test('sync SY-09: a change made meanwhile waits, and goes once A’s sign-in is back', async () => {
    const {phone, server, app, s} = await twoAccounts();
    server.who = 'user-b';
    await app.log('new');
    await app.db.doc('food/old').delete();
    await settle();
    check(
      !server.asked.length && s.status === 'error' && /sign-in couldn’t be confirmed/.test(s.statusMsg),
      'nothing sent, and it says so',
      [server.asked, s.status, s.statusMsg]
    );
    const again = start(phone, server);
    again.store.user = A;
    const waiting = again.store.queue().map(o => o.id);
    check(waiting.includes('new') && waiting.includes('old'), 'both still waiting after a restart', waiting);
    server.who = 'user-a';
    await s.flush();
    await settle();
    check(
      server.has(A, 'new') && !server.has(A, 'old') && !server.has(B, 'new') && !s.queue().length,
      'then both are sent, to A only',
      [...server.rows.keys()]
    );
    check(server.asked.length && server.asked.every(x => / as user-a$/.test(x)), 'all as A', server.asked);
  });

  test('sync SY-09: the sign-in changing part-way through', async () => {
    // between saving and deleting
    let {server, app, s} = await twoAccounts();
    const save = await saveInFlight(app, server, 'new');
    server.hold = false;
    await app.db.doc('food/old').delete();
    save.answer();
    server.who = 'user-b';
    await settle();
    check(server.has(A, 'old') && s.queue().some(o => o.id === 'old'), 'the delete wasn’t sent, and waits');
    check(
      server.asked.every(x => / as user-a$/.test(x)),
      'nothing went as B',
      server.asked
    );
    // one send holds a save and a delete: the save is accepted, then the sign-in changes
    ({server, app, s} = await twoAccounts());
    app.online(false);
    await app.log('new');
    await app.db.doc('food/old').delete();
    server.hold = true;
    app.online(true);
    await settle();
    const both = server.next('save');
    server.who = 'user-b';
    server.hold = false;
    both.answer();
    await settle();
    check(server.has(A, 'old') && s.queue().length >= 2, 'the whole send waits to go again', s.queue());
    server.who = 'user-a';
    await s.flush();
    await settle();
    check(server.has(A, 'new') && !server.has(A, 'old') && !s.queue().length, 'and then does');
    // between two pages of a fetch
    ({server, app, s} = await twoAccounts());
    for (let i = 0; i < 1500; i++)
      for (const u of ['user-a', 'user-b'])
        server.rows.set(u + '/food/x' + i, {user_id: u, col: 'food', id: 'x' + i, data: {of: u}});
    server.hold = true;
    const pull = s.pull();
    await settle();
    const first = server.next('fetch');
    server.who = 'user-b';
    server.hold = false;
    first.answer();
    await pull;
    check(chat(s) === 'A only' && !app.shows('x1') && s.status === 'error', 'half a fetch is not shown', s.status);
    server.who = 'user-a';
    await s.pull();
    const all = Object.values(s.cache.food);
    check(all.length === 1501 && !all.some(d => d.of === 'user-b'), 'A again: every page, all A’s', all.length);
    // the moment after the check, and while it is being checked
    ({server, app, s} = await twoAccounts());
    server.hold = true;
    const p = s.pull();
    await settle();
    server.who = 'user-b';
    server.next('fetch').answer();
    await p;
    check(chat(s) === 'A only' && server.asked.join() === 'fetch as user-a', 'sent with the one that was checked');
    ({server, app, s} = await twoAccounts());
    let read;
    server.reading = () => new Promise(ok => (read = ok));
    const q = s.pull();
    await settle();
    s.user = null; // the page hears of the change
    read();
    await q;
    check(!server.asked.length && s.status !== 'error', 'nothing asked once the page itself has moved on', [
      server.asked,
      s.status
    ]);
  });

  test('sync SY-09: each request carries the sign-in that was checked, and a fetch names its account', async () => {
    const {server, app, s} = await twoAccounts();
    // `work`, with the sign-in changing to B's just after each time it's read
    const swapped = async work => {
      server.who = 'user-a';
      server.swap = 'user-b';
      server.asked = [];
      await work();
      await settle();
      server.swap = null;
      return server.asked.join();
    };
    const got = await swapped(() => s.pull());
    check(got === 'fetch as user-a' && chat(s) === 'A only', 'a fetch', got);
    const save = await swapped(() => app.log('new'));
    check(/^save as user-a/.test(save) && !/user-b/.test(save) && server.has(A, 'new'), 'a save', save);
    server.who = 'user-a';
    await s.flush();
    await settle();
    s.untracked.food = 1; // no history to save first, so the delete goes on its own
    const del = await swapped(() => app.db.doc('food/old').delete());
    check(del === 'delete as user-a' && !server.has(A, 'old'), 'a delete', del);
    // even if the database's own rules let everything through
    server.who = 'user-a';
    server.open = true;
    await s.pull();
    check(chat(s) === 'A only' && s.status === 'synced', 'a fetch asks for this account’s rows only', chat(s));
  });
};
