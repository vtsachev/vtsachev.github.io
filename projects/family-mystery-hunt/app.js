/*
 * Family Mystery Hunt: engine.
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
    var tiers = [[], [], []];
    (dictionary || []).forEach(function (entry) {
      var n = normalizeCore(entry);
      if (skip[n]) return;
      if (n.indexOf(q) === 0) tiers[0].push(entry);
      else if (n.split(' ').some(function (w) { return w.indexOf(q) === 0; })) tiers[1].push(entry);
      else if (n.indexOf(q) !== -1) tiers[2].push(entry);
    });
    return tiers[0].concat(tiers[1], tiers[2]).slice(0, limit);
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
    var pool = shuffle((card.plausibleDistractors || []).filter(usable), rng).slice(0, 3);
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

  var PRAISE_WON = ['You got it!', "That's correct!", 'Nailed it!', 'Great detective work!', 'Brilliant!',
    'Yes! Well spotted!', 'Super sleuth!', 'Right on!', 'Boom! Correct!', 'Awesome guess!',
    'You cracked it!', 'Mystery solved!', 'Exactly right!', 'Sharp eyes!'];
  var PRAISE_REVEALED = ['Now you know!', 'Tricky one!', 'Good try!', 'That was a tough one!', 'Mystery revealed!'];
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

  function starsFor(usedChoices, extraShown) {
    return usedChoices ? 1 : (extraShown ? 2 : 3);
  }

  // ---- Grouping (play by continent, etc.) ----
  var GROUP_ORDER = { continent: ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'] };
  var GROUP_EMOJI = {
    'Africa': '\uD83C\uDF0D', 'Asia': '\uD83C\uDF0F', 'Europe': '\uD83C\uDFF0',
    'North America': '\uD83D\uDDFD', 'South America': '\uD83C\uDF0E', 'Oceania': '\uD83C\uDFDD\uFE0F'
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

  var FMH = {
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

  function fetchJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }
  function loadDecksMeta() {
    if (!decksMeta) decksMeta = fetchJSON('data/decks.json');
    return decksMeta;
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
    appEl.replaceChildren.apply(appEl, arguments);
    window.scrollTo(0, 0);
  }
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function pluralize(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  // ---- Routing ----
  function route() {
    clearTimers();
    var token = ++routeToken;
    var hash = window.location.hash || '#/';
    var m;
    if ((m = hash.match(/^#\/deck\/([\w-]+)(?:\/([\w-]+))?/))) openDeck(m[1], m[2] ? m[2].toLowerCase() : '', token);
    else if (hash.indexOf('#/credits') === 0) renderCredits(token);
    else renderHome(token);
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
      return Promise.all(metas.map(function (m) {
        return loadDeck(m).then(function (d) { return { meta: m, data: d }; },
                                function () { return { meta: m, data: null }; });
      }));
    }).then(function (items) {
      if (token !== routeToken) return;
      var list = h('div', { class: 'deck-list' });
      items.forEach(function (it) {
        if (!it.data) {
          list.appendChild(h('div', { class: 'deck-card unavailable' },
            h('span', { class: 'emoji', text: it.meta.emoji }),
            h('h2', { text: it.meta.title }),
            h('p', { class: 'blurb', text: it.meta.blurb }),
            h('p', { class: 'progress', text: 'Coming soon' })));
          return;
        }
        var total = it.data.cards.length;
        var ids = {};
        it.data.cards.forEach(function (c) { ids[c.id] = 1; });
        var seen = deckState(it.meta.id).seen.filter(function (id) { return ids[id]; }).length;
        list.appendChild(h('a', { class: 'deck-card' + (seen >= total ? ' done' : ''), href: '#/deck/' + it.meta.id },
          h('span', { class: 'emoji', 'aria-hidden': 'true', text: it.meta.emoji }),
          h('h2', { text: it.meta.title }),
          h('p', { class: 'blurb', text: it.meta.blurb }),
          h('p', { class: 'progress', text: seen + '/' + total + ' played' })));
      });
      mount(
        h('header', { class: 'home-head' },
          h('h1', { text: 'Family Mystery Hunt' }),
          h('p', { text: 'Look closely, read the clues, and name the mystery!' })),
        list,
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
      return Promise.all(metas.map(function (m) {
        return loadDeck(m).then(function (d) { return { meta: m, data: d }; },
                                function () { return { meta: m, data: null }; });
      }));
    }).then(function (items) {
      if (token !== routeToken) return;
      var page = h('section', { class: 'credits' },
        h('a', { class: 'back-btn', href: '#/', text: '← Decks' }),
        h('h1', { text: 'Photo credits' }),
        h('p', { class: 'intro', text: 'Every picture comes from Wikimedia Commons. Thank you to the photographers and artists! Answers stay hidden until you have played a card.' }));
      items.forEach(function (it) {
        if (!it.data) return;
        var seen = {};
        deckState(it.meta.id).seen.forEach(function (id) { seen[id] = 1; });
        var label = it.meta.id.charAt(0).toUpperCase() + it.meta.id.slice(1);
        var ul = h('ul', { class: 'credit-list' });
        it.data.cards.forEach(function (card, i) {
          var tag = label + ' #' + (i + 1);
          var revealed = !!seen[card.id];
          creditRow(ul, tag, card.credit, revealed);
          if (card.revealCredit) creditRow(ul, tag + ' (answer picture)', card.revealCredit, revealed);
        });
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
      run = {
        meta: res.meta, cards: res.data.cards, dict: res.data.dict,
        grouped: !!field, groupCards: groupCards, groupName: groupName, groupSlug: groupSlug,
        queue: shuffle(unseen), idx: 0, bestStreak: 0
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
      return h('a', { class: 'deck-card' + (p.done ? ' done' : ''), href: '#/deck/' + meta.id + '/' + slug },
        h('span', { class: 'emoji', 'aria-hidden': 'true', text: emoji }),
        h('h2', { text: name }),
        h('p', { class: 'progress', text: (p.done ? '\u2713 ' : '') + p.seen + '/' + p.total + ' played' }));
    }
    var list = h('div', { class: 'deck-list' },
      chooseCard('all', groupEmoji(''), allLabel(meta.placeholder), data.cards));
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
    var img = new Image();
    img.src = card.image;
    if (card.revealImage) { var r = new Image(); r.src = card.revealImage; }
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

  function buildPlay(cs) {
    var card = cs.card, meta = run.meta;
    var r = {}; // element refs

    var total = run.groupCards.length;
    r.streak = h('span', { class: 'pill-stat', title: 'Cards in a row without peeking' });
    r.count = h('span', { class: 'pill-stat', text: Math.min(seenCount() + 1, total) + '/' + total });
    var header = h('header', { class: 'play-head' },
      h('a', { class: 'back-btn', href: run.grouped ? '#/deck/' + meta.id : '#/', text: run.grouped ? '← Back' : '← Decks' }),
      h('span', { class: 'title', text: run.grouped ? run.groupName : meta.title }),
      r.streak, r.count);

    r.img = h('img', { src: card.image, alt: card.imageAlt || '', decoding: 'async' });
    r.stage = h('div', { class: 'stage' }, r.img);
    r.img.addEventListener('error', function () {
      if (!r.stage.querySelector('.img-fallback')) {
        r.stage.appendChild(h('div', { class: 'img-fallback', text: 'The picture did not load. You can still play with the clues!' }));
      }
    });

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

    mount(header, r.stage,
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

      var usedReveal = false;
      if (card.revealImage) { r.img.src = card.revealImage; usedReveal = true; }
      r.count.textContent = Math.min(seenCount(), total) + '/' + total;
      updateStreak();

      r.playArea.hidden = true;
      r.lifelines.hidden = true;
      r.revealWrap.hidden = true;
      r.input.blur();
      buildResult(won, stars, usedReveal);
      if (won && !reducedMotion) confetti();
    }

    function buildResult(won, stars, usedRevealImage) {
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
          facts.push(h('p', {}, h('b', { text: c.hook + ': ' }), c.text));
        });
      }
      if (facts.length) {
        var factCard = h('div', { class: 'fact-card' }, h('h3', { text: 'Did you know?' }));
        facts.forEach(function (f) { factCard.appendChild(f); });
        r.result.appendChild(factCard);
      }
      var cr = usedRevealImage && card.revealCredit ? card.revealCredit : card.credit;
      var line = null;
      if (cr) {
        line = h('p', { class: 'img-credit' }, 'Picture: ' + (cr.author || 'Unknown') + ' · ');
        if (cr.licenseUrl) line.appendChild(h('a', { href: cr.licenseUrl, target: '_blank', rel: 'noopener', text: cr.license || 'Licence' }));
        else line.appendChild(document.createTextNode(cr.license || ''));
      }
      var next = h('button', { class: 'btn big', type: 'button', text: isLast ? 'See results →' : 'Next Mystery →' });
      next.addEventListener('click', function () {
        run.idx += 1;
        if (run.idx >= run.queue.length) renderSummary(); else startCard();
      });
      r.result.appendChild(next);
      // The picture credit goes at the very bottom, below the clues.
      if (line) r.revealWrap.insertAdjacentElement('afterend', line);
      r.tried.hidden = true;
      r.result.hidden = false;
      try { head.focus({ preventScroll: true }); } catch (e) { /* old browsers */ }
      // Show the result right under the (reveal) picture, above the clues,
      // and jump back up so the zoomed-out picture and the answer are both in view.
      r.stage.insertAdjacentElement('afterend', r.result);
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    }

    // ---- wiring ----
    r.form.addEventListener('submit', function (e) { e.preventDefault(); submitGuess(r.input.value); });
    r.input.addEventListener('input', renderTypeahead);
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
  function renderSummary() {
    clearTimers();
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
      actions.appendChild(h('a', { class: 'btn secondary big', href: '#/deck/' + run.meta.id, text: 'Choose another ' + run.meta.groupBy }));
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
