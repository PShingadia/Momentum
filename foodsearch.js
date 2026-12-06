/* Food search and barcode scanning, using Open Food Facts (free, open data). */
(function () {
  'use strict';
  var $ = function (id) {
    return document.getElementById(id);
  };
  var OFF = 'https://world.openfoodfacts.org';
  var FIELDS = 'code,product_name,product_name_en,brands,nutriments,serving_size,serving_quantity,quantity';
  var ZXING = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
  var opts = {},
    current = null,
    results = [],
    reader = null,
    stream = null,
    detectTimer = null,
    scanning = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
    });
  }
  function num(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }
  function getJSON(url, ms) {
    var c = new AbortController(),
      t = setTimeout(function () {
        c.abort();
      }, ms || 15000);
    return fetch(url, {signal: c.signal})
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .finally(function () {
        clearTimeout(t);
      });
  }
  function per100(p) {
    var n = p.nutriments || {};
    var kcal = num(n['energy-kcal_100g']) || (num(n['energy-kj_100g']) || num(n.energy_100g)) / 4.184;
    return {kcal: kcal, p: num(n.proteins_100g), c: num(n.carbohydrates_100g), f: num(n.fat_100g)};
  }
  function nameOf(p) {
    return (p.product_name_en || p.product_name || 'Unnamed product').trim();
  }
  function brandOf(p) {
    return (p.brands || '').split(',')[0].trim();
  }

  // ---------- search ----------
  function search(q) {
    var box = $('off-results');
    if (navigator.onLine === false) {
      box.innerHTML = '<div class="hint">You’re offline. Search needs signal; your favourites still work.</div>';
      return;
    }
    box.innerHTML = '<div class="loading-note">Searching…</div>';
    var url =
      OFF +
      '/cgi/search.pl?search_terms=' +
      encodeURIComponent(q) +
      '&search_simple=1&action=process&json=1&page_size=20&sort_by=unique_scans_n' +
      '&tagtype_0=countries&tag_contains_0=contains&tag_0=united-kingdom&fields=' +
      FIELDS;
    getJSON(url, 20000)
      .then(function (j) {
        results = (j.products || [])
          .filter(function (p) {
            return nameOf(p) !== 'Unnamed product' && per100(p).kcal > 0;
          })
          .slice(0, 15);
        if (!results.length) {
          box.innerHTML =
            '<div class="hint">No matches. Try fewer words or a brand name, or add it under Manual.</div>';
          return;
        }
        box.innerHTML = results
          .map(function (p, i) {
            var v = per100(p);
            return (
              '<div class="result" data-res="' +
              i +
              '"><div><b>' +
              esc(nameOf(p)) +
              '</b><small>' +
              esc([brandOf(p), p.quantity].filter(Boolean).join(' · ')) +
              '</small></div>' +
              '<div class="k">' +
              Math.round(v.kcal) +
              '<small>kcal/100g</small></div></div>'
            );
          })
          .join('');
      })
      .catch(function () {
        box.innerHTML = '<div class="hint">Search didn’t respond. Try again in a moment.</div>';
      });
  }

  // products for the Find a food dropdown: one serving if the pack gives one, otherwise 100g
  var cache = {};
  function searchProducts(q) {
    q = String(q || '')
      .trim()
      .toLowerCase();
    if (cache[q]) return Promise.resolve(cache[q]);
    if (navigator.onLine === false) return Promise.reject(new Error('offline'));
    var url =
      OFF +
      '/cgi/search.pl?search_terms=' +
      encodeURIComponent(q) +
      '&search_simple=1&action=process&json=1&page_size=24&sort_by=unique_scans_n' +
      '&tagtype_0=countries&tag_contains_0=contains&tag_0=united-kingdom&fields=' +
      FIELDS;
    return getJSON(url, 15000).then(function (j) {
      var out = (j.products || [])
        .filter(function (p) {
          return nameOf(p) !== 'Unnamed product' && per100(p).kcal > 0;
        })
        .slice(0, 8)
        .map(function (p) {
          var v = per100(p),
            sq = num(p.serving_quantity),
            k = sq ? sq / 100 : 1,
            brand = brandOf(p),
            name = nameOf(p);
          var portion = sq ? p.serving_size || sq + 'g' : '100g';
          return {
            name: (brand && name.toLowerCase().indexOf(brand.toLowerCase()) < 0 ? brand + ' ' : '') + name,
            portion: portion,
            code: p.code || '',
            mac: {cal: Math.round(v.kcal * k), p: Math.round(v.p * k), c: Math.round(v.c * k), f: Math.round(v.f * k)}
          };
        });
      cache[q] = out;
      return out;
    });
  }

  // ---------- product sheet ----------
  function openProduct(p) {
    current = p;
    var v = per100(p),
      sq = num(p.serving_quantity);
    $('ps-name').textContent = nameOf(p);
    $('ps-brand').textContent = [brandOf(p), p.quantity, sq ? 'serving ' + (p.serving_size || sq + 'g') : '']
      .filter(Boolean)
      .join(' · ');
    $('ps-unit').innerHTML =
      (sq ? '<option value="serving">Servings (' + esc(p.serving_size || sq + 'g') + ')</option>' : '') +
      '<option value="g">Grams</option>';
    $('ps-unit').value = sq ? 'serving' : 'g';
    $('ps-amount').value = sq ? 1 : 100;
    $('ps-meal').value = opts.getMeal();
    $('ps-date').value = opts.getDate();
    calc();
    $('product-sheet').hidden = false;
    if (!v.kcal) opts.toast('This product has no calorie data. Check the pack and use Manual instead.');
  }
  function grams() {
    var a = num($('ps-amount').value);
    return $('ps-unit').value === 'serving' ? a * num(current.serving_quantity) : a;
  }
  function calc() {
    if (!current) return;
    var v = per100(current),
      g = grams(),
      k = g / 100;
    $('ps-amount-label').textContent = $('ps-unit').value === 'serving' ? 'Servings' : 'Amount (g)';
    $('ps-grid').innerHTML = [
      ['kcal', v.kcal],
      ['protein', v.p],
      ['carbs', v.c],
      ['fat', v.f]
    ]
      .map(function (x, i) {
        return '<div><b>' + Math.round(x[1] * k) + (i ? 'g' : '') + '</b><span>' + x[0] + '</span></div>';
      })
      .join('');
  }
  function addCurrent(fav) {
    if (!current) return;
    var v = per100(current),
      g = grams(),
      k = g / 100;
    if (!g) return;
    var unit = $('ps-unit').value,
      amt = num($('ps-amount').value);
    var sz = current.serving_size || (num(current.serving_quantity) ? num(current.serving_quantity) + 'g' : '');
    var label =
      unit === 'serving' ? (amt === 1 ? sz || '1 serving' : amt + ' × ' + (sz || 'serving')) : Math.round(g) + 'g';
    var brand = brandOf(current),
      name = nameOf(current);
    var desc =
      (brand && name.toLowerCase().indexOf(brand.toLowerCase()) < 0 ? brand + ' ' : '') + name + ' (' + label + ')';
    opts.onAdd(
      {
        date: $('ps-date').value || opts.getDate(),
        meal: $('ps-meal').value,
        description: desc,
        servingLabel: label,
        calories: Math.round(v.kcal * k),
        protein: Math.round(v.p * k),
        carbs: Math.round(v.c * k),
        fat: Math.round(v.f * k),
        barcode: current.code || '',
        loggedAt: new Date().toISOString()
      },
      fav
    );
    $('product-sheet').hidden = true;
  }
  function lookup(code) {
    code = String(code || '').replace(/\D/g, '');
    if (code.length < 6) {
      opts.toast('That barcode looks too short.');
      return;
    }
    $('scan-status').textContent = 'Found ' + code + '. Looking it up…';
    getJSON(OFF + '/api/v2/product/' + code + '.json?fields=' + FIELDS, 15000)
      .then(function (j) {
        if (j.status === 1 && j.product) {
          closeScan();
          j.product.code = j.product.code || code;
          openProduct(j.product);
        } else {
          $('scan-status').textContent =
            'Barcode ' + code + ' isn’t in Open Food Facts yet. Close this and add it under Manual.';
          resume();
        }
      })
      .catch(function () {
        $('scan-status').textContent =
          navigator.onLine === false
            ? 'You’re offline; looking up a barcode needs signal.'
            : 'Lookup didn’t respond. Try again.';
        resume();
      });
  }

  // ---------- scanning ----------
  function loadZXing() {
    if (window.ZXing) return Promise.resolve(window.ZXing);
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = ZXING;
      s.onload = function () {
        window.ZXing ? res(window.ZXing) : rej(new Error('no ZXing'));
      };
      s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  function zxReader(Z) {
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.EAN_13,
      Z.BarcodeFormat.EAN_8,
      Z.BarcodeFormat.UPC_A,
      Z.BarcodeFormat.UPC_E
    ]);
    return new Z.BrowserMultiFormatReader(hints);
  }
  var lastCode = '',
    paused = false;
  function found(code) {
    if (paused || !code) return;
    paused = true;
    lastCode = code;
    if (navigator.vibrate) navigator.vibrate(60);
    lookup(code);
  }
  function resume() {
    setTimeout(function () {
      paused = false;
    }, 1500);
  }
  function openScan() {
    $('scan-sheet').hidden = false;
    paused = false;
    scanning = true;
    $('scan-status').textContent = 'Starting the camera…';
    var video = $('scan-video');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('scan-status').textContent =
        'Live scanning isn’t available here. Take a photo of the barcode or type the number.';
      return;
    }
    if ('BarcodeDetector' in window) {
      var det = new window.BarcodeDetector({formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e']});
      navigator.mediaDevices
        .getUserMedia({video: {facingMode: 'environment'}, audio: false})
        .then(function (s) {
          stream = s;
          video.srcObject = s;
          return video.play();
        })
        .then(function () {
          $('scan-status').textContent = 'Point the camera at the barcode.';
          // battery: the camera and this timer stop when the scanner closes, and it closes when the app is hidden
          detectTimer = setInterval(function () {
            if (!scanning || paused) return;
            det
              .detect(video)
              .then(function (c) {
                if (c && c[0]) found(c[0].rawValue);
              })
              .catch(function () {});
          }, 300);
        })
        .catch(camErr);
      return;
    }
    loadZXing()
      .then(function (Z) {
        if (!scanning) return;
        reader = zxReader(Z);
        $('scan-status').textContent = 'Point the camera at the barcode.';
        return reader.decodeFromConstraints({video: {facingMode: 'environment'}}, video, function (res) {
          if (res && scanning) found(res.getText());
        });
      })
      .catch(camErr);
  }
  function camErr(e) {
    var denied = e && /NotAllowed|Permission/i.test(e.name + ' ' + e.message);
    $('scan-status').textContent = denied
      ? 'Camera access was blocked. Allow the camera in Settings → Safari (or the app), or take a photo instead.'
      : 'Couldn’t start the camera. Take a photo of the barcode or type the number.';
  }
  function closeScan() {
    scanning = false;
    clearInterval(detectTimer);
    try {
      if (reader) reader.reset();
    } catch (e) {}
    reader = null;
    if (stream) {
      stream.getTracks().forEach(function (t) {
        t.stop();
      });
      stream = null;
    }
    var v = $('scan-video');
    try {
      v.pause();
      v.srcObject = null;
    } catch (e) {}
    $('scan-sheet').hidden = true;
  }
  function decodePhoto(file) {
    $('scan-status').textContent = 'Reading the photo…';
    var url = URL.createObjectURL(file);
    var done = function (code) {
      URL.revokeObjectURL(url);
      if (code) {
        paused = false;
        found(code);
      } else
        $('scan-status').textContent =
          'Couldn’t read a barcode in that photo. Try closer, with the barcode flat and in focus, or type the number.';
    };
    if ('BarcodeDetector' in window) {
      var img = new Image();
      img.onload = function () {
        new window.BarcodeDetector()
          .detect(img)
          .then(function (c) {
            done(c && c[0] ? c[0].rawValue : null);
          })
          .catch(function () {
            done(null);
          });
      };
      img.src = url;
      return;
    }
    loadZXing()
      .then(function (Z) {
        return zxReader(Z).decodeFromImageUrl(url);
      })
      .then(function (r) {
        done(r ? r.getText() : null);
      })
      .catch(function () {
        done(null);
      });
  }

  window.FoodSearch = {
    init: function (o) {
      opts = o;
      $('scan-btn').addEventListener('click', openScan);
      $('ps-amount').addEventListener('input', calc);
      $('ps-unit').addEventListener('change', function () {
        $('ps-amount').value = this.value === 'serving' ? 1 : num(current.serving_quantity) || 100;
        calc();
      });
      $('ps-add').addEventListener('click', function () {
        addCurrent(false);
      });
      $('ps-fav').addEventListener('click', function () {
        addCurrent(true);
      });
      $('barcode-form').addEventListener('submit', function (e) {
        e.preventDefault();
        paused = false;
        found($('barcode-in').value);
      });
      $('scan-photo').addEventListener('change', function () {
        if (this.files && this.files[0]) decodePhoto(this.files[0]);
        this.value = '';
      });
      document.querySelectorAll('.overlay').forEach(function (ov) {
        ov.addEventListener('click', function (e) {
          if (e.target === ov || e.target.closest('[data-close]')) {
            if (ov.id === 'scan-sheet') closeScan();
            else ov.hidden = true;
          }
        });
      });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden' && scanning) closeScan();
      });
    },
    openProduct: openProduct,
    lookup: lookup,
    searchProducts: searchProducts
  };
})();
