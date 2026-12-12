import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';

// Chess for /play/ — Redesigned after the 1849 Nathaniel Cooke / Jaques of London Staunton pattern
// (turned English Boxwood & Ceylon Ebony with green baize pads and Elgin Marbles Knight).
// Rules come from chess.js; only the position (FEN) is shared between players,
// so threefold repetition (which needs move history) is not detected. Stalemate, insufficient
// material and the 50-move rule are.

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const SPRITE_ID = 'jaques-staunton-sprite';
const SQUARE_RE = /^[a-h][1-8]$/;
const DRAW_REASONS = ['stalemate', 'insufficient', 'fifty-move'];

const PROMO_PIECES = [
  { code: 'q', label: 'Queen' },
  { code: 'r', label: 'Rook' },
  { code: 'b', label: 'Bishop' },
  { code: 'n', label: 'Knight' }
];

// SVGO-minified 1849 Jaques of London Staunton vector geometry (64x64 grid).
// Stored once and instantiated into <symbol> definitions for zero DOM bloat and ~1.5 KB gzip footprint.
const STAUNTON_GEOM = {
  p: {
    bz: [15.6, 48.4],
    bd: 'M32 15.6C35.6 15.6 38.4 18.4 38.4 22C38.4 24.7 36.8 26.9 34.5 27.8L35.2 28.4C39.8 28.6 41.8 29.3 41.8 30.3C41.8 31.3 39.6 31.9 36.2 32.2C37.2 37.8 39.6 43.2 42.6 46.8C44.8 47.2 45.8 48.2 45.4 49.5C44.6 50.6 44.4 51.5 46.2 52.3C48.5 53.2 49.2 54.6 48.8 56.4H15.2C14.8 54.6 15.5 53.2 17.8 52.3C19.6 51.5 19.4 50.6 18.6 49.5C18.2 48.2 19.2 47.2 21.4 46.8C24.4 43.2 26.8 37.8 27.8 32.2C24.4 31.9 22.2 31.3 22.2 30.3C22.2 29.3 24.2 28.6 28.8 28.4L29.5 27.8C27.2 26.9 25.6 24.7 25.6 22C25.6 18.4 28.4 15.6 32 15.6Z',
    tr: 'M24.2 30.3H39.8M27.8 32.2H36.2M21.4 46.8H42.6M18.8 49.6H45.2M17.8 52.3H46.2',
    hi: 'M29.2 18.2C27.8 19.3 27.3 21.2 27.8 23M29.6 34C28.9 38.4 27.2 42.6 24.8 45.6'
  },
  r: {
    bz: [13.8, 50.2],
    bd: 'M17.5 13.5H23.2V17.4H28.6V13.5H35.4V17.4H40.8V13.5H46.5V21.2C46.5 22.6 45.2 23.4 43.4 24C44.8 24.5 45.4 25.3 45 26.2C44.6 27 43.6 27.4 42.6 27.6L44.6 46C46.8 46.5 47.8 47.6 47.4 49C46.6 50.2 46.4 51.2 48.2 52C50.4 53 51 54.5 50.6 56.4H13.4C13 54.5 13.6 53 15.8 52C17.6 51.2 17.4 50.2 16.6 49C16.2 47.6 17.2 46.5 19.4 46L21.4 27.6C20.4 27.4 19.4 27 19 26.2C18.6 25.3 19.2 24.5 20.6 24C18.8 23.4 17.5 22.6 17.5 21.2Z',
    tr: 'M17.8 21.2H46.2M20.6 24H43.4M21.4 27.6H42.6M19.4 46H44.6M16.8 49H47.2M15.8 52H48.2',
    hi: 'M24.4 29.4L23 44.2'
  },
  n: {
    bz: [13.8, 50.2],
    bd: 'M28 9.6L30.8 13.8L33.8 10.2L34.7 14.6C42 16.2 47 21.6 48 29.4C48.6 34.8 46.9 40.4 44.2 44.6C46.4 45.2 47.4 46.2 47 47.6C46.1 48.8 46 49.9 47.8 51C50.2 52.2 51 54.2 50.6 56.4H13.4C13 54.2 13.8 52.2 16.2 51C18 49.9 17.9 48.8 17 47.6C16.6 46.2 17.6 45.2 19.8 44.6C19.6 40 21.6 35.2 25.6 31.8C26.7 30.9 26.9 29.6 25.6 29.2C23.2 30.1 20 30.9 17.8 30.2C16.5 29.8 16.4 28.6 17.8 27.9L21 26.4L16.3 27.1C14.3 27.2 13.1 25.7 13.7 23.7C14.4 21.5 17.3 19.7 20.3 17.5C21.7 16.4 22.8 14.9 24.6 14.1L26.2 13.9Z',
    tr: 'M35.5 16.8C39.8 18.6 43.2 22.8 44.2 28.6M37.8 21L44.6 20.4M39.6 25.2L46.4 24.8M40.4 29.6H47.2M39.8 34.2L46.4 34.8M24.5 22C27.2 22.8 28.8 25.6 27.4 28.4M28.2 32.5C32.4 34.6 35.4 39 36.2 44.2M19.8 44.6H44.2M17.2 47.6H46.8M16.2 51H47.8',
    hi: 'M16.2 23.4C18.5 21.5 21 19.6 23.2 17.4M23.2 42.8C23.6 38.8 25.4 35.4 28.2 33',
    ey: 'M22.2 17.8C23.1 17.2 24.2 17.5 24.4 18.4C23.6 18.9 22.5 18.7 22.2 17.8ZM15.5 24.2C16.1 23.7 16.9 24 16.8 24.8C16.2 25.1 15.5 24.8 15.5 24.2Z'
  },
  b: {
    bz: [14.8, 49.2],
    bd: 'M32 10C33.5 10 34.6 11.1 34.6 12.5C34.6 13.5 34 14.3 33.1 14.8C35.8 16 38 18.1 39.2 20.6L33.6 25.4L35.2 27.2L40.3 22.9C41 25.7 40.3 28.5 38.2 30.4C40.8 30.8 42.2 31.5 42.2 32.5C42.2 33.4 40.6 34 38.4 34.3C39.6 34.8 40.2 35.6 39.6 36.5C39 37.2 37.8 37.6 37 37.8C38 41.5 40 44.4 42.8 46.4C45.2 46.9 46.4 48 45.9 49.3C45 50.4 44.8 51.3 46.7 52.1C49.2 53.1 50 54.6 49.6 56.4H14.4C14 54.6 14.8 53.1 17.3 52.1C19.2 51.3 19 50.4 18.1 49.3C17.6 48 18.8 46.9 21.2 46.4C24 44.4 26 41.5 27 37.8C26.2 37.6 25 37.2 24.4 36.5C23.8 35.6 24.4 34.8 25.6 34.3C23.4 34 21.8 33.4 21.8 32.5C21.8 31.5 23.2 30.8 25.8 30.4C22.8 27.6 22.6 22.8 25.4 18.8C27 16.5 29 15.3 30.9 14.8C30 14.3 29.4 13.5 29.4 12.5C29.4 11.1 30.5 10 32 10Z',
    tr: 'M29.8 14.8H34.2M25.8 30.4H38.2M25.6 34.3H38.4M27 37.8H37M21.2 46.4H42.8M18.3 49.3H45.7M17.3 52.1H46.7',
    hi: 'M28.4 17.6C26.2 20.6 25.8 24.6 27.2 28.2M28.8 39.2C28 41.8 26.6 44 24.6 45.6'
  },
  q: {
    bz: [13.4, 50.6],
    bd: 'M32 7.6C33.3 7.6 34.3 8.6 34.3 9.8C34.3 10.7 33.7 11.4 32.9 11.8C35.2 12.1 37 13 38 14.3L39.6 12.2C40.1 13.8 41 14.4 42.8 12.8C42.5 16.8 41 20.3 38.8 22.4C42.2 22.8 44.2 23.6 44.2 24.8C44.2 25.9 42 26.6 39 27C40.4 27.5 41 28.4 40.4 29.4C39.8 30.2 38.4 30.6 37.4 30.8C38.2 36.8 40.4 42.4 43.8 45.8C46.4 46.3 47.6 47.5 47.1 48.9C46.2 50.1 46 51.1 48 52C50.6 53 51.4 54.6 51 56.4H13C12.6 54.6 13.4 53 16 52C18 51.1 17.8 50.1 16.9 48.9C16.4 47.5 17.6 46.3 20.2 45.8C23.6 42.4 25.8 36.8 26.6 30.8C25.6 30.6 24.2 30.2 23.6 29.4C23 28.4 23.6 27.5 25 27C22 26.6 19.8 25.9 19.8 24.8C19.8 23.6 21.8 22.8 25.2 22.4C23 20.3 21.5 16.8 21.2 12.8C23 14.4 23.9 13.8 24.4 12.2L26 14.3C27 13 28.8 12.1 31.1 11.8C30.3 11.4 29.7 10.7 29.7 9.8C29.7 8.6 30.7 7.6 32 7.6Z',
    tr: 'M25.8 14.4C29.8 15.6 34.2 15.6 38.2 14.4M25.2 22.4H38.8M25 27H39M26.6 30.8H37.4M20.2 45.8H43.8M17.1 48.9H46.9M16 52H48',
    hi: 'M24.2 15.8C24.6 18.2 25.6 20.2 26.8 21.6M28.6 32.4C28 37.2 26.2 41.6 23.6 44.8'
  },
  k: {
    bz: [12.4, 51.6],
    bd: 'M29.3 5H34.7L33.8 8.3L37.4 7.5V11.9L33.8 11.1L34.5 13.8C38.4 14.3 41.6 16.1 43 18.6C42.3 21 40.9 22.9 39.2 24.1C43 24.5 45.2 25.4 45.2 26.6C45.2 27.8 42.8 28.5 39.6 28.9C41 29.5 41.6 30.4 41 31.4C40.4 32.2 39 32.6 38 32.8C38.8 38.3 41.2 42.9 44.6 45.6C47.2 46.1 48.5 47.3 48 48.8C47 50 46.8 51 48.9 51.9C51.6 53 52.4 54.6 52 56.4H12C11.6 54.6 12.4 53 15.1 51.9C17.2 51 17 50 16 48.8C15.5 47.3 16.8 46.1 19.4 45.6C22.8 42.9 25.2 38.3 26 32.8C25 32.6 23.6 32.2 23 31.4C22.4 30.4 23 29.5 24.4 28.9C21.2 28.5 18.8 27.8 18.8 26.6C18.8 25.4 21 24.5 24.8 24.1C23.1 22.9 21.7 21 21 18.6C22.4 16.1 25.6 14.3 29.5 13.8L30.2 11.1L26.6 11.9V7.5L30.2 8.3Z',
    tr: 'M21.2 18.6C28 16.8 36 16.8 42.8 18.6M24.8 24.1H39.2M24.4 28.9H39.6M26 32.8H38M19.4 45.6H44.6M16.2 48.8H47.8M15.1 51.9H48.9',
    hi: 'M24.2 19.4C24.8 21.2 25.6 22.6 26.6 23.5M28 34.4C27.4 38.6 25.6 42.2 23 44.8'
  }
};

function ensureStauntonSprite() {
  if (typeof document === 'undefined' || document.getElementById(SPRITE_ID)) return;
  const host = document.createElementNS(SVG_NS, 'svg');
  host.id = SPRITE_ID;
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('width', '0');
  host.setAttribute('height', '0');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';

  let defsHtml =
    '<defs>' +
    '<linearGradient id="st-wood-w" x1="14%" y1="10%" x2="88%" y2="22%">' +
    '<stop offset="0%" stop-color="#e8c992"/>' +
    '<stop offset="24%" stop-color="#fff8e8"/>' +
    '<stop offset="52%" stop-color="#ecd09c"/>' +
    '<stop offset="82%" stop-color="#b88c4f"/>' +
    '<stop offset="100%" stop-color="#cfa56a"/>' +
    '</linearGradient>' +
    '<linearGradient id="st-wood-b" x1="14%" y1="10%" x2="88%" y2="22%">' +
    '<stop offset="0%" stop-color="#2a2725"/>' +
    '<stop offset="24%" stop-color="#544f4a"/>' +
    '<stop offset="50%" stop-color="#1e1c1a"/>' +
    '<stop offset="84%" stop-color="#0b0a0a"/>' +
    '<stop offset="100%" stop-color="#2c2824"/>' +
    '</linearGradient>';

  for (const color of ['w', 'b']) {
    const isW = color === 'w';
    const fill = isW ? 'url(#st-wood-w)' : 'url(#st-wood-b)';
    const stroke = isW ? '#28190e' : '#ded0ba';
    const sw = isW ? '1.75' : '1.35';
    const trStroke = isW ? '#5c3d1e' : '#b8ab96';
    const trOp = isW ? '0.52' : '0.48';
    const hiStroke = isW ? '#fffdf7' : '#8c847a';
    const hiOp = isW ? '0.7' : '0.55';

    for (const [type, g] of Object.entries(STAUNTON_GEOM)) {
      const [x1, x2] = g.bz;
      const baize = `M${x1} 56.1H${x2}C${x2} 57.7 ${(x2 - 1.1).toFixed(1)} 58.3 ${(x2 - 2.6).toFixed(1)} 58.3H${(x1 + 2.6).toFixed(1)}C${(x1 + 1.1).toFixed(1)} 58.3 ${x1} 57.7 ${x1} 56.1Z`;
      defsHtml +=
        `<symbol id="st-${color}-${type}" viewBox="0 0 64 64">` +
        `<path d="${baize}" fill="#1d633d" stroke="#103822" stroke-width="1"/>` +
        `<path d="${g.bd}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>` +
        `<path d="${g.tr}" fill="none" stroke="${trStroke}" stroke-width="1.15" stroke-linecap="round" opacity="${trOp}"/>` +
        `<path d="${g.hi}" fill="none" stroke="${hiStroke}" stroke-width="1.3" stroke-linecap="round" opacity="${hiOp}"/>` +
        (g.ey ? `<path d="${g.ey}" fill="${stroke}" stroke="none"/>` : '') +
        '</symbol>';
    }
  }

  defsHtml += '</defs>';
  host.innerHTML = defsHtml;
  (document.body || document.documentElement).appendChild(host);
}

function indexToSquare(idx) {
  const row = Math.floor(idx / 8);
  const col = idx % 8;
  return `${FILES[col]}${RANKS[row]}`;
}

export function createPieceSvg(color, type) {
  ensureStauntonSprite();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', `chess-piece piece-${color} piece-type-${type}`);
  svg.setAttribute('aria-hidden', 'true');

  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#st-${color}-${type}`);
  svg.appendChild(use);
  return svg;
}

// Pieces each side has lost, worked out from the position alone (only the FEN is shared).
// A promoted pawn shows up as an extra piece, so it is not counted as a lost pawn.
const START_COUNT = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const PIECE_VALUE = { q: 9, r: 5, b: 3, n: 3, p: 1 };
export const LOST_ORDER = ['q', 'r', 'b', 'n', 'p'];

export function lostPieces(fen) {
  const placement = String(fen || '').split(' ')[0];
  const count = { w: { q: 0, r: 0, b: 0, n: 0, p: 0 }, b: { q: 0, r: 0, b: 0, n: 0, p: 0 } };
  for (const ch of placement) {
    const t = ch.toLowerCase();
    if (!(t in START_COUNT)) continue;
    count[ch === t ? 'b' : 'w'][t]++;
  }
  const lost = {};
  const material = {};
  for (const color of ['w', 'b']) {
    const c = count[color];
    let promoted = 0;
    lost[color] = {};
    material[color] = 0;
    for (const t of LOST_ORDER) {
      material[color] += c[t] * PIECE_VALUE[t];
      if (t !== 'p') {
        promoted += Math.max(0, c[t] - START_COUNT[t]);
        lost[color][t] = Math.max(0, START_COUNT[t] - c[t]);
      }
    }
    lost[color].p = Math.max(0, START_COUNT.p - c.p - promoted);
  }
  // Positive: White is ahead on material.
  return { lost, diff: material.w - material.b };
}

function findKingSquare(game, color) {
  const board = game.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (piece && piece.color === color && piece.type === 'k') {
        return `${FILES[c]}${RANKS[r]}`;
      }
    }
  }
  return null;
}

function evaluateGame(game, moverSeat) {
  const inCheck = game.inCheck();
  const activeColor = game.turn();

  if (game.isCheckmate()) {
    return {
      winner: moverSeat,
      inCheck: true,
      checkSquare: findKingSquare(game, activeColor)
    };
  }

  // Threefold repetition can't be seen from a single position, so it isn't checked.
  if (game.isDraw()) {
    return {
      winner: 'draw',
      drawReason: game.isStalemate() ? 'stalemate' : game.isInsufficientMaterial() ? 'insufficient' : 'fifty-move',
      inCheck,
      checkSquare: inCheck ? findKingSquare(game, activeColor) : null
    };
  }

  return {
    winner: null,
    turn: activeColor === 'w' ? 0 : 1,
    inCheck,
    checkSquare: inCheck ? findKingSquare(game, activeColor) : null
  };
}

export const ChessEngine = {
  id: 'chess',
  name: 'Chess',
  seatLabels: ['White', 'Black'],
  seatBadges: ['♔', '♚'],

  // White (seat 0) always moves first; app.js swaps the players' seats on a chess rematch
  // so colours alternate.
  // Checks a board received from the other device (or a pasted backup) before it is saved or drawn:
  // chess.js throws on a bad FEN, which would otherwise break every render of that room.
  isValidBoard(b) {
    if (!b || typeof b !== 'object' || typeof b.fen !== 'string' || b.fen.length > 100) return false;
    if (b.turn !== 0 && b.turn !== 1) return false;
    if (b.winner !== null && b.winner !== 0 && b.winner !== 1 && b.winner !== 'draw') return false;
    // Fields render() reads: a wrong type here would throw on every render, not just once.
    const isSq = s => typeof s === 'string' && SQUARE_RE.test(s);
    if (b.winLine != null && !(Array.isArray(b.winLine) && b.winLine.length <= 8 && b.winLine.every(isSq))) return false;
    if (b.checkSquare != null && !isSq(b.checkSquare)) return false;
    if (b.inCheck != null && typeof b.inCheck !== 'boolean') return false;
    if (b.lastMove != null && !(typeof b.lastMove === 'object' && isSq(b.lastMove.from) && isSq(b.lastMove.to))) return false;
    if (b.drawReason != null && !DRAW_REASONS.includes(b.drawReason)) return false;
    // A resignation names the side that gave up, and the other side must be the winner.
    if (b.resigned != null && !((b.resigned === 0 || b.resigned === 1) && b.winner === 1 - b.resigned)) return false;
    // A draw by agreement is marked on a drawn board only.
    if (b.agreed != null && !(b.agreed === true && b.winner === 'draw')) return false;
    try {
      const game = new Chess(b.fen);
      // While the game runs, whose turn it is must match the position, or no move would ever be accepted.
      return b.winner !== null || b.turn === (game.turn() === 'w' ? 0 : 1);
    } catch {
      return false;
    }
  },

  initialState() {
    const game = new Chess();
    return {
      fen: game.fen(),
      turn: 0,
      winner: null,
      lastMove: null,
      inCheck: false,
      checkSquare: null,
      winLine: null
    };
  },

  makeMove(board, moveInput, seat) {
    if (board.winner !== null || board.turn !== seat) return null;
    if (!moveInput || typeof moveInput.from !== 'string' || typeof moveInput.to !== 'string') {
      return null;
    }

    const game = new Chess(board.fen);
    const expectedTurn = seat === 0 ? 'w' : 'b';
    if (game.turn() !== expectedTurn) return null;

    let applied = null;
    try {
      applied = game.move({
        from: moveInput.from,
        to: moveInput.to,
        promotion: moveInput.promotion || 'q'
      });
    } catch {
      return null;
    }

    if (!applied) return null;

    const outcome = evaluateGame(game, seat);
    const winSquares =
      outcome.winner !== null && outcome.winner !== 'draw' && outcome.checkSquare
        ? [applied.to, outcome.checkSquare]
        : null;

    return {
      fen: game.fen(),
      turn: outcome.winner === null ? outcome.turn : seat,
      winner: outcome.winner,
      lastMove: { from: applied.from, to: applied.to, isCapture: Boolean(applied.captured) },
      inCheck: outcome.inCheck,
      checkSquare: outcome.checkSquare,
      winLine: winSquares,
      drawReason: outcome.drawReason || null
    };
  },

  // A player gives up: the other side wins on the current position. The position and last move stay
  // as they were, so both players see where the game ended; check markers are cleared so the final
  // board doesn't keep pulsing, and the resigning king is drawn tipped over.
  resign(board, seat) {
    if (board.winner !== null || (seat !== 0 && seat !== 1)) return null;
    return {
      ...board,
      winner: 1 - seat,
      resigned: seat,
      inCheck: false,
      checkSquare: null,
      winLine: null,
      drawReason: null
    };
  },

  // Both players agreed a draw: the game ends on the current position with no winner.
  agreeDraw(board) {
    if (board.winner !== null) return null;
    return { ...board, winner: 'draw', agreed: true, inCheck: false, checkSquare: null, winLine: null, drawReason: null };
  },

  render(containerEl, board, mySeat, canAct, onMove, opts = {}) {
    containerEl.classList.remove('board-ttt', 'board-c4', 'board-bg');
    containerEl.dataset.engine = containerEl.dataset.engine || '';
    containerEl.classList.add('board-chess');

    if (!ChessEngine._ui) {
      ChessEngine._ui = {
        selectedSquare: null,
        legalMoves: [],
        pendingPromo: null
      };
    }

    // A new position (the other player's move, a take-back, rematch or reset) or seat drops any
    // selection, so moves worked out for the old position can't be offered on the new one.
    if (!canAct || ChessEngine._ui.lastFen !== board.fen || ChessEngine._ui.lastSeat !== mySeat) {
      ChessEngine._ui.lastFen = board.fen;
      ChessEngine._ui.lastSeat = mySeat;
      ChessEngine._ui.selectedSquare = null;
      ChessEngine._ui.legalMoves = [];
      ChessEngine._ui.pendingPromo = null;
    }

    const game = new Chess(board.fen);
    // Visual orientation (`opts.viewSeat`) is decoupled from acting color (`mySeat`) so Same-Device
    // Pass & Play doesn't dizzyingly spin 180° on every move unless players tap `⇅ Flip board`.
    const viewSeat = opts.viewSeat === 0 || opts.viewSeat === 1 ? opts.viewSeat : mySeat;
    const flipped = viewSeat === 1;
    const myColor = mySeat === 1 ? 'b' : 'w';

    // Re-validate selection against current position
    if (ChessEngine._ui.selectedSquare) {
      const piece = game.get(ChessEngine._ui.selectedSquare);
      if (!piece || piece.color !== myColor || !canAct) {
        ChessEngine._ui.selectedSquare = null;
        ChessEngine._ui.legalMoves = [];
        ChessEngine._ui.pendingPromo = null;
      }
    }

    const winSet = new Set(board.winLine || []);
    const resignedColor = board.resigned === 0 ? 'w' : board.resigned === 1 ? 'b' : null;
    const lastFrom = board.lastMove?.from || null;
    const lastTo = board.lastMove?.to || null;
    const lastWasCapture = Boolean(board.lastMove?.isCapture);

    const handleSquareClick = sq => {
      if (!canAct) return;
      if (ChessEngine._ui.pendingPromo) {
        ChessEngine._ui.pendingPromo = null;
        renderSquares();
        return;
      }

      const selected = ChessEngine._ui.selectedSquare;
      const clickedPiece = game.get(sq);
      const legalTargets = new Set(ChessEngine._ui.legalMoves.map(m => m.to));

      // Second tap on a legal destination square
      if (selected && legalTargets.has(sq)) {
        const matchingMoves = ChessEngine._ui.legalMoves.filter(m => m.to === sq);
        const needsPromo = matchingMoves.some(m => Boolean(m.promotion));

        if (needsPromo) {
          ChessEngine._ui.pendingPromo = { from: selected, to: sq };
          renderSquares();
          return;
        }

        ChessEngine._ui.selectedSquare = null;
        ChessEngine._ui.legalMoves = [];
        onMove({ from: selected, to: sq });
        return;
      }

      // Tap own piece to select/toggle
      if (clickedPiece && clickedPiece.color === myColor) {
        if (selected === sq) {
          ChessEngine._ui.selectedSquare = null;
          ChessEngine._ui.legalMoves = [];
        } else {
          ChessEngine._ui.selectedSquare = sq;
          ChessEngine._ui.legalMoves = game.moves({ square: sq, verbose: true });
        }
        renderSquares();
        return;
      }

      ChessEngine._ui.selectedSquare = null;
      ChessEngine._ui.legalMoves = [];
      renderSquares();
    };

    // The square buttons are created once and reused, so they call whatever handler the latest
    // render installed (with the current position, seat and onMove).
    ChessEngine._ui.handler = handleSquareClick;

    const renderSquares = () => {
      const currentLegal = new Set(ChessEngine._ui.legalMoves.map(m => m.to));
      // Captures by move flags, so en passant (onto an empty square) also gets the capture ring.
      const currentCaptures = new Set(ChessEngine._ui.legalMoves.filter(m => /[ce]/.test(m.flags)).map(m => m.to));

      if (containerEl.querySelectorAll('.chess-sq').length !== 64 || containerEl.dataset.engine !== 'chess') {
        containerEl.dataset.engine = 'chess';
        containerEl.innerHTML = '';
        for (let slot = 0; slot < 64; slot++) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chess-sq';
          const rankEl = document.createElement('span');
          rankEl.className = 'chess-coord chess-rank';
          rankEl.setAttribute('aria-hidden', 'true');
          const fileEl = document.createElement('span');
          fileEl.className = 'chess-coord chess-file';
          fileEl.setAttribute('aria-hidden', 'true');
          btn.append(rankEl, fileEl);
          btn.addEventListener('click', () => {
            const sq = btn.dataset.square;
            if (sq) ChessEngine._ui.handler?.(sq);
          });
          containerEl.appendChild(btn);
        }
      }

      const squareEls = containerEl.querySelectorAll('.chess-sq');
      for (let slot = 0; slot < 64; slot++) {
        const boardIdx = flipped ? 63 - slot : slot;
        const sq = indexToSquare(boardIdx);
        const row = Math.floor(boardIdx / 8);
        const col = boardIdx % 8;
        const isLight = (row + col) % 2 === 0;
        const piece = game.get(sq);
        const btn = squareEls[slot];
        // Edge labels follow the board orientation: ranks down the left, files along the bottom.
        const rankText = slot % 8 === 0 ? RANKS[row] : '';
        const fileText = Math.floor(slot / 8) === 7 ? FILES[col] : '';
        const rankEl = btn.querySelector('.chess-rank');
        const fileEl = btn.querySelector('.chess-file');
        if (rankEl && rankEl.textContent !== rankText) rankEl.textContent = rankText;
        if (fileEl && fileEl.textContent !== fileText) fileEl.textContent = fileText;

        btn.dataset.square = sq;
        btn.classList.toggle('light', isLight);
        btn.classList.toggle('dark', !isLight);
        btn.classList.toggle('selected', ChessEngine._ui.selectedSquare === sq);
        btn.classList.toggle('last-move', sq === lastFrom || sq === lastTo);
        btn.classList.toggle('check-king', board.checkSquare === sq);
        btn.classList.toggle('win-cell', winSet.has(sq));
        btn.classList.toggle('resigned-king', Boolean(resignedColor && piece && piece.type === 'k' && piece.color === resignedColor));

        const isLegalTarget = currentLegal.has(sq);
        const isCaptureTarget = currentCaptures.has(sq);
        btn.classList.toggle('legal-move', isLegalTarget && !isCaptureTarget);
        btn.classList.toggle('legal-capture', isCaptureTarget);

        const isJustArrived = Boolean(opts.animateLast && sq === lastTo && piece);
        btn.classList.toggle('just-placed', isJustArrived);
        btn.classList.toggle('capture-hit', isJustArrived && lastWasCapture);

        const sig = piece ? `${piece.color}-${piece.type}` : '';
        if (btn.dataset.pieceSig !== sig) {
          btn.dataset.pieceSig = sig;
          const existingPiece = btn.querySelector('.chess-piece');
          if (existingPiece) existingPiece.remove();
          if (piece) {
            btn.appendChild(createPieceSvg(piece.color, piece.type));
          }
        }

        const isInteractive =
          canAct &&
          (isLegalTarget ||
            (piece && piece.color === myColor) ||
            ChessEngine._ui.selectedSquare !== null);
        btn.disabled = !isInteractive;

        const pieceDesc = piece
          ? `${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}`
          : 'empty';
        btn.setAttribute('aria-label', `Square ${sq}, ${pieceDesc}`);
      }

      // Render or remove inline promotion bar using matching Jaques Staunton SVG pieces
      let promoEl = containerEl.querySelector('.chess-promo-bar');
      const promo = ChessEngine._ui.pendingPromo;
      if (promo && canAct) {
        if (!promoEl) {
          promoEl = document.createElement('div');
          promoEl.className = 'chess-promo-bar';
          promoEl.setAttribute('role', 'dialog');
          promoEl.setAttribute('aria-label', 'Choose promotion piece');
          containerEl.appendChild(promoEl);
        }
        promoEl.innerHTML = '';
        for (const p of PROMO_PIECES) {
          const pBtn = document.createElement('button');
          pBtn.type = 'button';
          pBtn.className = 'chess-promo-btn';
          pBtn.title = `Promote to ${p.label}`;
          pBtn.setAttribute('aria-label', `Promote to ${p.label}`);
          pBtn.appendChild(createPieceSvg(myColor, p.code));
          pBtn.addEventListener('click', e => {
            e.stopPropagation();
            const from = promo.from;
            const to = promo.to;
            ChessEngine._ui.selectedSquare = null;
            ChessEngine._ui.legalMoves = [];
            ChessEngine._ui.pendingPromo = null;
            onMove({ from, to, promotion: p.code });
          });
          promoEl.appendChild(pBtn);
        }
      } else if (promoEl) {
        promoEl.remove();
      }
    };

    renderSquares();
  }
};
