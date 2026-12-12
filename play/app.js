import { joinRoom, setRelayConnectivity } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
import { TicTacToe } from './engines/tictactoe.js';
import { Connect4 } from './engines/connect4.js';
import { ChessEngine, createPieceSvg, lostPieces, LOST_ORDER } from './engines/chess.js';
import { BackgammonEngine, backgammonPips } from './engines/backgammon.js';
import {
  unlockAudio,
  playMoveSound,
  playDiceRollSound,
  playWinSound,
  playDrawSound,
  playCheckSound,
  playUndoSound,
  isMuted,
  toggleMute,
  playConnectSound,
  playTurnReminder
} from './audio.js';
import { randomStarterName } from './names.js';
import { loadPair, agoText, encodeBackup, decodeBackup, forgetDevice } from './pair.js';

// ---- Anonymous usage counts (GoatCounter), same as the rest of the site ----
// Only fixed names are sent (which game, how it ended). Never room codes, names or moves.
const trackQueue = [];
function track(path) {
  const v = { path: 'play/' + path, title: 'play/' + path, event: true };
  try {
    const g = window.goatcounter;
    if (g && typeof g.count === 'function') g.count(v);
    else if (trackQueue.length < 40) trackQueue.push(v);
  } catch { /* counting must never break the game */ }
}
window.PlayFlushTrack = () => {
  const q = trackQueue.splice(0);
  q.forEach(v => { try { window.goatcounter.count(v); } catch { /* ignore */ } });
};

const APP_ID = 'tsachev.us/play-v1';
const NAME_STORAGE_KEY = 'play:name';
const NAME_CHOSEN_KEY = 'play:nameChosen'; // '1' once the player typed or saved a name themselves
const LOCAL_NAMES_KEY = 'play:localNames';
const LOCAL_SEAT_IDS = ['local-0', 'local-1'];
// Short-lived Cloudflare TURN credentials, served by the play-turn Worker (source: ./turn-worker.js).
// TURN relays moves when two devices can't reach each other directly (same router, cellular NAT).
// The Worker only answers browsers that pass a Cloudflare Turnstile check (no clicks needed).
const TURN_URL = 'https://play-turn.ventsy.workers.dev/';
const TURNSTILE_SITEKEY = '0x4AAAAAAGhjjgwG8hDk3ztP';

function getTurnstileToken(timeoutMs = 6000) {
  return new Promise(resolve => {
    let settled = false;
    let widgetId = null;
    let el = null;
    // Settles once, and removes the widget so a challenge that timed out doesn't stay on screen.
    const done = token => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (widgetId !== null) {
        try { window.turnstile.remove(widgetId); } catch { /* already gone */ }
      }
      el?.remove();
      resolve(token || '');
    };
    const timer = setTimeout(() => done(''), timeoutMs);
    const render = () => {
      if (settled) return;
      try {
        el = document.createElement('div');
        el.className = 'ts-widget';
        document.body.appendChild(el);
        widgetId = window.turnstile.render(el, {
          sitekey: TURNSTILE_SITEKEY,
          appearance: 'interaction-only',
          // One attempt: a failure falls back to direct connections, and a retry after the widget
          // is removed would throw.
          retry: 'never',
          callback: done,
          'error-callback': () => done(''),
          'timeout-callback': () => done('')
        });
      } catch {
        done('');
      }
    };
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = render;
    script.onerror = () => done('');
    document.head.appendChild(script);
  });
}

// The Worker hands out at most a few dozen credentials a day, each valid for an hour. Reuse one in
// this tab for 20 minutes, so reloads, "New room" and switching opponents don't each spend one,
// while a game started on a reused one still has 40+ minutes before the relay stops accepting it.
const TURN_CACHE_KEY = 'play:turn';
const TURN_CACHE_MS = 20 * 60 * 1000;

async function fetchTurnServers() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(TURN_CACHE_KEY) || 'null');
    if (cached && Date.now() < cached.until && Array.isArray(cached.servers) && cached.servers.length) return cached.servers;
  } catch { /* fetch a new one */ }
  try {
    const token = await getTurnstileToken();
    if (!token) return [];
    const res = await fetch(TURN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return [];
    const { iceServers } = await res.json();
    const list = Array.isArray(iceServers) ? iceServers : [iceServers];
    // Browsers block port 53, so drop those URLs to avoid slow failed attempts.
    const servers = list
      .filter(s => s && s.urls)
      .map(s => ({ ...s, urls: [].concat(s.urls).filter(u => !/:53(\?|$)/.test(u)) }))
      .filter(s => s.urls.length > 0);
    if (servers.length) {
      try { sessionStorage.setItem(TURN_CACHE_KEY, JSON.stringify({ servers, until: Date.now() + TURN_CACHE_MS })); } catch { /* not stored */ }
    }
    return servers;
  } catch {
    return [];
  }
}

const GAMES = {
  tictactoe: TicTacToe,
  connect4: Connect4,
  chess: ChessEngine,
  backgammon: BackgammonEngine
};

const ADJECTIVES = [
  'sunny', 'maple', 'quiet', 'brisk', 'amber', 'cedar', 'lucky', 'coral',
  'misty', 'rapid', 'silver', 'golden', 'vivid', 'crisp', 'gentle', 'bright'
];
const NOUNS = [
  'otter', 'falcon', 'river', 'harbor', 'meadow', 'comet', 'spruce', 'pebble',
  'badger', 'canyon', 'breeze', 'lantern', 'acorn', 'heron', 'summit', 'willow'
];

// Room codes are unguessable enough that nobody stumbles into a room before the invited friend:
// crypto randomness and a 4-digit number (16 x 16 x 9000 = 2.3 million codes). Old 2-digit links still work.
function randomInt(max) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}
function generateRoomCode() {
  return `${ADJECTIVES[randomInt(ADJECTIVES.length)]}-${NOUNS[randomInt(NOUNS.length)]}-${1000 + randomInt(9000)}`;
}

let freshRoom = false;
function resolveRoomCode() {
  const raw = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase();
  if (raw === 'local' || raw === 'pass') {
    if (raw !== 'local') history.replaceState(null, '', '#local');
    return 'local';
  }
  if (/^[a-z0-9-]{3,32}$/.test(raw)) {
    return raw;
  }
  const fresh = generateRoomCode();
  freshRoom = true;
  history.replaceState(null, '', `#${fresh}`);
  return fresh;
}

function createInitialMatch(gameId = 'tictactoe', seats = [null, null], scores = [0, 0], startingSeat = 0) {
  const engine = GAMES[gameId] || GAMES.tictactoe;
  return {
    gameId: engine.id,
    seats,
    scores,
    startingSeat,
    moveCount: 0,
    turnChain: 0,
    board: engine.initialState(startingSeat)
  };
}

function isValidMatch(next) {
  if (!next || typeof next !== 'object') return false;
  if (!Object.prototype.hasOwnProperty.call(GAMES, next.gameId)) return false;
  if (!Array.isArray(next.seats) || next.seats.length !== 2) return false;
  if (!next.seats.every(s => s === null || (typeof s === 'string' && s.length > 0))) return false;
  if (!Array.isArray(next.scores) || next.scores.length !== 2) return false;
  if (!next.scores.every(n => Number.isInteger(n) && n >= 0)) return false;
  if (next.startingSeat !== 0 && next.startingSeat !== 1) return false;
  if (!Number.isInteger(next.moveCount) || next.moveCount < 0) return false;
  if (next.turnChain != null && (!Number.isInteger(next.turnChain) || next.turnChain < 0)) return false;
  const engine = GAMES[next.gameId];
  if (!engine.isValidBoard(next.board)) return false;
  // Optional (older pages don't send them): the last move's undo snapshot and the take-back notice.
  if (next.undo != null) {
    const u = next.undo;
    if (typeof u !== 'object' || !engine.isValidBoard(u.board)) return false;
    if ((u.moverSeat !== 0 && u.moverSeat !== 1) || !Number.isInteger(u.moveCount) || u.moveCount < 0) return false;
    if (u.turnChain != null && (!Number.isInteger(u.turnChain) || u.turnChain < 0)) return false;
    if (u.clock != null && !isValidClock(u.clock)) return false;
  }
  if (next.takeback != null) {
    const t = next.takeback;
    if (typeof t !== 'object' || (t.seat !== 0 && t.seat !== 1) || !Number.isInteger(t.moveCount) || !Number.isFinite(t.at)) return false;
  }
  // Bounded, so a huge version can't stop later changes from counting as newer.
  if (next.draw != null) {
    const d = next.draw;
    if (typeof d !== 'object' || (d.seat !== 0 && d.seat !== 1) || !Number.isInteger(d.moveCount) ||
      (d.state !== 'offered' && d.state !== 'declined') || !Number.isFinite(d.at)) return false;
  }
  if (next.v != null && !(Number.isInteger(next.v) && next.v >= 0 && next.v <= 1e9)) return false;
  if (next.at != null && !(Number.isFinite(next.at) && next.at >= 0 && next.at <= Date.now() + 86400000)) return false;
  // A private pair's seats only ever hold its two people.
  if (PAIR && !next.seats.every(s => PAIR.userIds.includes(s))) return false;
  if (LOCAL_MODE && !next.seats.every(s => LOCAL_SEAT_IDS.includes(s))) return false;
  if (next.clock != null && !isValidClock(next.clock)) return false;
  return true;
}

function isValidClock(c) {
  const sp = c && c.spent;
  return Array.isArray(sp) && sp.length === 2 && sp.every(n => Number.isFinite(n) && n >= 0);
}

function sanitizeName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 14);
}

function celebrateWin(targetEl) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect = targetEl.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-canvas';
  const pad = 32;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = rect.width + pad * 2;
  const h = rect.height + pad * 2;

  canvas.style.left = `${rect.left - pad}px`;
  canvas.style.top = `${rect.top - pad}px`;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const colors = ['#d93829', '#f5b800', '#1f5eff', '#179b52'];
  const particles = Array.from({ length: 28 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.4;
    const speed = 2.6 + Math.random() * 3.4;
    return {
      x: w / 2,
      y: h / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2.2,
      size: 5 + Math.random() * 4,
      rot: Math.random() * Math.PI,
      vRot: (Math.random() - 0.5) * 0.25,
      color: colors[i % colors.length]
    };
  });

  const start = performance.now();
  const duration = 1150;

  function frame(now) {
    const elapsed = now - start;
    if (elapsed >= duration) {
      canvas.remove();
      return;
    }
    const alpha = Math.max(0, 1 - elapsed / duration);
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = alpha;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.14;
      p.vx *= 0.985;
      p.rot += p.vRot;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

// DOM Elements
const roomBadgeEl = document.getElementById('room-badge');
const connDotEl = document.getElementById('conn-dot');
const newRoomBtn = document.getElementById('new-room-btn');
const flipBtn = document.getElementById('flip-btn');
const muteBtn = document.getElementById('mute-btn');
const localTopBtn = document.getElementById('local-top-btn');
const inviteBtn = document.getElementById('invite-btn');
const selectorEl = document.getElementById('game-selector');
const statusEl = document.getElementById('status-banner');
const boardEl = document.getElementById('board');
const rematchBtn = document.getElementById('rematch-btn');
const localResetBtn = document.getElementById('local-reset-btn');
const resultRow = document.getElementById('result-row');
const takebackBtn = document.getElementById('takeback-btn');
const resignBtn = document.getElementById('resign-btn');
const drawBtn = document.getElementById('draw-btn');
const drawRow = document.getElementById('draw-row');
const drawText = document.getElementById('draw-text');
const drawAcceptBtn = document.getElementById('draw-accept');
const drawDeclineBtn = document.getElementById('draw-decline');
const resultRematchBtn = document.getElementById('result-rematch');
const resultHint = document.getElementById('result-hint');
const nameRow = document.getElementById('name-row');
const nameLabel = document.getElementById('name-label');
const nameInput = document.getElementById('name-input');
const nameChip = document.getElementById('name-chip');
const inviteCard = document.getElementById('invite-card');
const inviteShareBtn = document.getElementById('invite-share');
const inviteLocalBtn = document.getElementById('invite-local');
const inviteLinkEl = document.getElementById('invite-link');
const retryBtn = document.getElementById('retry-btn');
const pairResetBtn = document.getElementById('pair-reset');

// Fold the About text away once the game is running (same as /games/). It stays one tap away.
const aboutEl = document.querySelector('details.about');
if (aboutEl) aboutEl.open = false;

const seatEls = [
  {
    card: document.getElementById('seat-0'),
    marker: document.getElementById('seat-0-marker'),
    label: document.getElementById('seat-0-label'),
    score: document.getElementById('seat-0-score')
  },
  {
    card: document.getElementById('seat-1'),
    marker: document.getElementById('seat-1-marker'),
    label: document.getElementById('seat-1-label'),
    score: document.getElementById('seat-1-score')
  }
];

// Thinking clocks (Chess & Backgammon): count each player's thinking time (no time limit).
// The running action is timed locally from when this device saw it start; completed actions come from shared state.
const clockEls = [document.getElementById('clock-0'), document.getElementById('clock-1')];
let turnSince = { key: '', at: 0, acc: 0, running: false };
let clockView = null;
function turnElapsed() {
  return turnSince.acc + (turnSince.running ? Date.now() - turnSince.at : 0);
}
let reminder = { key: '', count: 0, last: 0, awaySince: 0, myTurn: false };
let superseded = false;
// Same-device play (#local). Declared up here because the reminder timer below reads it while
// the page is still waiting for a family phrase; it is set once the room is known.
let LOCAL_MODE = false;
// Manual board perspective flip (used in Same-Device Pass & Play for Chess and Backgammon
// so the board stays physically anchored like a tabletop set unless players choose to flip it).
let localBoardFlipped = false;

const TURN_TIME_KEY = () => `play:turntime:${roomCode}`;
function saveTurnTime() {
  if (!turnSince.key) return;
  try { localStorage.setItem(TURN_TIME_KEY(), JSON.stringify({ key: turnSince.key, acc: turnElapsed() })); } catch { /* not saved */ }
}
function savedTurnTime(key) {
  try {
    const s = JSON.parse(localStorage.getItem(TURN_TIME_KEY()) || 'null');
    return s && s.key === key && Number.isFinite(s.acc) && s.acc >= 0 ? s.acc : 0;
  } catch {
    return 0;
  }
}
window.addEventListener('pagehide', saveTurnTime);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveTurnTime(); });

// Action-level key for per-action clock commitment (handles multi-step Backgammon turns cleanly without double counting).
function turnKey(m) {
  return `${m.gameId}|${m.moveCount}|${m.board.turn}|${m.seats[0]}|${m.seats[1]}`;
}
// Seat-turn key for background chime reminders (doesn't reset between rolling and moving your own dice).
function reminderKey(m) {
  const chain = m.turnChain ?? m.moveCount;
  return `${m.gameId}|${chain}|${m.board.turn}|${m.seats[0]}|${m.seats[1]}`;
}

function formatClock(ms) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function paintClocks() {
  if (!clockView?.show) return;
  for (let s = 0; s < 2; s++) {
    const onTurn = clockView.turnSeat === s;
    const ms = clockView.spent[s] + (onTurn ? turnElapsed() : 0);
    const text = formatClock(ms);
    if (clockEls[s].textContent !== text) clockEls[s].textContent = text;
    clockEls[s].classList.toggle('running', onTurn && clockView.running);
    clockEls[s].classList.toggle('paused', onTurn && !clockView.running);
  }
}

// A gentle chime when it's your turn but you're in another app or tab: once after 15 s away,
// once more 90 s later, then quiet. Never while you're looking at the board.
function checkReminder() {
  if (LOCAL_MODE) return; // Both players are sharing this device; no background turn chimes needed.
  const away = document.hidden || !document.hasFocus();
  const now = Date.now();
  if (!away) reminder.awaySince = 0;
  else if (!reminder.awaySince) reminder.awaySince = now;
  if (!reminder.myTurn || !away || !reminder.key) return;
  const awayFor = now - Math.max(reminder.awaySince, reminder.turnStart || turnSince.at);
  if (reminder.count === 0 && awayFor >= 15000) {
    reminder.count = 1;
    reminder.last = now;
    playTurnReminder();
  } else if (reminder.count === 1 && now - reminder.last >= 90000) {
    reminder.count = 2;
    playTurnReminder();
  }
}

setInterval(() => {
  paintClocks();
  checkReminder();
}, 500);

// Chess & Backgammon extra bar: captured chess pieces + material lead, or Backgammon pip counts + race lead.
const lostBarEl = document.getElementById('lost-bar');
const lostEls = [document.getElementById('lost-0'), document.getElementById('lost-1')];
const PIECE_NAMES = { q: ['queen', 'queens'], r: ['rook', 'rooks'], b: ['bishop', 'bishops'], n: ['knight', 'knights'], p: ['pawn', 'pawns'] };
let lostShown = [null, null];

function renderExtraBar(gameId, board) {
  const show = Boolean(board && (gameId === 'chess' || gameId === 'backgammon'));
  lostBarEl.hidden = !show;
  if (!show) {
    lostShown = [null, null];
    return;
  }

  if (gameId === 'backgammon') {
    const { pips, diff } = backgammonPips(board);
    for (let s = 0; s < 2; s++) {
      const lead = s === 0 ? diff : -diff;
      const onBar = board.bar[s];
      const sig = `bg|${pips[s]}|${lead}|${onBar}`;
      if (lostShown[s]?.sig === sig) continue;
      const el = lostEls[s];
      el.innerHTML = '';

      const cap = document.createElement('span');
      cap.className = 'lost-caption';
      cap.textContent = 'Pips';
      cap.setAttribute('aria-hidden', 'true');

      const val = document.createElement('span');
      val.className = 'lost-none';
      val.textContent = String(pips[s]);

      el.append(cap, val);

      if (lead > 0) {
        const adv = document.createElement('span');
        adv.className = 'lost-lead';
        adv.textContent = `+${lead}`;
        adv.title = `Ahead by ${lead} pips in the race`;
        el.appendChild(adv);
      }

      const who = s === 0 ? 'Boxwood' : 'Ebony';
      clockEls[s].setAttribute('aria-label', `${who}'s thinking time`);
      el.setAttribute('aria-label', `${who} has ${pips[s]} pips remaining${lead > 0 ? `, ahead by ${lead}` : ''}`);
      lostShown[s] = { sig };
    }
    return;
  }

  const { lost, diff } = lostPieces(board.fen);
  for (let s = 0; s < 2; s++) {
    const color = s === 0 ? 'w' : 'b';
    const counts = lost[color];
    const lead = s === 0 ? diff : -diff;
    const sig = 'ch|' + LOST_ORDER.map(t => counts[t]).join(',') + '|' + lead;
    if (lostShown[s]?.sig === sig) continue;
    const before = lostShown[s]?.counts;
    const el = lostEls[s];
    el.innerHTML = '';
    const parts = [];
    const caption = document.createElement('span');
    caption.className = 'lost-caption';
    caption.textContent = 'Lost';
    caption.setAttribute('aria-hidden', 'true');
    el.appendChild(caption);
    for (const t of LOST_ORDER) {
      const n = counts[t];
      if (!n) continue;
      parts.push(`${n} ${PIECE_NAMES[t][n === 1 ? 0 : 1]}`);
      const group = document.createElement('span');
      group.className = 'lost-group';
      for (let i = 0; i < n; i++) {
        const piece = createPieceSvg(color, t);
        // A piece that was just taken pops in, so the change is noticed.
        if (before && i >= (before[t] || 0)) piece.classList.add('lost-new');
        group.appendChild(piece);
      }
      el.appendChild(group);
    }
    if (!parts.length) {
      caption.remove();
      const none = document.createElement('span');
      none.className = 'lost-none';
      none.textContent = 'None lost';
      el.appendChild(none);
    }
    if (lead > 0) {
      const adv = document.createElement('span');
      adv.className = 'lost-lead';
      adv.textContent = `+${lead}`;
      adv.title = `Ahead by ${lead} in material`;
      el.appendChild(adv);
    }
    const who = s === 0 ? 'White' : 'Black';
    clockEls[s].setAttribute('aria-label', `${who}'s thinking time`);
    el.setAttribute('aria-label', `${who} has lost ${parts.length ? parts.join(', ') : 'no pieces'}${lead > 0 ? `, ahead by ${lead}` : ''}`);
    lostShown[s] = { sig, counts: { ...counts } };
  }
}

function syncMuteButton() {
  const muted = isMuted();
  muteBtn.textContent = muted ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  muteBtn.title = muted ? 'Unmute sound' : 'Mute sound';
}
syncMuteButton();

document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });

// Private pair mode (the family links /p8 and /p23): two fixed people, their own room.
const PAIR = await loadPair();
document.documentElement.classList.remove('pair-pending');
if (PAIR?.error) {
  statusEl.textContent = PAIR.error;
  throw new Error(PAIR.error);
}
if (PAIR) {
  document.body.classList.add('pair-mode');
  track('pair/open');
  // Profile photos: a round photo on each player card, with the colour badge on its corner.
  if (PAIR.photos.some(Boolean)) {
    document.body.classList.add('pair-photos');
    for (const ui of seatEls) {
      const wrap = document.createElement('span');
      wrap.className = 'seat-avatar';
      const img = document.createElement('img');
      img.alt = '';
      wrap.appendChild(img);
      ui.marker.replaceWith(wrap);
      wrap.appendChild(ui.marker);
      ui.photo = img;
    }
  }
}
function setSeatPhoto(ui, uid) {
  if (!ui.photo) return;
  const src = PAIR.photos[PAIR.userIds.indexOf(uid)] || '';
  if (ui.photo.getAttribute('src') !== src) {
    if (src) ui.photo.src = src;
    else ui.photo.removeAttribute('src');
  }
}

const roomCode = PAIR ? PAIR.room : resolveRoomCode();
LOCAL_MODE = !PAIR && roomCode === 'local';
if (LOCAL_MODE) {
  document.body.classList.add('local-mode');
  track('local/open');
}

const SAVE_KEY = `play:match:${roomCode}`;
const LOBBY_GAME_KEY = 'play:lobbyGame';
let lobbyGame = GAMES[localStorage.getItem(LOBBY_GAME_KEY)] ? localStorage.getItem(LOBBY_GAME_KEY) : 'tictactoe';
let lobbyPending = !PAIR && !LOCAL_MODE && lobbyGame !== 'tictactoe';

// Player names: in P2P mode `myName` is your name; in LOCAL_MODE `localNames` holds [Player 1, Player 2]
// keyed by `local-0` and `local-1` so when Chess/Backgammon rematches swap seats, names stay with players!
let myName = PAIR ? PAIR.names[PAIR.me] : sanitizeName(localStorage.getItem(NAME_STORAGE_KEY) || '');
let nameChosen = PAIR ? true : localStorage.getItem(NAME_CHOSEN_KEY) === '1' && Boolean(myName);
if (!myName) {
  myName = randomStarterName();
  localStorage.setItem(NAME_STORAGE_KEY, myName);
  localStorage.removeItem(NAME_CHOSEN_KEY);
}

function loadLocalNames() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_NAMES_KEY) || 'null');
    if (parsed && typeof parsed === 'object') {
      const n0 = sanitizeName(parsed['local-0'] || '');
      const n1 = sanitizeName(parsed['local-1'] || '');
      if (n0 && n1) return { 'local-0': n0, 'local-1': n1 };
    }
  } catch { /* defaults below */ }
  const first = myName || 'Player 1';
  const second = randomStarterName([first]);
  const fresh = { 'local-0': first, 'local-1': second };
  try { localStorage.setItem(LOCAL_NAMES_KEY, JSON.stringify(fresh)); } catch { /* ignore */ }
  return fresh;
}
const localNames = loadLocalNames();
function localPlayerName(holderId) {
  return localNames[holderId] || (holderId === 'local-1' ? 'Player 2' : 'Player 1');
}

if (PAIR) {
  roomBadgeEl.textContent = `${PAIR.names[0]} & ${PAIR.names[1]}`;
} else if (LOCAL_MODE) {
  roomBadgeEl.textContent = 'Pass & Play · 1 device';
  newRoomBtn.textContent = '2 devices';
  newRoomBtn.title = 'Switch to an invite room across two separate devices';
  localTopBtn.hidden = true;
  inviteBtn.hidden = true;
  localResetBtn.hidden = false;
} else {
  roomBadgeEl.textContent = roomCode;
}

// Opponent switcher in Multi-Opponent Family Pair mode
const oppTabs = new Map();
if (PAIR && PAIR.games.length > 1) {
  const sw = document.createElement('nav');
  sw.className = 'opp-switch';
  sw.setAttribute('aria-label', 'Who to play with');
  for (const g of PAIR.games) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'opp-tab';
    tab.classList.toggle('active', g.vs === PAIR.vs);
    tab.setAttribute('aria-pressed', g.vs === PAIR.vs ? 'true' : 'false');
    tab.innerHTML = '<span class="opp-face"><img alt=""><span class="opp-dot" aria-hidden="true"></span></span>' +
      '<span class="opp-name"></span><span class="opp-badge" hidden>your move</span>';
    if (g.photo) tab.querySelector('img').src = g.photo;
    else tab.querySelector('img').remove();
    tab.querySelector('.opp-name').textContent = g.name;
    tab.addEventListener('click', () => {
      if (g.vs === PAIR.vs) return;
      track('pair/switch');
      const url = new URL(location.href);
      url.searchParams.set('vs', String(g.vs));
      try { if (roomReady && room) room.leave(); } catch { /* ignore */ }
      try { family?.room.leave(); } catch { /* ignore */ }
      location.href = url.toString();
    });
    oppTabs.set(g.vs, tab);
    sw.appendChild(tab);
  }
  roomBadgeEl.replaceWith(sw);
  document.body.classList.add('pair-multi');
}

// "Your move" on the other games' tabs, from the copies saved on this device.
function paintOppBadges() {
  if (!oppTabs.size) return;
  for (const g of PAIR.games) {
    const tab = oppTabs.get(g.vs);
    let mine = false;
    if (g.vs !== PAIR.vs) {
      try {
        const m = JSON.parse(localStorage.getItem(`play:match:${g.room}`) || 'null');
        mine = Boolean(m && m.board && m.board.winner === null && m.seats?.[m.board.turn] === PAIR.identity.userId && m.moveCount > 0);
      } catch { /* ignore */ }
    }
    tab.querySelector('.opp-badge').hidden = !mine;
  }
}
paintOppBadges();

window.addEventListener('hashchange', () => {
  if (PAIR) return;
  const currentHash = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase();
  if (currentHash !== roomCode) {
    location.reload();
  }
});

// ---- Before the room is joined: everything here works right away ----
// Joining waits for the bot check and relay credentials (several seconds on a slow
// network), so the page must not depend on the room to respond to taps.
function enterLocalMode() {
  if (PAIR || LOCAL_MODE) return;
  track('local/switch');
  try { if (roomReady && room) room.leave(); } catch { /* ignore */ }
  location.href = `${location.pathname}#local`;
  location.reload();
}

localTopBtn.addEventListener('click', enterLocalMode);
inviteLocalBtn.addEventListener('click', enterLocalMode);

flipBtn.addEventListener('click', () => {
  localBoardFlipped = !localBoardFlipped;
  flipBtn.classList.toggle('active', localBoardFlipped);
  flipBtn.setAttribute('aria-pressed', localBoardFlipped ? 'true' : 'false');
  if (roomReady) renderUI();
});

let roomReady = false;
// The game shown while alone (picked now, or remembered from last time) is the one that starts when
// the friend arrives. The default (Tic-Tac-Toe) needs no switch.
let room = null;
let presence = null;
let match = null;
let flash = null;

function flashStatus(text) {
  flash = { text, until: Date.now() + 3000 };
  roomReady ? renderUI() : renderLobby();
  setTimeout(() => (roomReady ? renderUI() : renderLobby()), 3050);
}
function activeFlash() {
  return flash && Date.now() < flash.until ? flash.text : '';
}

function lobbyMatch() {
  return createInitialMatch(lobbyGame);
}

inviteLinkEl.value = location.href;
inviteLinkEl.addEventListener('focus', () => inviteLinkEl.select());

async function shareInvite(sourceBtn) {
  track('invite');
  const shareUrl = location.href;
  const shareData = { title: 'Play a game with me', text: 'Tap to join my game room:', url: shareUrl };
  try {
    if (navigator.share && (!navigator.canShare || navigator.canShare({ url: shareUrl }))) {
      await navigator.share(shareData);
      return;
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(shareUrl);
    if (sourceBtn) {
      const prev = sourceBtn.textContent;
      sourceBtn.textContent = 'Link copied!';
      setTimeout(() => { sourceBtn.textContent = prev; }, 2000);
    }
  } catch {
    prompt('Copy this link and send it to the other player:', shareUrl);
  }
}

// Shown while you're alone: what the board will look like, plus the invite card.
function loadSavedMatch() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    return isValidMatch(saved) ? saved : null;
  } catch {
    return null;
  }
}

function pairStartMatch() {
  return loadSavedMatch() || createInitialMatch('chess', [...PAIR.userIds]);
}

function localStartMatch() {
  return loadSavedMatch() || createInitialMatch(lobbyGame, [...LOCAL_SEAT_IDS]);
}

function pairName(uid) {
  const i = PAIR.userIds.indexOf(uid);
  return i >= 0 ? PAIR.names[i] : '';
}

function setInviteSeat(ui) {
  ui.label.textContent = 'Invite a friend';
  ui.card.classList.add('invite-seat');
  ui.card.setAttribute('role', 'button');
  ui.card.setAttribute('tabindex', '0');
  ui.card.title = 'Send the invite link';
  ui.card.setAttribute('aria-label', 'Invite a friend: send the link');
}

function renderLobby() {
  if (LOCAL_MODE) return;
  if (PAIR) return renderPairLobby();
  const current = lobbyMatch();
  const engine = GAMES[current.gameId];
  for (const btn of selectorEl.querySelectorAll('[data-game]')) {
    btn.classList.toggle('active', btn.dataset.game === engine.id);
  }
  for (let s = 0; s < 2; s++) {
    const ui = seatEls[s];
    ui.marker.textContent = engine.seatBadges[s];
    ui.score.textContent = '0';
    ui.card.classList.remove('active-turn');
  }
  seatEls[0].label.textContent = `${myName} (${engine.seatLabels[0]})`;
  setInviteSeat(seatEls[1]);
  inviteCard.hidden = false;
  boardEl.classList.add('preview');
  retryBtn.hidden = true;
  statusEl.textContent = activeFlash() || 'Getting your room ready…';
  statusEl.classList.add('muted');
  // Engines may keep this handler on long-lived buttons, so pass one that works once the room is ready.
  engine.render(boardEl, current.board, -1, false, moveInput => { if (roomReady) handleMove(moveInput); }, { animateLast: false });
}

// Pair mode before the room is joined: the saved game (or a fresh chess board) with both names.
function renderPairLobby() {
  const current = pairStartMatch();
  const engine = GAMES[current.gameId];
  for (const btn of selectorEl.querySelectorAll('[data-game]')) {
    btn.classList.toggle('active', btn.dataset.game === engine.id);
  }
  for (let s = 0; s < 2; s++) {
    const ui = seatEls[s];
    ui.marker.textContent = engine.seatBadges[s];
    ui.score.textContent = String(current.scores[s]);
    ui.label.textContent = pairName(current.seats[s]);
    setSeatPhoto(ui, current.seats[s]);
    ui.card.classList.remove('active-turn', 'invite-seat');
    ui.card.classList.toggle('is-me', current.seats[s] === PAIR.userIds[PAIR.me]);
  }
  inviteCard.hidden = true;
  boardEl.classList.remove('preview');
  retryBtn.hidden = true;
  statusEl.textContent = activeFlash() || 'Connecting…';
  statusEl.classList.add('muted');
  const mySeat = current.seats.indexOf(PAIR.userIds[PAIR.me]);
  engine.render(boardEl, current.board, mySeat, false, moveInput => { if (roomReady) handleMove(moveInput); }, { animateLast: false });
}
// The empty seat doubles as an invite button.

muteBtn.addEventListener('click', () => {
  toggleMute();
  syncMuteButton();
});
inviteBtn.addEventListener('click', () => shareInvite(inviteBtn));
inviteShareBtn.addEventListener('click', () => shareInvite(inviteShareBtn));
retryBtn.addEventListener('click', () => {
  track('connect/retry');
  try { sessionStorage.setItem('play:forceTurn', '1'); } catch { /* no storage */ }
  location.reload();
});
newRoomBtn.addEventListener('click', async () => {
  const nextCode = generateRoomCode();
  try {
    if (roomReady && room) await room.leave();
  } catch {
    // Proceed to new room URL even if leave fails
  }
  location.href = `${location.pathname}#${nextCode}`;
  location.reload();
});

localResetBtn.addEventListener('click', () => {
  if (!LOCAL_MODE || !match) return;
  const current = match.get();
  const [a, b] = [localPlayerName(current.seats[0]), localPlayerName(current.seats[1])];
  if ((current.scores[0] > 0 || current.scores[1] > 0 || current.moveCount > 0) &&
      !confirm(`Reset score (${a} ${current.scores[0]} – ${b} ${current.scores[1]}) and start a fresh board?`)) {
    return;
  }
  track('local/reset');
  match.set(createInitialMatch(current.gameId, [...LOCAL_SEAT_IDS]));
});

selectorEl.addEventListener('click', e => {
  const btn = e.target.closest('[data-game]');
  if (!btn) return;
  const targetGame = btn.dataset.game;
  if (!GAMES[targetGame]) return;
  if (LOCAL_MODE && roomReady) {
    const current = match.get();
    if (current.gameId === targetGame) return;
    if (current.moveCount > 0 && current.board.winner === null) {
      if (!confirm(`End the current game and switch to ${GAMES[targetGame].name}?`)) return;
    }
    localStorage.setItem(LOBBY_GAME_KEY, targetGame);
    localBoardFlipped = false;
    flipBtn.classList.remove('active');
    track(`local/switch/${targetGame}`);
    match.set({
      ...current,
      gameId: targetGame,
      startingSeat: 0,
      moveCount: 0,
      turnChain: 0,
      board: GAMES[targetGame].initialState(0),
      undo: null,
      takeback: null, draw: null,
      clock: null
    });
    return;
  }

  // Alone in a fresh room (or still starting up): just pick the game. It is shared
  // with the other player once they join, unless they bring a game already in progress.
  if (PAIR && (!roomReady || !otherOnline())) {
    flashStatus(`You can switch games when ${PAIR.names[PAIR.other]} is here.`);
    return;
  }
  if (!roomReady || inLobby()) {
    if (lobbyGame !== targetGame) {
      lobbyGame = targetGame;
      lobbyPending = true;
      localStorage.setItem(LOBBY_GAME_KEY, targetGame);
      track(`pick/${targetGame}`);
    }
    roomReady ? renderUI() : renderLobby();
    return;
  }
  if (roomFullBlocked) return;
  const current = match.get();
  if (current.gameId === targetGame) return;
  if (getMySeat(current.seats) === -1 && current.seats[0] && current.seats[1]) {
    flashStatus('Only the two players in this room can switch games.');
    return;
  }
  if (!stateSettled()) {
    flashStatus(Object.keys(room.getPeers()).length > 0
      ? 'Connecting… one moment.'
      : 'You can switch games once the other player is back.');
    return;
  }
  if (current.moveCount > 0 && current.board.winner === null) {
    if (!confirm(`End the current game and switch to ${GAMES[targetGame].name}?`)) return;
  }

  track(`switch/${targetGame}`);
  match.set({
    ...current,
    gameId: targetGame,
    startingSeat: 0,
    moveCount: 0,
    turnChain: 0,
    board: GAMES[targetGame].initialState(0),
    undo: null,
    takeback: null, draw: null,
    clock: null
  });
});

// ---- State & P2P Setup (Local Pass & Play uses a pure in-memory + localStorage store; zero WebRTC) ----
let family = null;
const myJoinedAt = Date.now();
let matchRef = null;
let myId = null;
let roomFullBlocked = false;
let connectFailed = false;
let slowConnect = false;
let lastObservedGameId = null;
let lastObservedMoveCount = 0;
let lastObservedTurnSeat = -1;
let lastObservedOver = false;
let lastObservedOfferKey = '';
const SYNC_GRACE_MS = 4000;
let peerSince = 0;
let trackedConnect = false;
let connectedFlashUntil = 0;
let reconciledFor = '';

function createLocalStore(initialValue) {
  let state = initialValue;
  const listeners = new Set();
  return {
    get: () => state,
    getMeta: () => ({ local: true }),
    onChange: fn => listeners.add(fn),
    set: next => {
      const val = typeof next === 'function' ? next(state) : next;
      if (val === state || !isValidMatch(val)) return state;
      state = { ...val, v: (state.v || 0) + 1, at: Date.now() };
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
      for (const fn of listeners) fn(state);
      return state;
    }
  };
}

if (LOCAL_MODE) {
  myId = 'local';
  presence = {
    getAll: () => ({
      'local-0': { online: true, name: localNames['local-0'] },
      'local-1': { online: true, name: localNames['local-1'] }
    }),
    set: () => {},
    onChange: () => {}
  };
  match = createLocalStore(localStartMatch());
  matchRef = match;
  match.onChange(() => renderUI());
} else {
  renderLobby();

  // Join the P2P room.
  const roomConfig = {
    appId: APP_ID,
    maxUsers: 2
  };
  if (PAIR) {
    roomConfig.password = PAIR.password;
    roomConfig.identity = async () => PAIR.identity;
  }
  // A room made up on this visit has nobody to connect to yet, so skip the relay (and its daily
  // allowance): the friend who opens the link fetches one, and one side relaying is almost always
  // enough. Reloads, invite links, family links and "Try again" fetch it straight away.
  let forceTurn = false;
  try { forceTurn = sessionStorage.getItem('play:forceTurn') === '1'; } catch { /* no storage */ }
  const wantTurn = Boolean(PAIR) || !freshRoom || forceTurn;
  const turnServers = wantTurn ? await fetchTurnServers() : [];
  if (turnServers.length > 0) {
    roomConfig.turnConfig = turnServers;
  }
  track(turnServers.length > 0 ? 'relay/ready' : wantTurn ? 'relay/unavailable' : 'relay/deferred');

  room = joinRoom(roomConfig, roomCode);

  // ---- Family presence: who's online and who they're playing with ----
  // A small shared room for the whole family, separate from the game rooms, so each page can
  // show "Jordan is here" on the switcher or "Sophie is playing with Tsani right now".
  if (PAIR?.presence) {
    try {
      const famRoom = joinRoom({ ...roomConfig, password: PAIR.presence.password, maxUsers: 12 }, PAIR.presence.room);
      const famState = famRoom.makeUserState('here', { online: false, name: '', withName: '', withId: -1, at: 0 });
      const publishFamily = () => !superseded && famState.set({
        online: true, name: PAIR.self.name, withName: PAIR.names[PAIR.other], withId: PAIR.vs, selfId: PAIR.selfId, at: Date.now()
      });
      publishFamily();
      famState.onChange(() => { paintOppDots(); if (roomReady) renderUI(); });
      famRoom.onUserJoin(() => publishFamily());
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') publishFamily(); });
      family = { state: famState, room: famRoom };
    } catch {
      family = null;
    }
  }

  presence = room.makeUserState('presence', { online: false, joinedAt: 0, name: '', auto: true, v: 0, at: 0 });
  // Keep a local copy of the match per room so a reload restores the board and seats
  // even before (or without) the other player's copy arriving.
  match = room.makeState('match', PAIR ? pairStartMatch() : loadSavedMatch() || createInitialMatch(), {
    validate: isValidMatch
  });
  matchRef = match;

  // Every change carries a version (v) and time (at). Shared state only lives as long as someone
  // has the page open, so after both players reload each device holds just its own saved copy:
  // on connect, the device with the newer copy republishes it and the other adopts it.
  const rawMatchSet = match.set.bind(match);
  match.set = next => rawMatchSet(prev => {
    const value = typeof next === 'function' ? next(prev) : next;
    if (value === prev) return prev;
    return { ...value, v: (prev.v || 0) + 1, at: Date.now() };
  });

  room.onError(err => {
    if (err?.code === 'room-full' && Object.keys(room.getPeers()).length === 0) {
      roomFullBlocked = true;
      renderUI();
    } else if (err?.code === 'peer-connect-failed' && Object.keys(room.getPeers()).length === 0) {
      connectFailed = true;
      track('connect/failed');
      renderUI();
    }
  });
}

function publishPresence() {
  if (LOCAL_MODE || !presence) return;
  const m = matchRef?.get();
  presence.set({ online: true, joinedAt: myJoinedAt, name: myName, auto: !nameChosen, v: m?.v || 0, at: m?.at || 0 });
}
if (!LOCAL_MODE) publishPresence();

function familyMember(userId) {
  if (!family) return null;
  const info = family.state.getAll()[userId];
  return info?.online ? info : null;
}
function paintOppDots() {
  if (!oppTabs.size) return;
  for (const g of PAIR.games) {
    const here = familyMember(g.userId);
    const tab = oppTabs.get(g.vs);
    tab.classList.toggle('online', Boolean(here));
    // Waiting for me in our game, or just online somewhere in the family.
    tab.classList.toggle('waiting', Boolean(here && here.withId === PAIR.selfId && g.vs !== PAIR.vs));
    tab.title = here ? `${g.name} is here` : g.name;
  }
}
// While the person I'm playing is away from our game, say where they are if the family knows.
function familyNote(oppName) {
  if (!PAIR) return '';
  const opp = familyMember(PAIR.userIds[PAIR.other]);
  if (opp && opp.withId !== PAIR.selfId && opp.withName) return `${oppName} is playing with ${opp.withName} right now.`;
  if (oppTabs.size) {
    const waiting = PAIR.games.find(g => g.vs !== PAIR.vs && familyMember(g.userId)?.withId === PAIR.selfId);
    if (waiting) return `${waiting.name} is here — tap ${waiting.name} above to play.`;
  }
  return '';
}

function reconcile() {
  // Only needed while no signed copy has been seen this session (both devices reloaded).
  // Once anyone writes, Trystero's own sync keeps both sides on the latest copy.
  if (LOCAL_MODE || !myId || roomFullBlocked || match.getMeta() !== null) return;
  const m = match.get();
  const myV = m.v || 0;
  const myAt = m.at || 0;
  for (const [uid, info] of Object.entries(presence.getAll())) {
    if (uid === myId || !info?.online) continue;
    const theirV = info.v || 0;
    const theirAt = info.at || 0;
    const newer = myV > theirV || (myV === theirV && myAt > theirAt);
    const tag = `${uid}:${theirV}:${theirAt}`;
    if (newer && reconciledFor !== tag) {
      reconciledFor = tag;
      match.set(prev => ({ ...prev }));
    }
  }
}

// A fresh room nobody has played in yet: the game tabs just pick what to play.
function inLobby() {
  if (PAIR || LOCAL_MODE) return false;
  const m = match.get();
  return match.getMeta() === null && !m.seats[0] && !m.seats[1];
}
// The player who opened the room first decides the game picked while waiting.
function joinedFirst() {
  const mine = [myJoinedAt, myId || ''];
  for (const [uid, info] of Object.entries(presence.getAll())) {
    if (uid === myId || !info?.online) continue;
    const theirs = [info.joinedAt || 0, uid];
    if (theirs[0] < mine[0] || (theirs[0] === mine[0] && theirs[1] < mine[1])) return false;
  }
  return true;
}
function applyLobbyGame() {
  if (LOCAL_MODE || !lobbyPending || !stateSettled() || !myId) return;
  const m = match.get();
  if (!m.seats[0] || !m.seats[1]) return;
  lobbyPending = false;
  if (!m.seats.includes(myId) || !joinedFirst()) return;
  match.set(prev => {
    if (prev.moveCount !== 0 || prev.board.winner !== null || prev.gameId === lobbyGame) return prev;
    return { ...prev, gameId: lobbyGame, startingSeat: 0, turnChain: 0, board: GAMES[lobbyGame].initialState(0), undo: null, takeback: null, draw: null, clock: null };
  });
}
// Don't write the shared match until it has synced: either a real copy exists
// (getMeta() is non-null) or the other player has been connected for a few seconds
// without sending one (so neither of us has a game yet). Never write while alone:
// writing early replaces the other player's board, scores and seats with our blank state.
function stateSettled() {
  if (LOCAL_MODE) return true;
  if (match.getMeta() !== null) return true;
  return peerSince > 0 && Date.now() - peerSince >= SYNC_GRACE_MS;
}
function notePeers() {
  if (LOCAL_MODE || !room) return;
  const hasPeer = Object.keys(room.getPeers()).length > 0;
  if (hasPeer && !peerSince) {
    peerSince = Date.now();
    if (!trackedConnect) {
      trackedConnect = true;
      track('connected');
      playConnectSound();
      connectedFlashUntil = Date.now() + SYNC_GRACE_MS + 3000;
    }
    // If the board still isn't ready well after the friend connected, offer a retry.
    setTimeout(() => {
      const m = match.get();
      if (Object.keys(room.getPeers()).length > 0 && !(m.seats[0] && m.seats[1])) {
        track('connect/slow');
        slowConnect = true;
        renderUI();
      }
    }, 15000);
    setTimeout(() => {
      tryClaimSeat();
      renderUI();
    }, SYNC_GRACE_MS + 100);
  } else if (!hasPeer) {
    peerSince = 0;
  }
}

// ---- Connection check ----
// A direct link between two devices can die quietly (a phone that slept, Wi-Fi swapped for mobile
// data), and the library takes several seconds to notice. A small ping every few seconds measures
// the link and says "reconnecting" as soon as it stops answering, instead of the other player
// just seeming to think.
const LINK_PING_MS = 2500;
const LINK_TIMEOUT_MS = 2000;
const link = { ms: null, misses: 0, busy: false };
const linkWeak = () => link.misses >= 2;
function paintLink() {
  const hasPeer = Boolean(room) && Object.keys(room.getPeers()).length > 0;
  connDotEl.classList.toggle('weak', hasPeer && linkWeak());
  connDotEl.parentElement.title = LOCAL_MODE || !hasPeer ? ''
    : linkWeak() ? 'Reconnecting to the other device…'
    : link.ms !== null ? `Connected · ${link.ms} ms` : 'Connected';
}
async function checkLink() {
  if (LOCAL_MODE || !room || !roomReady || document.hidden || link.busy) return;
  const wasWeak = linkWeak();
  const peerId = Object.keys(room.getPeers())[0];
  if (!peerId) {
    link.ms = null;
    link.misses = 0;
  } else {
    link.busy = true;
    let ms = null;
    try {
      const ping = room.ping(peerId);
      ping.catch(() => {});
      ms = await Promise.race([ping, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), LINK_TIMEOUT_MS))]);
    } catch { /* no answer in time */ }
    link.busy = false;
    if (Number.isFinite(ms)) {
      link.ms = Math.round(ms);
      link.misses = 0;
    } else {
      link.misses += 1;
      if (link.misses === 2) track('link/lost');
    }
  }
  if (linkWeak() !== wasWeak) renderUI(); else paintLink();
}
if (!LOCAL_MODE) {
  setInterval(checkLink, LINK_PING_MS);
  // Timers freeze while the page is hidden, so start counting afresh on return.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { link.misses = 0; checkLink(); } });
}

// ---- Screen wake lock ----
// Chess turns are long: without this a phone dims and locks while the other player thinks, the
// link between the devices drops, and the next move arrives late. Held only while a game is on
// and the page is showing; the browser releases it by itself when the page is hidden.
let wakeLock = null;
let wakeWanted = false;
let wakePending = false;
function syncWakeLock(want) {
  wakeWanted = want;
  if (!('wakeLock' in navigator)) return;
  if (want && !wakeLock && !wakePending && !document.hidden) {
    wakePending = true;
    navigator.wakeLock.request('screen').then(lock => {
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
      if (!wakeWanted) syncWakeLock(false);
    }).catch(() => { /* low battery or not allowed: the game still works */ }).finally(() => { wakePending = false; });
  } else if (!want && wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    lock.release().catch(() => {});
  }
}

function getMySeat(seats) {
  if (LOCAL_MODE) return matchRef?.get()?.board?.turn ?? 0;
  if (!myId) return -1;
  return seats.indexOf(myId);
}

function tryClaimSeat() {
  if (LOCAL_MODE || !myId || roomFullBlocked) return;
  const current = match.get();
  if (current.seats.includes(myId)) {
    applyLobbyGame();
    return;
  }
  if (!stateSettled()) return;

  const onlineIds = Object.keys(presence.getAll());
  // If another peer is already in the room and holds Seat 0, take Seat 1.
  // If both joined into a fresh state simultaneously, sort userIds deterministically for initial claim.
  if (current.seats[0] === null && current.seats[1] === null) {
    // The player who opened the room first gets the first seat (as the lobby showed), user id breaking ties.
    const pMap = presence.getAll();
    const joined = uid => (uid === myId ? myJoinedAt : pMap[uid]?.joinedAt) || Number.MAX_SAFE_INTEGER;
    const sorted = [...new Set([...onlineIds, myId])].sort((a, b) => (joined(a) - joined(b)) || (a < b ? -1 : a > b ? 1 : 0));
    const targetSeat = sorted.indexOf(myId);
    if (targetSeat === 0) {
      match.set(prev => {
        if (prev.seats.includes(myId) || prev.seats[0] !== null) return prev;
        return { ...prev, seats: [myId, prev.seats[1]] };
      });
    } else if (targetSeat === 1) {
      match.set(prev => {
        if (prev.seats.includes(myId)) return prev;
        if (prev.seats[0] === null) {
          return { ...prev, seats: [sorted[0], myId] };
        }
        if (prev.seats[1] === null) {
          return { ...prev, seats: [prev.seats[0], myId] };
        }
        return prev;
      });
    }
    return;
  }

  if (current.seats[0] === null && current.seats[1] !== myId) {
    match.set(prev => (prev.seats[0] === null ? { ...prev, seats: [myId, prev.seats[1]] } : prev));
  } else if (current.seats[1] === null && current.seats[0] !== myId) {
    match.set(prev => (prev.seats[1] === null ? { ...prev, seats: [prev.seats[0], myId] } : prev));
  }
}

function handleMove(moveInput) {
  if (!myId || roomFullBlocked) return;
  const current = match.get();
  const actingSeat = LOCAL_MODE ? current.board.turn : getMySeat(current.seats);
  if (actingSeat !== 0 && actingSeat !== 1) return;
  if (!current.seats[0] || !current.seats[1]) return;

  const engine = GAMES[current.gameId];
  const nextBoard = engine.makeMove(current.board, moveInput, actingSeat);
  if (!nextBoard) return;

  const nextScores = [...current.scores];
  if (nextBoard.winner === 0 || nextBoard.winner === 1) {
    // Supports Backgammon Gammons (2 pts) and Backgammons (3 pts), defaulting to 1 pt.
    nextScores[nextBoard.winner] += (nextBoard.winPoints || 1);
  }

  const gameOver = nextBoard.winner !== null;
  // Fair-play Backgammon dice: a dice roll cannot be undone to fish for better numbers; checker steps can.
  const isDiceRoll = current.gameId === 'backgammon' && nextBoard.lastAction?.kind === 'roll';
  const allowUndo = !gameOver && !isDiceRoll;

  // Thinking clock: the mover adds the time they spent on this action, measured on their own device.
  const spent = [...(current.clock?.spent || [0, 0])];
  if (turnSince.key === turnKey(current)) spent[actingSeat] += Math.max(0, turnElapsed());

  const prevChain = current.turnChain ?? current.moveCount;
  const nextChain = nextBoard.turn !== current.board.turn ? prevChain + 1 : prevChain;

  match.set({
    ...current,
    clock: { spent },
    moveCount: current.moveCount + 1,
    turnChain: nextChain,
    scores: nextScores,
    board: nextBoard,
    undo: allowUndo
      ? {
          board: current.board,
          clock: current.clock || null,
          moverSeat: actingSeat,
          moveCount: current.moveCount,
          turnChain: prevChain
        }
      : null,
    takeback: null, draw: null
  });
  // Counted by the player who made the move, so each game is counted once.

  const prefix = LOCAL_MODE ? 'local/' : '';
  if (current.moveCount === 0) track(`${prefix}start/${current.gameId}`);
  if (gameOver) track(`${prefix}finished/${current.gameId}/${nextBoard.winner === 'draw' ? 'draw' : 'win'}`);
}

function canTakeBackIn(m, seat) {
  if (!m.undo || m.moveCount !== m.undo.moveCount + 1 || m.board.winner !== null || !m.seats[0] || !m.seats[1]) {
    return false;
  }
  if (LOCAL_MODE) return m.undo.moverSeat === 0 || m.undo.moverSeat === 1;
  return (seat === 0 || seat === 1) && m.undo.moverSeat === seat;
}

function takeBack() {
  if (!myId || roomFullBlocked || !stateSettled()) return;
  // Re-check against the latest state so a move the other player just made isn't overwritten.
  const current = match.get();
  const seatForCheck = LOCAL_MODE ? current.undo?.moverSeat : getMySeat(current.seats);
  if (!canTakeBackIn(current, seatForCheck)) return;
  track(`${LOCAL_MODE ? 'local/' : ''}takeback/${current.gameId}`);
  match.set(prev => {
    const sCheck = LOCAL_MODE ? prev.undo?.moverSeat : getMySeat(prev.seats);
    if (!canTakeBackIn(prev, sCheck)) return prev;
    return {
      ...prev,
      board: prev.undo.board,
      // The clocks go back too, so the taken-back move costs no time.
      clock: prev.undo.clock ?? prev.clock,
      moveCount: prev.undo.moveCount,
      turnChain: prev.undo.turnChain ?? prev.turnChain ?? 0,
      undo: null,
      takeback: { seat: prev.undo.moverSeat, at: Date.now(), moveCount: prev.undo.moveCount }
    };
  });
}

// Resign (chess): a seated player gives up the game in progress, and the other player wins and gets
// the point. Allowed on either player's turn, as over a real board. In Pass & Play it is the player
// whose turn it is who resigns. Not undoable: the game is over, and Rematch starts the next one.
function canResignIn(m, seat) {
  return m.gameId === 'chess' && m.board.winner === null && m.moveCount > 0 &&
    Boolean(m.seats[0] && m.seats[1]) && (seat === 0 || seat === 1);
}

function resign() {
  if (!myId || roomFullBlocked || !stateSettled()) return;
  // Family games only change while both are here (moves and new games too), so the two copies can't drift.
  if (PAIR && !otherOnline()) return;
  const current = match.get();
  const seat = LOCAL_MODE ? current.board.turn : getMySeat(current.seats);
  if (!canResignIn(current, seat)) return;
  const onlineMap = presence.getAll();
  const winnerName = seatDisplayName(current, 1 - seat, onlineMap) || 'Your opponent';
  const engine = GAMES[current.gameId];
  const question = LOCAL_MODE
    ? `Resign for ${seatDisplayName(current, seat, onlineMap)} (${engine.seatLabels[seat]})? ${winnerName} wins this game.`
    : `Resign this game? ${winnerName} wins and gets the point.`;
  if (!confirm(question)) return;

  let resigned = false;
  match.set(prev => {
    // Re-checked against the latest state: while the dialog was open the game may have ended,
    // or a rematch may have swapped colours.
    const s = LOCAL_MODE ? seat : getMySeat(prev.seats);
    if (s !== seat || !canResignIn(prev, s)) return prev;
    const board = engine.resign(prev.board, s);
    if (!board) return prev;
    // The clock of whoever was on turn keeps the time spent on the unfinished turn.
    const spent = [...(prev.clock?.spent || [0, 0])];
    if (turnSince.key === turnKey(prev)) spent[prev.board.turn] += Math.max(0, turnElapsed());
    const scores = [...prev.scores];
    scores[1 - s] += 1;
    resigned = true;
    return { ...prev, board, scores, clock: { spent }, undo: null, takeback: null, draw: null };
  });
  if (resigned) track(`${LOCAL_MODE ? 'local/' : ''}finished/${current.gameId}/resign`);
}

// Draw by agreement (chess): one player offers a draw and the other accepts or declines. An offer
// stands only for the current position: any move, take-back or new game cancels it, and after a
// decline the same player can't offer again until a move has been made. Nobody gets a point.
// In Pass & Play both players are at the same screen, so one confirmation settles it.
const DRAW_NOTE_MS = 6000;
function liveDraw(m) {
  const d = m.draw;
  return d && m.gameId === 'chess' && m.board.winner === null && d.moveCount === m.moveCount ? d : null;
}
function agreedDraw(prev) {
  const board = GAMES[prev.gameId].agreeDraw(prev.board);
  if (!board) return prev;
  const spent = [...(prev.clock?.spent || [0, 0])];
  if (turnSince.key === turnKey(prev)) spent[prev.board.turn] += Math.max(0, turnElapsed());
  return { ...prev, board, clock: { spent }, undo: null, takeback: null, draw: null };
}
function oppIsOnline(m, seat) {
  return LOCAL_MODE || Boolean(m.seats[1 - seat] && presence.getAll()[m.seats[1 - seat]]?.online);
}

function offerDraw() {
  if (!myId || roomFullBlocked || !stateSettled()) return;
  const current = match.get();
  const seat = LOCAL_MODE ? current.board.turn : getMySeat(current.seats);
  if (!canResignIn(current, seat)) return;
  if (LOCAL_MODE) {
    if (!confirm('Agree a draw? Both players need to agree. Nobody gets a point.')) return;
    let done = false;
    match.set(prev => {
      if (!canResignIn(prev, prev.board.turn)) return prev;
      done = true;
      return agreedDraw(prev);
    });
    if (done) track('local/finished/chess/draw-agreed');
    return;
  }
  // The other player has to be here to answer.
  if (!oppIsOnline(current, seat) || liveDraw(current)) return;
  match.set(prev => {
    const s = getMySeat(prev.seats);
    if (s !== seat || !canResignIn(prev, s) || liveDraw(prev)) return prev;
    return { ...prev, draw: { seat: s, moveCount: prev.moveCount, state: 'offered', at: Date.now() } };
  });
  track('draw/offer');
}

function answerDraw(accept) {
  if (LOCAL_MODE || !myId || roomFullBlocked || !stateSettled()) return;
  let agreed = false;
  match.set(prev => {
    const s = getMySeat(prev.seats);
    const d = liveDraw(prev);
    if ((s !== 0 && s !== 1) || !d || d.state !== 'offered' || d.seat === s) return prev;
    if (!accept) return { ...prev, draw: { ...d, state: 'declined', at: Date.now() } };
    agreed = true;
    return agreedDraw(prev);
  });
  track(agreed ? 'finished/chess/draw-agreed' : 'draw/decline');
}

// Names: supports editing your own card in P2P, or editing EITHER player card in Same-Device Pass & Play.
let nameFormOpen = false;
let nameSkipped = false;
let editingLocalSeat = 0; // 0 or 1 when renaming in LOCAL_MODE

function opponentName() {
  for (const [uid, info] of Object.entries(presence.getAll())) {
    if (uid !== myId && info?.name) return sanitizeName(info.name);
  }
  return '';
}

function storeName(name, chosen) {
  myName = name;
  nameChosen = chosen;
  localStorage.setItem(NAME_STORAGE_KEY, myName);
  if (chosen) localStorage.setItem(NAME_CHOSEN_KEY, '1');
  else localStorage.removeItem(NAME_CHOSEN_KEY);
  publishPresence();
}

function saveName(raw) {
  const typed = sanitizeName(raw);
  if (LOCAL_MODE) {
    const holderId = match.get().seats[editingLocalSeat] || LOCAL_SEAT_IDS[editingLocalSeat];
    const otherId = holderId === 'local-0' ? 'local-1' : 'local-0';
    localNames[holderId] = typed || randomStarterName([localNames[otherId]]);
    try { localStorage.setItem(LOCAL_NAMES_KEY, JSON.stringify(localNames)); } catch { /* ignore */ }
    nameFormOpen = false;
    renderUI();
    return;
  }
  if (typed) {
    storeName(typed, true);
  } else {
    // Cleared the field: go back to a starter name and stop offering the field this visit.
    storeName(randomStarterName([opponentName()]), false);
    nameSkipped = true;
  }
  nameFormOpen = false;
  renderUI();
}

function rollName() {
  if (LOCAL_MODE) {
    const holderId = match.get().seats[editingLocalSeat] || LOCAL_SEAT_IDS[editingLocalSeat];
    const otherId = holderId === 'local-0' ? 'local-1' : 'local-0';
    const next = randomStarterName([localNames[holderId], localNames[otherId], nameInput.value]);
    nameInput.value = next;
    localNames[holderId] = next;
    try { localStorage.setItem(LOCAL_NAMES_KEY, JSON.stringify(localNames)); } catch { /* ignore */ }
    renderUI();
    nameInput.focus();
    return;
  }
  const next = randomStarterName([myName, nameInput.value, opponentName()]);
  nameInput.value = next;
  storeName(next, false);
  renderUI();
  nameInput.focus();
}

// Two players with the same starter name: the one with an unchosen name picks another
// (if both are unchosen, the one with the larger id does), so only one side changes.
function resolveNameClash() {
  if (PAIR || LOCAL_MODE || !myId || nameChosen) return;
  for (const [uid, info] of Object.entries(presence.getAll())) {
    if (uid === myId || !info?.name) continue;
    if (sanitizeName(info.name).toLowerCase() !== myName.toLowerCase()) continue;
    if (info.auto && uid > myId) continue;
    storeName(randomStarterName([myName, info.name]), false);
    return;
  }
}

function promptRename(seatIdx = 0) {
  nameFormOpen = true;
  if (LOCAL_MODE) {
    editingLocalSeat = seatIdx;
    const holderId = match.get().seats[seatIdx] || LOCAL_SEAT_IDS[seatIdx];
    const engine = GAMES[match.get().gameId];
    nameLabel.textContent = `${engine.seatLabels[seatIdx]} name`;
    nameInput.value = localPlayerName(holderId);
  } else {
    nameLabel.textContent = 'Your name';
    nameInput.value = myName;
  }
  renderUI();
  nameInput.focus();
  nameInput.select();
}

nameChip.addEventListener('click', () => promptRename(0));
document.getElementById('name-roll').addEventListener('click', rollName);

nameRow.addEventListener('submit', e => {
  e.preventDefault();
  saveName(nameInput.value);
  nameInput.blur();
});
nameInput.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    nameFormOpen = false;
    nameInput.blur();
    renderUI();
  }
});

for (let s = 0; s < 2; s++) {
  const cardEl = seatEls[s].card;
  const act = () => {
    if (cardEl.classList.contains('invite-seat')) return shareInvite(null);
    if (LOCAL_MODE && roomReady) return promptRename(s);
    if (!PAIR && roomReady && getMySeat(match.get().seats) === s) promptRename(s);
  };
  cardEl.addEventListener('click', act);
  cardEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      act();
    }
  });
}

const BASE_TITLE = document.title;

// The turn banner: a coloured pill with your piece when it's your move, a calm grey
// "thinking" pill with their piece when it isn't.
function setTurnBanner(kind, seat, badge, text) {
  statusEl.textContent = '';
  statusEl.classList.add(kind);
  statusEl.dataset.seat = String(seat);
  const badgeEl = document.createElement('span');
  badgeEl.className = 'turn-badge';
  badgeEl.textContent = badge;
  badgeEl.setAttribute('aria-hidden', 'true');
  const textEl = document.createElement('span');
  textEl.textContent = text;
  statusEl.append(badgeEl, textEl);
  if (kind === 'turn-theirs') {
    const dots = document.createElement('span');
    dots.className = 'thinking-dots';
    dots.setAttribute('aria-hidden', 'true');
    dots.innerHTML = '<i></i><i></i><i></i>';
    statusEl.append(dots);
  }
}

// Tapping the board while it's the other player's move: say so instead of doing nothing.
boardEl.addEventListener('click', e => {
  // While waiting, the squares ignore taps (CSS), so an out-of-turn tap lands on the board itself.
  if (LOCAL_MODE || e.target !== boardEl || !boardEl.classList.contains('waiting-turn') || !roomReady) return;
  const m = match.get();
  const mySeat = getMySeat(m.seats);
  if ((mySeat !== 0 && mySeat !== 1) || m.board.winner !== null) return;
  e.preventDefault();
  boardEl.classList.remove('nudge');
  void boardEl.offsetWidth;
  boardEl.classList.add('nudge');
  const opp = sanitizeName(presence.getAll()[m.seats[1 - mySeat]]?.name || '') || 'the other player';
  flashStatus(`Hang on, it's ${opp}'s move`);
});
document.addEventListener('visibilitychange', () => { if (roomReady) renderUI(); });

function otherOnline() {
  if (LOCAL_MODE || !PAIR) return true;
  return Boolean(presence?.getAll()[PAIR.userIds[PAIR.other]]?.online);
}

// The same person opening the game on a second device or tab: the newest one takes over,
// the older one stops and says so (and can take it back). (superseded is declared near the top.)
function checkTakeover() {
  if (!PAIR || superseded || !myId) return;
  const mine = presence.getAll()[myId];
  if (!mine || !(mine.joinedAt > myJoinedAt)) return;
  superseded = true;
  reminder.myTurn = false;
  try { room.leave(); } catch { /* already gone */ }
  try { family?.room.leave(); } catch { /* already gone */ }
  const cover = document.createElement('div');
  cover.className = 'pair-cover';
  cover.innerHTML = '<div class="pair-cover-card"><h2>Opened elsewhere</h2>' +
    '<p>This game is open on another device or tab now.</p>' +
    '<button type="button" class="primary-btn">Play here instead</button></div>';
  cover.querySelector('button').addEventListener('click', () => location.reload());
  document.body.appendChild(cover);
}

function seatDisplayName(current, s, onlineMap) {
  const holderId = current.seats[s];
  if (!holderId) return '';
  if (LOCAL_MODE) return localPlayerName(holderId);
  if (PAIR) return pairName(holderId);
  return sanitizeName(onlineMap[holderId]?.name || '');
}

function renderUI() {
  const lobby = inLobby();
  const current = lobby ? lobbyMatch() : match.get();
  const engine = GAMES[current.gameId];
  const onlineMap = presence.getAll();
  const mySeat = LOCAL_MODE ? current.board.turn : getMySeat(current.seats);
  const bothSeated = LOCAL_MODE ? true : Boolean(current.seats[0] && current.seats[1]);
  const opponentSeat = mySeat === 0 ? 1 : mySeat === 1 ? 0 : -1;
  const opponentId = opponentSeat !== -1 ? current.seats[opponentSeat] : null;
  const opponentOnline = LOCAL_MODE ? true : Boolean(opponentId && onlineMap[opponentId]);

  // Show manual tabletop board-flip button during Same-Device Chess and Backgammon
  const canManualFlip = LOCAL_MODE && (current.gameId === 'chess' || current.gameId === 'backgammon');
  flipBtn.hidden = !canManualFlip;

  const gameChanged = lastObservedGameId !== null && current.gameId !== lastObservedGameId;
  const moveAdvanced =
    lastObservedGameId !== null && !gameChanged && current.moveCount === lastObservedMoveCount + 1;
  const turnSeatChanged = !gameChanged && current.board.turn !== lastObservedTurnSeat;
  // Compared with the count seen before this render, so it must be worked out before updating it.
  const tb = current.takeback;
  const tookBack = lastObservedGameId !== null && !gameChanged && tb && tb.moveCount === current.moveCount &&
    current.moveCount === lastObservedMoveCount - 1;
  // A resignation ends the game without a move, so it is noticed by the game turning over in place.
  const resignedSeat = current.board.resigned ?? null;
  const wasOver = lastObservedOver;
  const prevMoveCount = lastObservedMoveCount;
  // A draw offer from the other player: a soft sound the first time it shows up.
  const offer = liveDraw(current);
  const offerKey = offer && offer.state === 'offered' ? `${offer.seat}|${offer.moveCount}|${offer.at}` : '';
  const offerArrived = !LOCAL_MODE && lastObservedGameId !== null && offerKey && offerKey !== lastObservedOfferKey && offer.seat !== mySeat;
  if (myId && !lobby) lastObservedOfferKey = offerKey;
  const resignArrived = lastObservedGameId !== null && !gameChanged && resignedSeat !== null &&
    !lastObservedOver && current.moveCount === lastObservedMoveCount;
  if (myId && !lobby) {
    lastObservedGameId = current.gameId;
    lastObservedMoveCount = current.moveCount;
    lastObservedTurnSeat = current.board.turn;
    lastObservedOver = current.board.winner !== null;
  }
  if (tookBack) playUndoSound();
  if (lastObservedGameId !== null && !gameChanged && current.board.agreed && !wasOver && current.moveCount === prevMoveCount) {
    playDrawSound();
  }
  if (offerArrived) playUndoSound();
  if (resignArrived) {
    // The winner gets the fanfare and confetti; the player who resigned hears a soft close.
    if (LOCAL_MODE || current.board.winner === mySeat) {
      playWinSound();
      celebrateWin(boardEl);
    } else {
      playDrawSound();
    }
  }

  if (moveAdvanced) {
    if (current.gameId === 'backgammon') {
      const la = current.board.lastAction;
      if (la?.kind === 'roll') {
        playDiceRollSound();
      } else {
        playMoveSound('backgammon', la?.seat ?? current.board.turn, 1, Boolean(la?.isCapture));
      }
    } else {
      const moverSeat = current.board.winner !== null
        ? (current.board.winner === 'draw' ? current.board.turn : current.board.winner)
        : 1 - current.board.turn;
      const dropRows = current.gameId === 'connect4' && Number.isInteger(current.board.lastMove)
        ? Math.floor(current.board.lastMove / 7) + 1
        : 1;

      playMoveSound(current.gameId, moverSeat, dropRows, Boolean(current.board.lastMove?.isCapture));
      if (current.gameId === 'chess' && current.board.inCheck && current.board.winner === null) {
        playCheckSound();
      }
    }

    if (current.board.winner === 0 || current.board.winner === 1) {
      playWinSound();
      // In Same-Device mode, celebrate every win on the shared screen!
      if (LOCAL_MODE || current.board.winner === mySeat) {
        celebrateWin(boardEl);
      }
    } else if (current.board.winner === 'draw') {
      playDrawSound();
    }
  }

  // Connection dot & room-full button highlight
  // Until this device knows its own id (just after joining), it can't tell whether it holds a seat.
  const isBlocked = !LOCAL_MODE && (roomFullBlocked || (Boolean(myId) && bothSeated && mySeat === -1));
  connDotEl.classList.toggle('online', LOCAL_MODE || (bothSeated && opponentOnline && !linkWeak()));
  paintLink();
  newRoomBtn.classList.toggle('attention', isBlocked);

  // Game selector buttons
  for (const btn of selectorEl.querySelectorAll('[data-game]')) {
    btn.classList.toggle('active', btn.dataset.game === engine.id);
  }

  // Score cards
  for (let s = 0; s < 2; s++) {
    const ui = seatEls[s];
    const holderId = current.seats[s];
    const holderName = seatDisplayName(current, s, onlineMap);
    const isMe = LOCAL_MODE ? true : mySeat === s;

    ui.marker.textContent = engine.seatBadges[s];
    ui.score.textContent = String(current.scores[s]);
    ui.card.classList.toggle('is-me', isMe);
    ui.card.classList.toggle(
      'active-turn',
      bothSeated && current.board.winner === null && current.board.turn === s
    );

    ui.card.classList.remove('invite-seat');
    if (LOCAL_MODE) {
      ui.label.textContent = `${holderName} (${engine.seatLabels[s]})`;
      ui.card.setAttribute('role', 'button');
      ui.card.setAttribute('tabindex', '0');
      ui.card.title = `Tap to rename ${holderName}`;
      ui.card.setAttribute('aria-label', `${holderName} (${engine.seatLabels[s]}), tap to rename`);
      continue;
    }
    if (PAIR) {
      ui.label.textContent = holderName;
      setSeatPhoto(ui, holderId);
      ui.card.removeAttribute('role');
      ui.card.removeAttribute('tabindex');
      ui.card.removeAttribute('title');
      ui.card.removeAttribute('aria-label');
      continue;
    }
    if (lobby && s === 0) {
      ui.label.textContent = `${myName} (${engine.seatLabels[0]})`;
      continue;
    }
    if (lobby || (!holderId && !isMe && !bothSeated && !isBlocked)) {
      setInviteSeat(ui);
      continue;
    }
    if (isMe) {
      ui.label.textContent = `${myName || 'You'} (${engine.seatLabels[s]})`;
      ui.card.setAttribute('role', 'button');
      ui.card.setAttribute('tabindex', '0');
      ui.card.title = 'Tap to change your name';
      ui.card.setAttribute('aria-label', `${myName || 'You'}, tap to change your name`);
    } else {
      ui.card.removeAttribute('role');
      ui.card.removeAttribute('tabindex');
      ui.card.removeAttribute('title');
      ui.card.removeAttribute('aria-label');
      ui.label.textContent = holderId ? holderName || 'Opponent' : 'Waiting…';
    }
  }

  renderExtraBar(lobby ? '' : current.gameId, lobby ? null : current.board);

  // Status banner
  const isChess = current.gameId === 'chess';
  const isBg = current.gameId === 'backgammon';
  const checkPrefix = isChess && current.board.inCheck && current.board.winner === null ? 'Check! ' : '';
  statusEl.classList.remove('muted', 'turn-mine', 'turn-theirs');
  statusEl.removeAttribute('data-seat');
  // While alone, the invite card explains what to do; the board underneath is a preview.

  if (LOCAL_MODE) {
    inviteCard.hidden = true;
    boardEl.classList.remove('preview');
    retryBtn.hidden = true;

    const turnSeat = current.board.turn;
    const activeName = seatDisplayName(current, turnSeat, onlineMap);
    const otherName = seatDisplayName(current, 1 - turnSeat, onlineMap);

    if (activeFlash()) {
      statusEl.textContent = activeFlash();
    } else if (current.board.winner === 'draw') {
      const why = current.board.agreed ? 'Agreed by both players'
        : { stalemate: 'Stalemate', insufficient: 'Not enough pieces left to checkmate', 'fifty-move': '50 moves without a capture or pawn move' }[current.board.drawReason];
      statusEl.textContent = why ? `It's a draw! ${why}.` : "It's a draw!";
    } else if (current.board.winner === 0 || current.board.winner === 1) {
      const winName = seatDisplayName(current, current.board.winner, onlineMap);
      const resignName = resignedSeat !== null ? seatDisplayName(current, resignedSeat, onlineMap) : '';
      const bgWinPrefix = isBg && current.board.winType === 'backgammon'
        ? 'Backgammon (+3) — '
        : isBg && current.board.winType === 'gammon'
          ? 'Gammon (+2) — '
          : '';
      statusEl.textContent = resignName
        ? `${resignName} resigned — ${winName} wins! 🎉`
        : isChess ? `Checkmate — ${winName} wins! 🎉` : `${bgWinPrefix}${winName} wins! 🎉`;
    } else if (tb && Date.now() - tb.at < 5000 && tb.moveCount === current.moveCount) {
      const tbName = seatDisplayName(current, tb.seat, onlineMap);
      statusEl.textContent = `${tbName} took back a move — ${activeName}'s turn`;
      clearTimeout(renderUI._tbTimer);
      renderUI._tbTimer = setTimeout(renderUI, 5000 - (Date.now() - tb.at) + 50);
    } else {
      const localTurnText = isBg
        ? (current.board.phase === 'roll'
            ? (current.board.passedRoll
                ? `${otherName} rolled ${current.board.passedRoll.dice.join('–')} (blocked) · ${activeName} to roll`
                : `${activeName}'s turn — roll dice`)
            : `${activeName} moving (${current.board.left.join(' · ')})`)
        : `${checkPrefix}${activeName}'s turn (${engine.seatLabels[turnSeat]})`;
      setTurnBanner('turn-mine', turnSeat, engine.seatBadges[turnSeat], localTurnText);
    }
  } else {
    const oppDisplay = (opponentId && (PAIR ? pairName(opponentId) : sanitizeName(onlineMap[opponentId]?.name || ''))) || 'Opponent';
    const hasPeer = room ? Object.keys(room.getPeers()).length > 0 : false;
    const stuck = (connectFailed || slowConnect) && (!bothSeated || !opponentOnline);
    const alone = !isBlocked && !bothSeated && !hasPeer && !stuck;
    inviteCard.hidden = PAIR ? true : !alone;
    boardEl.classList.toggle('preview', !PAIR && alone);
    retryBtn.hidden = !stuck;
    localTopBtn.hidden = Boolean(PAIR) || bothSeated;

    if (isBlocked) {
      statusEl.textContent = 'This room already has 2 players — tap New room to start a match.';
    } else if (activeFlash()) {
      statusEl.textContent = activeFlash();
    } else if (!myId) {
      statusEl.textContent = 'Getting your room ready…';
      statusEl.classList.add('muted');
    } else if (stuck) {
      statusEl.textContent = connectFailed
        ? "Couldn't connect to the other device."
        : 'Still connecting to the other device…';
    } else if (!bothSeated && hasPeer) {
      statusEl.textContent = 'Your friend is here! Setting up the board…';
    } else if (!bothSeated) {
      statusEl.textContent = 'Waiting for a friend to open your link…';
      statusEl.classList.add('muted');
    } else if (opponentOnline && linkWeak() && current.board.winner === null) {
      statusEl.textContent = `Reconnecting to ${oppDisplay}…`;
      statusEl.classList.add('muted');
    } else if (opponentOnline && Date.now() < connectedFlashUntil && current.moveCount === 0 && current.board.winner === null) {
      statusEl.textContent = `Connected with ${oppDisplay}! ` + (current.board.turn === mySeat ? 'Your move.' : `${oppDisplay} moves first.`);
      clearTimeout(renderUI._cfTimer);
      renderUI._cfTimer = setTimeout(renderUI, connectedFlashUntil - Date.now() + 50);
    } else if (!opponentOnline && PAIR) {
      const last = agoText(current.at);
      const note = familyNote(oppDisplay);
      statusEl.textContent = note
        ? `Waiting for ${oppDisplay}… ${note}`
        : `Waiting for ${oppDisplay}…${last ? ` Last played ${last}.` : ''}`;
      statusEl.classList.add('muted');
    } else if (!opponentOnline) {
      statusEl.textContent = `${oppDisplay} stepped away — waiting for them to reopen the link…`;
      statusEl.classList.add('muted');
    } else if (current.board.winner === 'draw') {
      const why = current.board.agreed ? 'Agreed by both players'
        : { stalemate: 'Stalemate', insufficient: 'Not enough pieces left to checkmate', 'fifty-move': '50 moves without a capture or pawn move' }[current.board.drawReason];
      statusEl.textContent = why ? `It's a draw! ${why}.` : "It's a draw!";
    } else if (current.board.winner === mySeat) {
      const bgWinPrefix = isBg && current.board.winType === 'backgammon'
        ? 'Backgammon (+3) — '
        : isBg && current.board.winType === 'gammon'
          ? 'Gammon (+2) — '
          : '';
      statusEl.textContent = resignedSeat !== null
        ? `${oppDisplay} resigned — you win! 🎉`
        : isChess ? 'Checkmate — you win! 🎉' : `${bgWinPrefix}You win! 🎉`;
    } else if (current.board.winner !== null) {
      const bgWinPrefix = isBg && current.board.winType === 'backgammon'
        ? 'Backgammon (+3) — '
        : isBg && current.board.winType === 'gammon'
          ? 'Gammon (+2) — '
          : '';
      statusEl.textContent = resignedSeat === mySeat
        ? `You resigned — ${oppDisplay} wins.`
        : isChess ? `Checkmate — ${oppDisplay} wins!` : `${bgWinPrefix}${oppDisplay} wins!`;
    } else if (tb && Date.now() - tb.at < 6000 && tb.moveCount === current.moveCount && current.board.turn === tb.seat) {
      statusEl.textContent = tb.seat === mySeat
        ? 'You took back your move — your turn again'
        : `${oppDisplay} took back a move — their turn again`;
      if (tb.seat !== mySeat) statusEl.classList.add('muted');
      clearTimeout(renderUI._tbTimer);
      renderUI._tbTimer = setTimeout(renderUI, 6000 - (Date.now() - tb.at) + 50);
    } else if (current.board.turn === mySeat) {
      const myTurnText = isBg
        ? (current.board.phase === 'roll'
            ? (current.board.passedRoll
                ? `${oppDisplay} rolled ${current.board.passedRoll.dice.join('–')} (blocked) · Your roll`
                : 'Your turn — roll dice')
            : `Your move (${current.board.left.join(' · ')})`)
        : `${checkPrefix}Your turn`;
      setTurnBanner('turn-mine', mySeat, engine.seatBadges[mySeat], myTurnText);
    } else {
      const theirTurnText = isBg
        ? (current.board.phase === 'roll'
            ? (current.board.passedRoll && current.board.passedRoll.seat === mySeat
                ? `Rolled ${current.board.passedRoll.dice.join('–')} (no moves) · ${oppDisplay} to roll`
                : `${oppDisplay} to roll`)
            : `${oppDisplay} moving (${current.board.left.join(' · ')})`)
        : `${checkPrefix}${oppDisplay} is thinking`;
      setTurnBanner('turn-theirs', current.board.turn, engine.seatBadges[current.board.turn], theirTurnText);
    }
  }

  // Turn arrival: a short buzz on phones that support it, and the tab title when in the background.
  const playing = bothSeated && opponentOnline && current.board.winner === null && (mySeat === 0 || mySeat === 1);
  const myTurnNow = playing && current.board.turn === mySeat;
  syncWakeLock(!lobby && playing && (!LOCAL_MODE || current.moveCount > 0));
  if (myTurnNow && moveAdvanced && turnSeatChanged) {
    if (!LOCAL_MODE) {
      try { navigator.vibrate?.(40); } catch { /* not supported */ }
    }
    statusEl.classList.remove('turn-arrive');
    void statusEl.offsetWidth;
    statusEl.classList.add('turn-arrive');
  }
  document.title = !LOCAL_MODE && myTurnNow && document.hidden ? `● Your turn · ${BASE_TITLE}` : BASE_TITLE;

  // Thinking time: (re)start the running clock whenever a new action begins.
  // The clock pauses while the other player is away and resumes when they're back.
  const turnLive = bothSeated && !lobby && current.board.winner === null;
  const key = turnLive ? turnKey(current) : '';
  const remKey = turnLive ? reminderKey(current) : '';
  const clockRunning = turnLive && opponentOnline;
  if (key !== turnSince.key) {
    turnSince = { key, at: Date.now(), acc: key ? savedTurnTime(key) : 0, running: clockRunning };
  } else if (clockRunning !== turnSince.running) {
    if (clockRunning) turnSince.at = Date.now();
    else turnSince.acc += Date.now() - turnSince.at;
    turnSince.running = clockRunning;
  }
  if (reminder.key !== remKey) {
    reminder = { ...reminder, key: remKey, turnStart: Date.now(), count: 0, last: 0 };
  }
  reminder.myTurn = !LOCAL_MODE && myTurnNow;
  const showClock = !lobby && (current.gameId === 'chess' || current.gameId === 'backgammon');
  clockView = {
    show: showClock,
    spent: current.clock?.spent || [0, 0],
    turnSeat: turnLive ? current.board.turn : -1,
    running: clockRunning
  };
  paintClocks();

  const canAct = LOCAL_MODE
    ? current.board.winner === null
    : (!isBlocked &&
       stateSettled() &&
       (mySeat === 0 || mySeat === 1) &&
       bothSeated &&
       (!PAIR || opponentOnline) &&
       current.board.winner === null &&
       current.board.turn === mySeat);

  boardEl.dataset.mySeat = String(mySeat);
  boardEl.classList.toggle(
    'waiting-turn',
    !LOCAL_MODE && bothSeated && current.board.winner === null && current.board.turn !== mySeat
  );

  // Pass explicit `viewSeat` in Same-Device mode so Chess and Backgammon stay physically anchored
  // like a real tabletop board (unless the players tap ⇅ Flip board), while `mySeat` controls active pieces!
  const renderOpts = { animateLast: moveAdvanced };
  if (LOCAL_MODE) {
    renderOpts.viewSeat = localBoardFlipped ? 1 : 0;
  }
  engine.render(boardEl, current.board, mySeat, canAct, handleMove, renderOpts);

  rematchBtn.disabled = isBlocked || mySeat === -1 || (PAIR && !opponentOnline) ||
    (current.moveCount === 0 && current.board.winner === null);
  if (PAIR) {
    const oppDisplay = pairName(current.seats[opponentSeat]) || 'Opponent';
    pairResetBtn.disabled = !opponentOnline || !stateSettled();
    pairResetBtn.title = opponentOnline ? '' : `Needs ${oppDisplay} here too`;
  }

  // Optional name field: while waiting / before the first move, or when opened from your card.
  const current0 = current.moveCount === 0 && current.board.winner === null;
  const showNameRow = LOCAL_MODE
    ? nameFormOpen
    : (Boolean(myId) && !isBlocked && (mySeat !== -1 || !bothSeated) &&
       (nameFormOpen || (!nameChosen && !nameSkipped && current0)));
  nameRow.hidden = !showNameRow;
  if (!LOCAL_MODE && showNameRow && document.activeElement !== nameInput && !nameFormOpen) {
    nameInput.value = myName;
  }

  // While waiting for the other player your card isn't assigned yet, so confirm the saved name here.
  nameChip.hidden = LOCAL_MODE || showNameRow || !myId || isBlocked || bothSeated || !myName;
  if (!nameChip.hidden) nameChip.textContent = `Playing as ${myName} ✎`;

  // Game over: show a big Rematch button right under the result, and say who goes first next.
  const gameOver = bothSeated && !isBlocked && current.board.winner !== null;
  resultRow.hidden = !gameOver;
  rematchBtn.classList.toggle('hidden-for-result', gameOver);
  takebackBtn.classList.toggle('hidden-for-result', gameOver);
  takebackBtn.disabled = isBlocked || !opponentOnline || !canTakeBackIn(current, mySeat);
  // Resign: chess only, while a started game is on. Same conditions as making a move, minus the turn.
  resignBtn.hidden = current.gameId !== 'chess';
  resignBtn.classList.toggle('hidden-for-result', gameOver);
  resignBtn.disabled = lobby || !canResignIn(current, mySeat) ||
    (!LOCAL_MODE && (isBlocked || !stateSettled() || (PAIR && !opponentOnline)));
  if (LOCAL_MODE && !resignBtn.disabled) {
    resignBtn.title = `${seatDisplayName(current, mySeat, onlineMap)} (${engine.seatLabels[mySeat]}) gives up this game`;
  } else {
    resignBtn.title = PAIR && !opponentOnline
      ? `Needs ${pairName(current.seats[opponentSeat]) || 'the other player'} here too`
      : current.moveCount === 0 && current.board.winner === null ? 'You can resign once the game has started' : 'Give up this game';
  }
  // Draw: the button offers; the row under the status shows the offer and, for the player asked, the answer buttons.
  const oppName = LOCAL_MODE ? '' : (seatDisplayName(current, opponentSeat, onlineMap) || 'your opponent');
  const canDraw = !lobby && canResignIn(current, mySeat) &&
    (LOCAL_MODE || (!isBlocked && stateSettled() && opponentOnline && !offer));
  drawBtn.hidden = current.gameId !== 'chess';
  drawBtn.classList.toggle('hidden-for-result', gameOver);
  drawBtn.disabled = !canDraw;
  drawBtn.title = LOCAL_MODE ? 'End the game as a draw if you both agree'
    : offer ? (offer.seat === mySeat ? 'You can offer again after the next move' : 'Answer the draw offer above')
    : !opponentOnline && current.moveCount > 0 ? `${oppName} needs to be here to answer` : `Offer ${oppName} a draw`;
  const offerMine = offer && offer.seat === mySeat;
  const offerToMe = !LOCAL_MODE && offer && offer.state === 'offered' && !offerMine && (mySeat === 0 || mySeat === 1) && !isBlocked;
  const declinedNote = offerMine && offer.state === 'declined' && Date.now() - offer.at < DRAW_NOTE_MS;
  const showDrawRow = !LOCAL_MODE && !lobby && (offerToMe || (offerMine && offer.state === 'offered') || declinedNote);
  drawRow.hidden = !showDrawRow;
  if (showDrawRow) {
    drawText.textContent = offerToMe ? `${oppName} offers a draw`
      : declinedNote ? `${oppName} declined the draw`
      : `Draw offered — waiting for ${oppName}…`;
    drawAcceptBtn.hidden = drawDeclineBtn.hidden = !offerToMe;
    if (declinedNote) {
      clearTimeout(renderUI._drawTimer);
      renderUI._drawTimer = setTimeout(renderUI, DRAW_NOTE_MS - (Date.now() - offer.at) + 50);
    }
  }
  if (gameOver) {
    if (LOCAL_MODE) {
      if (isChess || isBg) {
        const nextFirst = seatDisplayName(current, 1, onlineMap);
        resultHint.textContent = `${nextFirst} plays ${engine.seatLabels[0]} next`;
      } else {
        const nextStarter = 1 - current.startingSeat;
        resultHint.textContent = `${seatDisplayName(current, nextStarter, onlineMap)} goes first next`;
      }
      resultRematchBtn.disabled = false;
      resultRematchBtn.title = '';
    } else {
      if (isChess) {
        resultHint.textContent = mySeat === 1 ? 'You play White next' : 'You play Black next';
      } else if (isBg) {
        resultHint.textContent = mySeat === 1 ? 'You play Boxwood next' : 'You play Ebony next';
      } else {
        const nextStarter = 1 - current.startingSeat;
        const starterName = nextStarter === mySeat
          ? 'You go'
          : `${seatDisplayName(current, nextStarter, onlineMap) || 'Opponent'} goes`;
        resultHint.textContent = `${starterName} first next`;
      }
      resultRematchBtn.disabled = mySeat === -1 || !opponentOnline;
      resultRematchBtn.title = opponentOnline ? '' : 'Waiting for the other player to come back';
    }
  }
}

// Subscribe to live updates
if (!LOCAL_MODE) {
  presence.onChange(() => {
    checkTakeover();
    reconcile();
    resolveNameClash();
    tryClaimSeat();
    renderUI();
  });

  match.onChange(value => {
    if (superseded) return;
    paintOppBadges();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(value));
    } catch {
      // Storage full or blocked: the game still works, only reload recovery is lost.
    }
    if ((presence.getAll()[myId]?.v || 0) !== (value.v || 0)) publishPresence();
    tryClaimSeat();
    renderUI();
  });

  room.onUserJoin(() => {
    connectFailed = false;
    slowConnect = false;
    publishPresence();
    reconcile();
    notePeers();
    tryClaimSeat();
    renderUI();
  });

  room.onUserLeave(() => {
    notePeers();
    renderUI();
  });
}

function startRematch() {
  if (roomFullBlocked) return;
  const current = match.get();
  if (!LOCAL_MODE && getMySeat(current.seats) === -1) return;
  if (!stateSettled()) return;
  if (current.moveCount > 0 && current.board.winner === null) {
    if (!confirm('End this game and start a new one?')) return;
  }
  const engine = GAMES[current.gameId];
  track(`${LOCAL_MODE ? 'local/' : ''}rematch/${current.gameId}`);

  if (current.gameId === 'chess' || current.gameId === 'backgammon') {
    // Seat 0 always opens (White in Chess, Boxwood in Backgammon), so swap players & scores to alternate colours.
    match.set({
      ...current,
      seats: [current.seats[1], current.seats[0]],
      scores: [current.scores[1], current.scores[0]],
      startingSeat: 0,
      moveCount: 0,
      turnChain: 0,
      board: engine.initialState(0),
      undo: null,
      takeback: null, draw: null,
      clock: null
    });
    return;
  }

  const nextStarter = 1 - current.startingSeat;
  match.set({
    ...current,
    startingSeat: nextStarter,
    moveCount: 0,
    turnChain: 0,
    board: engine.initialState(nextStarter),
    undo: null,
    takeback: null, draw: null,
    clock: null
  });
}

rematchBtn.addEventListener('click', startRematch);
takebackBtn.addEventListener('click', takeBack);
resignBtn.addEventListener('click', resign);
drawBtn.addEventListener('click', offerDraw);
drawAcceptBtn.addEventListener('click', () => answerDraw(true));
drawDeclineBtn.addEventListener('click', () => answerDraw(false));
resultRematchBtn.addEventListener('click', startRematch);

// ---- Pair mode tools: reset the score, back up / restore the game ----
if (PAIR) {
  document.getElementById('pair-tools').hidden = false;
  localTopBtn.hidden = true;
  rematchBtn.textContent = 'New game';
  document.querySelector('details.about')?.remove();

  pairResetBtn.addEventListener('click', () => {
    const current = match.get();
    if (!otherOnline() || !stateSettled()) return;
    const [a, b] = [pairName(current.seats[0]), pairName(current.seats[1])];
    if (!confirm(`Start over? This clears the score (${a} ${current.scores[0]} – ${b} ${current.scores[1]}) and starts a new game for both of you.`)) return;
    track('pair/reset');
    match.set(prev => ({ ...createInitialMatch(prev.gameId, [...PAIR.userIds]), clock: null, undo: null, takeback: null, draw: null }));
  });

  document.getElementById('pair-backup').addEventListener('click', async () => {
    const code = encodeBackup(match.get());
    try {
      await navigator.clipboard.writeText(code);
      alert('Backup code copied. Keep it somewhere safe (a note or a message to yourself). Use Restore to bring the game and score back.');
    } catch {
      prompt('Copy this backup code and keep it somewhere safe:', code);
    }
  });

  document.getElementById('pair-restore').addEventListener('click', () => {
    const code = prompt('Paste a backup code to bring that game and score back:');
    if (!code) return;
    const saved = decodeBackup(code);
    const otherGame = saved && Array.isArray(saved.seats) && !saved.seats.every(s => PAIR.userIds.includes(s))
      ? PAIR.games.find(g => g.vs !== PAIR.vs && saved.seats.includes(g.userId)) : null;
    if (otherGame) {
      alert(`That code is for the game with ${otherGame.name}. Tap ${otherGame.name} at the top first, then Restore.`);
      return;
    }
    if (!saved || !isValidMatch(saved)) {
      alert("That code didn't work. Check that it was copied in full.");
      return;
    }
    const [a, b] = [pairName(saved.seats[0]), pairName(saved.seats[1])];
    if (!confirm(`Restore the game from this code (score ${a} ${saved.scores[0]} – ${b} ${saved.scores[1]})? It replaces the current game for both of you.`)) return;
    track('pair/restore');
    // Restored on purpose, so it becomes the newest version and wins on the next connect.
    match.set(() => ({ ...saved }));
  });

  if (PAIR.locked) {
    document.querySelector('.pair-forget-sep').hidden = false;
    const forgetBtn = document.getElementById('pair-forget');
    forgetBtn.hidden = false;
    forgetBtn.addEventListener('click', () => {
      if (!confirm('Lock this device? Your secret phrase will be needed to open the game here again. The game itself stays safe on the other device.')) return;
      track('pair/forget');
      forgetDevice(PAIR.id, PAIR.slot);
      try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
      try { room.leave(); } catch { /* ignore */ }
      location.reload();
    });
  }

  const tip = document.getElementById('pair-tip');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!standalone && matchMedia('(pointer: coarse)').matches && !localStorage.getItem('play:pairTipHidden')) {
    tip.hidden = false;
    document.getElementById('pair-tip-close').addEventListener('click', () => {
      tip.hidden = true;
      localStorage.setItem('play:pairTipHidden', '1');
    });
  }
}

// iOS Safari background freeze/thaw recovery
document.addEventListener('visibilitychange', () => {
  if (!LOCAL_MODE && document.visibilityState === 'visible') {
    // Force relay sockets to reconnect (iOS may have marked them offline while asleep),
    // then hand control back to Trystero's automatic online/offline handling.
    setRelayConnectivity('online');
    setRelayConnectivity('auto');
    publishPresence();
    tryClaimSeat();
    renderUI();
  }
});

// Initialize identity & claim seat
roomReady = true;
if (!LOCAL_MODE) {
  const self = await room.getSelf();
  myId = self.userId;
  publishPresence();
  reconcile();
  tryClaimSeat();
}
renderUI();
