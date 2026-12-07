// Tic-Tac-Toe ("Noughts & Crosses") for /play/ — Designed after a 19th-century Jaques of London
// inlaid Cuban Mahogany, brass-lattice, and billiard-green baize travel parlor board with
// mortised English Boxwood Crosses (brass center pin) and Ceylon Ebony & Brass Nought rings.

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6]
];

const SVG_NS = 'http://www.w3.org/2000/svg';
const SPRITE_ID = 'jaques-ttt-sprite';

function ensureTttSprite() {
  if (typeof document === 'undefined' || document.getElementById(SPRITE_ID)) return;
  const host = document.createElementNS(SVG_NS, 'svg');
  host.id = SPRITE_ID;
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('width', '0');
  host.setAttribute('height', '0');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';

  host.innerHTML =
    '<defs>' +
    // Vermilion-kissed English Boxwood gradient for Seat 0 Cross
    '<linearGradient id="ttt-wood-x1" x1="12%" y1="12%" x2="88%" y2="88%">' +
    '<stop offset="0%" stop-color="#f7dfc0"/>' +
    '<stop offset="28%" stop-color="#d9533f"/>' +
    '<stop offset="65%" stop-color="#a52a1e"/>' +
    '<stop offset="100%" stop-color="#6b170f"/>' +
    '</linearGradient>' +
    '<linearGradient id="ttt-wood-x2" x1="88%" y1="12%" x2="12%" y2="88%">' +
    '<stop offset="0%" stop-color="#f5d5b0"/>' +
    '<stop offset="30%" stop-color="#cc4433"/>' +
    '<stop offset="68%" stop-color="#962318"/>' +
    '<stop offset="100%" stop-color="#5e130c"/>' +
    '</linearGradient>' +
    // Turned Golden Satinwood & Brass gradient for Seat 1 Nought
    '<radialGradient id="ttt-wood-o" cx="34%" cy="30%" r="70%">' +
    '<stop offset="0%" stop-color="#fff9e8"/>' +
    '<stop offset="40%" stop-color="#f0cf88"/>' +
    '<stop offset="78%" stop-color="#bd8c3c"/>' +
    '<stop offset="100%" stop-color="#7a5318"/>' +
    '</radialGradient>' +
    '<linearGradient id="ttt-brass" x1="15%" y1="10%" x2="85%" y2="90%">' +
    '<stop offset="0%" stop-color="#fff4cc"/>' +
    '<stop offset="45%" stop-color="#dfb860"/>' +
    '<stop offset="100%" stop-color="#8c6520"/>' +
    '</linearGradient>' +
    // Seat 0: Mortised Crimson-Boxwood Cross with Brass Rivet
    '<symbol id="ttt-mark-0" viewBox="0 0 64 64">' +
    '<g transform="rotate(45 32 32)">' +
    '<rect x="26.2" y="7" width="11.6" height="50" rx="4.2" fill="url(#ttt-wood-x2)" stroke="#380c07" stroke-width="1.6"/>' +
    '<line x1="30" y1="11" x2="30" y2="53" stroke="#ffd8c8" stroke-width="1.1" stroke-linecap="round" opacity="0.45"/>' +
    '</g>' +
    '<g transform="rotate(-45 32 32)">' +
    '<rect x="26.2" y="7" width="11.6" height="50" rx="4.2" fill="url(#ttt-wood-x1)" stroke="#380c07" stroke-width="1.6"/>' +
    '<line x1="30" y1="11" x2="30" y2="53" stroke="#ffe2d6" stroke-width="1.2" stroke-linecap="round" opacity="0.55"/>' +
    '</g>' +
    '<circle cx="32" cy="32" r="5.2" fill="url(#ttt-brass)" stroke="#4a300a" stroke-width="1.2"/>' +
    '<circle cx="32" cy="32" r="2.1" fill="#6e4b16" opacity="0.7"/>' +
    '</symbol>' +
    // Seat 1: Lathe-Turned Satinwood & Spun-Brass Nought Ring
    '<symbol id="ttt-mark-1" viewBox="0 0 64 64">' +
    '<path fill-rule="evenodd" d="M32 8A24 24 0 1 1 31.99 8ZM32 18.8A13.2 13.2 0 1 0 32.01 18.8Z" fill="url(#ttt-wood-o)" stroke="#3f280b" stroke-width="1.7"/>' +
    '<circle cx="32" cy="32" r="18.6" fill="none" stroke="url(#ttt-brass)" stroke-width="1.5" opacity="0.85"/>' +
    '<path d="M17.5 18.5A20 20 0 0 1 44 14.5" fill="none" stroke="#fffdf5" stroke-width="1.7" stroke-linecap="round" opacity="0.72"/>' +
    '</symbol>' +
    '</defs>';

  (document.body || document.documentElement).appendChild(host);
}

function createMarkSvg(seat) {
  ensureTttSprite();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', `ttt-mark ttt-mark-${seat}`);
  svg.setAttribute('aria-hidden', 'true');

  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#ttt-mark-${seat}`);
  svg.appendChild(use);
  return svg;
}

export const TicTacToe = {
  id: 'tictactoe',
  name: 'Tic-Tac-Toe',
  seatLabels: ['Crosses', 'Noughts'],
  seatBadges: ['✕', '◯'],

  // Checks a board received from the other device (or a pasted backup) before it is saved or drawn.
  isValidBoard(b) {
    if (!b || typeof b !== 'object' || !Array.isArray(b.cells) || b.cells.length !== 9) return false;
    if (!b.cells.every(c => c === null || c === 0 || c === 1)) return false;
    if (b.turn !== 0 && b.turn !== 1) return false;
    if (b.winner !== null && b.winner !== 0 && b.winner !== 1 && b.winner !== 'draw') return false;
    if (b.winLine != null && !(Array.isArray(b.winLine) && b.winLine.every(i => Number.isInteger(i) && i >= 0 && i < 9))) return false;
    return true;
  },

  initialState(startingSeat = 0) {
    return {
      cells: Array(9).fill(null),
      turn: startingSeat,
      winner: null,
      winLine: null,
      lastMove: null
    };
  },

  makeMove(board, cellIndex, seat) {
    if (board.winner !== null || board.turn !== seat) return null;
    if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex > 8) return null;
    if (board.cells[cellIndex] !== null) return null;

    const cells = [...board.cells];
    cells[cellIndex] = seat;

    let winner = null;
    let winLine = null;

    for (const line of WIN_LINES) {
      const [a, b, c] = line;
      if (cells[a] !== null && cells[a] === cells[b] && cells[a] === cells[c]) {
        winner = cells[a];
        winLine = line;
        break;
      }
    }

    if (winner === null && cells.every(v => v !== null)) {
      winner = 'draw';
    }

    return {
      cells,
      turn: winner === null ? 1 - seat : seat,
      winner,
      winLine,
      lastMove: cellIndex
    };
  },

  render(containerEl, board, _mySeat, canAct, onMove, opts = {}) {
    containerEl.classList.remove('board-c4', 'board-chess', 'board-bg');
    containerEl.classList.add('board-ttt');

    if (containerEl.children.length !== 9 || containerEl.dataset.engine !== 'tictactoe') {
      containerEl.dataset.engine = 'tictactoe';
      containerEl.innerHTML = '';
      for (let i = 0; i < 9; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ttt-cell';
        btn.dataset.index = String(i);
        btn.dataset.renderedVal = '';
        btn.addEventListener('click', () => onMove(i));
        containerEl.appendChild(btn);
      }
    }

    const winLine = board.winLine || [];
    const buttons = containerEl.children;

    for (let i = 0; i < 9; i++) {
      const val = board.cells[i];
      const strVal = val === null ? '' : String(val);
      const btn = buttons[i];

      if (btn.dataset.renderedVal !== strVal) {
        btn.dataset.renderedVal = strVal;
        btn.innerHTML = '';
        if (val === 0 || val === 1) {
          btn.appendChild(createMarkSvg(val));
        }
      }

      const winIdx = winLine.indexOf(i);
      const isJustPlaced = Boolean(opts.animateLast && board.lastMove === i && val !== null);

      btn.classList.toggle('seat-0', val === 0);
      btn.classList.toggle('seat-1', val === 1);
      btn.classList.toggle('last-move', board.lastMove === i && val !== null);
      btn.classList.toggle('just-placed', isJustPlaced);
      btn.classList.toggle('win-cell', winIdx !== -1);
      if (winIdx !== -1) {
        btn.style.setProperty('--win-idx', String(winIdx));
      } else {
        btn.style.removeProperty('--win-idx');
      }

      btn.disabled = !canAct || val !== null;
      btn.setAttribute(
        'aria-label',
        `Row ${Math.floor(i / 3) + 1}, Column ${(i % 3) + 1}${
          val === 0 ? ', Cross' : val === 1 ? ', Nought' : ', empty'
        }`
      );
    }
  }
};
