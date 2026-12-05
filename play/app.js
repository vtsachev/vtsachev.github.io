import { joinRoom } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
import { TicTacToe } from './engines/tictactoe.js';
import { Connect4 } from './engines/connect4.js';

const APP_ID = 'tsachev.us/play-v1';
const ICE_SERVERS = []; // Optional: add TURN credentials here if a strict mobile carrier blocks P2P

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
if (ICE_SERVERS.length > 0) {
  roomConfig.rtcConfig = { iceServers: ICE_SERVERS };
}

const room = joinRoom(roomConfig, roomCode);

const presence = room.makeUserState('presence', { online: false, joinedAt: 0 });
presence.set({ online: true, joinedAt: Date.now() });

const match = room.makeState('match', createInitialMatch(), {
  validate: isValidMatch
});

let myId = null;
let roomFullBlocked = false;

room.onError(err => {
  if (err?.code === 'room-full' && Object.keys(room.getPeers()).length === 0) {
    roomFullBlocked = true;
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
    (mySeat === 0 || mySeat === 1) &&
    bothSeated &&
    current.board.winner === null &&
    current.board.turn === mySeat;

  engine.render(boardEl, current.board, mySeat, canAct, handleMove);

  rematchBtn.disabled = roomFullBlocked || mySeat === -1 || (current.moveCount === 0 && current.board.winner === null);
}

// Subscribe to live updates
presence.onChange(() => {
  tryClaimSeat();
  renderUI();
});

match.onChange(() => {
  tryClaimSeat();
  renderUI();
});

room.onUserJoin(() => {
  tryClaimSeat();
  renderUI();
});

room.onUserLeave(() => {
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
    room.setRelayConnectivity?.('auto');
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