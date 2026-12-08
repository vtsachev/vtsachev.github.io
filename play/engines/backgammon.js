// Backgammon for /play/ — Designed after a 19th-century Jaques of London inlaid Mahogany,
// billiard-green baize, Oxblood & Satinwood marquetry attaché set with lathe-turned Boxwood
// and Ceylon Ebony checkers, vermilion-ace rounded bone dice, and stitched leather shaker cup.
//
// Coordinate convention:
// - pts[0..23]: positive integers (+1..+15) = Seat 0 (Boxwood / White), moving 23 -> 0 (home 0..5).
//               negative integers (-1..-15) = Seat 1 (Ebony / Black), moving 0 -> 23 (home 18..23).
// - bar[0], bar[1]: checkers on the center bar waiting to re-enter (Seat 0 enters 23..18; Seat 1 enters 0..5).
// - off[0], off[1]: checkers borne off (0..15).

const SVG_NS = 'http://www.w3.org/2000/svg';
const SPRITE_ID = 'jaques-backgammon-sprite';
const WIN_TYPES = ['single', 'gammon', 'backgammon'];

// Pip layouts on a 48x48 rounded tournament die face
const DIE_PIPS = {
  1: [[24, 24]],
  2: [[15, 15], [33, 33]],
  3: [[14.5, 14.5], [24, 24], [33.5, 33.5]],
  4: [[15, 15], [33, 15], [15, 33], [33, 33]],
  5: [[14.5, 14.5], [33.5, 14.5], [24, 24], [14.5, 33.5], [33.5, 33.5]],
  6: [[15, 13.5], [33, 13.5], [15, 24], [33, 24], [15, 34.5], [33, 34.5]]
};

function ensureBackgammonSprite() {
  if (typeof document === 'undefined' || document.getElementById(SPRITE_ID)) return;
  const host = document.createElementNS(SVG_NS, 'svg');
  host.id = SPRITE_ID;
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('width', '0');
  host.setAttribute('height', '0');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';

  let html =
    '<defs>' +
    // Turned English Boxwood checker gradients
    '<radialGradient id="bg-wood-w" cx="36%" cy="32%" r="68%">' +
    '<stop offset="0%" stop-color="#fffaf0"/>' +
    '<stop offset="45%" stop-color="#efd4a2"/>' +
    '<stop offset="82%" stop-color="#c39556"/>' +
    '<stop offset="100%" stop-color="#8f6530"/>' +
    '</radialGradient>' +
    '<linearGradient id="bg-dish-w" x1="20%" y1="18%" x2="82%" y2="84%">' +
    '<stop offset="0%" stop-color="#b98b4d"/>' +
    '<stop offset="48%" stop-color="#f3dca8"/>' +
    '<stop offset="100%" stop-color="#fff9ec"/>' +
    '</linearGradient>' +
    // Turned Ceylon Ebony checker gradients
    '<radialGradient id="bg-wood-b" cx="35%" cy="30%" r="70%">' +
    '<stop offset="0%" stop-color="#605a54"/>' +
    '<stop offset="38%" stop-color="#282522"/>' +
    '<stop offset="82%" stop-color="#11100f"/>' +
    '<stop offset="100%" stop-color="#070606"/>' +
    '</radialGradient>' +
    '<linearGradient id="bg-dish-b" x1="18%" y1="18%" x2="84%" y2="84%">' +
    '<stop offset="0%" stop-color="#090808"/>' +
    '<stop offset="52%" stop-color="#25221f"/>' +
    '<stop offset="100%" stop-color="#57514a"/>' +
    '</linearGradient>' +
    // Side-edge gradients for borne-off checkers stacked in the home trough
    '<linearGradient id="bg-edge-grad-w" x1="0%" y1="0%" x2="100%" y2="0%">' +
    '<stop offset="0%" stop-color="#a87b40"/>' +
    '<stop offset="28%" stop-color="#fff7e5"/>' +
    '<stop offset="62%" stop-color="#e8c88f"/>' +
    '<stop offset="100%" stop-color="#8b612c"/>' +
    '</linearGradient>' +
    '<linearGradient id="bg-edge-grad-b" x1="0%" y1="0%" x2="100%" y2="0%">' +
    '<stop offset="0%" stop-color="#141210"/>' +
    '<stop offset="28%" stop-color="#5c564f"/>' +
    '<stop offset="62%" stop-color="#1f1d1a"/>' +
    '<stop offset="100%" stop-color="#090808"/>' +
    '</linearGradient>' +
    // Aged Bone & Ebony dice gradients
    '<linearGradient id="bg-bone" x1="12%" y1="8%" x2="88%" y2="92%">' +
    '<stop offset="0%" stop-color="#fffdf8"/>' +
    '<stop offset="58%" stop-color="#f2e6ce"/>' +
    '<stop offset="100%" stop-color="#cfb992"/>' +
    '</linearGradient>' +
    '<linearGradient id="bg-ebony-die" x1="12%" y1="8%" x2="88%" y2="92%">' +
    '<stop offset="0%" stop-color="#4e4943"/>' +
    '<stop offset="52%" stop-color="#221f1c"/>' +
    '<stop offset="100%" stop-color="#0e0d0c"/>' +
    '</linearGradient>' +
    // Leather dice shaker cup gradient
    '<linearGradient id="bg-leather" x1="10%" y1="15%" x2="90%" y2="85%">' +
    '<stop offset="0%" stop-color="#7c4223"/>' +
    '<stop offset="35%" stop-color="#5b2d15"/>' +
    '<stop offset="78%" stop-color="#38190a"/>' +
    '<stop offset="100%" stop-color="#240f05"/>' +
    '</linearGradient>';

  // Seat 0 Turned Boxwood Checker (64x64)
  html +=
    '<symbol id="bg-chk-0" viewBox="0 0 64 64">' +
    '<circle cx="32" cy="32" r="28.5" fill="url(#bg-wood-w)" stroke="#3d2612" stroke-width="2"/>' +
    '<circle cx="32" cy="32" r="22.5" fill="none" stroke="#8c622e" stroke-width="1.2" opacity="0.55"/>' +
    '<circle cx="32" cy="32" r="18.2" fill="url(#bg-dish-w)" stroke="#9b7038" stroke-width="1.3"/>' +
    '<circle cx="32" cy="32" r="11.2" fill="none" stroke="#b38548" stroke-width="1.1" opacity="0.6"/>' +
    '<circle cx="32" cy="32" r="4.2" fill="none" stroke="#8c622e" stroke-width="1" opacity="0.5"/>' +
    '<path d="M16 19A21 21 0 0 1 45 14" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" opacity="0.72"/>' +
    '</symbol>';

  // Seat 1 Turned Ceylon Ebony Checker (64x64)
  html +=
    '<symbol id="bg-chk-1" viewBox="0 0 64 64">' +
    '<circle cx="32" cy="32" r="28.5" fill="url(#bg-wood-b)" stroke="#d8c8ae" stroke-width="1.6"/>' +
    '<circle cx="32" cy="32" r="22.5" fill="none" stroke="#8b8072" stroke-width="1.1" opacity="0.45"/>' +
    '<circle cx="32" cy="32" r="18.2" fill="url(#bg-dish-b)" stroke="#635b52" stroke-width="1.2"/>' +
    '<circle cx="32" cy="32" r="11.2" fill="none" stroke="#7c7368" stroke-width="1" opacity="0.48"/>' +
    '<circle cx="32" cy="32" r="4.2" fill="none" stroke="#8b8072" stroke-width="1" opacity="0.45"/>' +
    '<path d="M16 19A21 21 0 0 1 45 14" fill="none" stroke="#bdb2a3" stroke-width="1.6" stroke-linecap="round" opacity="0.55"/>' +
    '</symbol>';

  // Edge-stacked checkers for bear-off tray (64x18)
  html +=
    '<symbol id="bg-edge-0" viewBox="0 0 64 18">' +
    '<rect x="3" y="2" width="58" height="14" rx="4.5" fill="url(#bg-edge-grad-w)" stroke="#3d2612" stroke-width="1.6"/>' +
    '<line x1="8" y1="6.5" x2="56" y2="6.5" stroke="#8f6530" stroke-width="1" opacity="0.5"/>' +
    '<line x1="8" y1="11.5" x2="56" y2="11.5" stroke="#fff9ec" stroke-width="1" opacity="0.65"/>' +
    '</symbol>' +
    '<symbol id="bg-edge-1" viewBox="0 0 64 18">' +
    '<rect x="3" y="2" width="58" height="14" rx="4.5" fill="url(#bg-edge-grad-b)" stroke="#cfc0a8" stroke-width="1.3"/>' +
    '<line x1="8" y1="6.5" x2="56" y2="6.5" stroke="#7d7468" stroke-width="1" opacity="0.48"/>' +
    '<line x1="8" y1="11.5" x2="56" y2="11.5" stroke="#050505" stroke-width="1" opacity="0.7"/>' +
    '</symbol>';

  // 12 Tournament Precision Dice (Seat 0 Bone with Vermilion Ace, Seat 1 Ebony with Ivory/Gold Pips)
  for (const seat of [0, 1]) {
    const isBone = seat === 0;
    const bodyFill = isBone ? 'url(#bg-bone)' : 'url(#bg-ebony-die)';
    const bodyStroke = isBone ? '#5c4324' : '#d6c5a9';
    const bevelStroke = isBone ? '#ffffff' : '#6e665d';
    for (let face = 1; face <= 6; face++) {
      let pipsHtml = '';
      for (const [cx, cy] of DIE_PIPS[face]) {
        const isAce = face === 1;
        const r = isAce ? 5.3 : 3.9;
        const pipFill = isBone
          ? (isAce ? '#9e221b' : '#231c16')
          : (isAce ? '#e05347' : '#f3e7d0');
        const rimStroke = isBone ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.6)';
        pipsHtml +=
          `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${pipFill}" stroke="${rimStroke}" stroke-width="0.9"/>` +
          (isAce ? `<circle cx="${cx}" cy="${cy}" r="7.4" fill="none" stroke="${pipFill}" stroke-width="0.9" opacity="0.55"/>` : '');
      }
      html +=
        `<symbol id="bg-die-${seat}-${face}" viewBox="0 0 48 48">` +
        `<rect x="3" y="3" width="42" height="42" rx="9.5" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="1.8"/>` +
        `<rect x="6" y="6" width="36" height="36" rx="7" fill="none" stroke="${bevelStroke}" stroke-width="1" opacity="0.42"/>` +
        pipsHtml +
        '</symbol>';
    }
  }

  // Jaques Stitched Leather Dice Shaker Cup (56x56)
  html +=
    '<symbol id="bg-cup" viewBox="0 0 56 56">' +
    '<path d="M12 13 L16 47 C16.4 50 21.5 52 28 52 C34.5 52 39.6 50 40 47 L44 13 Z" fill="url(#bg-leather)" stroke="#1b0b04" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<ellipse cx="28" cy="13" rx="16" ry="5.2" fill="#1b5e3a" stroke="#d8b26e" stroke-width="1.6"/>' +
    '<path d="M15 22 Q28 25 41 22" fill="none" stroke="#d8b26e" stroke-width="1.1" stroke-dasharray="2.5 2.5" opacity="0.8"/>' +
    '<path d="M17 43 Q28 46 39 43" fill="none" stroke="#d8b26e" stroke-width="1.1" stroke-dasharray="2.5 2.5" opacity="0.8"/>' +
    '</symbol>';

  html += '</defs>';
  host.innerHTML = html;
  (document.body || document.documentElement).appendChild(host);
}

function createSpriteSvg(symbolId, className, viewBox = '0 0 64 64') {
  ensureBackgammonSprite();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${symbolId}`);
  svg.appendChild(use);
  return svg;
}

// Standard Backgammon initial 15-checker setup per player.
// Seat 0 (+): 2 on 23 (24-pt), 5 on 12 (13-pt), 3 on 7 (8-pt), 5 on 5 (6-pt).
// Seat 1 (-): 2 on 0 (1-pt), 5 on 11 (12-pt), 3 on 16 (17-pt), 5 on 18 (19-pt).
function initialPoints() {
  const pts = Array(24).fill(0);
  pts[23] = 2;
  pts[12] = 5;
  pts[7] = 3;
  pts[5] = 5;

  pts[0] = -2;
  pts[11] = -5;
  pts[16] = -3;
  pts[18] = -5;
  return pts;
}

function rollDie() {
  // Rejection sampling: 252 is the largest multiple of 6 below 256, so every face is equally likely.
  const buf = new Uint8Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= 252);
  return (buf[0] % 6) + 1;
}

function rollPair() {
  return [rollDie(), rollDie()];
}

function expandDice([d1, d2]) {
  return d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
}

function ownCountAt(pts, idx, seat) {
  const v = pts[idx];
  return seat === 0 ? (v > 0 ? v : 0) : (v < 0 ? -v : 0);
}

function oppCountAt(pts, idx, seat) {
  const v = pts[idx];
  return seat === 0 ? (v < 0 ? -v : 0) : (v > 0 ? v : 0);
}

function canBearOff(pts, bar, seat) {
  if (bar[seat] > 0) return false;
  if (seat === 0) {
    for (let i = 6; i < 24; i++) {
      if (pts[i] > 0) return false;
    }
  } else {
    for (let i = 0; i < 18; i++) {
      if (pts[i] < 0) return false;
    }
  }
  return true;
}

function hasHigherHomeChecker(pts, idx, seat) {
  if (seat === 0) {
    for (let i = idx + 1; i <= 5; i++) {
      if (pts[i] > 0) return true;
    }
  } else {
    for (let i = 18; i < idx; i++) {
      if (pts[i] < 0) return true;
    }
  }
  return false;
}

// Generates all raw single-die candidates for a specific die value (1..6) without lookahead.
function singleStepCandidates(pts, bar, off, seat, die) {
  if (off[seat] >= 15) return [];
  const moves = [];

  if (bar[seat] > 0) {
    const to = seat === 0 ? 24 - die : die - 1;
    const opp = oppCountAt(pts, to, seat);
    if (opp <= 1) {
      moves.push({ from: 'bar', to, die, hit: opp === 1 });
    }
    return moves;
  }

  const bearing = canBearOff(pts, bar, seat);

  for (let i = 0; i < 24; i++) {
    if (ownCountAt(pts, i, seat) === 0) continue;
    const target = seat === 0 ? i - die : i + die;

    if (target >= 0 && target <= 23) {
      const opp = oppCountAt(pts, target, seat);
      if (opp <= 1) {
        moves.push({ from: i, to: target, die, hit: opp === 1 });
      }
    } else if (bearing) {
      const dist = seat === 0 ? i + 1 : 24 - i;
      if (die === dist || (die > dist && !hasHigherHomeChecker(pts, i, seat))) {
        moves.push({ from: i, to: 'off', die, hit: false });
      }
    }
  }

  return moves;
}

function applyRawStep(pts, bar, off, seat, step) {
  const nextPts = pts.slice();
  const nextBar = bar.slice();
  const nextOff = off.slice();
  const sign = seat === 0 ? 1 : -1;
  const opp = 1 - seat;

  if (step.from === 'bar') {
    nextBar[seat] -= 1;
  } else {
    nextPts[step.from] -= sign;
  }

  if (step.to === 'off') {
    nextOff[seat] += 1;
  } else {
    if (oppCountAt(nextPts, step.to, seat) === 1) {
      nextPts[step.to] = 0;
      nextBar[opp] += 1;
    }
    nextPts[step.to] += sign;
  }

  return { pts: nextPts, bar: nextBar, off: nextOff };
}

function removeOneDie(left, die) {
  const idx = left.indexOf(die);
  if (idx < 0) return left.slice();
  const copy = left.slice();
  copy.splice(idx, 1);
  return copy;
}

// Memoized depth-first search returning { maxCount, maxDieSum } achievable from (pts, bar, off, left).
// Guarantees tournament compliance:
// 1. Player MUST play the maximum possible number of dice (e.g. both dice if any line allows 2).
// 2. If only 1 die can be played (and dice are distinct), player MUST play the higher die.
function searchMaxPlayable(pts, bar, off, seat, left, memo) {
  if (left.length === 0 || off[seat] >= 15) {
    return { maxCount: 0, maxDieSum: 0 };
  }
  const key = `${pts.join(',')}|${bar[0]},${bar[1]}|${off[0]},${off[1]}|${left.slice().sort().join('')}`;
  const cached = memo.get(key);
  if (cached) return cached;

  const uniqueDice = [...new Set(left)];
  let bestCount = 0;
  let bestSum = 0;

  for (const die of uniqueDice) {
    const candidates = singleStepCandidates(pts, bar, off, seat, die);
    const rem = removeOneDie(left, die);
    for (const step of candidates) {
      const after = applyRawStep(pts, bar, off, seat, step);
      const sub = searchMaxPlayable(after.pts, after.bar, after.off, seat, rem, memo);
      const totalCount = 1 + sub.maxCount;
      const totalSum = die + sub.maxDieSum;
      if (totalCount > bestCount || (totalCount === bestCount && totalSum > bestSum)) {
        bestCount = totalCount;
        bestSum = totalSum;
      }
    }
  }

  const res = { maxCount: bestCount, maxDieSum: bestSum };
  memo.set(key, res);
  return res;
}

// Returns strictly legal first steps for the active player given remaining dice `left`.
export function getLegalSteps(board, seat = board.turn) {
  if (!board || board.winner !== null || board.phase !== 'move' || board.turn !== seat) return [];
  const left = board.left || [];
  if (!left.length) return [];

  const memo = new Map();
  const target = searchMaxPlayable(board.pts, board.bar, board.off, seat, left, memo);
  if (target.maxCount === 0) return [];

  const uniqueDice = [...new Set(left)];
  const legal = [];

  for (const die of uniqueDice) {
    const candidates = singleStepCandidates(board.pts, board.bar, board.off, seat, die);
    const rem = removeOneDie(left, die);
    for (const step of candidates) {
      const after = applyRawStep(board.pts, board.bar, board.off, seat, step);
      const sub = searchMaxPlayable(after.pts, after.bar, after.off, seat, rem, memo);
      const totalCount = 1 + sub.maxCount;
      // Enforce maximum dice count; if overall maxCount === 1 with two distinct dice, enforce higher die.
      const enforceHigherDie = target.maxCount === 1 && uniqueDice.length > 1;
      const sumOk = !enforceHigherDie || die + sub.maxDieSum === target.maxDieSum;
      if (totalCount === target.maxCount && sumOk) {
        legal.push(step);
      }
    }
  }

  return legal;
}

// Pip count remaining for each seat (lower = closer to bearing off all 15 checkers).
export function backgammonPips(board) {
  if (!board || !Array.isArray(board.pts) || !Array.isArray(board.bar)) {
    return { pips: [167, 167], diff: 0 };
  }
  let p0 = board.bar[0] * 25;
  let p1 = board.bar[1] * 25;
  for (let i = 0; i < 24; i++) {
    const v = board.pts[i];
    if (v > 0) p0 += v * (i + 1);
    else if (v < 0) p1 += -v * (24 - i);
  }
  // Positive diff means Seat 0 is ahead in the race (fewer pips left than Seat 1).
  return { pips: [p0, p1], diff: p1 - p0 };
}

function evaluateWin(pts, bar, off, winnerSeat) {
  const loser = 1 - winnerSeat;
  if (off[loser] > 0) {
    return { winPoints: 1, winType: 'single' };
  }
  const inWinnerHome = winnerSeat === 0
    ? pts.slice(0, 6).some(v => v < 0)
    : pts.slice(18, 24).some(v => v > 0);
  if (bar[loser] > 0 || inWinnerHome) {
    return { winPoints: 3, winType: 'backgammon' };
  }
  return { winPoints: 2, winType: 'gammon' };
}

function isPointRef(loc, allowBar, allowOff) {
  if (loc === 'bar') return allowBar;
  if (loc === 'off') return allowOff;
  return Number.isInteger(loc) && loc >= 0 && loc <= 23;
}

function pointLabelForSeat(idx, seat) {
  return seat === 1 ? 24 - idx : idx + 1;
}

export const BackgammonEngine = {
  id: 'backgammon',
  name: 'Backgammon',
  seatLabels: ['Boxwood', 'Ebony'],
  seatBadges: ['◎', '◉'],

  isValidBoard(b) {
    if (!b || typeof b !== 'object') return false;
    if (!Array.isArray(b.pts) || b.pts.length !== 24) return false;
    if (!b.pts.every(n => Number.isInteger(n) && n >= -15 && n <= 15)) return false;
    if (!Array.isArray(b.bar) || b.bar.length !== 2 || !b.bar.every(n => Number.isInteger(n) && n >= 0 && n <= 15)) return false;
    if (!Array.isArray(b.off) || b.off.length !== 2 || !b.off.every(n => Number.isInteger(n) && n >= 0 && n <= 15)) return false;

    // Total checkers per player across points + bar + borne-off must always equal 15.
    let c0 = b.bar[0] + b.off[0];
    let c1 = b.bar[1] + b.off[1];
    for (const v of b.pts) {
      if (v > 0) c0 += v;
      else if (v < 0) c1 += -v;
    }
    if (c0 !== 15 || c1 !== 15) return false;

    if (b.turn !== 0 && b.turn !== 1) return false;
    if (b.winner !== null && b.winner !== 0 && b.winner !== 1) return false;
    if (b.phase !== 'roll' && b.phase !== 'move') return false;

    const isDie = d => Number.isInteger(d) && d >= 1 && d <= 6;
    if (b.dice !== null && !(Array.isArray(b.dice) && b.dice.length === 2 && b.dice.every(isDie))) return false;
    if (!Array.isArray(b.left) || b.left.length > 4 || !b.left.every(isDie)) return false;
    if (b.winner === null && b.phase === 'move' && (!b.dice || b.left.length === 0)) return false;
    if (b.winner === null && b.phase === 'roll' && b.left.length !== 0) return false;
    // A winner has borne off all 15; otherwise nobody has.
    if (b.winner !== null ? b.off[b.winner] !== 15 : (b.off[0] >= 15 || b.off[1] >= 15)) return false;
    // The dice still to play must come from the roll (e.g. no fifth die, no 6 left after rolling 3-2).
    if (b.left.length) {
      const pool = expandDice(b.dice);
      for (const d of b.left) {
        const i = pool.indexOf(d);
        if (i < 0) return false;
        pool.splice(i, 1);
      }
    }

    if (b.winPoints != null && b.winPoints !== 1 && b.winPoints !== 2 && b.winPoints !== 3) return false;
    if (b.winType != null && !WIN_TYPES.includes(b.winType)) return false;

    if (b.passedRoll != null) {
      const pr = b.passedRoll;
      if (typeof pr !== 'object' || (pr.seat !== 0 && pr.seat !== 1)) return false;
      if (!Array.isArray(pr.dice) || pr.dice.length !== 2 || !pr.dice.every(isDie)) return false;
    }

    if (b.lastAction != null) {
      const la = b.lastAction;
      if (typeof la !== 'object' || (la.seat !== 0 && la.seat !== 1)) return false;
      if (la.kind === 'roll') {
        if (!Array.isArray(la.dice) || la.dice.length !== 2 || !la.dice.every(isDie)) return false;
        if (typeof la.blocked !== 'boolean') return false;
      } else if (la.kind === 'step') {
        if (!isPointRef(la.from, true, false) || !isPointRef(la.to, false, true)) return false;
        if (!isDie(la.die) || typeof la.isCapture !== 'boolean') return false;
      } else {
        return false;
      }
    }

    return true;
  },

  initialState(startingSeat = 0) {
    return {
      pts: initialPoints(),
      bar: [0, 0],
      off: [0, 0],
      turn: startingSeat,
      phase: 'roll',
      dice: null,
      left: [],
      winner: null,
      winPoints: null,
      winType: null,
      lastAction: null,
      passedRoll: null
    };
  },

  makeMove(board, moveInput, seat) {
    if (board.winner !== null || board.turn !== seat) return null;
    if (!moveInput || typeof moveInput !== 'object') return null;

    // 1. Dice roll phase
    if (moveInput.action === 'roll') {
      if (board.phase !== 'roll') return null;
      const dice = rollPair();
      const left = expandDice(dice);
      const draft = {
        ...board,
        phase: 'move',
        dice,
        left,
        passedRoll: null
      };
      const legal = getLegalSteps(draft, seat);
      if (legal.length === 0) {
        // Completely blocked roll: show dice and auto-pass turn cleanly
        return {
          ...board,
          turn: 1 - seat,
          phase: 'roll',
          dice,
          left: [],
          passedRoll: { seat, dice },
          lastAction: { kind: 'roll', seat, dice, blocked: true }
        };
      }
      return {
        ...draft,
        lastAction: { kind: 'roll', seat, dice, blocked: false }
      };
    }

    // 2. Checker movement step
    if (moveInput.action === 'step') {
      if (board.phase !== 'move') return null;
      const legal = getLegalSteps(board, seat);
      if (!legal.length) return null;

      // Match exact step (if multiple dice can reach the same destination, prefer explicit die or smaller die first)
      const matching = legal.filter(s => s.from === moveInput.from && s.to === moveInput.to);
      if (!matching.length) return null;
      matching.sort((a, b) => a.die - b.die);
      const chosen = moveInput.die
        ? matching.find(s => s.die === moveInput.die) || matching[0]
        : matching[0];

      const after = applyRawStep(board.pts, board.bar, board.off, seat, chosen);
      const remLeft = removeOneDie(board.left, chosen.die);

      // Check victory (all 15 checkers borne off)
      if (after.off[seat] >= 15) {
        const outcome = evaluateWin(after.pts, after.bar, after.off, seat);
        return {
          pts: after.pts,
          bar: after.bar,
          off: after.off,
          turn: seat,
          phase: 'roll',
          dice: board.dice,
          left: [],
          winner: seat,
          winPoints: outcome.winPoints,
          winType: outcome.winType,
          passedRoll: null,
          lastAction: {
            kind: 'step',
            seat,
            from: chosen.from,
            to: chosen.to,
            die: chosen.die,
            isCapture: chosen.hit
          }
        };
      }

      const interim = {
        ...board,
        pts: after.pts,
        bar: after.bar,
        off: after.off,
        left: remLeft,
        passedRoll: null
      };

      const moreMoves = remLeft.length > 0 ? getLegalSteps(interim, seat) : [];
      const turnContinues = moreMoves.length > 0;

      return {
        pts: after.pts,
        bar: after.bar,
        off: after.off,
        turn: turnContinues ? seat : 1 - seat,
        phase: turnContinues ? 'move' : 'roll',
        dice: board.dice,
        left: turnContinues ? remLeft : [],
        winner: null,
        winPoints: null,
        winType: null,
        passedRoll: null,
        lastAction: {
          kind: 'step',
          seat,
          from: chosen.from,
          to: chosen.to,
          die: chosen.die,
          isCapture: chosen.hit
        }
      };
    }

    return null;
  },

  render(containerEl, board, mySeat, canAct, onMove, opts = {}) {
    containerEl.classList.remove('board-ttt', 'board-c4', 'board-chess');
    containerEl.classList.add('board-bg');

    if (!BackgammonEngine._ui) {
      BackgammonEngine._ui = {
        selectedFrom: null,
        lastSig: '',
        handler: null
      };
    }

    // `viewSeat` anchors which player sits on the bottom-right quadrant (0 = Boxwood, 1 = Ebony).
    // `actSeat` is the seat currently allowed to roll/move (`mySeat` in both P2P and Pass & Play).
    const viewSeat = opts.viewSeat === 0 || opts.viewSeat === 1
      ? opts.viewSeat
      : (mySeat === 1 ? 1 : 0);
    const topSeat = 1 - viewSeat;
    const actSeat = mySeat === 1 ? 1 : 0;

    const posSig = `${board.pts.join(',')}|${board.bar.join(',')}|${board.off.join(',')}|${board.turn}|${board.phase}|${(board.left || []).join(',')}|${viewSeat}|${actSeat}`;

    if (!canAct || BackgammonEngine._ui.lastSig !== posSig) {
      BackgammonEngine._ui.lastSig = posSig;
      BackgammonEngine._ui.selectedFrom = null;
    }

    const legalSteps = canAct && board.phase === 'move' ? getLegalSteps(board, actSeat) : [];
    const playableSources = new Set(legalSteps.map(s => s.from));

    // Auto-select the bar whenever the player is forced to enter from the bar,
    // or auto-select if there is only a single checker stack capable of moving!
    if (canAct && board.phase === 'move' && BackgammonEngine._ui.selectedFrom === null) {
      if (playableSources.has('bar')) {
        BackgammonEngine._ui.selectedFrom = 'bar';
      } else if (playableSources.size === 1) {
        BackgammonEngine._ui.selectedFrom = [...playableSources][0];
      }
    }

    // Build persistent Jaques attaché DOM skeleton once
    if (containerEl.dataset.engine !== 'backgammon' || !containerEl.querySelector('.bg-case')) {
      containerEl.dataset.engine = 'backgammon';
      containerEl.innerHTML = '';

      const caseEl = document.createElement('div');
      caseEl.className = 'bg-case';

      for (const half of ['left', 'right']) {
        const well = document.createElement('div');
        well.className = `bg-well bg-well-${half}`;
        const topRow = document.createElement('div');
        topRow.className = 'bg-row bg-row-top';
        const midStrip = document.createElement('div');
        midStrip.className = `bg-mid bg-mid-${half}`;
        const botRow = document.createElement('div');
        botRow.className = 'bg-row bg-row-bot';

        for (let c = 0; c < 6; c++) {
          const topPt = document.createElement('button');
          topPt.type = 'button';
          topPt.className = 'bg-pt bg-pt-top';
          topPt.dataset.half = half;
          topPt.dataset.row = 'top';
          topPt.dataset.col = String(c);
          topPt.innerHTML = '<span class="bg-pt-num" aria-hidden="true"></span><span class="bg-stack"></span>';
          topPt.addEventListener('click', () => BackgammonEngine._ui.handler?.('pt', topPt));
          topRow.appendChild(topPt);

          const botPt = document.createElement('button');
          botPt.type = 'button';
          botPt.className = 'bg-pt bg-pt-bot';
          botPt.dataset.half = half;
          botPt.dataset.row = 'bot';
          botPt.dataset.col = String(c);
          botPt.innerHTML = '<span class="bg-pt-num" aria-hidden="true"></span><span class="bg-stack"></span>';
          botPt.addEventListener('click', () => BackgammonEngine._ui.handler?.('pt', botPt));
          botRow.appendChild(botPt);
        }

        well.append(topRow, midStrip, botRow);
        if (half === 'left') {
          caseEl.appendChild(well);
          // Hinged Mahogany Center Bar between outer and home boards
          const barCol = document.createElement('div');
          barCol.className = 'bg-bar';
          barCol.innerHTML =
            '<span class="bg-hinge bg-hinge-top" aria-hidden="true"></span>' +
            '<button type="button" class="bg-bar-slot bg-bar-top"><span class="bg-stack"></span></button>' +
            '<button type="button" class="bg-bar-slot bg-bar-bot"><span class="bg-stack"></span></button>' +
            '<span class="bg-hinge bg-hinge-bot" aria-hidden="true"></span>';
          barCol.querySelector('.bg-bar-top').addEventListener('click', () => BackgammonEngine._ui.handler?.('bar-top'));
          barCol.querySelector('.bg-bar-bot').addEventListener('click', () => BackgammonEngine._ui.handler?.('bar-bot'));
          caseEl.appendChild(barCol);
        } else {
          caseEl.appendChild(well);
        }
      }

      // Recessed Right-Hand Bear-Off Trough
      const trayCol = document.createElement('div');
      trayCol.className = 'bg-tray';
      trayCol.innerHTML =
        '<button type="button" class="bg-off-box bg-off-top"><span class="bg-off-count" aria-hidden="true">0</span><div class="bg-off-stack"></div></button>' +
        '<div class="bg-tray-divider" aria-hidden="true"></div>' +
        '<button type="button" class="bg-off-box bg-off-bot"><div class="bg-off-stack"></div><span class="bg-off-count" aria-hidden="true">0</span></button>';
      trayCol.querySelector('.bg-off-top').addEventListener('click', () => BackgammonEngine._ui.handler?.('off-top'));
      trayCol.querySelector('.bg-off-bot').addEventListener('click', () => BackgammonEngine._ui.handler?.('off-bot'));
      caseEl.appendChild(trayCol);

      containerEl.appendChild(caseEl);
    }

    // Visual mapping of the 24 points so the local player always bears off into the bottom-right quadrant:
    // Seat 0 perspective (moves 23 -> 0):
    //   Top row (L -> R):    12, 13, 14, 15, 16, 17 | BAR | 18, 19, 20, 21, 22, 23
    //   Bottom row (L -> R): 11, 10,  9,  8,  7,  6 | BAR |  5,  4,  3,  2,  1,  0  -> TRAY
    // Seat 1 perspective (moves 0 -> 23):
    //   Top row (L -> R):    11, 10,  9,  8,  7,  6 | BAR |  5,  4,  3,  2,  1,  0
    //   Bottom row (L -> R): 12, 13, 14, 15, 16, 17 | BAR | 18, 19, 20, 21, 22, 23 -> TRAY
    const pointIndexAt = (half, row, col) => {
      const c = half === 'left' ? col : col + 6;
      if (viewSeat === 0) {
        return row === 'top' ? 12 + c : 11 - c;
      }
      return row === 'top' ? 11 - c : 12 + c;
    };

    const paintBoard = () => {
      const sel = BackgammonEngine._ui.selectedFrom;
      const destSteps = sel !== null ? legalSteps.filter(s => s.from === sel) : [];
      const destMap = new Map();
      for (const st of destSteps) {
        if (!destMap.has(st.to)) destMap.set(st.to, st);
      }

      const lastStep = board.lastAction?.kind === 'step' ? board.lastAction : null;
      // Show point numbers from the active mover's perspective when acting, else `viewSeat`
      const labelSeat = canAct ? actSeat : viewSeat;

      // Paint 24 marquetry points
      for (const btn of containerEl.querySelectorAll('.bg-pt')) {
        const idx = pointIndexAt(btn.dataset.half, btn.dataset.row, Number(btn.dataset.col));
        btn.dataset.pt = String(idx);

        // Alternating Oxblood & Satinwood spears
        const isOxblood = idx % 2 === 0;
        btn.classList.toggle('spear-oxblood', isOxblood);
        btn.classList.toggle('spear-satin', !isOxblood);

        const numEl = btn.querySelector('.bg-pt-num');
        const lbl = String(pointLabelForSeat(idx, labelSeat));
        if (numEl.textContent !== lbl) numEl.textContent = lbl;

        const raw = board.pts[idx];
        const count = Math.abs(raw);
        const owner = raw > 0 ? 0 : raw < 0 ? 1 : -1;

        const isSelected = sel === idx;
        const isSource = playableSources.has(idx);
        const targetStep = destMap.get(idx) || null;
        const isLastFrom = lastStep && lastStep.from === idx;
        const isLastTo = lastStep && lastStep.to === idx;
        const justLanded = Boolean(opts.animateLast && isLastTo && count > 0);

        btn.classList.toggle('selected', isSelected);
        btn.classList.toggle('playable-source', canAct && isSource && !isSelected);
        btn.classList.toggle('legal-dest', Boolean(targetStep && !targetStep.hit));
        btn.classList.toggle('legal-hit', Boolean(targetStep && targetStep.hit));
        btn.classList.toggle('last-from', Boolean(isLastFrom));
        btn.classList.toggle('last-to', Boolean(isLastTo));

        const stackEl = btn.querySelector('.bg-stack');
        const visCount = Math.min(count, 5);
        const sig = `${owner}:${count}:${justLanded ? 1 : 0}`;
        if (stackEl.dataset.sig !== sig) {
          stackEl.dataset.sig = sig;
          stackEl.innerHTML = '';
          for (let i = 0; i < visCount; i++) {
            const wrap = document.createElement('span');
            wrap.className = 'bg-chk-wrap';
            if (justLanded && i === visCount - 1) wrap.classList.add('just-placed');
            wrap.appendChild(createSpriteSvg(`bg-chk-${owner}`, 'bg-chk'));
            if (count > 5 && i === visCount - 1) {
              const badge = document.createElement('span');
              badge.className = `bg-chk-count seat-${owner}`;
              badge.textContent = String(count);
              wrap.appendChild(badge);
            }
            stackEl.appendChild(wrap);
          }
        }

        const interactive = canAct && (Boolean(targetStep) || isSource || sel !== null);
        btn.disabled = !interactive;
        const ownerName = owner === 0 ? 'Boxwood' : owner === 1 ? 'Ebony' : 'empty';
        btn.setAttribute(
          'aria-label',
          `Point ${lbl}, ${count ? `${count} ${ownerName}` : 'empty'}${targetStep ? `, legal move (${targetStep.die})` : ''}`
        );
      }

      // Paint Center Bar (topSeat on top, viewSeat on bottom; whichever equals `actSeat` is interactive!)
      const barTopBtn = containerEl.querySelector('.bg-bar-top');
      const barBotBtn = containerEl.querySelector('.bg-bar-bot');

      const paintBarSlot = (slotEl, seatIdx) => {
        const cnt = board.bar[seatIdx];
        const stackEl = slotEl.querySelector('.bg-stack');
        const justHit = Boolean(opts.animateLast && lastStep?.isCapture && lastStep.seat !== seatIdx && cnt > 0);
        const sig = `${seatIdx}:${cnt}:${justHit ? 1 : 0}`;
        if (stackEl.dataset.sig !== sig) {
          stackEl.dataset.sig = sig;
          stackEl.innerHTML = '';
          const vis = Math.min(cnt, 3);
          for (let i = 0; i < vis; i++) {
            const wrap = document.createElement('span');
            wrap.className = 'bg-chk-wrap';
            if (justHit && i === vis - 1) wrap.classList.add('just-placed');
            wrap.appendChild(createSpriteSvg(`bg-chk-${seatIdx}`, 'bg-chk'));
            if (cnt > 1 && i === vis - 1) {
              const badge = document.createElement('span');
              badge.className = `bg-chk-count seat-${seatIdx}`;
              badge.textContent = String(cnt);
              wrap.appendChild(badge);
            }
            stackEl.appendChild(wrap);
          }
        }
        const isActingBar = seatIdx === actSeat;
        const isSel = isActingBar && sel === 'bar';
        const canBar = canAct && isActingBar && playableSources.has('bar');
        slotEl.classList.toggle('selected', isSel);
        slotEl.classList.toggle('playable-source', canBar && !isSel);
        slotEl.disabled = !canBar;
        const who = seatIdx === 0 ? 'Boxwood' : 'Ebony';
        slotEl.setAttribute('aria-label', `${who} bar, ${cnt} checkers`);
      };

      paintBarSlot(barTopBtn, topSeat);
      paintBarSlot(barBotBtn, viewSeat);

      // Paint Bear-Off Home Trough (topSeat on top, viewSeat on bottom; active seat can bear off into its own box!)
      const offTopBtn = containerEl.querySelector('.bg-off-top');
      const offBotBtn = containerEl.querySelector('.bg-off-bot');
      const offTarget = destMap.get('off') || null;

      const paintOffBox = (boxEl, seatIdx) => {
        const cnt = board.off[seatIdx];
        boxEl.querySelector('.bg-off-count').textContent = `${cnt}/15`;
        const stackEl = boxEl.querySelector('.bg-off-stack');
        const sig = `${seatIdx}:${cnt}`;
        if (stackEl.dataset.sig !== sig) {
          stackEl.dataset.sig = sig;
          stackEl.innerHTML = '';
          for (let i = 0; i < cnt; i++) {
            stackEl.appendChild(createSpriteSvg(`bg-edge-${seatIdx}`, 'bg-edge-chk', '0 0 64 18'));
          }
        }
        const isActingOff = seatIdx === actSeat && Boolean(offTarget);
        boxEl.classList.toggle('legal-dest', isActingOff);
        boxEl.classList.toggle('win-cell', board.winner === seatIdx);
        boxEl.disabled = !(canAct && isActingOff);
        const who = seatIdx === 0 ? 'Boxwood' : 'Ebony';
        boxEl.setAttribute(
          'aria-label',
          `${who} bear-off tray, ${cnt} of 15 borne off${isActingOff ? `, tap to bear off (${offTarget.die})` : ''}`
        );
      };

      paintOffBox(offTopBtn, topSeat);
      paintOffBox(offBotBtn, viewSeat);

      // Paint Center Baize Strips: Left Well = Pip Race / Blocked Notice, Right Well = Shaker Cup or Rolled Dice
      const midLeft = containerEl.querySelector('.bg-mid-left');
      const midRight = containerEl.querySelector('.bg-mid-right');

      // Left well strip: shows pip race summary or blocked-roll notice
      const { pips } = backgammonPips(board);
      const blockedNotice = board.passedRoll
        ? `No moves for ${board.passedRoll.dice[0]}–${board.passedRoll.dice[1]}`
        : '';
      const leftSig = `${pips[viewSeat]}-${pips[topSeat]}|${blockedNotice}|${board.winType || ''}|${board.winner}`;
      if (midLeft.dataset.sig !== leftSig) {
        midLeft.dataset.sig = leftSig;
        midLeft.innerHTML = '';
        const pill = document.createElement('div');
        pill.className = 'bg-info-pill';
        if (board.winner !== null && board.winPoints > 1) {
          pill.classList.add('bg-info-alert');
          pill.textContent = board.winType === 'backgammon' ? 'Backgammon! (3 pts)' : 'Gammon! (2 pts)';
        } else if (blockedNotice) {
          pill.classList.add('bg-info-alert');
          pill.textContent = blockedNotice;
        } else {
          pill.textContent = `Pips ${pips[viewSeat]} · ${pips[topSeat]}`;
        }
        midLeft.appendChild(pill);
      }

      // Right well strip: interactive Leather Shaker Cup when rolling, or 2–4 Precision Bone/Ebony Dice
      const animRoll = Boolean(opts.animateLast && board.lastAction?.kind === 'roll');
      const rightSig = `${board.phase}|${board.turn}|${canAct}|${(board.dice || []).join(',')}|${(board.left || []).join(',')}|${board.passedRoll ? board.passedRoll.dice.join(',') : ''}|${animRoll ? Date.now() : 0}`;
      if (midRight.dataset.sig !== rightSig) {
        midRight.dataset.sig = rightSig;
        midRight.innerHTML = '';

        if (board.winner === null && board.phase === 'roll' && canAct) {
          const rollBtn = document.createElement('button');
          rollBtn.type = 'button';
          rollBtn.className = 'bg-roll-btn';
          rollBtn.appendChild(createSpriteSvg('bg-cup', 'bg-cup-icon', '0 0 56 56'));
          const lbl = document.createElement('span');
          lbl.textContent = 'Roll dice';
          rollBtn.appendChild(lbl);
          rollBtn.addEventListener('click', e => {
            e.stopPropagation();
            onMove({ action: 'roll' });
          });
          midRight.appendChild(rollBtn);
        } else if (board.dice) {
          const diceSeat = board.phase === 'move'
            ? board.turn
            : (board.lastAction?.seat ?? board.turn);
          const allExpanded = expandDice(board.dice);
          const remCopy = (board.phase === 'move' ? board.left : []).slice();

          const tray = document.createElement('div');
          tray.className = 'bg-dice-tray';
          if (animRoll) tray.classList.add('just-rolled');

          allExpanded.forEach((face, idx) => {
            const remIdx = remCopy.indexOf(face);
            const isAvailable = board.phase === 'move' && remIdx !== -1;
            if (remIdx !== -1) remCopy.splice(remIdx, 1);

            const dieWrap = document.createElement('span');
            dieWrap.className = 'bg-die-wrap';
            if (!isAvailable && board.phase === 'move') dieWrap.classList.add('spent');
            if (board.passedRoll) dieWrap.classList.add('blocked');
            dieWrap.style.setProperty('--die-rot', `${(idx % 2 === 0 ? -5 : 6) + idx * 2}deg`);
            dieWrap.appendChild(createSpriteSvg(`bg-die-${diceSeat}-${face}`, 'bg-die-svg', '0 0 48 48'));
            tray.appendChild(dieWrap);
          });

          midRight.appendChild(tray);
        } else {
          // Waiting for opponent to roll on turn 1
          const waitCup = document.createElement('div');
          waitCup.className = 'bg-cup-idle';
          waitCup.appendChild(createSpriteSvg('bg-cup', 'bg-cup-icon', '0 0 56 56'));
          midRight.appendChild(waitCup);
        }
      }
    };

    BackgammonEngine._ui.handler = (kind, el) => {
      if (!canAct || board.phase !== 'move') return;
      const sel = BackgammonEngine._ui.selectedFrom;

      if (kind === 'bar-top' || kind === 'bar-bot') {
        const slotSeat = kind === 'bar-top' ? topSeat : viewSeat;
        if (slotSeat === actSeat && playableSources.has('bar')) {
          BackgammonEngine._ui.selectedFrom = sel === 'bar' ? null : 'bar';
          paintBoard();
        }
        return;
      }

      if (kind === 'off-top' || kind === 'off-bot') {
        const boxSeat = kind === 'off-top' ? topSeat : viewSeat;
        if (boxSeat === actSeat && sel !== null) {
          const step = legalSteps.find(s => s.from === sel && s.to === 'off');
          if (step) {
            BackgammonEngine._ui.selectedFrom = null;
            onMove({ action: 'step', from: step.from, to: 'off', die: step.die });
          }
        }
        return;
      }

      if (kind === 'pt' && el) {
        const idx = Number(el.dataset.pt);
        if (!Number.isInteger(idx)) return;

        // 1. If a source is selected and tapping `idx` is a legal destination, execute step
        if (sel !== null) {
          const matching = legalSteps.filter(s => s.from === sel && s.to === idx);
          if (matching.length) {
            matching.sort((a, b) => a.die - b.die);
            const chosen = matching[0];
            BackgammonEngine._ui.selectedFrom = null;
            onMove({ action: 'step', from: chosen.from, to: chosen.to, die: chosen.die });
            return;
          }
        }

        // 2. Toggle or switch selection to another playable stack
        if (playableSources.has(idx)) {
          BackgammonEngine._ui.selectedFrom = sel === idx ? null : idx;
          paintBoard();
          return;
        }

        // 3. Deselect (unless forced onto the bar)
        BackgammonEngine._ui.selectedFrom = playableSources.has('bar') ? 'bar' : null;
        paintBoard();
      }
    };

    paintBoard();
  }
};
