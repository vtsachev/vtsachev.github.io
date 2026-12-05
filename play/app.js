import { joinRoom, setRelayConnectivity } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
import { TicTacToe } from './engines/tictactoe.js';
import { Connect4 } from './engines/connect4.js';

const APP_ID = 'tsachev.us/play-v1';
// Short-lived Cloudflare TURN credentials, served by the play-turn Worker (source: ./turn-worker.js).
// TURN relays moves when two devices can't reach each other directly (same router, cellular NAT).
// The Worker only answers browsers that pass a Cloudflare Turnstile check (no clicks needed).
const TURN_URL = 'https://play-turn.ventsy.workers.dev/';
const TURNSTILE_SITEKEY = '0x4AAAAAAGhjjgwG8hDk3ztP';

function getTurnstileToken(timeoutMs = 6000) {
  return new Promise(resolve => {
    const done = token => resolve(token || '');
    setTimeout(() => done(''), timeoutMs);
    const render = () => {
      try {
        const el = document.createElement('div');
        el.className = 'ts-widget';
        document.body.appendChild(el);
        window.turnstile.render(el, {
          sitekey: TURNSTILE_SITEKEY,
          appearance: 'interaction-only',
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

async function fetchTurnServers() {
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
    return list
      .filter(s => s && s.urls)
      .map(s => ({ ...s, urls: [].concat(s.urls).filter(u => !/:53(\?|$)/.test(u)) }))
      .filter(s => s.urls.length > 0);
  } catch {
    return [];
  }
}

const GAMES = {
  tictactoe: TicTacToe,
  connect4: Connect4
};

const ADJECTIVES = [
  'sunny', 'maple', 'quiet', 'brisk', 'amber', 'cedar', 'lucky', 'coral',
  'misty', 'rapid', 'silver', 'golden', 'vivid', 'crisp', 'gentle', 'bright'
];
const NOUNS = [
  'otter', 'falcon', 'river', 'harbor', 'meadow', 'comet', 'spruce', 'pebble',
  'badger', 'canyon', 'breeze', 'lantern', 'acorn', 'heron', 'summit', 'willow'
];

function generateRoomCode() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 90);
  return `${adj}-${noun}-${num}`;
}

function resolveRoomCode() {
  const raw = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase();
  if (/^[a-z0-9-]{3,32}$/.test(raw)) {
    return raw;
  }
  const fresh = generateRoomCode();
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
  if (!next.board || typeof next.board !== 'object') return false;
  return true;
}

// DOM Elements
const roomBadgeEl = document.getElementById('room-badge');
const connDotEl = document.getElementById('conn-dot');
const newRoomBtn = document.getElementById('new-room-btn');
const inviteBtn = document.getElementById('invite-btn');
const selectorEl = document.getElementById('game-selector');
const statusEl = document.getElementById('status-banner');
const boardEl = document.getElementById('board');
const rematchBtn = document.getElementById('rematch-btn');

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

const roomCode = resolveRoomCode();
roomBadgeEl.textContent = roomCode;

window.addEventListener('hashchange', () => {
  if (location.hash.slice(1).toLowerCase() !== roomCode) {
    location.reload();
  }
});

// Join P2P Room
const roomConfig = {
  appId: APP_ID,
  maxUsers: 2
};
const turnServers = await fetchTurnServers();
if (turnServers.length > 0) {
  roomConfig.turnConfig = turnServers; // added on top of Trystero's default STUN servers
}

const room = joinRoom(roomConfig, roomCode);

const presence = room.makeUserState('presence', { online: false, joinedAt: 0 });
presence.set({ online: true, joinedAt: Date.now() });

// Keep a local copy of the match per room so a reload restores the board and seats
// even before (or without) the other player's copy arriving.
const SAVE_KEY = `play:match:${roomCode}`;
function loadSavedMatch() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    return isValidMatch(saved) ? saved : null;
  } catch {
    return null;
  }
}

const match = room.makeState('match', loadSavedMatch() || createInitialMatch(), {
  validate: isValidMatch
});

// Don't write the shared match until it has synced: either a real copy exists
// (getMeta() is non-null) or the other player has been connected for a few seconds
// without sending one (so neither of us has a game yet). Never write while alone:
// writing early replaces the other player's board, scores and seats with our blank state.
const SYNC_GRACE_MS = 4000;
let peerSince = 0;
function stateSettled() {
  if (match.getMeta() !== null) return true;
  return peerSince > 0 && Date.now() - peerSince >= SYNC_GRACE_MS;
}
function notePeers() {
  const hasPeer = Object.keys(room.getPeers()).length > 0;
  if (hasPeer && !peerSince) {
    peerSince = Date.now();
    setTimeout(() => {
      tryClaimSeat();
      renderUI();
    }, SYNC_GRACE_MS + 100);
  } else if (!hasPeer) {
    peerSince = 0;
  }
}

let myId = null;
let roomFullBlocked = false;
let connectFailed = false;

room.onError(err => {
  if (err?.code === 'room-full' && Object.keys(room.getPeers()).length === 0) {
    roomFullBlocked = true;
    renderUI();
  } else if (err?.code === 'peer-connect-failed' && Object.keys(room.getPeers()).length === 0) {
    connectFailed = true;
    renderUI();
  }
});

function getMySeat(seats) {
  if (!myId) return -1;
  return seats.indexOf(myId);
}

function tryClaimSeat() {
  if (!myId || roomFullBlocked) return;
  const current = match.get();
  if (current.seats.includes(myId)) return;
  if (!stateSettled()) return;

  const onlineIds = Object.keys(presence.getAll());
  // If another peer is already in the room and holds Seat 0, take Seat 1.
  // If both joined into a fresh state simultaneously, sort userIds deterministically for initial claim.
  if (current.seats[0] === null && current.seats[1] === null) {
    const sorted = [...new Set([...onlineIds, myId])].sort();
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
  const mySeat = getMySeat(current.seats);
  if (mySeat !== 0 && mySeat !== 1) return;
  if (!current.seats[0] || !current.seats[1]) return;

  const engine = GAMES[current.gameId];
  const nextBoard = engine.makeMove(current.board, moveInput, mySeat);
  if (!nextBoard) return;

  const nextScores = [...current.scores];
  if (nextBoard.winner === 0 || nextBoard.winner === 1) {
    nextScores[nextBoard.winner] += 1;
  }

  match.set({
    ...current,
    moveCount: current.moveCount + 1,
    scores: nextScores,
    board: nextBoard
  });
}

function renderUI() {
  const current = match.get();
  const engine = GAMES[current.gameId];
  const onlineMap = presence.getAll();
  const mySeat = getMySeat(current.seats);
  const bothSeated = Boolean(current.seats[0] && current.seats[1]);
  const opponentSeat = mySeat === 0 ? 1 : mySeat === 1 ? 0 : -1;
  const opponentId = opponentSeat !== -1 ? current.seats[opponentSeat] : null;
  const opponentOnline = Boolean(opponentId && onlineMap[opponentId]);

  // Connection dot
  connDotEl.classList.toggle('online', bothSeated && opponentOnline);

  // Game selector buttons
  for (const btn of selectorEl.querySelectorAll('[data-game]')) {
    btn.classList.toggle('active', btn.dataset.game === engine.id);
  }

  // Score cards
  for (let s = 0; s < 2; s++) {
    const ui = seatEls[s];
    ui.marker.textContent = engine.seatBadges[s];
    ui.score.textContent = String(current.scores[s]);
    const isMe = mySeat === s;
    ui.card.classList.toggle('is-me', isMe);
    ui.card.classList.toggle(
      'active-turn',
      bothSeated && current.board.winner === null && current.board.turn === s
    );

    if (isMe) {
      ui.label.textContent = `You (${engine.seatLabels[s]})`;
    } else if (current.seats[s]) {
      ui.label.textContent = `Opponent`;
    } else {
      ui.label.textContent = `Waiting…`;
    }
  }

  // Status text
  statusEl.classList.remove('muted');
  if (roomFullBlocked || (bothSeated && mySeat === -1)) {
    statusEl.textContent = 'This room already has 2 players — tap New room to start a match.';
  } else if (!myId) {
    statusEl.textContent = 'Setting up room…';
    statusEl.classList.add('muted');
  } else if (connectFailed && (!bothSeated || !opponentOnline)) {
    statusEl.textContent = "Couldn't reach the other device. Reload this page on both devices to try again.";
  } else if (!bothSeated) {
    statusEl.textContent = 'Tap Invite and send this link to start playing.';
    statusEl.classList.add('muted');
  } else if (!opponentOnline) {
    statusEl.textContent = 'Opponent stepped away — waiting for them to reopen the link…';
    statusEl.classList.add('muted');
  } else if (current.board.winner === 'draw') {
    statusEl.textContent = "It's a draw! Tap Rematch to play again.";
  } else if (current.board.winner === mySeat) {
    statusEl.textContent = 'You win!';
  } else if (current.board.winner !== null) {
    statusEl.textContent = 'Opponent wins!';
  } else if (current.board.turn === mySeat) {
    statusEl.textContent = `Your turn (${engine.seatLabels[mySeat]})`;
  } else {
    statusEl.textContent = "Opponent's turn…";
    statusEl.classList.add('muted');
  }

  const canAct =
    !roomFullBlocked &&
    stateSettled() &&
    (mySeat === 0 || mySeat === 1) &&
    bothSeated &&
    current.board.winner === null &&
    current.board.turn === mySeat;

  engine.render(boardEl, current.board, mySeat, canAct, handleMove);
  boardEl.classList.toggle('waiting', !canAct && current.board.winner === null);

  rematchBtn.disabled = roomFullBlocked || mySeat === -1 || (current.moveCount === 0 && current.board.winner === null);
}

// Subscribe to live updates
presence.onChange(() => {
  tryClaimSeat();
  renderUI();
});

match.onChange(value => {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the game still works, only reload recovery is lost.
  }
  tryClaimSeat();
  renderUI();
});

room.onUserJoin(() => {
  connectFailed = false;
  notePeers();
  tryClaimSeat();
  renderUI();
});

room.onUserLeave(() => {
  notePeers();
  renderUI();
});

// Controls
inviteBtn.addEventListener('click', async () => {
  const shareUrl = location.href;
  const shareData = {
    title: 'Play a game with me',
    text: 'Tap to join my game room:',
    url: shareUrl
  };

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
    const prev = inviteBtn.textContent;
    inviteBtn.textContent = 'Copied!';
    setTimeout(() => {
      inviteBtn.textContent = prev;
    }, 2000);
  } catch {
    prompt('Copy this link and send it to the other player:', shareUrl);
  }
});

newRoomBtn.addEventListener('click', async () => {
  const nextCode = generateRoomCode();
  try {
    await room.leave();
  } catch {
    // Proceed to new room URL even if leave fails
  }
  location.href = `${location.pathname}#${nextCode}`;
  location.reload();
});

selectorEl.addEventListener('click', e => {
  const btn = e.target.closest('[data-game]');
  if (!btn || roomFullBlocked) return;
  const targetGame = btn.dataset.game;
  const current = match.get();
  if (!GAMES[targetGame] || current.gameId === targetGame) return;
  if (getMySeat(current.seats) === -1 && current.seats[0] && current.seats[1]) return;
  if (!stateSettled()) return;
  if (current.moveCount > 0 && current.board.winner === null) {
    if (!confirm(`End the current game and switch to ${GAMES[targetGame].name}?`)) return;
  }

  match.set({
    ...current,
    gameId: targetGame,
    startingSeat: 0,
    moveCount: 0,
    board: GAMES[targetGame].initialState(0)
  });
});

rematchBtn.addEventListener('click', () => {
  if (roomFullBlocked) return;
  const current = match.get();
  if (getMySeat(current.seats) === -1) return;
  if (!stateSettled()) return;
  const nextStarter = 1 - current.startingSeat;
  const engine = GAMES[current.gameId];

  match.set({
    ...current,
    startingSeat: nextStarter,
    moveCount: 0,
    board: engine.initialState(nextStarter)
  });
});

// iOS Safari background freeze/thaw recovery
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    // Force relay sockets to reconnect (iOS may have marked them offline while asleep),
    // then hand control back to Trystero's automatic online/offline handling.
    setRelayConnectivity('online');
    setRelayConnectivity('auto');
    presence.set({ online: true, joinedAt: Date.now() });
    tryClaimSeat();
    renderUI();
  }
});

// Initialize identity & claim seat
const self = await room.getSelf();
myId = self.userId;
tryClaimSeat();
renderUI();