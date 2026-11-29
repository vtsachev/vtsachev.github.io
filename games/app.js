/*
 * Family Guessing Games: engine.
 *
 * One IIFE. The pure helpers (normalize, isCorrect, typeahead, makeChoices, ...)
 * work in node and are exported as FMH (module.exports in node, window.FMH in
 * the browser). The DOM app only starts when a document exists.
 */
(function (root) {
  'use strict';

  /* =====================================================================
   * PURE HELPERS (unit-tested in node)
   * ===================================================================== */

  // Everything in normalize() except the leading-article strip. Typeahead uses
  // this so typing "the" does not collapse to an empty query.
  function normalizeCore(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // strip diacritics
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['\u2018\u2019\u02bc`]/g, '')            // apostrophes vanish
      .replace(/\./g, '')                                // periods vanish
      .replace(/[^a-z0-9\s]/g, ' ')                      // other punctuation -> space
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Full normalization used for matching answers.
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

  // Simple singular/plural forms of an already-normalized string.
  function numberVariants(t) {
    var out = [t + 's', t + 'es'];
    if (/y$/.test(t)) out.push(t.slice(0, -1) + 'ies');
    if (/ies$/.test(t) && t.length > 4) out.push(t.slice(0, -3) + 'y');
    if (/es$/.test(t) && t.length > 4) out.push(t.slice(0, -2));
    if (/s$/.test(t) && t.length > 3) out.push(t.slice(0, -1));
    return out;
  }

  function cardTargets(card) {
    var list = [card.answer].concat(card.acceptedAliases || []);
    var seen = {}, out = [];
    list.forEach(function (x) {
      var n = normalize(x);
      if (n && !seen[n]) { seen[n] = 1; out.push(n); }
    });
    return out;
  }

  // Is `guess` a correct answer for `card`? `dictionary` is the deck's list of
  // display strings; a guess that is exactly another dictionary entry is never
  // accepted through plural or fuzzy matching.
  function isCorrect(guess, card, dictionary) {
    var g = normalize(guess);
    if (!g) return false;
    var targets = cardTargets(card);
    if (targets.indexOf(g) !== -1) return true;

    var isOtherEntry = (dictionary || []).some(function (d) {
      var n = normalize(d);
      return n === g && targets.indexOf(n) === -1;
    });
    if (isOtherEntry) return false;

    // Plural / singular.
    var gv = numberVariants(g);
    if (targets.some(function (t) { return gv.indexOf(t) !== -1; })) return true;

    // Typo tolerance by target length.
    return targets.some(function (t) {
      var max = t.length <= 3 ? 0 : (t.length <= 7 ? 1 : 2);
      return max > 0 && levenshtein(g, t) <= max;
    });
  }

  // Up to `limit` dictionary entries for the typed text. Whole-string prefix
  // first, then prefix of any word, then substring. Order inside a tier is the
  // dictionary's own order, so nothing favours the right answer.
  function typeahead(input, dictionary, tried, limit) {
    var q = normalizeCore(input);
    if (!q) return [];
    limit = limit || 4;
    var skip = {};
    (tried || []).forEach(function (t) { skip[normalizeCore(t)] = 1; });
    // Tier order: the exact name, then names starting with the text, then names with a word
    // starting with it, then names containing it. Typing a full name always shows it first.
    var tiers = [[], [], []], exact = [];
    (dictionary || []).forEach(function (entry) {
      var n = normalizeCore(entry);
      if (skip[n]) return;
      if (n === q) exact.push(entry);
      else if (n.indexOf(q) === 0) tiers[0].push(entry);
      else if (n.split(' ').some(function (w) { return w.indexOf(q) === 0; })) tiers[1].push(entry);
      else if (n.indexOf(q) !== -1) tiers[2].push(entry);
    });
    return exact.concat(tiers[0], tiers[1], tiers[2]).slice(0, limit);
  }

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // The four multiple-choice options: the answer plus three distractors that
  // were not already tried, shuffled. Falls back to dictionary entries if the
  // distractor list runs short.
  function makeChoices(card, tried, rng, dictionary) {
    var targets = cardTargets(card);
    var skip = {};
    (tried || []).forEach(function (t) { skip[normalize(t)] = 1; });
    var taken = {};
    function usable(x) {
      var n = normalize(x);
      if (!n || skip[n] || taken[n] || targets.indexOf(n) !== -1) return false;
      taken[n] = 1;
      return true;
    }
    // A card's rival (the tempting wrong answer, such as a state's biggest city) is always offered.
    var pool = card.rival && usable(card.rival) ? [card.rival] : [];
    pool = pool.concat(shuffle((card.plausibleDistractors || []).filter(usable), rng).slice(0, 3 - pool.length));
    if (pool.length < 3) {
      shuffle(dictionary || [], rng).forEach(function (d) {
        if (pool.length < 3 && usable(d)) pool.push(d);
      });
    }
    return shuffle([card.answer].concat(pool), rng);
  }

  function titleCase(s) {
    return String(s).trim().replace(/\s+/g, ' ').toLowerCase()
      .replace(/(^|[\s\-(])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); });
  }

  // How a wrong guess is shown in "Already tried".
  function displayGuess(raw, dictionary) {
    var n = normalize(raw);
    var hit = (dictionary || []).filter(function (d) { return normalize(d) === n; })[0];
    return hit || titleCase(String(raw).replace(/[\s.,!?;:]+$/, '')).slice(0, 30);
  }

  var PRAISE_WON = ['You got it!', "That's correct!", 'Nailed it!', 'Well done!', 'Brilliant!',
    'Yes! Well spotted!', 'Good thinking!', 'Right on!', 'Boom! Correct!', 'Awesome guess!',
    'You cracked it!', 'Correct!', 'Exactly right!', 'Sharp eyes!'];
  var PRAISE_REVEALED = ['Now you know!', 'Tricky one!', 'Good try!', 'That was a tough one!', 'Here it is!'];
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

  function starsFor(usedChoices, extraShown) {
    return usedChoices ? 1 : (extraShown ? 2 : 3);
  }

  // ---- Grouping (play by continent, etc.) ----
  var GROUP_ORDER = {
    continent: ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'],
    kind: ['Fruits', 'Vegetables and Grains', 'Nuts and Seeds', 'Spices, Sweets and Drinks']
  };
  var GROUP_EMOJI = {
    'Africa': '\uD83C\uDF0D', 'Asia': '\uD83C\uDF0F', 'Europe': '\uD83C\uDFF0',
    'North America': '\uD83D\uDDFD', 'South America': '\uD83C\uDF0E', 'Oceania': '\uD83C\uDFDD\uFE0F',
    'Fruits': '\uD83C\uDF53', 'Vegetables and Grains': '\uD83C\uDF3D', 'Nuts and Seeds': '\uD83E\uDD5C', 'Spices, Sweets and Drinks': '\uD83C\uDF6B'
  };

  // "North America" -> "north-america"
  function slugify(s) {
    return normalizeCore(s).replace(/\s+/g, '-');
  }

  // Groups that have at least one card: [{name, slug, cards}]. Known fields
  // (continent) follow their fixed order; anything else comes after, A to Z.
  function groupsOf(cards, field) {
    var byName = Object.create(null), names = [];
    (cards || []).forEach(function (c) {
      var v = c ? c[field] : null;
      if (v == null || v === '') return;
      v = String(v);
      if (!byName[v]) { byName[v] = []; names.push(v); }
      byName[v].push(c);
    });
    var order = GROUP_ORDER[field] || [];
    names.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia === -1 && ib === -1) { a = a.toLowerCase(); b = b.toLowerCase(); return a < b ? -1 : (a > b ? 1 : 0); }
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
    return names.map(function (n) { return { name: n, slug: slugify(n), cards: byName[n] }; });
  }

  // Cards for a group slug; 'all' is every card. null when the slug is unknown.
  function cardsInGroup(cards, field, slug) {
    if (slug === 'all') return (cards || []).slice();
    var hit = groupsOf(cards, field).filter(function (g) { return g.slug === slug; })[0];
    return hit ? hit.cards : null;
  }

  // Progress of a list of cards against the deck's seen ids.
  function groupProgress(cards, seenIds) {
    var ids = {};
    (cards || []).forEach(function (c) { ids[c.id] = 1; });
    var seen = {}, n = 0;
    (seenIds || []).forEach(function (id) { if (ids[id] && !seen[id]) { seen[id] = 1; n++; } });
    var total = (cards || []).length;
    return { seen: n, total: total, done: total > 0 && n >= total };
  }

  function groupEmoji(name) { return GROUP_EMOJI[name] || '\uD83C\uDF10'; }

  // "All countries" from a placeholder like "Type a country…".
  function allLabel(placeholder) {
    var m = /^type an? (.+?)\s*[\u2026.]*$/i.exec(String(placeholder || '').trim());
    var noun = m ? m[1].toLowerCase() : 'cards';
    if (m) {
      if (/[^aeiou]y$/.test(noun)) noun = noun.slice(0, -1) + 'ies';
      else if (/(s|x|ch|sh)$/.test(noun)) noun += 'es';
      else noun += 's';
    }
    return 'All ' + noun;
  }

  // Label of the "everything" tile in a group chooser. Decks grouped by
  // continent are always about countries, even when the guess is a city.
  function allLabelFor(meta) {
    if (meta && meta.allLabel) return String(meta.allLabel);
    if (meta && meta.groupBy === 'continent') return 'All countries';
    return allLabel(meta && meta.placeholder);
  }

  // ---- Home sections ----
  // [{name, items}] in the order sections first appear; decks without a
  // section go last under a null name (no heading).
  function sectionGroups(metas) {
    var names = [], by = Object.create(null), rest = [];
    (metas || []).forEach(function (m) {
      var s = m && m.section ? String(m.section) : '';
      if (!s) { rest.push(m); return; }
      if (!by[s]) { by[s] = []; names.push(s); }
      by[s].push(m);
    });
    var out = names.map(function (n) { return { name: n, items: by[n] }; });
    if (rest.length) out.push({ name: null, items: rest });
    return out;
  }

  // ---- Question banner / stage text ----
  // Size class for a question name: long names get smaller type so they fit.
  function promptSize(name) {
    var n = String(name == null ? '' : name).length;
    return n > 30 ? 'xlong' : (n > 22 ? 'long' : 'normal');
  }

  // Which kind of stage a card gets: its picture, the map, or big text.
  function stageKind(card) {
    if (card && card.image) return 'image';
    // A map marked hideUntilReveal would give the answer away (a star on the capital shows
    // which state it is), so the card plays as a text card and the map appears with the answer.
    if (card && card.map && !card.map.hideUntilReveal) return 'map';
    return 'text';
  }

  // ---- Map helpers ----
  function round1(x) { return Math.round(x * 10) / 10; }

  // Points of a 5-point star centred on (cx, cy).
  function starPoints(cx, cy, outer, inner) {
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var rad = i % 2 === 0 ? outer : inner;
      var a = -Math.PI / 2 + i * Math.PI / 5;
      pts.push(round1(cx + Math.cos(a) * rad) + ',' + round1(cy + Math.sin(a) * rad));
    }
    return pts.join(' ');
  }

  // Capital position from the map data ({xy:[x,y]} or a bare [x,y]); null if unknown.
  function capitalXY(map, id) {
    var c = map && map.capitals && map.capitals[id];
    var xy = c && (Array.isArray(c) ? c : c.xy);
    return xy && xy.length === 2 && isFinite(xy[0]) && isFinite(xy[1]) ? [+xy[0], +xy[1]] : null;
  }

  // Ring drawn around a tiny state: centred on its bounding box, radius ~22.
  function ringFor(region) {
    var b = region && region.bbox;
    if (!b || b.length !== 4) return null;
    var w = b[2] - b[0], hh = b[3] - b[1];
    var r = Math.max(22, Math.min(34, Math.max(w, hh) / 2 + 6));
    return { cx: round1((b[0] + b[2]) / 2), cy: round1((b[1] + b[3]) / 2), r: round1(r) };
  }

  // Where the capital's name goes next to its star, kept inside the map box.
  // Right of the star if it fits, else left; a name that fits neither side is
  // pinned to the right edge. The baseline stays far enough from the top and
  // bottom edges for the letters to be fully inside.
  function labelPlacement(sx, sy, text, opts) {
    opts = opts || {};
    var W = opts.width || 960, H = opts.height || 600;
    var fs = opts.fontSize || 32, gap = opts.gap == null ? 8 : opts.gap;
    var starR = opts.starRadius || 27, pad = opts.pad == null ? 6 : opts.pad;
    var w = String(text == null ? '' : text).length * fs * 0.6 + 4;
    var x = sx + starR + gap, anchor = 'start';
    if (x + w > W - pad) {
      x = sx - starR - gap; anchor = 'end';
      if (x - w < pad) { x = Math.max(pad, W - pad - w); anchor = 'start'; }
    }
    var y = sy + fs * 0.35;
    y = Math.max(fs * 0.85 + pad, Math.min(H - pad - fs * 0.25, y));
    return { x: round1(x), y: round1(y), anchor: anchor, width: round1(w) };
  }

  // ---- Photo credits ----
  // Plan for the credits page. items: [{id, title, emoji, cards}]. Per deck:
  // rows for cards that have a credit or an answer-picture credit, whether the
  // deck's cards use the map, and a count of pictures already listed under an
  // earlier deck (same sourceUrl), which collapse into one "same images" line.
  function creditKey(c) {
    return c && c.sourceUrl ? String(c.sourceUrl) : null;
  }
  function creditPlan(items) {
    var firstDeck = Object.create(null);
    return (items || []).map(function (it) {
      var rows = [], dupFrom = [], dupCount = 0, usesMap = false;
      var mine = [];
      (it.cards || []).forEach(function (card, i) {
        if (card && card.map && !card.image) usesMap = true;
        [['image', card && card.credit], ['reveal', card && card.revealCredit], ['city', card && card.city && card.city.credit]].forEach(function (p) {
          var c = p[1];
          if (!c) return;
          var key = creditKey(c);
          if (key && firstDeck[key] && firstDeck[key] !== it.title) {
            dupCount++;
            if (dupFrom.indexOf(firstDeck[key]) === -1) dupFrom.push(firstDeck[key]);
            return;
          }
          if (key) mine.push(key);
          rows.push({ cardIndex: i, cardId: card.id, which: p[0], credit: c });
        });
      });
      mine.forEach(function (k) { if (!firstDeck[k]) firstDeck[k] = it.title; });
      return { id: it.id, title: it.title, emoji: it.emoji, rows: rows, usesMap: usesMap, dupCount: dupCount, dupFrom: dupFrom };
    });
  }

  // Per-run counters: both the streak shown while playing and the best streak
  // on the summary start from zero whenever a deck or group run starts.
  function freshStreaks() { return { streak: 0, bestStreak: 0 }; }

  var FMH = {
    allLabelFor: allLabelFor,
    currentRoute: currentRoute,
    deckHref: deckHref,
    groupHref: groupHref,
    trackPath: trackPath,
    sectionGroups: sectionGroups,
    promptSize: promptSize,
    stageKind: stageKind,
    starPoints: starPoints,
    capitalXY: capitalXY,
    ringFor: ringFor,
    labelPlacement: labelPlacement,
    outlineView: outlineView,
    creditPlan: creditPlan,
    freshStreaks: freshStreaks,
    slugify: slugify,
    groupsOf: groupsOf,
    cardsInGroup: cardsInGroup,
    groupProgress: groupProgress,
    groupEmoji: groupEmoji,
    allLabel: allLabel,
    normalize: normalize,
    normalizeCore: normalizeCore,
    levenshtein: levenshtein,
    isCorrect: isCorrect,
    typeahead: typeahead,
    makeChoices: makeChoices,
    displayGuess: displayGuess,
    titleCase: titleCase,
    starsFor: starsFor,
    shuffle: shuffle
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FMH;
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  root.FMH = FMH;

  /* =====================================================================
   * BROWSER APP
   * ===================================================================== */

  var STORAGE_KEY = 'fmh:v1';
  var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var appEl = document.getElementById('app');

  // ---- Persistence: localStorage with an in-memory fallback ----
  var memoryStore = null;
  function loadStore() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && parsed.decks) return parsed;
    } catch (e) { /* private mode or bad JSON */ }
    return memoryStore || { decks: {} };
  }
  function saveStore(s) {
    memoryStore = s;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) { /* keep memory copy */ }
  }
  function clearStore() {
    memoryStore = { decks: {} };
    try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }
  function deckState(id) {
    var s = loadStore();
    var d = s.decks[id] || {};
    return {
      seen: Array.isArray(d.seen) ? d.seen : [],
      stars: d.stars && typeof d.stars === 'object' ? d.stars : {},
      bestTotal: d.bestTotal || 0
    };
  }
  function saveDeckState(id, d) {
    var s = loadStore();
    s.decks[id] = d;
    saveStore(s);
  }

  // ---- Data loading ----
  var decksMeta = null;
  var deckCache = {};      // id -> Promise<{cards, dict}>
  var session = { streak: 0 };
  var routeToken = 0;      // invalidates stale async renders
  var timers = [];         // transient timers cleared on every route change

  // Data files carry the same ?v= as this script (set once in index.html), so a new release
  // never mixes fresh code with a browser-cached game list, deck or map.
  var ASSET_V = (function () {
    try {
      var src = typeof document !== 'undefined' && document.currentScript && document.currentScript.src;
      var m = src && src.match(/[?&]v=([^&#]+)/);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  })();
  function versioned(url) {
    return ASSET_V ? url + (url.indexOf('?') === -1 ? '?' : '&') + 'v=' + ASSET_V : url;
  }

  function fetchJSON(url) {
    url = versioned(url);
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }
  function loadDecksMeta() {
    if (!decksMeta) decksMeta = fetchJSON('data/decks.json');
    return decksMeta;
  }
  // The U.S. map, fetched once and kept in memory.
  var mapPromise = null;
  var mapCredit = null;
  function fetchMap() {
    if (!mapPromise) {
      mapPromise = fetchJSON('data/us-map.json').then(function (d) {
        if (!d || !Array.isArray(d.regions)) throw new Error('bad map');
        mapCredit = d.credit || null;
        return d;
      });
      mapPromise.catch(function () { mapPromise = null; });
    }
    return mapPromise;
  }

  function mapGame() { return window.FMHMapGame && typeof window.FMHMapGame.mount === 'function' ? window.FMHMapGame : null; }

  // Home/credits entry for one deck: map-game decks have no card file.
  function loadItem(m) {
    if (m.type === 'mapgame') return Promise.resolve({ meta: m, data: null });
    return loadDeck(m).then(function (d) { return { meta: m, data: d }; },
                            function () { return { meta: m, data: null }; });
  }

  function loadDeck(meta) {
    if (!deckCache[meta.id]) {
      deckCache[meta.id] = Promise.all([
        fetchJSON(meta.file),
        fetchJSON(meta.dictionary).catch(function () { return null; })
      ]).then(function (res) {
        var cards = (res[0] && res[0].cards) || [];
        if (!cards.length) throw new Error('empty deck');
        var dict = res[1];
        if (!Array.isArray(dict)) {
          // Dictionary missing: fall back to every answer and distractor.
          var seen = {};
          dict = [];
          cards.forEach(function (c) {
            [c.answer].concat(c.plausibleDistractors || []).forEach(function (x) {
              if (!seen[x]) { seen[x] = 1; dict.push(x); }
            });
          });
        }
        return { cards: cards, dict: dict };
      });
      deckCache[meta.id].catch(function () { delete deckCache[meta.id]; });
    }
    return deckCache[meta.id];
  }

  // ---- Tiny DOM helper (textContent only, never innerHTML with data) ----
  function h(tag, props) {
    var el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var kid = arguments[i];
      if (kid == null || kid === false) continue;
      el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return el;
  }
  function mount() {
    var kids = Array.prototype.slice.call(arguments).filter(function (k) { return k != null && k !== false; });
    appEl.replaceChildren.apply(appEl, kids);
    window.scrollTo(0, 0);
  }
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function pluralize(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  // ---- Routing ----
  var mapMounted = false;
  function unmountMapGame() {
    if (!mapMounted) return;
    mapMounted = false;
    var g = window.FMHMapGame;
    try { if (g && typeof g.unmount === 'function') g.unmount(); } catch (e) { /* never block navigation */ }
  }

  // ---- Anonymous usage counts (GoatCounter: no cookies, no personal data) ----
  // Only fixed names are sent: which screen, which game, how many cards. Never guesses.
  var trackQueue = [];
  var playCounts = {};
  var MILESTONES = { 1: 1, 5: 1, 10: 1, 25: 1, 50: 1, 100: 1 };
  function track(path, isEvent) {
    var v = { path: path, title: path, event: !!isEvent };
    try {
      var g = window.goatcounter;
      if (g && typeof g.count === 'function') g.count(v);
      else if (trackQueue.length < 40) trackQueue.push(v);
    } catch (e) { /* counting must never break the game */ }
  }
  window.FMHTrack = function (path) { track(String(path), true); };
  window.FMHFlushTrack = function () {
    var q = trackQueue; trackQueue = [];
    q.forEach(function (v) { track(v.path, v.event); });
  };
  function trackCard(deckId, outcome) {
    track('card/' + deckId + '/' + outcome, true);
    var n = playCounts[deckId] = (playCounts[deckId] || 0) + 1;
    if (MILESTONES[n]) track('played/' + deckId + '/' + n, true);
  }

  // ---- Where we are ----
  // A game can be opened three ways: its own page (/games/state-flags/, which sets
  // window.FMH_START and may add "#africa" for a group), an in-app link
  // ("#/deck/flags"), or the home page.
  function currentRoute(hash, start) {
    hash = String(hash || '');
    if (/^#\//.test(hash)) return hash;
    if (start) {
      var sub = hash.replace(/^#/, '').replace(/[^\w-]/g, '');
      return String(start) + (sub && /^#\/deck\//.test(start) ? '/' + sub : '');
    }
    return '#/';
  }
  // Link to a game: its own page when it has one, else the in-app route.
  function deckHref(meta) {
    if (meta && meta.slug) return meta.slug + '/#';
    return (meta && meta.type === 'mapgame' ? '#/map/' : '#/deck/') + (meta ? meta.id : '');
  }
  function groupHref(meta, slug) {
    return meta && meta.slug ? meta.slug + '/#' + slug : '#/deck/' + meta.id + '/' + slug;
  }
  // The path reported to the visit counter: fixed names only.
  function trackPath(routeStr, metas) {
    var m = String(routeStr).match(/^#\/(deck|map)\/([\w-]+)(?:\/([\w-]+))?/);
    if (m) {
      var meta = (metas || []).filter(function (x) { return x.id === m[2]; })[0];
      return '/games/' + (meta && meta.slug ? meta.slug : m[1] + '/' + m[2]) + '/' + (m[3] ? m[3].toLowerCase() : '');
    }
    if (String(routeStr).indexOf('#/credits') === 0) return '/games/credits';
    return '/games/';
  }

  function route() {
    clearTimers();
    unmountMapGame();
    var token = ++routeToken;
    var hash = currentRoute(window.location.hash, window.FMH_START);
    loadDecksMeta().then(function (metas) { track(trackPath(hash, metas), false); }, function () { track(trackPath(hash, []), false); });
    var m;
    if ((m = hash.match(/^#\/deck\/([\w-]+)(?:\/([\w-]+))?/))) openDeck(m[1], m[2] ? m[2].toLowerCase() : '', token);
    else if ((m = hash.match(/^#\/map\/([\w-]+)/))) openMapGame(m[1], token);
    else if (hash.indexOf('#/credits') === 0) renderCredits(token);
    else renderHome(token);
  }

  function openMapGame(id, token) {
    mount(h('p', { class: 'notice', text: 'Loading…' }));
    loadDecksMeta().then(function (metas) {
      if (token !== routeToken) return;
      var meta = metas.filter(function (x) { return x.id === id && x.type === 'mapgame'; })[0];
      var g = mapGame();
      if (!meta) { mount(errorBox('Sorry, that game could not be found.')); return; }
      if (!g) { mount(errorBox('This game is coming soon.')); return; }
      appEl.replaceChildren();
      window.scrollTo(0, 0);
      mapMounted = true;
      try {
        g.mount(appEl, { homeHref: '#/', mapUrl: versioned('data/us-map.json'), title: meta.title });
      } catch (e) {
        mapMounted = false;
        mount(errorBox('Sorry, this game could not start.'));
      }
    }).catch(function () {
      if (token !== routeToken) return;
      mount(errorBox('Sorry, the games could not load. Check your connection and try again.'));
    });
  }

  function errorBox(msg) {
    return h('div', { class: 'error-box', role: 'alert' },
      h('p', { text: msg }),
      h('p', {}, h('a', { class: 'btn secondary', href: '#/', text: '← Back to decks' })));
  }

  // ---------------------------------------------------------------------
  // Home
  // ---------------------------------------------------------------------
  function renderHome(token) {
    mount(h('p', { class: 'notice', text: 'Loading…' }));
    loadDecksMeta().then(function (metas) {
      return Promise.all(metas.map(loadItem));
    }).then(function (items) {
      if (token !== routeToken) return;
      var byId = {};
      items.forEach(function (it) { byId[it.meta.id] = it; });

      function tile(it) {
        function body(cls, href, progressText, done) {
          var kids = [
            h('span', { class: 'emoji', 'aria-hidden': 'true', text: it.meta.emoji }),
            h('h3', { text: it.meta.title }),
            h('p', { class: 'blurb', text: it.meta.blurb }),
            h('p', { class: 'progress', text: progressText })
          ];
          var props = { class: 'deck-card' + cls };
          if (href) props.href = href;
          return h.apply(null, [href ? 'a' : 'div', props].concat(kids));
        }
        if (it.meta.type === 'mapgame') {
          var g = mapGame();
          if (!g) return body(' unavailable', null, 'Coming soon');
          var p = { done: 0, total: 50 };
          try { var q = g.progress(); if (q && isFinite(q.done) && isFinite(q.total)) p = q; } catch (e) { /* keep zero */ }
          return body(p.total > 0 && p.done >= p.total ? ' done' : '', deckHref(it.meta), p.done + '/' + p.total + ' named');
        }
        if (!it.data) return body(' unavailable', null, 'Coming soon');
        var total = it.data.cards.length;
        var ids = {};
        it.data.cards.forEach(function (c) { ids[c.id] = 1; });
        var seen = deckState(it.meta.id).seen.filter(function (id) { return ids[id]; }).length;
        return body(seen >= total ? ' done' : '', deckHref(it.meta), seen + '/' + total + ' played' + (it.meta.groupBy ? ' \u00b7 by ' + it.meta.groupBy : ''));
      }

      var sections = h('div', { class: 'home-sections' });
      sectionGroups(items.map(function (it) { return it.meta; })).forEach(function (sec) {
        var list = h('div', { class: 'deck-list' });
        sec.items.forEach(function (m) { list.appendChild(tile(byId[m.id])); });
        sections.appendChild(h('section', { class: 'deck-section' },
          sec.name ? h('h2', { class: 'section-head', text: sec.name }) : null,
          list));
      });
      mount(
        h('header', { class: 'home-head' },
          h('h1', { text: 'Family Guessing Games' }),
          h('p', { text: 'Name states, countries and foods. Play together on one phone.' }),
          h('p', { class: 'home-how', text: 'Type your guess. If you are stuck, every game has hints.' })),
        sections,
        homeFooter());
    }).catch(function () {
      if (token !== routeToken) return;
      mount(errorBox('Sorry, the games could not load. Check your connection and try again.'));
    });
  }

  function homeFooter() {
    var armed = false;
    var resetBtn = h('button', { class: 'link-btn', type: 'button', text: 'Reset progress' });
    resetBtn.addEventListener('click', function () {
      if (!armed) {
        armed = true;
        resetBtn.textContent = 'Tap again to erase progress';
        later(function () { armed = false; resetBtn.textContent = 'Reset progress'; }, 3000);
        return;
      }
      clearStore();
      var g = window.FMHMapGame;
      try { if (g && typeof g.reset === 'function') g.reset(); } catch (e) { /* keep going */ }
      session.streak = 0;
      route();
    });
    return h('footer', { class: 'home-foot' },
      resetBtn,
      h('a', { href: '#/credits', text: 'Photo credits' }),
      h('a', { href: '/', text: '← tsachev.us' }));
  }

  // ---------------------------------------------------------------------
  // Credits
  // ---------------------------------------------------------------------
  function renderCredits(token) {
    mount(h('p', { class: 'notice', text: 'Loading…' }));
    loadDecksMeta().then(function (metas) {
      return Promise.all(metas.map(loadItem));
    }).then(function (items) {
      var loaded = items.filter(function (it) { return it.data; });
      var plan = creditPlan(loaded.map(function (it) {
        return { id: it.meta.id, title: it.meta.title, emoji: it.meta.emoji, cards: it.data.cards };
      }));
      var needMap = plan.some(function (p) { return p.usesMap; });
      return (needMap ? fetchMap().catch(function () { return null; }) : Promise.resolve(null)).then(function (mapData) {
        return { loaded: loaded, plan: plan, mapData: mapData };
      });
    }).then(function (res) {
      if (token !== routeToken) return;
      var page = h('section', { class: 'credits' },
        h('a', { class: 'back-btn', href: '#/', text: '← Decks' }),
        h('h1', { text: 'Photo credits' }),
        h('p', { class: 'intro', text: 'Pictures come from Wikimedia Commons and the map comes from the U.S. Census Bureau. Thank you to the photographers and artists! Answers stay hidden until you have played a card.' }));
      res.plan.forEach(function (p, di) {
        var it = res.loaded[di];
        var seen = {};
        deckState(it.meta.id).seen.forEach(function (id) { seen[id] = 1; });
        var label = it.meta.title || (it.meta.id.charAt(0).toUpperCase() + it.meta.id.slice(1));
        var ul = h('ul', { class: 'credit-list' });
        p.rows.forEach(function (row) {
          var tag = label + ' #' + (row.cardIndex + 1) + (row.which === 'reveal' ? ' (answer picture)' : row.which === 'city' ? ' (city photo)' : '');
          creditRow(ul, tag, row.credit, !!seen[row.cardId]);
        });
        if (p.dupCount) {
          ul.appendChild(h('li', {}, h('b', { text: it.meta.title + ': same images as ' + p.dupFrom.join(', ') }),
            h('span', { class: 'meta', text: pluralize(p.dupCount, 'picture') + ' already credited above' })));
        }
        if (p.usesMap && res.mapData && res.mapData.credit) {
          var mc = res.mapData.credit;
          ul.appendChild(h('li', {}, h('b', { text: 'Map' }),
            h('span', { class: 'meta' }, (mc.author || 'Unknown author') + ' · ' + (mc.license || '') + ' · ',
              mc.sourceUrl ? h('a', { href: mc.sourceUrl, target: '_blank', rel: 'noopener', text: 'source' }) : '')));
        }
        if (!ul.children.length) return;
        page.appendChild(h('h2', { text: it.meta.emoji + ' ' + it.meta.title }));
        page.appendChild(ul);
      });
      mount(page);
    }).catch(function () {
      if (token !== routeToken) return;
      mount(errorBox('Sorry, the credits could not load.'));
    });
  }

  function creditRow(ul, tag, c, revealed) {
    if (!c) return;
    var head = revealed && c.title ? tag + ': ' + c.title : tag;
    var meta = h('span', { class: 'meta' }, (c.author || 'Unknown author') + ' · ');
    if (c.licenseUrl) meta.appendChild(h('a', { href: c.licenseUrl, target: '_blank', rel: 'noopener', text: c.license || 'Licence' }));
    else meta.appendChild(document.createTextNode(c.license || 'Licence'));
    if (c.sourceUrl) {
      meta.appendChild(document.createTextNode(' · '));
      meta.appendChild(h('a', { href: c.sourceUrl, target: '_blank', rel: 'noopener', text: 'source' }));
    }
    var li = h('li', {}, h('b', { text: head }), meta);
    if (c.changes) li.appendChild(h('span', { class: 'meta', text: ' · Changes: ' + c.changes }));
    ul.appendChild(li);
  }

  // ---------------------------------------------------------------------
  // Deck run
  // ---------------------------------------------------------------------
  var run = null; // {meta, cards, dict, queue, idx, bestStreak}

  function openDeck(id, slug, token) {
    mount(h('p', { class: 'notice', text: 'Loading…' }));
    loadDecksMeta().then(function (metas) {
      var meta = metas.filter(function (m) { return m.id === id; })[0];
      if (!meta) throw new Error('unknown deck');
      return loadDeck(meta).then(function (d) { return { meta: meta, data: d }; });
    }).then(function (res) {
      if (token !== routeToken) return;
      var field = res.meta.groupBy;
      var groupCards = res.data.cards, groupName = res.meta.title, groupSlug = 'all';
      if (field) {
        var found = slug ? cardsInGroup(res.data.cards, field, slug) : null;
        if (!found) { renderChooser(res.meta, res.data); return; }
        groupCards = found;
        groupSlug = slug;
        if (slug !== 'all') {
          groupName = groupsOf(res.data.cards, field).filter(function (g) { return g.slug === slug; })[0].name;
        }
      }
      var seen = {};
      deckState(res.meta.id).seen.forEach(function (x) { seen[x] = 1; });
      var unseen = groupCards.filter(function (c) { return !seen[c.id]; });
      // Every deck or group run (including "Play again") starts its streaks at 0.
      var st = freshStreaks();
      session.streak = st.streak;
      run = {
        meta: res.meta, cards: res.data.cards, dict: res.data.dict,
        grouped: !!field, groupCards: groupCards, groupName: groupName, groupSlug: groupSlug,
        queue: shuffle(unseen), idx: 0, bestStreak: st.bestStreak
      };
      if (!run.queue.length) renderSummary();
      else startCard();
    }).catch(function () {
      if (token !== routeToken) return;
      mount(errorBox('Sorry, this deck could not load. Try again in a moment.'));
    });
  }

  function seenCount() {
    return groupProgress(run.groupCards, deckState(run.meta.id).seen).seen;
  }

  // ---------------------------------------------------------------------
  // Chooser (decks with groupBy): All + one card per group
  // ---------------------------------------------------------------------
  function renderChooser(meta, data) {
    var seenIds = deckState(meta.id).seen;
    function chooseCard(slug, emoji, name, cards) {
      var p = groupProgress(cards, seenIds);
      return h('a', { class: 'deck-card' + (p.done ? ' done' : ''), href: groupHref(meta, slug) },
        h('span', { class: 'emoji', 'aria-hidden': 'true', text: emoji }),
        h('h2', { text: name }),
        h('p', { class: 'progress', text: (p.done ? '\u2713 ' : '') + p.seen + '/' + p.total + ' played' }));
    }
    var list = h('div', { class: 'deck-list' },
      chooseCard('all', meta.groupBy === 'continent' ? groupEmoji('') : (meta.emoji || groupEmoji('')), allLabelFor(meta), data.cards));
    groupsOf(data.cards, meta.groupBy).forEach(function (g) {
      list.appendChild(chooseCard(g.slug, groupEmoji(g.name), g.name, g.cards));
    });
    mount(h('section', { class: 'chooser' },
      h('a', { class: 'back-btn', href: '#/', text: '\u2190 Decks' }),
      h('h1', { text: meta.title }),
      list));
  }

  function preload(card) {
    if (!card) return;
    if (card.image) { var img = new Image(); img.src = card.image; }
    if (card.revealImage) { var r = new Image(); r.src = card.revealImage; }
    if (stageKind(card) === 'map') fetchMap().catch(function () { /* the card shows its own fallback */ });
  }

  function startCard() {
    clearTimers();
    var card = run.queue[run.idx];
    var cs = {
      card: card, tried: [], extraShown: false, mode: 'typing',
      choices: null, choiceState: [], fiftyUsed: false, usedChoices: false, over: false
    };
    buildPlay(cs);
    preload(run.queue[run.idx + 1]);
  }

  // ---------------------------------------------------------------------
  // Play screen
  // ---------------------------------------------------------------------
  function clueItem(clue, extra, animate) {
    return h('li', { class: (extra ? 'extra' : '') + (animate ? ' fade-in' : '') },
      h('b', { text: clue.hook }), clue.text);
  }

  // ---- Question banner above the stage ----
  function promptBanner(p) {
    return h('p', { class: 'prompt' },
      p.lead ? h('span', { class: 'prompt-lead', text: p.lead }) : null,
      // The tail ("?") lives inside the name so it can never wrap onto a line of its own.
      h('strong', { class: 'prompt-name size-' + promptSize(p.name) },
        p.name, p.tail ? h('span', { class: 'prompt-tail', text: p.tail }) : null));
  }

  // ---- U.S. map stage ----
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }
  var STAR_OUTER = 27, STAR_INNER = 11, LABEL_FONT = 32;

  /*
   * <svg class="us-map" viewBox role="img" aria-label="Map of the United States...">
   *   <g class="map-regions"><path class="map-region [is-highlight|is-reveal]" data-id d/> ...</g>
   *   <g class="map-ring [is-reveal]"><circle class="ring-halo"/><circle class="ring-line"/></g>   (tiny states only)
   *   <g class="map-star [is-done]" transform="translate(x y)"><polygon class="map-star-shape" points/></g>
   *   <g class="map-label"><text class="map-label-halo"/><text class="map-label-text"/></g>        (after reveal)
   * </svg>
   * spec: {highlight, star, revealHighlight, revealLabel}; the answer never appears
   * in the markup until `revealed` is true.
   */
  // View box that frames one outline (w by h map units), padded, for the 16:10 stage.
  // Returns {viewBox, star}: star is the star's outer radius in map units, sized to be
  // about 11px on a phone-sized stage whatever the state's size or shape.
  function outlineView(w, hgt) {
    w = Math.max(Number(w) || 0, 1); hgt = Math.max(Number(hgt) || 0, 1);
    var pad = Math.max(w, hgt) * 0.1;
    var vw = w + pad * 2, vh = hgt + pad * 2;
    var scale = Math.min(358 / vw, 224 / vh);       // px per map unit at phone size
    return { viewBox: [round1(-pad), round1(-pad), round1(vw), round1(vh)].join(' '), star: round1(11 / scale) };
  }

  // One state drawn alone, north up, in detail (no neighbours, no hint of where it sits in
  // the country), with a star on its capital. Used while guessing; the full map appears
  // with the answer. Outlines come from mapData.outlines: {ID: {w, h, d, star: [x, y]}}.
  function buildOutlineSvg(mapData, spec) {
    var o = mapData.outlines && mapData.outlines[spec.outline];
    if (!o || !o.d) return null;
    var view = outlineView(o.w, o.h);
    var svg = svgEl('svg', {
      'class': 'us-map map-outline', viewBox: view.viewBox, role: 'img', focusable: 'false',
      preserveAspectRatio: 'xMidYMid meet',
      'aria-label': 'Outline of one state with a star on its capital'
    });
    svg.appendChild(svgEl('path', { 'class': 'map-region is-outline', d: o.d, 'vector-effect': 'non-scaling-stroke' }));
    if (spec.star && o.star) {
      var sg = svgEl('g', { 'class': 'map-star', transform: 'translate(' + o.star[0] + ' ' + o.star[1] + ')' });
      sg.appendChild(svgEl('polygon', { 'class': 'map-star-shape', 'vector-effect': 'non-scaling-stroke',
        points: starPoints(0, 0, view.star, round1(view.star * 0.42)) }));
      svg.appendChild(sg);
    }
    return svg;
  }

  function buildMapSvg(mapData, spec, revealed) {
    var hideStar = false;
    if (spec.outline && !revealed) {
      var alone = buildOutlineSvg(mapData, spec);
      if (alone) return alone;
      // No outline data (an old cached map file): never fall back to a star on the country
      // map, which would give the state away. Show the plain map until the answer.
      hideStar = true;
    }
    var vb = String(mapData.viewBox || '0 0 960 600');
    var parts = vb.split(/\s+/).map(Number);
    var W = parts[2] || 960, H = parts[3] || 600;
    var revealId = revealed && spec.revealHighlight ? spec.revealHighlight : null;
    var svg = svgEl('svg', {
      'class': 'us-map', viewBox: vb, role: 'img', focusable: 'false',
      preserveAspectRatio: 'xMidYMid meet',
      'aria-label': 'Map of the United States' + (spec.highlight || spec.star ? ' with one place marked' : '')
    });
    var gRegions = svgEl('g', { 'class': 'map-regions' });
    var byId = {}, regionById = {};
    mapData.regions.forEach(function (reg) {
      var cls = 'map-region';
      if (reg.id === revealId) cls += ' is-reveal';
      else if (reg.id === spec.highlight) cls += ' is-highlight';
      var p = svgEl('path', { 'class': cls, 'data-id': reg.id, d: reg.d });
      byId[reg.id] = p; regionById[reg.id] = reg;
      gRegions.appendChild(p);
    });
    // Painted last so its white border sits on top of the neighbours.
    [spec.highlight, revealId].forEach(function (id) { if (id && byId[id]) gRegions.appendChild(byId[id]); });
    svg.appendChild(gRegions);

    // A ring makes tiny states (and D.C.) easy to spot on a phone.
    var ringed = [];
    [spec.highlight, revealId].forEach(function (id) {
      if (id && regionById[id] && regionById[id].small && ringed.indexOf(id) === -1) ringed.push(id);
    });
    ringed.forEach(function (id) {
      var ring = ringFor(regionById[id]);
      if (!ring) return;
      var g = svgEl('g', { 'class': 'map-ring' + (id === revealId ? ' is-reveal' : '') });
      g.appendChild(svgEl('circle', { 'class': 'ring-halo', cx: ring.cx, cy: ring.cy, r: ring.r }));
      g.appendChild(svgEl('circle', { 'class': 'ring-line', cx: ring.cx, cy: ring.cy, r: ring.r }));
      svg.appendChild(g);
    });

    // The star sits on the capital. A card whose answer is the capital has no
    // star until the reveal, which shows it together with the capital's name.
    var starId = hideStar ? null : (spec.star || (revealed && spec.revealLabel ? (spec.revealHighlight || spec.highlight) : null));
    var xy = starId ? capitalXY(mapData, starId) : null;
    if (xy) {
      var sg = svgEl('g', { 'class': 'map-star' + (revealed ? ' is-done' : ''), transform: 'translate(' + xy[0] + ' ' + xy[1] + ')' });
      sg.appendChild(svgEl('polygon', { 'class': 'map-star-shape', points: starPoints(0, 0, STAR_OUTER, STAR_INNER) }));
      svg.appendChild(sg);
      if (revealed && spec.revealLabel) {
        var pl = labelPlacement(xy[0], xy[1], spec.revealLabel, { width: W, height: H, fontSize: LABEL_FONT, starRadius: STAR_OUTER });
        var lg = svgEl('g', { 'class': 'map-label' });
        ['map-label-halo', 'map-label-text'].forEach(function (c) {
          var t = svgEl('text', { 'class': c, x: pl.x, y: pl.y, 'text-anchor': pl.anchor, 'font-size': LABEL_FONT });
          t.textContent = spec.revealLabel;
          lg.appendChild(t);
        });
        svg.appendChild(lg);
      }
    }
    return svg;
  }

  function creditLine(label, cr) {
    if (!cr) return null;
    var line = h('p', { class: 'img-credit' }, label + ': ' + (cr.author || 'Unknown') + ' · ');
    if (cr.licenseUrl) line.appendChild(h('a', { href: cr.licenseUrl, target: '_blank', rel: 'noopener', text: cr.license || 'Licence' }));
    else line.appendChild(document.createTextNode(cr.license || ''));
    return line;
  }

  function buildPlay(cs) {
    var card = cs.card, meta = run.meta;
    var r = {}; // element refs

    var total = run.groupCards.length;
    r.streak = h('span', { class: 'pill-stat', title: 'Cards in a row without peeking' });
    r.count = h('span', { class: 'pill-stat', text: Math.min(seenCount() + 1, total) + '/' + total });
    var header = h('header', { class: 'play-head' },
      h('a', { class: 'back-btn', href: run.grouped ? deckHref(meta) : '#/', text: run.grouped ? '← Back' : '← Decks' }),
      h('span', { class: 'title', text: run.grouped ? run.groupName : meta.title }),
      r.streak, r.count);

    // The stage is always the same 16:10 box: a picture, the map, or big text.
    var stageType = stageKind(card);
    var spec = card.map || {};
    var mapOnReveal = !!(card.map && card.map.hideUntilReveal);
    r.prompt = card.prompt && card.prompt.name ? promptBanner(card.prompt) : null;
    // Text-only cards show the name large inside the stage, so the banner keeps only its lead
    // (the name stays in the DOM for screen readers, visually hidden).
    if (r.prompt && stageType === 'text') r.prompt.classList.add('prompt-leadonly');
    r.img = null;
    r.mapData = null;
    r.stage = h('div', { class: 'stage' + (stageType === 'map' ? ' stage-map' : '') + (stageType === 'text' ? ' stage-text' : '') });

    function stageFallback() {
      if (!r.stage.querySelector('.img-fallback')) {
        r.stage.appendChild(h('div', { class: 'img-fallback', text: 'The picture did not load. You can still play with the clues!' }));
      }
    }
    function stageImg(src, alt) {
      var img = h('img', { src: src, alt: alt || '', decoding: 'async' });
      img.addEventListener('error', stageFallback);
      return img;
    }
    function drawMap(revealed) {
      if (!r.mapData) return;
      r.stage.replaceChildren(buildMapSvg(r.mapData, spec, revealed));
    }

    if (stageType === 'image') {
      r.img = stageImg(card.image, card.imageAlt || '');
      r.stage.appendChild(r.img);
    } else if (stageType === 'map') {
      fetchMap().then(function (d) {
        r.mapData = d;
        drawMap(cs.over);
      }, stageFallback);
    } else {
      // Fetch the map now so it is ready the moment the answer is shown.
      if (mapOnReveal) fetchMap().then(function (d) { r.mapData = d; }, function () { /* shown without a map */ });
      r.stage.appendChild(h('div', { class: 'stage-name size-' + promptSize(card.prompt && card.prompt.name),
        'aria-hidden': 'true', text: ((card.prompt && card.prompt.name) || '') + ((card.prompt && card.prompt.tail) || '?') }));
    }

    // Capital cards: map, city photo and key stats form a sliding carousel that also advances by itself.
    r.stageBox = r.stage;
    r.showPane = function () {};
    r.unhideStats = function () {};
    if (card.city) {
      var city = card.city, current = 0, anim = null, timer = null;
      var panes = [r.stage], tabs = [], dots = [];
      var SLIDE_MS = 350, AUTO_MS = 5000;
      var touching = false, hovering = false, focusIn = false;
      var reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var photo = h('div', { class: 'stage stage-photo' });
      var statRows = h('dl', { class: 'city-stats' });
      var statsPane = h('div', { class: 'stage stage-stats' }, statRows);
      var drawStats = function (all) {
        statRows.replaceChildren();
        (city.stats || []).forEach(function (st) {
          var waits = st.hide && !all;
          statRows.appendChild(h('div', { class: 'city-stat' + (waits ? ' waits' : '') },
            h('dt', { text: st.label }), h('dd', { text: waits ? 'Shown with the answer' : st.value })));
        });
      };
      drawStats(cs.over);
      r.unhideStats = function () { drawStats(true); };
      panes.push(photo, statsPane);
      var names = [stageType === 'map' ? 'Map' : (stageType === 'image' ? 'Picture' : 'Name'), 'Photo', 'Stats'];
      var labels = ['Show ' + names[0].toLowerCase(), 'Show photo', 'Show stats'];

      // The photo is built now so it is already painted when it slides in. The AVIF source is optional data.
      var cityImg = h('img', { src: city.image, alt: city.alt || 'Photo of the city', decoding: 'async' });
      cityImg.addEventListener('error', function () {
        photo.replaceChildren(h('div', { class: 'img-fallback', text: 'The photo did not load.' }));
      });
      photo.appendChild(city.imageAvif
        ? h('picture', {}, h('source', { type: 'image/avif', srcset: city.imageAvif }), cityImg)
        : cityImg);
      if (city.credit) photo.appendChild(h('span', { class: 'photo-by',
        text: 'Photo: ' + (city.credit.author || 'Unknown') + ' · ' + (city.credit.license || '') }));

      var view = h('div', { class: 'stage-view' }, r.stage, photo, statsPane);
      var tabRow = h('div', { class: 'stage-tabs', role: 'tablist', 'aria-label': 'What to show' });
      var prevBtn = h('button', { class: 'stage-ctl stage-nav prev', type: 'button', 'aria-label': 'Previous view' });
      var nextBtn = h('button', { class: 'stage-ctl stage-nav next', type: 'button', 'aria-label': 'Next view' });
      var dotRow = h('div', { class: 'stage-ctl stage-dots' });
      view.appendChild(prevBtn); view.appendChild(nextBtn); view.appendChild(dotRow);
      var wrap = function (i) { return (i + panes.length) % panes.length; };
      var paused = function () { return touching || hovering || focusIn || document.hidden; };

      // Resting state: only pane `to` is visible and reachable; the others are out of view.
      var settle = function (to) {
        if (anim) { clearTimeout(anim.t); anim = null; }
        panes.forEach(function (pn, k) {
          pn.style.transition = 'none';
          pn.style.transform = '';
          pn.style.visibility = k === to ? '' : 'hidden';
          if (k === to) { pn.removeAttribute('inert'); pn.removeAttribute('aria-hidden'); }
          else { pn.setAttribute('inert', ''); pn.setAttribute('aria-hidden', 'true'); }
        });
      };
      var snapSlide = function () { if (anim) settle(anim.to); };
      var mark = function () {
        tabs.forEach(function (t, k) {
          t.classList.toggle('on', k === current);
          t.setAttribute('aria-selected', k === current ? 'true' : 'false');
        });
        dots.forEach(function (d, k) {
          d.classList.toggle('on', k === current);
          if (k === current) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
        });
      };
      // Slide pane `from` out to `fromEnd` and pane `inc` in to `incEnd`, then settle on view `to`.
      var slide = function (from, inc, fromEnd, incEnd, to) {
        var a = panes[from], b = panes[inc], tr = 'transform ' + SLIDE_MS + 'ms ease-out';
        void b.offsetWidth; // commit the starting positions before the transition starts
        a.style.transition = tr; b.style.transition = tr;
        a.style.transform = 'translateX(' + fromEnd + ')'; b.style.transform = 'translateX(' + incEnd + ')';
        anim = { to: to, t: setTimeout(snapSlide, SLIDE_MS + 40) };
      };

      var onVis = function () {
        if (!r.stageBox.isConnected) { stop(); return; }
        schedule();
      };
      var stop = function () {
        clearTimeout(timer); timer = null;
        document.removeEventListener('visibilitychange', onVis);
      };
      var schedule = function () {
        clearTimeout(timer); timer = null;
        if (reduced || paused()) return;
        timer = setTimeout(tick, AUTO_MS);
      };
      var tick = function () {
        timer = null;
        if (!r.stageBox.isConnected) { stop(); return; }
        if (paused()) return;
        go(wrap(current + 1), 1, false);
      };
      document.addEventListener('visibilitychange', onVis);

      // Move to view `to`; dir 1 enters from the right, -1 from the left (0: by index order).
      var go = function (to, dir, byUser) {
        to = Math.max(0, Math.min(panes.length - 1, to));
        snapSlide();
        if (to !== current) {
          if (byUser && to > 0) track('city/' + meta.id + '/' + (to === 1 ? 'photo' : 'stats'), true);
          var from = current, inc = panes[to];
          if (!dir) dir = to > from ? 1 : -1;
          current = to;
          mark();
          if (reduced || typeof requestAnimationFrame !== 'function') settle(to);
          else {
            inc.style.transition = 'none';
            inc.style.visibility = '';
            inc.style.transform = 'translateX(' + (dir * 100) + '%)';
            inc.removeAttribute('inert'); inc.removeAttribute('aria-hidden');
            slide(from, to, (-dir * 100) + '%', '0px', to);
          }
        }
        schedule();
      };
      r.showPane = function (i, byUser) { go(i, 0, byUser); };

      names.forEach(function (nm, i) {
        var t = h('button', { class: 'stage-tab' + (i === 0 ? ' on' : ''), type: 'button', role: 'tab',
          'aria-selected': i === 0 ? 'true' : 'false', text: nm });
        t.addEventListener('click', function () { go(i, 0, true); });
        tabs.push(t); tabRow.appendChild(t);
        var d = h('button', { class: 'stage-dot' + (i === 0 ? ' on' : ''), type: 'button', 'aria-label': labels[i] });
        if (i === 0) d.setAttribute('aria-current', 'true');
        d.addEventListener('click', function () { go(i, 0, true); });
        dots.push(d); dotRow.appendChild(d);
      });
      prevBtn.addEventListener('click', function () { go(wrap(current - 1), -1, true); });
      nextBtn.addEventListener('click', function () { go(wrap(current + 1), 1, true); });
      r.firstTab = tabs[0];
      r.stageBox = h('div', { class: 'stage-box' }, view, tabRow);
      settle(0);
      schedule();

      // Pause while the mouse is over the picture or keyboard focus is inside the carousel.
      view.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { hovering = true; schedule(); } });
      view.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { hovering = false; schedule(); } });
      r.stageBox.addEventListener('focusin', function (e) {
        var vis = true;
        try { vis = e.target.matches(':focus-visible'); } catch (x) { /* assume keyboard */ }
        focusIn = vis; schedule();
      });
      r.stageBox.addEventListener('focusout', function (e) {
        if (!e.relatedTarget || !r.stageBox.contains(e.relatedTarget)) { focusIn = false; schedule(); }
      });

      // Finger drag: the panes follow the finger, then finish the slide or spring back.
      var sx = null, sy = 0, st0 = 0, drag = false, nb = -1, side = 0, vw = 1;
      var park = function (k) { panes[k].style.transition = 'none'; panes[k].style.transform = ''; panes[k].style.visibility = 'hidden'; };
      view.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1 || (e.target.closest && e.target.closest('.stage-ctl'))) { sx = null; return; }
        snapSlide();
        touching = true; schedule();
        sx = e.touches[0].clientX; sy = e.touches[0].clientY; st0 = Date.now(); drag = false; nb = -1; side = 0;
        vw = view.offsetWidth || 1;
      }, { passive: true });
      view.addEventListener('touchmove', function (e) {
        if (sx === null) return;
        var dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
        if (!drag) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          if (Math.abs(dy) >= Math.abs(dx)) { sx = null; touching = false; schedule(); return; }
          drag = true;
        }
        var s = dx < 0 ? 1 : -1;
        if (s !== side) {
          if (nb >= 0) park(nb);
          side = s; nb = wrap(current + s);
          panes[nb].style.visibility = ''; panes[nb].removeAttribute('inert'); panes[nb].removeAttribute('aria-hidden');
        }
        panes[current].style.transition = 'none'; panes[nb].style.transition = 'none';
        panes[current].style.transform = 'translateX(' + dx + 'px)';
        panes[nb].style.transform = 'translateX(' + (side * vw + dx) + 'px)';
      }, { passive: true });
      var endTouch = function (e, cancelled) {
        if (sx === null) return;
        var dx = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : sx) - sx;
        sx = null; touching = false;
        if (!drag || nb < 0) { drag = false; schedule(); return; }
        drag = false;
        var from = current, to = nb;
        var fast = Math.abs(dx) / Math.max(1, Date.now() - st0) > 0.5 && Math.abs(dx) > 20;
        if (!cancelled && (Math.abs(dx) > vw * 0.2 || fast) && (dx < 0) === (side === 1)) {
          if (to > 0) track('city/' + meta.id + '/' + (to === 1 ? 'photo' : 'stats'), true);
          current = to; mark();
          slide(from, to, (-side * 100) + '%', '0px', to);
        } else {
          slide(from, to, '0px', (side * 100) + '%', from);
        }
        schedule();
      };
      view.addEventListener('touchend', function (e) { endTouch(e, false); }, { passive: true });
      view.addEventListener('touchcancel', function (e) { endTouch(e, true); }, { passive: true });
    }

    r.clues = h('ol', { class: 'clues' });
    card.starterClues.forEach(function (c) { r.clues.appendChild(clueItem(c, false, false)); });

    r.tried = h('div', { class: 'tried', hidden: true, 'aria-label': 'Already tried' });

    // Typing area
    r.typeahead = h('div', { class: 'typeahead', 'aria-label': 'Suggestions' });
    r.input = h('input', {
      type: 'text', inputmode: 'text', enterkeyhint: 'go', autocomplete: 'off',
      autocorrect: 'off', autocapitalize: 'words', spellcheck: 'false',
      placeholder: meta.placeholder || 'Type your guess…', 'aria-label': 'Your guess', maxlength: '60'
    });
    r.guessBtn = h('button', { class: 'btn', type: 'submit', text: 'Guess!' });
    r.form = h('form', { class: 'guess-form', novalidate: true }, r.input, r.guessBtn);
    r.typing = h('div', {}, r.typeahead, r.form);

    // Choice area
    r.grid = h('div', { class: 'choice-grid' });
    r.fiftyBtn = h('button', { class: 'btn', type: 'button', text: '50/50' });
    r.switchBtn = h('button', { class: 'link-btn', type: 'button', text: 'Switch to typing' });
    r.choiceArea = h('div', { hidden: true }, r.grid,
      h('div', { class: 'choice-tools' }, r.fiftyBtn, r.switchBtn));

    r.playArea = h('div', { class: 'play-area' }, r.typing, r.choiceArea);

    // Lifelines
    r.moreBtn = h('button', { class: 'lifeline', type: 'button', text: '💡 +2 More Clues' });
    r.choiceBtn = h('button', { class: 'lifeline', type: 'button', text: '🎯 4 Choices' });
    r.lifelines = h('div', { class: 'lifelines' }, r.moreBtn, r.choiceBtn);

    r.revealBtn = h('button', { class: 'link-btn', type: 'button', text: 'Reveal Answer' });
    r.revealWrap = h('div', { class: 'reveal-wrap' }, r.revealBtn);

    r.result = h('section', { class: 'result', hidden: true });

    mount(header, r.prompt, r.stageBox,
      h('h2', { class: 'section-label', text: 'CLUES' }), r.clues,
      r.tried, r.playArea, r.lifelines, r.revealWrap, r.result);

    // ---- helpers bound to this card ----
    function updateStreak() {
      r.streak.textContent = '🔥 ' + session.streak;
      r.streak.classList.toggle('hot', session.streak >= 2);
    }

    function renderTried() {
      r.tried.replaceChildren();
      r.tried.hidden = !cs.tried.length;
      if (!cs.tried.length) return;
      r.tried.appendChild(h('span', { class: 'label', text: 'Already tried' }));
      cs.tried.forEach(function (t) { r.tried.appendChild(h('span', { class: 'chip', text: '✕ ' + t })); });
    }

    function addTried(display) {
      var n = normalizeCore(display);
      if (!cs.tried.some(function (t) { return normalizeCore(t) === n; })) cs.tried.push(display);
      renderTried();
    }

    function renderTypeahead() {
      r.typeahead.replaceChildren();
      typeahead(r.input.value, run.dict, cs.tried, 4).forEach(function (entry) {
        var pill = h('button', { class: 'pill', type: 'button', text: entry });
        // pointerdown-free: a plain click keeps the keyboard flow simple.
        pill.addEventListener('click', function () { submitGuess(entry); });
        r.typeahead.appendChild(pill);
      });
    }

    function activeChoiceCount() {
      return cs.choiceState.filter(function (s) { return !s; }).length;
    }

    function renderChoices() {
      r.grid.replaceChildren();
      cs.choices.forEach(function (label, i) {
        var st = cs.choiceState[i];
        var b = h('button', {
          class: 'choice' + (st ? ' ' + st : ''), type: 'button',
          disabled: !!st, text: (st === 'wrong' ? '✕ ' : '') + label
        });
        b.addEventListener('click', function () { pickChoice(i); });
        r.grid.appendChild(b);
      });
      r.fiftyBtn.disabled = cs.fiftyUsed || activeChoiceCount() <= 2;
    }

    function renderMode() {
      var choices = cs.mode === 'choices';
      r.typing.hidden = choices;
      r.choiceArea.hidden = !choices;
      r.choiceBtn.disabled = choices;
      r.choiceBtn.textContent = choices ? '🎯 Choices On' : '🎯 4 Choices';
    }

    function setMode(mode) {
      if (cs.over) return;
      if (mode === 'choices') {
        cs.usedChoices = true;
        if (!cs.choices) {
          cs.choices = makeChoices(card, cs.tried, Math.random, run.dict);
          cs.choiceState = cs.choices.map(function () { return ''; });
        }
        renderChoices();
      }
      cs.mode = mode;
      renderMode();
    }

    function showExtras() {
      if (cs.over || cs.extraShown) return;
      cs.extraShown = true;
      card.extraClues.forEach(function (c) { r.clues.appendChild(clueItem(c, true, true)); });
      r.moreBtn.disabled = true;
      r.moreBtn.textContent = '✓ All Clues Shown';
    }

    function fiftyFifty() {
      if (cs.over || cs.fiftyUsed || !cs.choices || activeChoiceCount() <= 2) return;
      var wrongActive = [];
      cs.choices.forEach(function (label, i) {
        if (!cs.choiceState[i] && normalize(label) !== normalize(card.answer)) wrongActive.push(i);
      });
      var keep = wrongActive[Math.floor(Math.random() * wrongActive.length)];
      // 50/50 leaves the rival standing when it is still in play.
      wrongActive.forEach(function (i) { if (card.rival && normalize(cs.choices[i]) === normalize(card.rival)) keep = i; });
      wrongActive.forEach(function (i) { if (i !== keep) cs.choiceState[i] = 'dim'; });
      cs.fiftyUsed = true;
      renderChoices();
    }

    function pickChoice(i) {
      if (cs.over || cs.choiceState[i]) return;
      var label = cs.choices[i];
      if (normalize(label) === normalize(card.answer)) { finish('won'); return; }
      cs.choiceState[i] = 'wrong';
      addTried(label);
      renderChoices();
    }

    function submitGuess(raw) {
      if (cs.over) return;
      raw = String(raw).trim();
      if (!raw) return;
      if (isCorrect(raw, card, run.dict)) { finish('won'); return; }
      addTried(displayGuess(raw, run.dict));
      r.input.value = '';
      renderTypeahead();
      r.input.classList.remove('shake');
      void r.input.offsetWidth; // restart the animation if it is mid-shake
      r.input.classList.add('shake');
      later(function () { r.input.classList.remove('shake'); }, 300);
      r.input.focus();
    }

    function finish(kind) {
      if (cs.over) return;
      cs.over = true;
      var won = kind === 'won';
      var stars = won ? starsFor(cs.usedChoices, cs.extraShown) : 0;
      trackCard(run.meta.id, won ? 'won-' + stars : 'shown');
      if (won) {
        session.streak += 1;
        if (session.streak > run.bestStreak) run.bestStreak = session.streak;
      } else {
        session.streak = 0;
      }
      // Persist: a card counts as seen once it reaches victory or reveal.
      var d = deckState(run.meta.id);
      if (d.seen.indexOf(card.id) === -1) d.seen.push(card.id);
      d.stars[card.id] = stars;
      saveDeckState(run.meta.id, d);

      // What the stage shows now decides which credit line goes under the result.
      var shown = 'none';
      if (stageType === 'image') {
        shown = 'image';
        if (card.revealImage) { r.img.src = card.revealImage; shown = 'reveal'; }
      } else if (stageType === 'map') {
        shown = 'map';
        drawMap(true);
      } else if (mapOnReveal) {
        // Now the answer is out, show where it is: the state filled in and its capital starred.
        shown = 'map';
        r.stage.classList.remove('stage-text');
        r.stage.classList.add('stage-map');
        if (r.mapData) drawMap(true);
        else fetchMap().then(function (d) { r.mapData = d; drawMap(true); }, stageFallback);
      } else if (card.revealImage) {
        r.stage.replaceChildren(stageImg(card.revealImage, card.revealAlt || ''));
        shown = 'reveal';
      }
      r.count.textContent = Math.min(seenCount(), total) + '/' + total;
      updateStreak();
      // The answer is out: go back to the first view (now the map) and show any held-back stat.
      r.unhideStats();
      if (r.firstTab && shown === 'map') r.firstTab.textContent = 'Map';
      r.showPane(0);

      r.playArea.hidden = true;
      r.lifelines.hidden = true;
      r.revealWrap.hidden = true;
      r.input.blur();
      buildResult(won, stars, shown);
      if (won && !reducedMotion) confetti();
    }

    function buildResult(won, stars, shown) {
      var isLast = run.idx >= run.queue.length - 1;
      var praise = pick(won ? PRAISE_WON : PRAISE_REVEALED);
      var head = h('div', { class: 'answer-head' + (won ? '' : ' revealed'), tabindex: '-1' });
      var headText = h('div', { class: 'answer-text' },
        h('div', { class: 'praise', text: (won ? '🎉 ' : '') + praise }),
        h('h2', { text: card.answer }));
      head.appendChild(headText);
      if (won) {
        // Small inline stars: the score matters less than the facts below.
        var starRow = h('div', { class: 'stars', role: 'img', 'aria-label': pluralize(stars, 'star') + ' earned' });
        for (var i = 1; i <= 3; i++) starRow.appendChild(h('span', { class: i <= stars ? '' : 'off', text: '★' }));
        head.appendChild(starRow);
      }
      r.result.appendChild(head);

      // One "Did you know?" card: the fun fact plus any clues not yet shown,
      // so all the learning sits right under the picture.
      var facts = [];
      if (card.funFact) facts.push(h('p', { text: card.funFact }));
      if (!cs.extraShown && card.extraClues) {
        card.extraClues.forEach(function (c) {
          if (c.letters) return; // a spelling hint helps a guess but is not something to learn
          facts.push(h('p', {}, h('b', { text: c.hook + ': ' }), c.text));
        });
      }
      if (facts.length) {
        var factCard = h('div', { class: 'fact-card' }, h('h3', { text: 'Did you know?' }));
        facts.forEach(function (f) { factCard.appendChild(f); });
        r.result.appendChild(factCard);
      }
      var line = null;
      if (shown === 'map') line = creditLine('Map', mapCredit);
      else if (shown === 'reveal') line = creditLine('Picture', card.revealCredit || card.credit);
      else if (shown === 'image') line = creditLine('Picture', card.credit);
      var next = h('button', { class: 'btn big', type: 'button', text: isLast ? 'See results →' : 'Next card →' });
      next.addEventListener('click', function () {
        run.idx += 1;
        if (run.idx >= run.queue.length) renderSummary(true); else startCard();
      });
      r.result.appendChild(next);
      // The picture credit goes at the very bottom, below the clues.
      if (line) r.revealWrap.insertAdjacentElement('afterend', line);
      r.tried.hidden = true;
      r.result.hidden = false;
      try { head.focus({ preventScroll: true }); } catch (e) { /* old browsers */ }
      // Show the result right under the (reveal) picture, above the clues,
      // and jump back up so the zoomed-out picture and the answer are both in view.
      r.stageBox.insertAdjacentElement('afterend', r.result);
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    }

    // ---- wiring ----
    r.form.addEventListener('submit', function (e) { e.preventDefault(); submitGuess(r.input.value); });
    r.input.addEventListener('input', function (e) {
      // A fully typed right answer wins at once, no Enter needed. Exact names only
      // (case, accents and punctuation ignored), so a near miss never ends the card early.
      if (!cs.over && !(e && e.isComposing) &&
          cardTargets(card).indexOf(normalize(r.input.value)) !== -1) { finish('won'); return; }
      renderTypeahead();
    });
    r.moreBtn.addEventListener('click', showExtras);
    r.choiceBtn.addEventListener('click', function () { setMode('choices'); });
    r.switchBtn.addEventListener('click', function () { setMode('typing'); });
    r.fiftyBtn.addEventListener('click', fiftyFifty);

    var armed = false;
    r.revealBtn.addEventListener('click', function () {
      if (cs.over) return;
      if (!armed) {
        armed = true;
        r.revealBtn.textContent = 'Tap again to reveal';
        r.revealBtn.classList.add('armed');
        later(function () {
          armed = false;
          r.revealBtn.textContent = 'Reveal Answer';
          r.revealBtn.classList.remove('armed');
        }, 3000);
        return;
      }
      finish('revealed');
    });

    updateStreak();
    renderMode();
  }

  // ---------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------
  function renderSummary(justFinished) {
    clearTimers();
    if (justFinished) track('finished/' + run.meta.id + (run.grouped ? '/' + run.groupSlug : ''), true);
    var ds = deckState(run.meta.id);
    var earned = 0;
    run.groupCards.forEach(function (c) { earned += ds.stars[c.id] || 0; });
    var possible = run.groupCards.length * 3;
    var wholeDeck = !run.grouped || run.groupSlug === 'all';
    if (wholeDeck && earned > ds.bestTotal) { ds.bestTotal = earned; saveDeckState(run.meta.id, ds); }

    var again = h('button', { class: 'btn big', type: 'button', text: 'Play again' });
    again.addEventListener('click', function () {
      var d = deckState(run.meta.id);
      if (wholeDeck) {
        d.seen = []; d.stars = {};
      } else {
        var ids = {};
        run.groupCards.forEach(function (c) { ids[c.id] = 1; delete d.stars[c.id]; });
        d.seen = d.seen.filter(function (x) { return !ids[x]; });
      }
      saveDeckState(run.meta.id, d);
      route();
    });
    var actions = h('div', { class: 'actions' }, again);
    if (run.grouped) {
      actions.appendChild(h('a', { class: 'btn secondary big', href: deckHref(run.meta), text: 'Choose another ' + run.meta.groupBy }));
      actions.appendChild(h('a', { class: 'link-btn', href: '#/', text: 'All decks' }));
    } else {
      actions.appendChild(h('a', { class: 'btn secondary big', href: '#/', text: 'Choose another deck' }));
    }
    mount(h('section', { class: 'summary' },
      h('div', { class: 'big-emoji', 'aria-hidden': 'true', text: earned >= possible * 0.8 ? '🏆' : '🎉' }),
      h('h1', { text: run.grouped ? run.groupName + ' complete!' : 'Deck complete!' }),
      run.grouped && run.groupSlug === 'all' ? null : h('p', { text: run.meta.title }),
      h('div', { class: 'stats' },
        h('div', { class: 'stat-box' }, h('div', { class: 'num', text: '★ ' + earned + '/' + possible }), h('div', { class: 'lbl', text: 'stars earned' })),
        h('div', { class: 'stat-box' }, h('div', { class: 'num', text: '🔥 ' + run.bestStreak }), h('div', { class: 'lbl', text: 'best streak' }))),
      actions));
  }

  // ---------------------------------------------------------------------
  // Confetti: a short canvas burst
  // ---------------------------------------------------------------------
  function confetti() {
    var canvas = document.getElementById('confetti');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    var W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var colors = ['#ff7a1a', '#4f3df0', '#0f7a55', '#e6458f', '#f2c200', '#1da1f2'];
    var parts = [];
    for (var i = 0; i < 90; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      var sp = 7 + Math.random() * 9;
      parts.push({
        x: W / 2, y: H * 0.45, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        w: 6 + Math.random() * 6, hgt: 4 + Math.random() * 5, rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.4, c: colors[i % colors.length]
      });
    }
    var start = null;
    function frame(ts) {
      if (start === null) start = ts;
      var t = ts - start;
      ctx.clearRect(0, 0, W, H);
      parts.forEach(function (p) {
        p.vy += 0.35; p.vx *= 0.99;
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t / 1900);
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.hgt / 2, p.w, p.hgt);
        ctx.restore();
      });
      if (t < 1900) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, W, H);
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener('hashchange', route);
  route();
})(typeof window !== 'undefined' ? window : globalThis);

// Fold the about text away once the game is running. It stays in the page, one tap away.
(function () {
  if (typeof document === 'undefined') return;
  var about = document.querySelector('details.about');
  if (about) about.open = false;
})();
