/* Momentum Coach data layer.
   Keeps the same small API the app already used (collection/doc/add/set/update/delete/onSnapshot),
   but stores data in a local cache on the phone and syncs it to the user's own Supabase project.
   Works offline: writes are queued and sent when signal returns.
   Everything about syncing (the queue, sends and fetches in progress) belongs to one account, so two people can use
   the same phone: nothing one of them logged is ever shown to, or sent as, the other.
   Tabs open on the same account share the queue safely: each change is stored under a key of its own that is never
   rewritten, and only one tab sends at a time. */
(function () {
  'use strict';

  var CFG_KEY = 'mc-config',
    QUEUE_PREFIX = 'mc-queue-',
    OLD_QUEUE_KEY = 'mc-queue', // before v71: one queue for the whole phone, with no note of whose it was
    CACHE_PREFIX = 'mc-cache-';
  var TABLE = 'docs';

  function readJSON(k, fallback) {
    try {
      var v = localStorage.getItem(k);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch (e) {
      return false;
    }
  }
  function drop(k) {
    try {
      localStorage.removeItem(k);
    } catch (e) {}
  }
  function rid() {
    var s = '',
      c = 'abcdefghijklmnopqrstuvwxyz0123456789';
    for (var i = 0; i < 20; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }
  // the time now, never the same twice, and always later than any change seen (lastStamp): two edits in the same
  // millisecond must be told apart, and the later one win
  var lastStamp = 0;
  function stamp() {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return lastStamp;
  }
  function applyTo(docs, col, id, data) {
    docs[col] = docs[col] || {};
    if (data === null) delete docs[col][id];
    else docs[col][id] = data;
  }
  // runs `work` (which returns a promise) while no other tab is inside the same name; the browser lets go if a tab
  // closes. A browser without locks only gets here once the person has said no other tab is open (Store.maySend)
  function oneTabAtATime(name, work) {
    return navigator.locks ? navigator.locks.request(name, work) : work();
  }
  // every key in the phone's storage. If another tab adds or removes one part way, the rest move up or down a place, so
  // the count is checked and the scan repeated until it adds up: no key that was there throughout is ever missed
  function storageKeys() {
    var seen = {},
      complete = false;
    for (var tries = 0; !complete && tries < 20; tries++) {
      var size = localStorage.length,
        found = {};
      for (var i = size - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k !== null) found[k] = seen[k] = 1;
      }
      complete = Object.keys(found).length === size && localStorage.length === size;
    }
    return Object.keys(seen);
  }
  function sameDoc(o, col, id) {
    return o.col === col && o.id === id;
  }
  function byAge(a, b) {
    return a.n < b.n ? -1 : a.n > b.n ? 1 : 0;
  }
  function changesIn(ops) {
    return ops.filter(function (o) {
      return o.col !== 'changes'; // the undo history isn't a change of its own
    }).length;
  }

  function getConfig() {
    var saved = readJSON(CFG_KEY, null);
    if (saved && saved.url && saved.key) return saved; // typed-in settings win, so a wrong config.js can be corrected on the phone
    var file = window.MOMENTUM_CONFIG || {};
    if (file.supabaseUrl && file.supabaseAnonKey)
      return {url: file.supabaseUrl, key: file.supabaseAnonKey, fromFile: true};
    return null;
  }

  var Store = {
    client: null,
    session: 0, // goes up at every sign-in and sign-out, so an answer that arrives after one can be told apart
    signedIn: null,
    get user() {
      return this.signedIn;
    },
    set user(u) {
      var was = this.signedIn;
      this.signedIn = u;
      this.session++;
      this.onlyTab = false;
      if (!u || !was || u.id !== was.id) {
        this.cache = {};
        this.group = null;
      }
    },
    accounts: {},
    onlyTab: false, // the person has said no other Momentum tab is open (only asked in a browser without locks)
    cache: {},
    listeners: [],
    status: 'idle',
    statusListeners: [],

    init: function () {
      var cfg = getConfig();
      if (!cfg || !window.supabase || !window.supabase.createClient) return false;
      this.client = window.supabase.createClient(cfg.url.replace(/\/+$/, ''), cfg.key, {
        auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}
      });
      return true;
    },
    cacheKey: function () {
      return CACHE_PREFIX + (this.user ? this.user.id : 'anon');
    },
    loadCache: function () {
      var docs = readJSON(this.cacheKey(), {}) || {};
      // the copy may be older than the queue, if it was too big to save
      this.queue().forEach(function (o) {
        applyTo(docs, o.col, o.id, o.data);
      });
      this.cache = docs;
    },
    saveCache: function () {
      if (!writeJSON(this.cacheKey(), this.cache)) this.setStatus('error', 'Phone storage is full');
    },

    // ---- the queue: one per account. Each waiting change ("op") has a stored key of its own:
    // mc-queue-<user id>/<collection>/<id>/<n>, where n is its time and a random end, so sorting by n puts them in
    // order. Keys are only ever added or removed, never rewritten, so two tabs can't undo each other's ----
    account: function () {
      var uid = this.user ? this.user.id : '';
      return (this.accounts[uid] = this.accounts[uid] || {
        prefix: QUEUE_PREFIX + uid + '/',
        held: [], // changes in memory only, because the phone's storage can't take them
        flushing: false,
        pulls: 0, // fetches in progress
        lastPull: 0, // number of the newest fetch started, and of the newest one shown
        shownPull: 0,
        pullWrites: [] // changes waiting when a fetch began or made during it, put back over what it brings
      });
    },
    opKey: function (acct, op) {
      return acct.prefix + encodeURIComponent(op.col) + '/' + encodeURIComponent(op.id) + '/' + op.n;
    },
    // every stored change, oldest first; only those to one document if col and id are given
    stored: function (acct, col, id) {
      var start = col ? this.opKey(acct, {col: col, id: id, n: ''}) : acct.prefix;
      return storageKeys()
        .filter(function (k) {
          return k.indexOf(start) === 0;
        })
        .map(function (k) {
          return readJSON(k, null);
        })
        .filter(Boolean) // removed by another tab since
        .sort(byAge);
    },
    // the changes still to send, oldest first: the newest one to each document
    queue: function (acct) {
      acct = acct || this.account();
      var newest = {};
      this.stored(acct)
        .concat(acct.held)
        .sort(byAge)
        .forEach(function (o) {
          newest[o.col + '/' + o.id] = o;
        });
      return Object.keys(newest)
        .map(function (k) {
          return newest[k];
        })
        .sort(byAge);
    },
    // stores a change, then drops the older ones to the same document that it replaces
    store: function (acct, op) {
      if (!writeJSON(this.opKey(acct, op), op)) return false;
      this.dropOps(acct, [op], true);
      return true;
    },
    // removes these changes and any older ones to the same documents (never newer ones); `older`: only the older ones.
    // Oldest first, so if the app closes part way an old change can't be left to be sent after a newer one
    dropOps: function (acct, ops, older) {
      var self = this;
      function done(o) {
        return ops.some(function (x) {
          return sameDoc(o, x.col, x.id) && (o.n < x.n || (!older && o.n === x.n));
        });
      }
      this.stored(acct, ops.length === 1 && ops[0].col, ops.length === 1 && ops[0].id)
        .filter(done)
        .forEach(function (o) {
          drop(self.opKey(acct, o));
        });
      acct.held = acct.held.filter(function (o) {
        return !done(o);
      });
    },
    // tries again to store what storage had no room for
    storeHeld: function (acct) {
      var self = this;
      acct.held = acct.held.filter(function (o) {
        return !self.store(acct, o);
      });
    },
    // before changing a document: take in a change another tab has made to it
    catchUp: function (col, id) {
      var last = this.stored(this.account(), col, id).pop(),
        held = this.account().held.filter(function (o) {
          return sameDoc(o, col, id);
        })[0];
      if (held && (!last || held.n > last.n)) last = held;
      if (!last) return;
      lastStamp = Math.max(lastStamp, parseInt(last.n, 36));
      applyTo(this.cache, col, id, clone(last.data));
    },
    // another tab on this account has just stored a change: show it here too
    fromOtherTab: function (key, value) {
      if (!this.user || !key || !value || key.indexOf(this.account().prefix) !== 0) return;
      this.onlyTab = false; // plainly not
      var op = JSON.parse(value),
        acct = this.account();
      applyTo(this.cache, op.col, op.id, clone(op.data));
      if (acct.pulls) acct.pullWrites.push(op);
      this.catchUp(op.col, op.id); // unless there's a newer one waiting
      if (document.visibilityState === 'visible') this.emit(op.col); // a hidden page catches up when it's opened
    },
    // changes that would be lost if the app closed now: not sent, and the phone couldn't store them
    unsaved: function () {
      var accounts = this.accounts;
      return Object.keys(accounts).reduce(function (n, uid) {
        return n + changesIn(accounts[uid].held);
      }, 0);
    },
    // A backup is what's in the app now, so it can't carry a deletion that wasn't saved: say so wherever it's offered
    unsavedMsg: function () {
      var n = this.unsaved();
      return (
        'Phone storage is full: ' +
        n +
        (n === 1 ? ' change isn’t' : ' changes aren’t') +
        ' saved yet. Keep Momentum open and online until it says Saved. Back up data in ⚙ keeps ' +
        'entries, not deletions, and is only for this account.'
      );
    },

    // ---- changes left unsent by a version before v71. Whose they are isn't recorded, so they are never sent, shown
    // or deleted until the person signed in says they are theirs ----
    oldQueue: function () {
      var q = readJSON(OLD_QUEUE_KEY, []);
      return Array.isArray(q) ? q : [];
    },
    oldChanges: function () {
      return changesIn(this.oldQueue());
    },
    claimOldQueue: function () {
      var self = this;
      if (!this.user) return false;
      var raw = localStorage.getItem(OLD_QUEUE_KEY);
      this.oldQueue().forEach(function (o) {
        if (self.untracked[o.col]) self.writeRaw(o.col, o.id, o.data);
        else self.write(o.col, o.id, o.data); // so it can be undone
      });
      if (this.unsaved()) return false; // keep the old copy until the new one is stored; claiming again is safe
      // unless a tab still running the old version has added to it: then it is offered again
      if (localStorage.getItem(OLD_QUEUE_KEY) === raw) drop(OLD_QUEUE_KEY);
      return true;
    },

    setStatus: function (s, msg) {
      // never "saved" or "waiting" while something could still be lost
      if (s !== 'syncing' && this.unsaved()) {
        s = 'error';
        msg = this.unsavedMsg();
      }
      this.status = s;
      this.statusMsg = msg || '';
      this.statusListeners.forEach(function (fn) {
        try {
          fn(s, msg || '');
        } catch (e) {}
      });
    },
    onStatus: function (fn) {
      this.statusListeners.push(fn);
      fn(this.status, this.statusMsg || '');
    },

    emit: function (col) {
      var self = this;
      this.listeners.forEach(function (l) {
        if (!col || l.col === col) self.fire(l);
      });
    },
    fire: function (l) {
      var col = this.cache[l.col] || {};
      try {
        if (l.id) {
          var d = col[l.id];
          l.cb({
            exists: !!d,
            id: l.id,
            data: function () {
              return d ? clone(d) : undefined;
            }
          });
        } else {
          var docs = Object.keys(col).map(function (id) {
            var d = col[id];
            return {
              id: id,
              data: function () {
                return clone(d);
              },
              _d: d
            };
          });
          if (l.order) {
            var f = l.order.field,
              dir = l.order.dir === 'desc' ? -1 : 1;
            docs.sort(function (a, b) {
              var x = a._d[f],
                y = b._d[f];
              return (x < y ? -1 : x > y ? 1 : 0) * dir;
            });
          }
          l.cb({docs: docs, size: docs.length});
        }
      } catch (e) {
        if (window.console) console.error(e);
      }
    },

    // ---- writes: apply locally, queue for the cloud ----
    // The promise means the change is taken in, not that it is stored: unsaved() and the status say that.
    write: function (col, id, data) {
      if (!this.user) return Promise.reject(new Error('Not signed in, so nothing was saved.'));
      this.catchUp(col, id);
      this.track(col, id, data);
      return this.writeRaw(col, id, data);
    },
    writeRaw: function (col, id, data) {
      this.catchUp(col, id);
      applyTo(this.cache, col, id, data);
      var acct = this.account(),
        now = stamp(),
        op = {
          col: col,
          id: id,
          data: data,
          at: new Date(now).toISOString(),
          n: now.toString(36) + '-' + rid().slice(0, 6)
        };
      // before the copy of everything: only the queue can't be fetched again
      if (!this.store(acct, op)) {
        acct.held = acct.held.filter(function (o) {
          return !sameDoc(o, col, id);
        });
        acct.held.push(op);
      }
      this.saveCache();
      if (acct.pulls) acct.pullWrites.push(op);
      this.emit(col);
      this.flush();
      return Promise.resolve();
    },
    // Without the browser's locks (Safari before 15.4) an older save from one tab could land after a newer one from
    // another, so changes stay stored on the phone until the person says this is the only tab (Sync now asks)
    maySend: function () {
      return !!navigator.locks || this.onlyTab;
    },
    flush: function () {
      var self = this,
        acct = this.account(),
        session = this.session;
      if (acct.flushing || !this.client || !this.user) return Promise.resolve();
      this.storeHeld(acct); // there may be room by now
      var q = this.queue();
      if (!q.length) {
        if (navigator.onLine !== false) this.setStatus('synced');
        return Promise.resolve();
      }
      if (navigator.onLine === false) {
        this.setStatus('offline', q.length + ' change' + (q.length === 1 ? '' : 's') + ' waiting');
        return Promise.resolve();
      }
      if (!this.maySend()) {
        this.setStatus(
          'error',
          'Stored on this phone, but not sent yet. This browser can’t keep two tabs in step: close any other ' +
            'Momentum tabs, then tap Sync now in ⚙.'
        );
        return Promise.resolve();
      }
      acct.flushing = true;
      this.setStatus('syncing');
      var uid = this.user.id;
      // signed out or changed account while sending: what was sent can't be trusted to have been accepted, so it all
      // stays in that account's queue (sending the same change twice does no harm)
      function stopped() {
        return self.user && self.user.id === uid ? self.flush() : undefined;
      }
      return oneTabAtATime('mc-send-' + uid, function () {
        return self.session === session ? self.send(uid, acct, session) : Promise.resolve();
      })
        .then(function () {
          acct.flushing = false;
          if (self.session !== session) return stopped();
          return self.queue().length ? self.flush() : self.setStatus('synced');
        })
        .catch(function (err) {
          acct.flushing = false;
          if (self.session !== session) return stopped();
          var n = self.queue().length;
          var offline = navigator.onLine === false || /fetch|network|load failed/i.test(String(err && err.message));
          self.setStatus(
            offline ? 'offline' : 'error',
            offline
              ? n + ' change' + (n === 1 ? '' : 's') + ' waiting'
              : 'Couldn’t save to the cloud: ' + (err && err.message ? err.message : 'unknown error')
          );
        });
    },

    // Makes one request to the cloud as the account that asked. Another tab can sign in as someone else before this
    // page hears of it, and the library would then use theirs, so each request checks whose sign-in it is and carries
    // that very one. `ask` is given it for the Authorization header, and isn't called if the account has changed.
    asOwner: function (uid, session, ask) {
      var self = this;
      return this.client.auth
        .getSession()
        .then(function (r) {
          var s = r && r.data && r.data.session;
          if (r && r.error) throw r.error;
          if (self.session !== session || !s || !s.user || s.user.id !== uid)
            throw new Error('your sign-in couldn’t be confirmed. Close Momentum and open it again.');
          return ask('Bearer ' + s.access_token);
        })
        .then(function (r) {
          if (r.error) throw r.error;
          return r.data;
        });
    },

    // sends up to 200 waiting changes. Only one tab at a time, or an older save from one tab could land after a newer
    // one from another
    send: function (uid, acct, session) {
      var self = this,
        batch = this.queue(acct).slice(0, 200); // read now: another tab may have sent some while this one waited
      var ups = batch
        .filter(function (o) {
          return o.data !== null;
        })
        .map(function (o) {
          return {user_id: uid, col: o.col, id: o.id, data: o.data, updated_at: o.at};
        });
      var dels = batch.filter(function (o) {
        return o.data === null;
      });
      return (
        ups.length
          ? this.asOwner(uid, session, function (auth) {
              return self.client
                .from(TABLE)
                .upsert(ups, {onConflict: 'user_id,col,id'})
                .setHeader('Authorization', auth);
            })
          : Promise.resolve()
      )
        .then(function () {
          if (self.session !== session) return;
          return Promise.all(
            dels.map(function (o) {
              return self.asOwner(uid, session, function (auth) {
                return self.client
                  .from(TABLE)
                  .delete()
                  .match({user_id: uid, col: o.col, id: o.id})
                  .setHeader('Authorization', auth);
              });
            })
          );
        })
        .then(function () {
          if (self.session === session) self.dropOps(acct, batch);
        });
    },

    // ---- change history: before anything is changed or deleted, what was there is kept for 30 days, so any change
    // can be undone (the Undo pop-up, and ⚙ › Recent changes). Writes within 1.5 s of each other are one action
    // ("group"). Not tracked: the history itself, app problems and coach chat. ----
    untracked: {changes: 1, errors: 1, coach: 1},
    group: null,
    groupAt: 0,
    track: function (col, id, data) {
      if (this.untracked[col]) return;
      var before = (this.cache[col] || {})[id];
      if (before === undefined && data === null) return;
      if (before !== undefined && data !== null && JSON.stringify(before) === JSON.stringify(data)) return;
      var now = stamp();
      if (!this.group || Date.now() - this.groupAt > 1500) this.group = now.toString(36);
      this.groupAt = Date.now();
      this.writeRaw('changes', now.toString(36) + '-' + Math.random().toString(36).slice(2, 7), {
        at: new Date(now).toISOString(),
        group: this.group,
        col: col,
        id: id,
        before: before === undefined ? null : clone(before),
        after: data === null ? null : clone(data)
      });
    },
    changeGroups: function () {
      // newest first: [{ group, at, entries, undone }]
      var by = {},
        ch = this.cache.changes || {};
      Object.keys(ch).forEach(function (k) {
        var e = Object.assign({key: k}, ch[k]);
        (by[e.group] = by[e.group] || []).push(e);
      });
      return Object.keys(by)
        .map(function (g) {
          var es = by[g].sort(function (a, b) {
            return a.at < b.at ? -1 : 1;
          });
          return {
            group: g,
            at: es[es.length - 1].at,
            entries: es,
            undone: es.every(function (e) {
              return e.undone;
            })
          };
        })
        .sort(function (a, b) {
          return a.at < b.at ? 1 : -1;
        });
    },
    // put everything one action changed back as it was (newest first), and mark it undone
    undoGroup: function (g) {
      var self = this,
        gr = this.changeGroups().filter(function (x) {
          return x.group === g;
        })[0];
      if (!gr) return 0;
      var es = gr.entries.filter(function (e) {
          return !e.undone;
        }),
        at = new Date().toISOString();
      es.slice()
        .reverse()
        .forEach(function (e) {
          self.writeRaw(e.col, e.id, e.before);
        });
      es.forEach(function (e) {
        var c = Object.assign({}, e, {undone: at});
        delete c.key;
        self.writeRaw('changes', e.key, c);
      });
      return es.length;
    },
    lastGroup: function () {
      return (
        this.changeGroups().filter(function (x) {
          return !x.undone;
        })[0] || null
      );
    },
    pruneChanges: function () {
      // keep 30 days, at most 500 changes
      var self = this,
        ch = this.cache.changes || {},
        cut = new Date(Date.now() - 30 * 864e5).toISOString();
      Object.keys(ch)
        .sort()
        .reverse()
        .forEach(function (k, i) {
          if (i >= 500 || ch[k].at < cut) self.writeRaw('changes', k, null);
        });
    },

    // ---- reads: pull everything for this user ----
    pull: function () {
      var self = this;
      if (!this.client || !this.user) return Promise.resolve();
      if (navigator.onLine === false) {
        this.setStatus('offline', 'Showing saved data');
        return Promise.resolve();
      }
      var all = {},
        page = 1000,
        acct = this.account(),
        session = this.session,
        uid = this.user.id,
        number = ++acct.lastPull;
      function get(from) {
        return self
          .asOwner(uid, session, function (auth) {
            return self.client
              .from(TABLE)
              .select('col,id,data')
              .eq('user_id', uid)
              .order('col')
              .order('id')
              .setHeader('Authorization', auth)
              .range(from, from + page - 1);
          })
          .then(function (rows) {
            if (self.session !== session) return;
            (rows || []).forEach(function (row) {
              applyTo(all, row.col, row.id, row.data);
            });
            if ((rows || []).length === page) return get(from + page);
          });
      }
      this.setStatus('syncing');
      if (!acct.pulls++) acct.pullWrites = this.queue().slice();
      return get(0)
        .finally(function () {
          acct.pulls--;
        })
        .then(function () {
          if (self.session !== session) return; // another account's answer, or from before signing in again
          if (number < acct.shownPull) return self.flush(); // a newer fetch got here first
          acct.shownPull = number;
          // local changes win: those not in the cloud yet, and those sent while this was fetching (it may have read
          // the older copy)
          acct.pullWrites.forEach(function (o) {
            applyTo(all, o.col, o.id, o.data);
          });
          self.cache = all;
          self.saveCache();
          self.pruneChanges();
          self.emit();
          return self.flush();
        })
        .catch(function (err) {
          if (self.session !== session) return;
          var offline = navigator.onLine === false || /fetch|network|load failed/i.test(String(err && err.message));
          self.setStatus(
            offline ? 'offline' : 'error',
            offline
              ? 'Showing saved data'
              : 'Couldn’t load from the cloud: ' + (err && err.message ? err.message : 'unknown error')
          );
        });
    },
    isEmpty: function () {
      var c = this.cache;
      return !Object.keys(c).some(function (k) {
        return Object.keys(c[k] || {}).length;
      });
    },

    // ---- backup / import ----
    exportAll: function () {
      return {app: 'Momentum Coach', version: 1, exportedAt: new Date().toISOString(), docs: clone(this.cache)};
    },
    importAll: function (obj) {
      if (!obj || !obj.docs || typeof obj.docs !== 'object')
        return Promise.reject(new Error('That file isn’t a Momentum Coach backup.'));
      // each item goes through write(), so the import is in Recent changes and can be undone as one action
      var self = this,
        n = 0;
      this.group = null;
      Object.keys(obj.docs).forEach(function (col) {
        if (!/^[a-z]+$/.test(col) || col === 'changes') return;
        Object.keys(obj.docs[col] || {}).forEach(function (id) {
          var d = obj.docs[col][id];
          if (!d || typeof d !== 'object') return;
          self.write(col, id, d);
          n++;
        });
      });
      // optional: documents the backup says were removed since an earlier import
      Object.keys(obj.deletes || {}).forEach(function (col) {
        if (!/^[a-z]+$/.test(col) || !Array.isArray(obj.deletes[col])) return;
        obj.deletes[col].forEach(function (id) {
          if (typeof id === 'string') self.write(col, id, null);
        });
      });
      return this.flush().then(function () {
        return n;
      });
    }
  };

  // ---- the small API the app uses ----
  function DocRef(col, id) {
    this.col = col;
    this.id = id;
  }
  DocRef.prototype.set = function (data) {
    return Store.write(this.col, this.id, clone(data));
  };
  DocRef.prototype.update = function (part) {
    if (Store.user) Store.catchUp(this.col, this.id);
    var cur = (Store.cache[this.col] || {})[this.id] || {};
    return Store.write(this.col, this.id, Object.assign(clone(cur), clone(part)));
  };
  DocRef.prototype.delete = function () {
    return Store.write(this.col, this.id, null);
  };
  DocRef.prototype.onSnapshot = function (cb) {
    var l = {col: this.col, id: this.id, cb: cb};
    Store.listeners.push(l);
    Store.fire(l);
    return function () {
      Store.listeners.splice(Store.listeners.indexOf(l), 1);
    };
  };
  function ColRef(col, order) {
    this.col = col;
    this.order = order || null;
  }
  ColRef.prototype.doc = function (id) {
    return new DocRef(this.col, id);
  };
  ColRef.prototype.add = function (data) {
    var id = rid();
    return Store.write(this.col, id, clone(data)).then(function () {
      return {id: id};
    });
  };
  ColRef.prototype.orderBy = function (field, dir) {
    return new ColRef(this.col, {field: field, dir: dir || 'asc'});
  };
  ColRef.prototype.limit = function () {
    return this;
  }; // full history is kept
  ColRef.prototype.onSnapshot = function (cb) {
    var l = {col: this.col, order: this.order, cb: cb};
    Store.listeners.push(l);
    Store.fire(l);
    return function () {
      Store.listeners.splice(Store.listeners.indexOf(l), 1);
    };
  };
  var db = {
    collection: function (c) {
      return new ColRef(c);
    },
    doc: function (path) {
      var p = path.split('/');
      return new DocRef(p[0], p[1]);
    }
  };

  window.MomentumStore = Store;
  window.MomentumDB = db;
  window.MomentumConfig = {
    get: getConfig,
    save: function (url, key) {
      return writeJSON(CFG_KEY, {url: url.trim(), key: key.trim()});
    },
    clear: function () {
      try {
        localStorage.removeItem(CFG_KEY);
      } catch (e) {}
    }
  };
  addEventListener('storage', function (e) {
    Store.fromOtherTab(e.key, e.newValue);
  });
  addEventListener('online', function () {
    Store.flush();
  });
  addEventListener('offline', function () {
    Store.setStatus('offline', 'Changes will sync later');
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') Store.onlyTab = false; // another could be opened meanwhile
    if (document.visibilityState === 'visible' && Store.user) Store.pull();
  });
})();
