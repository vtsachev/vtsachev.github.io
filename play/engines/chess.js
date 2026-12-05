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

function createPieceSvg(color, type) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', `chess-piece piece-${color}`);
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
    addShape('circle', { cx: 24, cy: 17, r: 7.2 });
    addShape('path', { d: 'M 14 38 C 15 29 19 25 24 25 C 29 25 33 29 34 38 Z' });
    addShape('rect', { x: 11, y: 37, width: 26, height: 4, rx: 2 });
  } else if (type === 'r') {
    addShape('rect', { x: 13, y: 12, width: 22, height: 6, rx: 1.5 });
    addShape('rect', { x: 15, y: 18, width: 18, height: 19, rx: 1.5 });
    addShape('rect', { x: 11, y: 37, width: 26, height: 4, rx: 2 });
  } else if (type === 'n') {
    addShape('path', {
      d: 'M 15 37 L 16 25 C 16 18 22 12 30 11 L 34 15 L 31 20 L 36 24 L 32 28 L 32 37 Z'
    });
    addShape('rect', { x: 12, y: 37, width: 24, height: 4, rx: 2 });
  } else if (type === 'b') {
    addShape('circle', { cx: 24, cy: 10, r: 3 });
    addShape('path', {
      d: 'M 24 14 C 16 19 15 28 18 37 L 30 37 C 33 28 32 19 24 14 Z'
    });
    addShape('rect', { x: 12, y: 37, width: 24, height: 4, rx: 2 });
  } else if (type === 'q') {
    addShape('path', {
      d: 'M 12 36 L 10 16 L 18 24 L 24 12 L 30 24 L 38 16 L 36 36 Z'
    });
    addShape('rect', { x: 11, y: 36, width: 26, height: 5, rx: 2 });
  } else if (type === 'k') {
    addShape('rect', { x: 22, y: 7, width: 4, height: 10, rx: 1 });
    addShape('rect', { x: 18.5, y: 10.5, width: 11, height: 4, rx: 1 });
    addShape('path', {
      d: 'M 15 37 C 14 27 17 19 24 19 C 31 19 34 27 33 37 Z'
    });
    addShape('rect', { x: 11, y: 37, width: 26, height: 4, rx: 2 });
  }

  return svg;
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
      lastMove: { from: applied.from, to: applied.to },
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