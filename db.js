/* Momentum Coach data layer.
   Keeps the same small API the app already used (collection/doc/add/set/update/delete/onSnapshot),
   but stores data in a local cache on the phone and syncs it to the user's own Supabase project.
   Works offline: writes are queued and sent when signal returns. */
(function () {
  'use strict';

  var CFG_KEY = 'mc-config',
    QUEUE_KEY = 'mc-queue',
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
  function rid() {
    var s = '',
      c = 'abcdefghijklmnopqrstuvwxyz0123456789';
    for (var i = 0; i < 20; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  function clone(o) {
    return JSON.parse(JSON.stringify(o));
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
    user: null,
    cache: {},
    listeners: [],
    status: 'idle',
    statusListeners: [],
    flushing: false,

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
      this.cache = readJSON(this.cacheKey(), {}) || {};
    },
    saveCache: function () {
      if (!writeJSON(this.cacheKey(), this.cache)) this.setStatus('error', 'Phone storage is full');
    },
    queue: function () {
      return readJSON(QUEUE_KEY, []);
    },
    setQueue: function (q) {
      writeJSON(QUEUE_KEY, q);
    },

    setStatus: function (s, msg) {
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
    apply: function (col, id, data) {
      this.cache[col] = this.cache[col] || {};
      if (data === null) delete this.cache[col][id];
      else this.cache[col][id] = data;
    },
    write: function (col, id, data) {
      this.track(col, id, data);
      return this.writeRaw(col, id, data);
    },
    writeRaw: function (col, id, data) {
      this.apply(col, id, data);
      this.saveCache();
      var q = this.queue().filter(function (o) {
        return !(o.col === col && o.id === id);
      });
      q.push({col: col, id: id, data: data, at: new Date().toISOString()});
      this.setQueue(q);
      this.emit(col);
      this.flush();
      return Promise.resolve();
    },
    flush: function () {
      var self = this;
      if (this.flushing || !this.client || !this.user) return Promise.resolve();
      var q = this.queue();
      if (!q.length) {
        if (navigator.onLine !== false) this.setStatus('synced');
        return Promise.resolve();
      }
      if (navigator.onLine === false) {
        this.setStatus('offline', q.length + ' change' + (q.length === 1 ? '' : 's') + ' waiting');
        return Promise.resolve();
      }
      this.flushing = true;
      this.setStatus('syncing');
      var uid = this.user.id;
      var batch = q.slice(0, 200);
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
      var p = ups.length
        ? this.client
            .from(TABLE)
            .upsert(ups, {onConflict: 'user_id,col,id'})
            .then(function (r) {
              if (r.error) throw r.error;
            })
        : Promise.resolve();
      return p
        .then(function () {
          return Promise.all(
            dels.map(function (o) {
              return self.client
                .from(TABLE)
                .delete()
                .match({col: o.col, id: o.id})
                .then(function (r) {
                  if (r.error) throw r.error;
                });
            })
          );
        })
        .then(function () {
          var sent = {};
          batch.forEach(function (o) {
            sent[o.col + '/' + o.id + '@' + o.at] = 1;
          });
          self.setQueue(
            self.queue().filter(function (o) {
              return !sent[o.col + '/' + o.id + '@' + o.at];
            })
          );
          self.flushing = false;
          return self.queue().length ? self.flush() : self.setStatus('synced');
        })
        .catch(function (err) {
          self.flushing = false;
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
      var now = Date.now();
      if (!this.group || now - this.groupAt > 1500) this.group = now.toString(36);
      this.groupAt = now;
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
        page = 1000;
      function get(from) {
        return self.client
          .from(TABLE)
          .select('col,id,data')
          .order('col')
          .order('id')
          .range(from, from + page - 1)
          .then(function (r) {
            if (r.error) throw r.error;
            (r.data || []).forEach(function (row) {
              all[row.col] = all[row.col] || {};
              all[row.col][row.id] = row.data;
            });
            if ((r.data || []).length === page) return get(from + page);
          });
      }
      this.setStatus('syncing');
      return get(0)
        .then(function () {
          // local changes that haven't reached the cloud yet win
          self.queue().forEach(function (o) {
            all[o.col] = all[o.col] || {};
            if (o.data === null) delete all[o.col][o.id];
            else all[o.col][o.id] = o.data;
          });
          self.cache = all;
          self.saveCache();
          self.pruneChanges();
          self.emit();
          return self.flush();
        })
        .catch(function (err) {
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
  addEventListener('online', function () {
    Store.flush();
  });
  addEventListener('offline', function () {
    Store.setStatus('offline', 'Changes will sync later');
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && Store.user) Store.pull();
  });
})();
