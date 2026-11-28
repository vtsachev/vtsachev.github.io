/*
 * Fill the Map: name the 50 U.S. states on a blank map.
 *
 * Exposes window.FMHMapGame = { mount, unmount, progress, reset }.
 * All pure logic (names, typeahead, matching, colours, scoring) is exported via
 * module.exports in node so it can be tested without a browser. Nothing here
 * touches the DOM or window at load time.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'fmh:map:v1';
  var PENDING_MS = 900;   // pause before a whole-but-extendable name is accepted

  /* =====================================================================
   * NAMES
   * ===================================================================== */

  var STATE_NAMES = {
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
    CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
    HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
    KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
    MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
    MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
    NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
    OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
    SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
    VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming'
  };
  var STATE_IDS = Object.keys(STATE_NAMES);
  var BONUS_IDS = ['DC', 'PR', 'GU', 'VI', 'AS', 'MP'];
  var TERRITORY_IDS = ['PR', 'GU', 'VI', 'AS', 'MP'];
  var BONUS_NAMES = {
    DC: 'Washington, D.C.', PR: 'Puerto Rico', GU: 'Guam',
    VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands'
  };
  var ALIASES = {
    DC: ['Washington DC', 'DC', 'District of Columbia'],
    PR: ['Puerto Rico'],
    GU: ['Guam'],
    VI: ['Virgin Islands', 'US Virgin Islands', 'U.S. Virgin Islands'],
    AS: ['American Samoa'],
    MP: ['Northern Mariana Islands', 'Northern Marianas', 'Marianas']
  };
  // The small states shown only through the north-east zoom box.
  var NE_SMALL = ['NH', 'VT', 'MA', 'RI', 'CT', 'NJ', 'DE', 'MD', 'DC'];

  function displayName(id) {
    return STATE_NAMES[id] || BONUS_NAMES[id] || id;
  }

  function kindOf(id) {
    if (STATE_NAMES[id]) return 'state';
    if (id === 'DC') return 'district';
    return 'territory';
  }

  /* =====================================================================
   * NORMALIZING (same rules as the main game)
   * ===================================================================== */

  function normalizeCore(s) {
    var t = String(s == null ? '' : s);
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['\u2018\u2019\u02bc`]/g, '')
      .replace(/\./g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalize(s) {
    return normalizeCore(s).replace(/^(?:a|an|the|some) (?=.)/, '');
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      var t = prev; prev = cur; cur = t;
    }
    return prev[b.length];
  }

  /* =====================================================================
   * NAME INDEX: every accepted spelling of every region
   * ===================================================================== */

  var INDEX = (function () {
    var entries = [];
    function add(id, text) {
      var n = normalize(text);
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].id === id && entries[i].norm === n) return;
      }
      entries.push({ id: id, norm: n });
    }
    STATE_IDS.forEach(function (id) { add(id, STATE_NAMES[id]); });
    BONUS_IDS.forEach(function (id) {
      add(id, BONUS_NAMES[id]);
      (ALIASES[id] || []).forEach(function (a) { add(id, a); });
    });
    return entries;
  })();

  function exactId(q) {
    for (var i = 0; i < INDEX.length; i++) if (INDEX[i].norm === q) return INDEX[i].id;
    return null;
  }

  function letterCount(s) {
    return String(s).replace(/[^A-Za-z]/g, '').length;
  }

  /* =====================================================================
   * TYPING RULES
   * ===================================================================== */

  // At most one chip, and only when it cannot give anything away: the typed
  // text has 3+ letters and is the start of exactly one region (any spelling).
  function suggest(text, named) {
    var q = normalize(text);
    if (letterCount(q) < 3) return null;
    // A complete name always gets its chip, even when it is also the start of another
    // region's name ("Washington" vs "Washington, D.C."): nothing is given away, because
    // the player has typed the whole thing.
    var whole = exactId(q);
    if (whole && !(named && named[whole])) return whole;
    var hit = null;
    for (var i = 0; i < INDEX.length; i++) {
      if (INDEX[i].norm.indexOf(q) === 0) {
        if (hit && hit !== INDEX[i].id) return null;
        hit = INDEX[i].id;
      }
    }
    if (!hit || (named && named[hit])) return null;
    return hit;
  }

  // Exact match of a not-yet-named region that is not the start of any other
  // region's name ("washington" waits because "washington dc" exists).
  function autoAccept(text, named) {
    var q = normalize(text);
    if (!q) return null;
    var id = exactId(q);
    if (!id || (named && named[id])) return null;
    for (var i = 0; i < INDEX.length; i++) {
      var e = INDEX[i];
      if (e.id !== id && e.norm !== q && e.norm.indexOf(q) === 0) return null;
    }
    return id;
  }

  // A complete, not-yet-named name that autoAccept() holds back because a longer name starts
  // with it ("washington" / "washington dc"). The screen accepts it after a short pause in
  // typing, so it fills in like every other state while "Washington DC" can still be typed.
  function pendingExact(text, named) {
    var q = normalize(text);
    if (!q) return null;
    var id = exactId(q);
    if (!id || (named && named[id])) return null;
    return autoAccept(text, named) ? null : id;
  }

  // Every accepted spelling, for tests: [{id, name}] with normalized names.
  function allNames() {
    return INDEX.map(function (e) { return { id: e.id, name: e.norm }; });
  }

  // Exact match, or a typo within the main game's tolerance
  // (1 edit for names of 4-7 characters, 2 for 8+, none for 3 or fewer).
  // Returns {id, exact} or null.
  function resolve(text) {
    var q = normalize(text);
    if (!q) return null;
    var ex = exactId(q);
    if (ex) return { id: ex, exact: true };
    var best = null, bestD = 99, tie = false, i;
    for (i = 0; i < INDEX.length; i++) {
      var n = INDEX[i].norm;
      var max = n.length <= 3 ? 0 : (n.length <= 7 ? 1 : 2);
      if (!max) continue;
      var d = levenshtein(q, n);
      if (d > max) continue;
      if (d < bestD) { best = INDEX[i].id; bestD = d; tie = false; }
      else if (d === bestD && INDEX[i].id !== best) tie = true;
    }
    if (best && !tie) return { id: best, exact: false };
    return null;
  }

  /* =====================================================================
   * LIFELINES, SCORING, COLOURS
   * ===================================================================== */

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // geo: [{id, label:[x,y]}] for states and D.C. (no territories).
  // The answer plus the 3 nearest other regions, shuffled. Territories have no
  // place on the map, so they are quizzed against each other.
  function choiceOptions(id, geo, rng) {
    var others;
    if (TERRITORY_IDS.indexOf(id) !== -1) {
      others = shuffle(TERRITORY_IDS.filter(function (t) { return t !== id; }), rng).slice(0, 3);
    } else {
      var me = null, i;
      for (i = 0; i < geo.length; i++) if (geo[i].id === id) me = geo[i];
      var cand = geo.filter(function (g) { return g.id !== id; });
      if (me) {
        cand.forEach(function (g) {
          g.__d = Math.pow(g.label[0] - me.label[0], 2) + Math.pow(g.label[1] - me.label[1], 2);
        });
        cand.sort(function (a, b) { return a.__d - b.__d; });
        cand.forEach(function (g) { delete g.__d; });
      }
      others = cand.slice(0, 3).map(function (g) { return g.id; });
    }
    return shuffle([id].concat(others), rng);
  }

  function stars(solo) {
    return solo >= 45 ? 3 : (solo >= 30 ? 2 : 1);
  }

  // Counts for the 50 states only (D.C. and territories are bonus).
  function summarize(regions) {
    var out = { solo: 0, helped: 0, shown: 0, filled: 0, bonus: 0 };
    STATE_IDS.forEach(function (id) {
      var s = regions && regions[id];
      if (s === 'solo' || s === 'helped' || s === 'shown') { out[s]++; out.filled++; }
    });
    BONUS_IDS.forEach(function (id) {
      var s = regions && regions[id];
      if (s === 'solo' || s === 'helped' || s === 'shown') out.bonus++;
    });
    return out;
  }

  function pillText(regions) {
    var s = summarize(regions);
    if (s.filled >= 50) return '50/50 · bonus ' + s.bonus + '/' + BONUS_IDS.length;
    return s.filled + '/50';
  }

  // Deterministic colouring: neighbours (overlapping boxes) differ where
  // possible. Order is fixed by the data, so a region's colour never changes.
  function assignColors(regions, k) {
    k = k || 6;
    var n = regions.length, adj = [], i, j;
    for (i = 0; i < n; i++) adj.push([]);
    for (i = 0; i < n; i++) {
      for (j = i + 1; j < n; j++) {
        var a = regions[i].bbox, b = regions[j].bbox, m = 1;
        if (a[0] - m <= b[2] && b[0] - m <= a[2] && a[1] - m <= b[3] && b[1] - m <= a[3]) {
          adj[i].push(j); adj[j].push(i);
        }
      }
    }
    var order = [];
    for (i = 0; i < n; i++) order.push(i);
    order.sort(function (x, y) { return (adj[y].length - adj[x].length) || (x - y); });
    var color = [];
    for (i = 0; i < n; i++) color.push(-1);
    order.forEach(function (idx) {
      var count = [], c;
      for (c = 0; c < k; c++) count.push(0);
      adj[idx].forEach(function (nb) { if (color[nb] >= 0) count[color[nb]]++; });
      var best = 0;
      for (c = 1; c < k; c++) if (count[c] < count[best]) best = c;
      color[idx] = best;
    });
    var map = {};
    for (i = 0; i < n; i++) map[regions[i].id] = color[i];
    return map;
  }

  /* =====================================================================
   * STORAGE
   * ===================================================================== */

  var memoryStore = null;

  function freshState() {
    return { v: 1, regions: {}, misses: {}, done: false };
  }

  function sanitize(raw) {
    var st = freshState();
    if (!raw || typeof raw !== 'object') return st;
    var all = STATE_IDS.concat(BONUS_IDS);
    if (raw.regions && typeof raw.regions === 'object') {
      all.forEach(function (id) {
        var s = raw.regions[id];
        if (s === 'solo' || s === 'helped' || s === 'shown') st.regions[id] = s;
      });
    }
    if (raw.misses && typeof raw.misses === 'object') {
      all.forEach(function (id) {
        var m = raw.misses[id];
        if (typeof m === 'number' && m > 0) st.misses[id] = Math.min(m, 999);
      });
    }
    st.done = raw.done === true;
    return st;
  }

  function loadState() {
    var raw = null;
    try {
      var txt = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      if (txt) raw = JSON.parse(txt);
    } catch (e) { raw = null; }
    if (!raw && memoryStore) raw = memoryStore;
    return sanitize(raw);
  }

  function saveState(st) {
    memoryStore = st;
    try {
      if (root.localStorage) root.localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (e) { /* in-memory fallback already set */ }
  }

  function clearState() {
    memoryStore = null;
    try {
      if (root.localStorage) root.localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* ignore */ }
  }

  /* =====================================================================
   * EVERYTHING BELOW NEEDS A BROWSER
   * ===================================================================== */

  var SVGNS = 'http://www.w3.org/2000/svg';
  var ZOOM_MS = 250;
  var ZOOM_MAX_H = 300;

  function el(tag, props) {
    var node = root.document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var kid = arguments[i];
      if (kid == null || kid === false) continue;
      node.appendChild(typeof kid === 'string' ? root.document.createTextNode(kid) : kid);
    }
    return node;
  }

  function svg(tag, attrs) {
    var node = root.document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v != null && v !== false) node.setAttribute(k, v);
    });
    return node;
  }

  function reducedMotion() {
    try {
      return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  function parseVB(str) {
    return String(str).split(/\s+/).map(Number);
  }

  function createGame(container, opts) {
    var homeHref = opts.homeHref || '#/';
    var mapUrl = opts.mapUrl || 'data/us-map.json';
    var title = opts.title || 'Fill the Map';

    var disposed = false;
    var timers = [];
    var winListeners = [];
    var rafId = 0;
    var tweenToken = 0;

    var st = loadState();
    var data = null;
    var geo = [];            // states + D.C. with labels
    var regionById = {};
    var terrById = {};
    var colorOf = {};
    var wholeVB = [0, 0, 960, 600];
    var zoomVB = null;
    var curVB = null;
    var zoomed = false;

    var selected = null;
    var choiceMode = false;
    var choiceList = [];
    var wrongChoices = {};
    var letterUsed = {};
    var helped = {};
    var showConfirm = false;
    var msg = null;          // {text, kind}
    var panelOpen = false;

    var refs = {};
    var pathEls = {};
    var labelEls = {};
    var tileEls = {};
    var dcDot = null;

    function later(fn, ms) {
      var id = root.setTimeout(function () {
        var i = timers.indexOf(id);
        if (i !== -1) timers.splice(i, 1);
        if (!disposed) fn();
      }, ms);
      timers.push(id);
      return id;
    }

    function listen(target, type, fn) {
      target.addEventListener(type, fn);
      winListeners.push([target, type, fn]);
    }

    /* ---------- shell ---------- */

    var rootEl = el('div', { class: 'mapgame' });
    refs.pill = el('span', { class: 'mg-pill', 'aria-live': 'polite', text: pillText(st.regions) });
    refs.head = el('div', { class: 'mg-head' },
      el('a', { class: 'mg-back', href: homeHref, text: '← Decks' }),
      el('h1', { class: 'mg-title', text: title }),
      refs.pill
    );
    refs.loading = el('p', { class: 'mg-loading', text: 'Loading the map…' });
    rootEl.appendChild(refs.head);
    rootEl.appendChild(refs.loading);
    container.appendChild(rootEl);

    function load() {
      refs.loading.textContent = 'Loading the map…';
      var p;
      try {
        p = root.fetch(mapUrl).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        });
      } catch (e) {
        p = Promise.reject(e);
      }
      p.then(function (json) {
        if (disposed) return;
        data = json;
        build();
      }).catch(function () {
        if (disposed) return;
        refs.loading.textContent = '';
        refs.loading.appendChild(el('span', { text: 'The map could not load. ' }));
        refs.loading.appendChild(el('button', { class: 'mg-link', type: 'button', text: 'Try again', onclick: load }));
      });
    }

    /* ---------- build the game ---------- */

    function build() {
      wholeVB = parseVB(data.viewBox);
      zoomVB = parseVB(data.zooms.northeast.viewBox);
      curVB = wholeVB.slice();
      data.regions.forEach(function (r) {
        regionById[r.id] = r;
        geo.push({ id: r.id, label: r.label });
      });
      (data.territories || []).forEach(function (t) { terrById[t.id] = t; });
      colorOf = assignColors(data.regions, 6);

      refs.loading.parentNode.removeChild(refs.loading);

      // Map box
      var map = svg('svg', {
        viewBox: wholeVB.join(' '),
        class: 'mg-svg',
        role: 'group',
        'aria-label': 'Map of the United States. Name each state.',
        preserveAspectRatio: 'xMidYMid meet'
      });
      refs.svg = map;


      var gRegions = svg('g', { class: 'mg-regions' });
      data.regions.forEach(function (r) {
        var p = svg('path', {
          d: r.d, class: 'mg-region', 'data-id': r.id,
          role: 'button', tabindex: '0',
          'aria-label': 'Unnamed ' + (r.kind === 'state' ? 'state' : 'region'),
          'vector-effect': 'non-scaling-stroke'
        });
        pathEls[r.id] = p;
        gRegions.appendChild(p);
      });
      map.appendChild(gRegions);

      // Selected outline and flash overlays.
      refs.selPath = svg('path', { class: 'mg-selpath', d: '', 'vector-effect': 'non-scaling-stroke' });
      refs.flashPath = svg('path', { class: 'mg-flashpath', d: '', 'vector-effect': 'non-scaling-stroke' });
      map.appendChild(refs.flashPath);
      map.appendChild(refs.selPath);

      // D.C. dot (the real shape is a 4 unit diamond).
      var dc = regionById.DC;
      if (dc) {
        dcDot = svg('circle', { class: 'mg-dcdot', cx: dc.label[0], cy: dc.label[1], r: 3, 'vector-effect': 'non-scaling-stroke' });
        map.appendChild(dcDot);
      }

      // Labels (two-letter codes) for named regions.
      refs.labels = svg('g', { class: 'mg-labels' });
      data.regions.forEach(function (r) {
        var t = svg('text', { x: r.label[0], y: r.label[1], dy: '.35em', 'text-anchor': r.id === 'DC' ? 'end' : 'middle' });
        t.textContent = r.id;
        t.style.display = 'none';
        labelEls[r.id] = t;
        refs.labels.appendChild(t);
      });
      map.appendChild(refs.labels);

      // Enlarged invisible hit areas.
      var gHits = svg('g', { class: 'mg-hits' });
      var zoomHits = { RI: 8, DE: 8, CT: 10, DC: 8 };
      Object.keys(zoomHits).forEach(function (id) {
        var r = regionById[id];
        if (!r) return;
        gHits.appendChild(svg('circle', {
          class: 'mg-hit mg-hit-zoom', 'data-id': id,
          cx: r.label[0], cy: r.label[1], r: zoomHits[id]
        }));
      });
      data.regions.forEach(function (r) {
        if (!r.small || NE_SMALL.indexOf(r.id) !== -1) return;
        var b = r.bbox, pad = 10;
        var x0 = b[0] - pad, y0 = b[1] - pad, w = b[2] - b[0] + 2 * pad, h = b[3] - b[1] + 2 * pad;
        if (w < 52) { x0 -= (52 - w) / 2; w = 52; }
        if (h < 52) { y0 -= (52 - h) / 2; h = 52; }
        gHits.appendChild(svg('rect', { class: 'mg-hit', 'data-id': r.id, x: x0, y: y0, width: w, height: h }));
      });
      map.appendChild(gHits);
      // Zoom trigger on top of everything inside the dashed box: in the whole-map view ANY tap
      // inside the box zooms in (CSS turns this rect off once zoomed), so the box behaves the
      // way it looks. New York, Pennsylvania and Maine can still be tapped outside the box.
      map.appendChild(svg('rect', {
        class: 'mg-zoomhit', 'data-act': 'zoom',
        x: zoomVB[0], y: zoomVB[1], width: zoomVB[2], height: zoomVB[3]
      }));

      // Dashed zoom box with a magnifier badge.
      var bx = zoomVB[0], by = zoomVB[1], bw = zoomVB[2], bh = zoomVB[3];
      var cx = bx + bw - 30, cy = by + bh - 24;
      var zb = svg('g', { class: 'mg-zoombox' });
      zb.appendChild(svg('rect', {
        class: 'mg-zoomframe', x: bx, y: by, width: bw, height: bh, rx: 10, ry: 10,
        'vector-effect': 'non-scaling-stroke'
      }));
      zb.appendChild(svg('circle', { class: 'mg-zoombadge', cx: cx, cy: cy, r: 22 }));
      zb.appendChild(svg('circle', { class: 'mg-zoomlens', cx: cx - 3, cy: cy - 3, r: 8, 'vector-effect': 'non-scaling-stroke' }));
      zb.appendChild(svg('line', { class: 'mg-zoomlens', x1: cx + 3, y1: cy + 3, x2: cx + 11, y2: cy + 11, 'vector-effect': 'non-scaling-stroke' }));
      map.appendChild(zb);

      refs.zoomOut = el('button', { class: 'mg-zoomout', type: 'button', hidden: true, onclick: function () {
        clearMsg(); setZoom(false); }, text: '↩ Whole map' });
      refs.box = el('div', { class: 'mg-mapbox' }, map, refs.zoomOut);

      // Celebration panel
      refs.panel = el('div', { class: 'mg-panel', hidden: true });

      // Prompt
      refs.promptText = el('span', { class: 'mg-prompt-text' });
      refs.deselect = el('button', { class: 'mg-x', type: 'button', 'aria-label': 'Deselect this region', text: '✕', hidden: true, onclick: function () {
        clearMsg(); deselect(true); } });
      refs.prompt = el('div', { class: 'mg-prompt', 'aria-live': 'polite' }, refs.promptText, refs.deselect);

      // Typing
      refs.chips = el('div', { class: 'mg-chips' });
      refs.input = el('input', {
        class: 'mg-input', type: 'text', name: 'region',
        enterkeyhint: 'go', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'words',
        spellcheck: 'false', 'aria-label': 'Type a state name', placeholder: 'Type a state name'
      });
      refs.go = el('button', { class: 'mg-go', type: 'submit', text: 'Go' });
      refs.inputRow = el('div', { class: 'mg-inputrow' }, refs.input, refs.go);
      refs.choices = el('div', { class: 'mg-choices', hidden: true });
      refs.form = el('form', { class: 'mg-form', novalidate: true, onsubmit: function (e) {
        e.preventDefault(); submitText(refs.input.value, false); } }, refs.chips, refs.inputRow, refs.choices);

      refs.life = el('div', { class: 'mg-life' });

      // Bonus tiles
      refs.tiles = el('div', { class: 'mg-tiles' });
      TERRITORY_IDS.forEach(function (id) {
        var t = terrById[id];
        if (!t) return;
        var pic = svg('svg', { viewBox: t.viewBox, class: 'mg-tile-svg', 'aria-hidden': 'true', focusable: 'false' });
        var tp = svg('path', { d: t.d, class: 'mg-tile-path', 'vector-effect': 'non-scaling-stroke' });
        pic.appendChild(tp);
        var nameEl = el('span', { class: 'mg-tile-name' });
        var btn = el('button', { class: 'mg-tile', type: 'button', 'data-id': id, 'aria-label': 'Unnamed territory' }, pic, nameEl);
        tileEls[id] = { btn: btn, path: tp, name: nameEl };
        refs.tiles.appendChild(btn);
        btn.addEventListener('click', function () { clearMsg(); select(id); });
      });
      refs.bonus = el('div', { class: 'mg-bonus' },
        el('p', { class: 'mg-bonus-title', text: 'Bonus: territories (D.C. is on the map)' }),
        refs.tiles);

      // Footer
      refs.doneBtn = confirmButton('I’m done', 'Show the rest? Tap again', 'mg-link', finishNow);
      refs.resetBtn = confirmButton('Start over', 'Erase everything? Tap again', 'mg-link', startOver);
      refs.foot = el('div', { class: 'mg-foot' }, refs.doneBtn, refs.resetBtn);

      rootEl.appendChild(refs.box);
      rootEl.appendChild(refs.panel);
      rootEl.appendChild(refs.prompt);
      rootEl.appendChild(refs.form);
      rootEl.appendChild(refs.life);
      rootEl.appendChild(refs.bonus);
      rootEl.appendChild(refs.foot);

      // Events
      map.addEventListener('click', onMapClick);
      map.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
        var id = e.target && e.target.getAttribute && e.target.getAttribute('data-id');
        if (!id) return;
        e.preventDefault();
        onRegionTap(id);
      });
      refs.input.addEventListener('input', onInput);
      refs.input.addEventListener('focus', onFocusInput);
      listen(root, 'resize', function () {
        if (zoomed) applyView(zoomVB, zoomTargetHeight());
        else applyView(wholeVB, null);
      });

      applyView(wholeVB, null);
      if (st.done) panelOpen = true;
      updateAll();
      if (st.done) renderPanel();
    }

    /* ---------- two-tap buttons ---------- */

    function confirmButton(label, confirmLabel, cls, action) {
      var armed = false, timer = 0;
      var btn = el('button', { class: cls, type: 'button', text: label });
      function disarm() {
        armed = false;
        if (timer) { root.clearTimeout(timer); timer = 0; }
        btn.textContent = label;
        btn.classList.remove('is-armed');
      }
      btn.addEventListener('click', function () {
        if (!armed) {
          armed = true;
          btn.textContent = confirmLabel;
          btn.classList.add('is-armed');
          timer = later(disarm, 3500);
          return;
        }
        disarm();
        action();
      });
      return btn;
    }

    /* ---------- view / zoom ---------- */

    function currentBoxHeight() {
      return refs.box ? (refs.box.offsetHeight || null) : null;
    }

    function zoomTargetHeight() {
      var w = refs.box.clientWidth || 360;
      return Math.min(ZOOM_MAX_H, Math.round(w * zoomVB[3] / zoomVB[2]));
    }

    function wholeTargetHeight() {
      var w = refs.box.clientWidth || 360;
      return Math.round(w * wholeVB[3] / wholeVB[2]);
    }

    // Apply a viewBox and box height; keep text and the D.C. dot a constant
    // size on screen however far the map is zoomed.
    function applyView(vb, h) {
      curVB = vb.slice();
      refs.svg.setAttribute('viewBox', curVB.join(' '));
      if (h != null) refs.box.style.height = Math.round(h) + 'px';
      var w = refs.box.clientWidth || 360;
      var bh = h != null ? h : (refs.box.clientHeight || wholeTargetHeight());
      var scale = Math.min(w / curVB[2], bh / curVB[3]) || 0.4;
      refs.labels.setAttribute('font-size', (10 / scale).toFixed(2));
      if (dcDot) dcDot.setAttribute('r', ((zoomed ? 5 : 3) / scale).toFixed(2));
      var dcl = labelEls.DC;
      if (dcl && regionById.DC) dcl.setAttribute('x', (regionById.DC.label[0] - 8 / scale).toFixed(2));
    }

    function setZoom(on, instant) {
      if (!refs.svg || on === zoomed) return;
      zoomed = on;
      refs.svg.classList.toggle('is-zoomed', on);
      refs.zoomOut.hidden = !on;
      var toVB = on ? zoomVB : wholeVB;
      var toH = on ? zoomTargetHeight() : wholeTargetHeight();
      var fromVB = curVB.slice();
      var fromH = refs.box.offsetHeight || toH;
      var token = ++tweenToken;
      if (rafId) { root.cancelAnimationFrame(rafId); rafId = 0; }

      function finish() {
        applyView(toVB, toH);
        if (!on) refs.box.style.height = '';
        updateLabels();
      }
      if (instant || reducedMotion() || !root.requestAnimationFrame) {
        finish();
        return;
      }
      var t0 = null;
      function frame(now) {
        if (disposed || token !== tweenToken) return;
        if (t0 == null) t0 = now;
        var t = Math.min(1, (now - t0) / ZOOM_MS);
        var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        var vb = [], k;
        for (k = 0; k < 4; k++) vb.push(fromVB[k] + (toVB[k] - fromVB[k]) * e);
        applyView(vb, fromH + (toH - fromH) * e);
        if (t < 1) rafId = root.requestAnimationFrame(frame);
        else { rafId = 0; settled = true; finish(); }
      }
      var settled = false;
      rafId = root.requestAnimationFrame(frame);
      // Safety net: animation frames do not fire in a hidden or throttled tab, which would
      // leave the map half-way between views. Always land on the target view.
      later(function () {
        if (disposed || settled || token !== tweenToken) return;
        if (rafId) { root.cancelAnimationFrame(rafId); rafId = 0; }
        settled = true;
        finish();
      }, ZOOM_MS + 150);
      updateLabels();
    }

    function inZoomView(id) {
      var r = regionById[id];
      if (!r) return true;
      return r.label[0] >= zoomVB[0] && r.label[0] <= zoomVB[0] + zoomVB[2] &&
        r.label[1] >= zoomVB[1] && r.label[1] <= zoomVB[1] + zoomVB[3];
    }

    function ensureVisible(id) {
      if (!regionById[id]) return;           // territories live in the tiles
      if (!zoomed && NE_SMALL.indexOf(id) !== -1) setZoom(true);
      else if (zoomed && !inZoomView(id)) setZoom(false);
    }

    function unnamedInZoomArea() {
      for (var i = 0; i < NE_SMALL.length; i++) if (!st.regions[NE_SMALL[i]]) return true;
      return false;
    }

    /* ---------- tapping ---------- */

    function onMapClick(e) {
      var t = e.target;
      while (t && t !== refs.svg) {
        if (t.getAttribute) {
          var id = t.getAttribute('data-id');
          if (id) { onRegionTap(id); return; }
          if (t.getAttribute('data-act') === 'zoom') {
            if (!zoomed) { clearMsg(); setZoom(true); updateAll(); }
            return;
          }
        }
        t = t.parentNode;
      }
    }

    function onRegionTap(id) {
      clearMsg();
      if (!zoomed && NE_SMALL.indexOf(id) !== -1) {
        setZoom(true);
        updateAll();
        return;
      }
      select(id);
    }

    function select(id) {
      if (st.regions[id]) {
        say('That’s ' + displayName(id), 'info');
        flash(id);
        updateAll();
        return;
      }
      selected = id;
      choiceMode = false;
      wrongChoices = {};
      showConfirm = false;
      ensureVisible(id);
      updateAll();
    }

    function deselect(zoomOut) {
      selected = null;
      choiceMode = false;
      wrongChoices = {};
      showConfirm = false;
      if (zoomOut) setZoom(false);
      updateAll();
    }

    /* ---------- messages ---------- */

    var msgTimer = 0;

    function say(text, kind) {
      msg = { text: text, kind: kind || 'info' };
      if (msgTimer) root.clearTimeout(msgTimer);
      msgTimer = later(function () { msgTimer = 0; msg = null; renderPrompt(); }, 3600);
    }

    function clearMsg() {
      msg = null;
      if (msgTimer) { root.clearTimeout(msgTimer); msgTimer = 0; }
    }

    /* ---------- flash ---------- */

    var flashTimer = 0, flashTileId = null;

    function flash(id) {
      if (flashTimer) { root.clearTimeout(flashTimer); flashTimer = 0; }
      if (flashTileId && tileEls[flashTileId]) tileEls[flashTileId].btn.classList.remove('is-flash');
      flashTileId = null;
      refs.flashPath.classList.remove('go');
      refs.flashPath.setAttribute('d', '');
      if (regionById[id]) {
        refs.flashPath.setAttribute('d', regionById[id].d);
        void refs.flashPath.getBoundingClientRect();
        refs.flashPath.classList.add('go');
      } else if (tileEls[id]) {
        flashTileId = id;
        tileEls[id].btn.classList.add('is-flash');
      }
      flashTimer = later(function () {
        flashTimer = 0;
        refs.flashPath.classList.remove('go');
        refs.flashPath.setAttribute('d', '');
        if (flashTileId && tileEls[flashTileId]) tileEls[flashTileId].btn.classList.remove('is-flash');
        flashTileId = null;
      }, 950);
    }

    /* ---------- answers ---------- */

    function fill(id, status) {
      st.regions[id] = status;
      try { // anonymous progress count: how far players get, never what they typed
        var filledN = Object.keys(st.regions).filter(function (k) { return st.regions[k]; }).length;
        if ({ 1: 1, 10: 1, 25: 1, 50: 1 }[filledN] && window.FMHTrack) window.FMHTrack('played/usmap/' + filledN);
      } catch (e) { /* ignore */ }
      // Whatever was typed is finished with once a region is filled (also via 4 choices or Show me).
      if (refs.input && refs.input.value) clearInput();
      if (selected === id) {
        selected = null;
        choiceMode = false;
        wrongChoices = {};
        showConfirm = false;
      }
      var justFinished = false;
      if (!st.done && summarize(st.regions).filled >= 50) {
        st.done = true;
        justFinished = true;
      }
      saveState(st);
      ensureVisible(id);
      if (status !== 'shown') say('Yes! ' + displayName(id), 'ok');
      else say('It’s ' + displayName(id), 'info');
      flash(id);
      if (zoomed && !selected && !unnamedInZoomArea() && status !== 'shown') {
        // Everything in the zoomed area is done; go back to the whole map.
        var inArea = NE_SMALL.indexOf(id) !== -1;
        if (inArea) setZoom(false);
      }
      if (justFinished) {
        panelOpen = true;
        renderPanel();
      }
      updateAll();
    }

    function nameStatus(id) {
      return helped[id] ? 'helped' : 'solo';
    }

    function miss(id) {
      st.misses[id] = (st.misses[id] || 0) + 1;
      saveState(st);
    }

    function shake() {
      refs.input.classList.remove('mg-shake');
      void refs.input.offsetWidth;
      refs.input.classList.add('mg-shake');
      later(function () { refs.input.classList.remove('mg-shake'); }, 400);
    }

    function keepFocus() {
      try { refs.input.focus({ preventScroll: true }); } catch (e) { refs.input.focus(); }
    }

    function submitText(text, fromAuto) {
      clearMsg();
      var q = normalize(text);
      if (!q) { keepFocus(); updateAll(); return; }
      var res = resolve(text);
      if (!res) {
        if (!fromAuto) {
          say('I don’t know that one — check the spelling', 'bad');
          shake();
        }
        updateAll();
        return;
      }
      var id = res.id;
      if (selected) {
        if (id === selected) {
          clearInput();
          fill(id, nameStatus(id));
        } else {
          miss(selected);
          say('Hmm, that’s not this one', 'bad');
          shake();
          updateAll();
        }
        keepFocus();
        return;
      }
      if (st.regions[id]) {
        say('You already have ' + displayName(id), 'info');
        flash(id);
        clearInput();
        updateAll();
        keepFocus();
        return;
      }
      clearInput();
      fill(id, nameStatus(id));
      keepFocus();
    }

    function clearInput() {
      refs.input.value = '';
      renderChips();
    }

    var pendingTimer = 0;
    function onInput() {
      renderChips();
      if (pendingTimer) { root.clearTimeout(pendingTimer); pendingTimer = 0; }
      var v = refs.input.value;
      var a = autoAccept(v, st.regions);
      if (a && (!selected || a === selected)) { submitText(v, true); return; }
      // "Washington": a whole name that could still grow into "Washington DC". Accept it
      // once the player stops typing for a moment.
      var p = pendingExact(v, st.regions);
      if (p && (!selected || p === selected)) {
        pendingTimer = later(function () {
          pendingTimer = 0;
          if (refs.input.value === v && pendingExact(v, st.regions) === p) submitText(v, true);
        }, PENDING_MS);
      }
    }

    function onFocusInput() {
      later(function () {
        try {
          if (zoomed) refs.form.scrollIntoView({ block: 'end' });
          else refs.head.scrollIntoView(true);
        } catch (e) { /* ignore */ }
      }, 320);
    }

    /* ---------- lifelines ---------- */

    function doHint() {
      clearMsg();
      var pool = STATE_IDS.filter(function (id) { return !st.regions[id]; });
      if (!pool.length) pool = BONUS_IDS.filter(function (id) { return !st.regions[id]; });
      if (!pool.length) return;
      var id = pool[Math.floor(Math.random() * pool.length)];
      helped[id] = true;
      select(id);
    }

    function doFirstLetter() {
      if (!selected) return;
      clearMsg();
      letterUsed[selected] = true;
      helped[selected] = true;
      updateAll();
    }

    function doChoices() {
      if (!selected) return;
      clearMsg();
      helped[selected] = true;
      choiceMode = true;
      wrongChoices = {};
      choiceList = choiceOptions(selected, geo);
      updateAll();
    }

    function backToTyping() {
      choiceMode = false;
      updateAll();
    }

    function onChoice(id) {
      if (!selected || wrongChoices[id]) return;
      clearMsg();
      if (id === selected) {
        helped[id] = true;
        fill(id, 'helped');
      } else {
        wrongChoices[id] = true;
        miss(selected);
        say('Not that one', 'bad');
        updateAll();
      }
    }

    function doShow() {
      if (!selected) return;
      if (!showConfirm) {
        showConfirm = true;
        later(function () { if (showConfirm) { showConfirm = false; renderLife(); } }, 3500);
        renderLife();
        return;
      }
      showConfirm = false;
      var id = selected;
      fill(id, 'shown');
    }

    /* ---------- finishing ---------- */

    function finishNow() {
      clearMsg();
      try { if (window.FMHTrack) window.FMHTrack('finished/usmap/show-rest'); } catch (e) { /* ignore */ }
      STATE_IDS.concat(BONUS_IDS).forEach(function (id) {
        if (!st.regions[id]) st.regions[id] = 'shown';
      });
      st.done = true;
      saveState(st);
      selected = null;
      choiceMode = false;
      showConfirm = false;
      setZoom(false);
      panelOpen = true;
      renderPanel();
      updateAll();
    }

    function startOver() {
      clearState();
      st = freshState();
      selected = null;
      choiceMode = false;
      showConfirm = false;
      wrongChoices = {};
      letterUsed = {};
      helped = {};
      panelOpen = false;
      clearMsg();
      clearInput();
      setZoom(false);
      updateAll();
    }

    function renderPanel() {
      var s = summarize(st.regions);
      var allByHand = (s.solo + s.helped) >= 50;
      var n = stars(s.solo);
      var starText = '';
      for (var i = 0; i < 3; i++) starText += i < n ? '★' : '☆';
      var bonusLeft = BONUS_IDS.filter(function (id) { return !st.regions[id]; }).length;
      refs.panel.textContent = '';
      refs.panel.appendChild(el('h2', { class: 'mg-panel-title', text: allByHand ? 'You filled the map!' : 'Here’s your map!' }));
      refs.panel.appendChild(el('div', { class: 'mg-stars', role: 'img', 'aria-label': n + ' out of 3 stars', text: starText }));
      refs.panel.appendChild(el('p', { class: 'mg-counts', text:
        s.solo + ' on your own · ' + s.helped + ' with help · ' + s.shown + ' shown' }));
      var btns = el('div', { class: 'mg-panel-btns' });
      if (bonusLeft > 0) {
        btns.appendChild(el('button', { class: 'mg-btn primary', type: 'button', text: 'Bonus round: D.C. and territories', onclick: function () {
          panelOpen = false; updateAll(); } }));
      }
      btns.appendChild(confirmButton('Start over', 'Erase everything? Tap again', 'mg-btn', startOver));
      btns.appendChild(el('a', { class: 'mg-btn', href: homeHref, text: 'All decks' }));
      refs.panel.appendChild(btns);
    }

    /* ---------- rendering ---------- */

    var COLOR_CLASSES = ['mg-c0', 'mg-c1', 'mg-c2', 'mg-c3', 'mg-c4', 'mg-c5'];

    function paintClass(base, id, status, color) {
      var c = base;
      if (status === 'shown') c += ' is-shown';
      else if (status) c += ' is-named ' + COLOR_CLASSES[color % 6];
      return c;
    }

    function updateLabels() {
      data.regions.forEach(function (r) {
        var t = labelEls[r.id];
        var status = st.regions[r.id];
        var show = !!status && (!r.small || zoomed) && (r.id !== 'DC' || zoomed);
        t.style.display = show ? '' : 'none';
      });
    }

    function renderMap() {
      data.regions.forEach(function (r) {
        var p = pathEls[r.id];
        var status = st.regions[r.id];
        p.setAttribute('class', paintClass('mg-region', r.id, status, colorOf[r.id] || 0));
        p.setAttribute('aria-label', status ? displayName(r.id) : ('Unnamed ' + (r.kind === 'state' ? 'state' : 'region')));
      });
      if (dcDot) {
        dcDot.setAttribute('class', paintClass('mg-dcdot', 'DC', st.regions.DC, colorOf.DC || 0));
      }
      refs.selPath.setAttribute('d', selected && regionById[selected] ? regionById[selected].d : '');
      updateLabels();
    }

    function renderTiles() {
      TERRITORY_IDS.forEach(function (id) {
        var t = tileEls[id];
        if (!t) return;
        var status = st.regions[id];
        var idx = TERRITORY_IDS.indexOf(id);
        t.path.setAttribute('class', paintClass('mg-tile-path', id, status, idx + 1));
        t.name.textContent = status ? displayName(id) : '';
        t.btn.setAttribute('aria-label', status ? displayName(id) : 'Unnamed territory');
        t.btn.classList.toggle('is-sel', selected === id);
        t.btn.classList.toggle('is-named', !!status);
      });
    }

    function baseText() {
      if (!selected) return 'Type any state you know, or tap one on the map.';
      var k = kindOf(selected);
      var t = k === 'state' ? 'Which state is this?' : (k === 'district' ? 'Which place is this?' : 'Which territory is this?');
      if (letterUsed[selected]) {
        var nm = displayName(selected);
        t += ' Starts with ' + nm.charAt(0).toUpperCase() + ' · ' + letterCount(nm) + ' letters';
      }
      return t;
    }

    function renderPrompt() {
      if (!refs.promptText) return;
      refs.promptText.textContent = msg ? msg.text : baseText();
      refs.prompt.className = 'mg-prompt' + (msg ? ' is-' + msg.kind : '');
      refs.deselect.hidden = !selected;
    }

    function renderChips() {
      refs.chips.textContent = '';
      var id = suggest(refs.input.value, st.regions);
      if (!id) return;
      refs.chips.appendChild(el('button', { class: 'mg-chip', type: 'button', text: displayName(id), onclick: function () {
        refs.input.value = displayName(id);
        submitText(displayName(id), false);
      } }));
    }

    function lifeButton(label, cls, onclick, disabled) {
      return el('button', { class: 'mg-life-btn ' + (cls || ''), type: 'button', text: label, onclick: onclick, disabled: disabled });
    }

    function renderLife() {
      refs.life.textContent = '';
      if (!selected) {
        var allDone = !STATE_IDS.concat(BONUS_IDS).some(function (id) { return !st.regions[id]; });
        refs.life.appendChild(lifeButton('💡 Hint', '', doHint, allDone));
        return;
      }
      refs.life.appendChild(lifeButton('🔤 First letter', '', doFirstLetter, !!letterUsed[selected]));
      refs.life.appendChild(lifeButton('🎯 4 choices', '', doChoices, choiceMode));
      refs.life.appendChild(lifeButton(showConfirm ? 'Tap again to show' : '👀 Show me', showConfirm ? 'is-armed' : '', doShow, false));
    }

    function renderChoices() {
      refs.inputRow.hidden = choiceMode;
      refs.chips.hidden = choiceMode;
      refs.choices.hidden = !choiceMode;
      refs.choices.textContent = '';
      if (!choiceMode) return;
      var grid = el('div', { class: 'mg-choice-grid' });
      choiceList.forEach(function (id) {
        grid.appendChild(el('button', { class: 'mg-choice', type: 'button', text: displayName(id),
          disabled: !!wrongChoices[id], onclick: function () { onChoice(id); } }));
      });
      refs.choices.appendChild(grid);
      refs.choices.appendChild(el('button', { class: 'mg-link', type: 'button', text: 'Back to typing', onclick: backToTyping }));
    }

    function updateAll() {
      if (!data || disposed) return;
      refs.pill.textContent = pillText(st.regions);
      refs.panel.hidden = !panelOpen;
      renderMap();
      renderTiles();
      renderPrompt();
      renderLife();
      renderChoices();
    }

    /* ---------- API ---------- */

    function destroy() {
      disposed = true;
      tweenToken++;
      if (rafId && root.cancelAnimationFrame) root.cancelAnimationFrame(rafId);
      timers.forEach(function (id) { root.clearTimeout(id); });
      timers = [];
      winListeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2]); });
      winListeners = [];
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
    }

    function resetGame() {
      if (!data) { st = freshState(); return; }
      startOver();
    }

    load();
    return { destroy: destroy, reset: resetGame };
  }

  /* =====================================================================
   * PUBLIC API
   * ===================================================================== */

  var current = null;

  var api = {
    mount: function (containerEl, opts) {
      if (current) { current.destroy(); current = null; }
      current = createGame(containerEl, opts || {});
    },
    unmount: function () {
      if (current) { current.destroy(); current = null; }
    },
    progress: function () {
      return { done: summarize(loadState().regions).filled, total: 50 };
    },
    reset: function () {
      clearState();
      if (current) current.reset();
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      STATE_NAMES: STATE_NAMES, STATE_IDS: STATE_IDS, BONUS_IDS: BONUS_IDS,
      TERRITORY_IDS: TERRITORY_IDS, BONUS_NAMES: BONUS_NAMES, NE_SMALL: NE_SMALL,
      normalize: normalize, levenshtein: levenshtein, displayName: displayName,
      suggest: suggest, autoAccept: autoAccept, resolve: resolve, pendingExact: pendingExact, allNames: allNames,
      choiceOptions: choiceOptions, stars: stars, summarize: summarize, pillText: pillText,
      assignColors: assignColors, sanitize: sanitize, freshState: freshState,
      api: api
    };
  } else {
    root.FMHMapGame = api;
  }
})(typeof window !== 'undefined' ? window : this);
