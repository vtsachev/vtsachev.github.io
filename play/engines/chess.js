import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';

// Chess for /play/. Rules come from chess.js; only the position (FEN) is shared between players,
// so threefold repetition (which needs move history) is not detected. Stalemate, insufficient
// material and the 50-move rule are.

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const PROMO_PIECES = [
  { code: 'q', label: 'Queen', glyph: '♕' },
  { code: 'r', label: 'Rook', glyph: '♖' },
  { code: 'b', label: 'Bishop', glyph: '♗' },
  { code: 'n', label: 'Knight', glyph: '♘' }
];

function squareToIndex(sq) {
  const fileIdx = FILES.indexOf(sq[0]);
  const rankIdx = RANKS.indexOf(sq[1]);
  if (fileIdx < 0 || rankIdx < 0) return -1;
  return rankIdx * 8 + fileIdx;
}

function indexToSquare(idx) {
  const row = Math.floor(idx / 8);
  const col = idx % 8;
  return `${FILES[col]}${RANKS[row]}`;
}

export function createPieceSvg(color, type) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', `chess-piece piece-${color} piece-type-${type}`);
  svg.setAttribute('aria-hidden', 'true');

  const addShape = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    svg.appendChild(el);
    return el;
  };

  if (type === 'p') {
    // Collared pawn soldier
    addShape('path', {
      d: 'M 14 38 C 14.5 30 18.5 26.5 24 26.5 C 29.5 26.5 33.5 30 34 38 Z'
    });
    addShape('rect', { x: 17, y: 23.5, width: 14, height: 3.5, rx: 1.75 });
    addShape('circle', { cx: 24, cy: 16.5, r: 6.8 });
    addShape('rect', { x: 11, y: 37.5, width: 26, height: 4, rx: 2 });
  } else if (type === 'r') {
    // Tapered castle tower with 3 merlons
    addShape('path', {
      d: 'M 12 11 H 17 V 15 H 21.5 V 11 H 26.5 V 15 H 31 V 11 H 36 V 19 L 33 21 L 34 38 H 14 L 15 21 L 12 19 Z'
    });
    addShape('line', { x1: 15, y1: 21.5, x2: 33, y2: 21.5, class: 'chess-detail' });
    addShape('rect', { x: 11, y: 37.5, width: 26, height: 4, rx: 2 });
  } else if (type === 'n') {
    // Expressive horse head profile with ear, snout, and mane
    addShape('path', {
      d: 'M 14 38 L 15.5 28.5 C 16 24 19.5 21 21 18.5 L 18 15 L 22.5 13.5 L 25 8.5 L 28.5 13.5 C 33.5 15 36.5 19.5 35.5 24.5 C 34.8 27.5 31.5 29 29 29.5 L 32.5 38 Z'
    });
    addShape('path', {
      d: 'M 28.5 14.5 C 31.5 17 32.5 21 31.5 25.5',
      class: 'chess-detail'
    });
    addShape('circle', { cx: 24.5, cy: 16.5, r: 1.5, class: 'chess-eye' });
    addShape('rect', { x: 11, y: 37.5, width: 26, height: 4, rx: 2 });
  } else if (type === 'b') {
    // Pointed bishop mitre with diagonal cleft
    addShape('circle', { cx: 24, cy: 8.5, r: 2.6 });
    addShape('path', {
      d: 'M 24 11.5 C 16.5 16.5 15 24.5 17.5 32.5 L 14 38 H 34 L 30.5 32.5 C 33 24.5 31.5 16.5 24 11.5 Z'
    });
    addShape('line', { x1: 20.5, y1: 20, x2: 27.5, y2: 25.5, class: 'chess-detail' });
    addShape('rect', { x: 11, y: 37.5, width: 26, height: 4, rx: 2 });
  } else if (type === 'q') {
    // Crowned queen with 5-point coronet
    addShape('path', {
      d: 'M 13 37.5 L 10.5 16.5 L 17.5 24 L 24 11 L 30.5 24 L 37.5 16.5 L 35 37.5 Z'
    });
    addShape('circle', { cx: 24, cy: 9.5, r: 2.1 });
    addShape('circle', { cx: 10.5, cy: 15, r: 1.7 });
    addShape('circle', { cx: 37.5, cy: 15, r: 1.7 });
    addShape('line', { x1: 14, y1: 33.5, x2: 34, y2: 33.5, class: 'chess-detail' });
    addShape('rect', { x: 11, y: 37.5, width: 26, height: 4, rx: 2 });
  } else if (type === 'k') {
    // Tall king with cross finial and sturdy robe
    addShape('rect', { x: 22.3, y: 5.5, width: 3.4, height: 9, rx: 1 });
    addShape('rect', { x: 19, y: 8.5, width: 10, height: 3.2, rx: 1 });
    addShape('path', {
      d: 'M 13.5 37.5 C 13 27 16.5 18 24 18 C 31.5 18 35 27 34.5 37.5 Z'
    });
    addShape('line', { x1: 15, y1: 33.5, x2: 33, y2: 33.5, class: 'chess-detail' });
    addShape('rect', { x: 11, y: 37.5, width: 26, height: 4, rx: 2 });
  }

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

  if (
    game.isDraw() ||
    game.isStalemate() ||
    game.isThreefoldRepetition() ||
    game.isInsufficientMaterial()
  ) {
    return {
      winner: 'draw',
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
      winLine: winSquares
    };
  },

  render(containerEl, board, mySeat, canAct, onMove, opts = {}) {
    containerEl.classList.remove('board-ttt', 'board-c4');
    containerEl.dataset.engine = containerEl.dataset.engine || '';
    containerEl.classList.add('board-chess');

    if (!ChessEngine._ui) {
      ChessEngine._ui = {
        selectedSquare: null,
        legalMoves: [],
        pendingPromo: null
      };
    }

    if (!canAct) {
      ChessEngine._ui.selectedSquare = null;
      ChessEngine._ui.legalMoves = [];
      ChessEngine._ui.pendingPromo = null;
    }

    const game = new Chess(board.fen);
    const flipped = mySeat === 1;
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

      // Tap elsewhere to deselect
      ChessEngine._ui.selectedSquare = null;
      ChessEngine._ui.legalMoves = [];
      renderSquares();
    };

    // The square buttons are created once and reused, so they call whatever handler the latest
    // render installed (with the current position, seat and onMove).
    ChessEngine._ui.handler = handleSquareClick;

    const renderSquares = () => {
      const currentLegal = new Set(ChessEngine._ui.legalMoves.map(m => m.to));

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

        const isLegalTarget = currentLegal.has(sq);
        const isCaptureTarget = isLegalTarget && Boolean(piece);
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

      // Render or remove inline promotion bar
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
          pBtn.textContent = p.glyph;
          pBtn.title = `Promote to ${p.label}`;
          pBtn.setAttribute('aria-label', `Promote to ${p.label}`);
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