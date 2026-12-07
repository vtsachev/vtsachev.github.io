// Connect Four ("The Captain's Mistress") for /play/ — Designed after a 19th-century Jaques of London
// upright Cuban Mahogany & brass-trimmed drop-cabinet with billiard-baize backing and lathe-turned
// Vermilion-Stained Boxwood (Seat 0) & Golden English Satinwood (Seat 1) counters.

const COLS = 7;
const ROWS = 6;
const AXES = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1]
];

const SVG_NS = 'http://www.w3.org/2000/svg';
const SPRITE_ID = 'jaques-c4-sprite';

function ensureC4Sprite() {
  if (typeof document === 'undefined' || document.getElementById(SPRITE_ID)) return;
  const host = document.createElementNS(SVG_NS, 'svg');
  host.id = SPRITE_ID;
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('width', '0');
  host.setAttribute('height', '0');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';

  host.innerHTML =
    '<defs>' +
    // Seat 0: Cochineal / Vermilion-Stained Turned Boxwood Counter
    '<radialGradient id="c4-wood-0" cx="34%" cy="30%" r="68%">' +
    '<stop offset="0%" stop-color="#ff988a"/>' +
    '<stop offset="32%" stop-color="#d63b2b"/>' +
    '<stop offset="76%" stop-color="#8f1d13"/>' +
    '<stop offset="100%" stop-color="#4f0d07"/>' +
    '</radialGradient>' +
    '<linearGradient id="c4-dish-0" x1="20%" y1="18%" x2="82%" y2="84%">' +
    '<stop offset="0%" stop-color="#6b140d"/>' +
    '<stop offset="50%" stop-color="#b82c1e"/>' +
    '<stop offset="100%" stop-color="#f27263"/>' +
    '</linearGradient>' +
    // Seat 1: Golden English Satinwood Turned Counter
    '<radialGradient id="c4-wood-1" cx="34%" cy="30%" r="68%">' +
    '<stop offset="0%" stop-color="#fffdf2"/>' +
    '<stop offset="35%" stop-color="#f5cd6e"/>' +
    '<stop offset="78%" stop-color="#bd8728"/>' +
    '<stop offset="100%" stop-color="#78500d"/>' +
    '</radialGradient>' +
    '<linearGradient id="c4-dish-1" x1="20%" y1="18%" x2="82%" y2="84%">' +
    '<stop offset="0%" stop-color="#8f6114"/>' +
    '<stop offset="50%" stop-color="#e5b652"/>' +
    '<stop offset="100%" stop-color="#fff6d6"/>' +
    '</linearGradient>' +
    // Shared Spun-Brass Center Medallion
    '<linearGradient id="c4-brass" x1="15%" y1="12%" x2="85%" y2="88%">' +
    '<stop offset="0%" stop-color="#fff5cf"/>' +
    '<stop offset="48%" stop-color="#d8af56"/>' +
    '<stop offset="100%" stop-color="#7d5918"/>' +
    '</linearGradient>' +
    // Symbol 0: Turned Vermilion Disc
    '<symbol id="c4-counter-0" viewBox="0 0 64 64">' +
    '<circle cx="32" cy="32" r="29.5" fill="url(#c4-wood-0)" stroke="#3b0904" stroke-width="1.8"/>' +
    '<circle cx="32" cy="32" r="23.2" fill="none" stroke="#ffbfb5" stroke-width="1" opacity="0.38"/>' +
    '<circle cx="32" cy="32" r="18.5" fill="url(#c4-dish-0)" stroke="#5c1009" stroke-width="1.3"/>' +
    '<circle cx="32" cy="32" r="11.5" fill="none" stroke="#f5a195" stroke-width="1" opacity="0.42"/>' +
    '<circle cx="32" cy="32" r="5.4" fill="url(#c4-brass)" stroke="#4d1109" stroke-width="1.1"/>' +
    '<path d="M15.5 18.5A21.5 21.5 0 0 1 45.5 14" fill="none" stroke="#ffd9d2" stroke-width="1.8" stroke-linecap="round" opacity="0.62"/>' +
    '</symbol>' +
    // Symbol 1: Turned Satinwood Gold Disc
    '<symbol id="c4-counter-1" viewBox="0 0 64 64">' +
    '<circle cx="32" cy="32" r="29.5" fill="url(#c4-wood-1)" stroke="#422a06" stroke-width="1.8"/>' +
    '<circle cx="32" cy="32" r="23.2" fill="none" stroke="#7d5310" stroke-width="1.1" opacity="0.45"/>' +
    '<circle cx="32" cy="32" r="18.5" fill="url(#c4-dish-1)" stroke="#8c5e14" stroke-width="1.3"/>' +
    '<circle cx="32" cy="32" r="11.5" fill="none" stroke="#9e6d1b" stroke-width="1.1" opacity="0.52"/>' +
    '<circle cx="32" cy="32" r="5.4" fill="#2a1d10" stroke="url(#c4-brass)" stroke-width="1.4"/>' +
    '<path d="M15.5 18.5A21.5 21.5 0 0 1 45.5 14" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" opacity="0.78"/>' +
    '</symbol>' +
    '</defs>';

  (document.body || document.documentElement).appendChild(host);
}

function createCounterSvg(seat) {
  ensureC4Sprite();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', 'c4-counter-svg');
  svg.setAttribute('aria-hidden', 'true');

  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#c4-counter-${seat}`);
  svg.appendChild(use);
  return svg;
}

function collectAxis(cells, row, col, dRow, dCol, seat) {
  const line = [row * COLS + col];

  for (const sign of [-1, 1]) {
    let r = row + dRow * sign;
    let c = col + dCol * sign;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && cells[r * COLS + c] === seat) {
      if (sign === -1) {
        line.unshift(r * COLS + c);
      } else {
        line.push(r * COLS + c);
      }
      r += dRow * sign;
      c += dCol * sign;
    }
  }

  return line;
}

function findLandingRow(cells, col) {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (cells[r * COLS + col] === null) return r;
  }
  return -1;
}

export const Connect4 = {
  id: 'connect4',
  name: 'Connect Four',
  seatLabels: ['Crimson', 'Satinwood'],
  seatBadges: ['◉', '◎'],

  // Checks a board received from the other device (or a pasted backup) before it is saved or drawn.
  isValidBoard(b) {
    if (!b || typeof b !== 'object' || !Array.isArray(b.cells) || b.cells.length !== ROWS * COLS) return false;
    if (!b.cells.every(c => c === null || c === 0 || c === 1)) return false;
    if (b.turn !== 0 && b.turn !== 1) return false;
    if (b.winner !== null && b.winner !== 0 && b.winner !== 1 && b.winner !== 'draw') return false;
    if (b.winLine != null && !(Array.isArray(b.winLine) && b.winLine.every(i => Number.isInteger(i) && i >= 0 && i < ROWS * COLS))) return false;
    return true;
  },

  initialState(startingSeat = 0) {
    return {
      cells: Array(ROWS * COLS).fill(null),
      turn: startingSeat,
      winner: null,
      winLine: null,
      lastMove: null
    };
  },

  makeMove(board, colIndex, seat) {
    if (board.winner !== null || board.turn !== seat) return null;
    if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= COLS) return null;

    const targetRow = findLandingRow(board.cells, colIndex);
    if (targetRow < 0) return null;

    const cells = [...board.cells];
    const placedIdx = targetRow * COLS + colIndex;
    cells[placedIdx] = seat;

    let winner = null;
    let winLine = null;

    for (const [dRow, dCol] of AXES) {
      const line = collectAxis(cells, targetRow, colIndex, dRow, dCol, seat);
      if (line.length >= 4) {
        winner = seat;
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
      lastMove: placedIdx
    };
  },

  render(containerEl, board, _mySeat, canAct, onMove, opts = {}) {
    containerEl.classList.remove('board-ttt', 'board-chess', 'board-bg');
    containerEl.classList.add('board-c4');

    if (containerEl.children.length !== ROWS * COLS || containerEl.dataset.engine !== 'connect4') {
      containerEl.dataset.engine = 'connect4';
      containerEl.innerHTML = '';

      const clearColHover = () => {
        for (const child of containerEl.children) {
          child.classList.remove('col-hover');
        }
      };

      for (let i = 0; i < ROWS * COLS; i++) {
        const col = i % COLS;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'c4-cell';
        btn.dataset.col = String(col);
        btn.dataset.renderedVal = '';

        const disc = document.createElement('span');
        disc.className = 'c4-disc';
        btn.appendChild(disc);

        btn.addEventListener('click', () => onMove(col));
        btn.addEventListener('pointerenter', e => {
          if (e.pointerType !== 'mouse' || btn.disabled) return;
          clearColHover();
          const landingRow = findLandingRow(Connect4._latestCells || [], col);
          if (landingRow >= 0) {
            containerEl.children[landingRow * COLS + col]?.classList.add('col-hover');
          }
        });
        btn.addEventListener('pointerleave', clearColHover);

        containerEl.appendChild(btn);
      }
    }

    Connect4._latestCells = board.cells;
    const winLine = board.winLine || [];
    const buttons = containerEl.children;

    for (let i = 0; i < ROWS * COLS; i++) {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const val = board.cells[i];
      const strVal = val === null ? '' : String(val);
      const columnHasSpace = board.cells[col] === null;
      const btn = buttons[i];
      const discEl = btn.firstElementChild;
      const winIdx = winLine.indexOf(i);
      const isJustDropped = Boolean(opts.animateLast && board.lastMove === i && val !== null);

      if (btn.dataset.renderedVal !== strVal) {
        btn.dataset.renderedVal = strVal;
        discEl.innerHTML = '';
        if (val === 0 || val === 1) {
          discEl.appendChild(createCounterSvg(val));
        }
      }

      if (!canAct || val !== null) {
        btn.classList.remove('col-hover');
      }

      btn.classList.toggle('seat-0', val === 0);
      btn.classList.toggle('seat-1', val === 1);
      btn.classList.toggle('last-move', board.lastMove === i);
      btn.classList.toggle('win-cell', winIdx !== -1);

      if (isJustDropped) {
        btn.style.setProperty('--drop-rows', String(row + 1));
        // Retrigger drop animation cleanly when cell updates
        btn.classList.remove('just-dropped');
        void btn.offsetWidth;
        btn.classList.add('just-dropped');
      } else if (board.lastMove !== i) {
        btn.classList.remove('just-dropped');
        btn.style.removeProperty('--drop-rows');
      }

      if (winIdx !== -1) {
        btn.style.setProperty('--win-idx', String(winIdx));
      } else {
        btn.style.removeProperty('--win-idx');
      }

      btn.disabled = !canAct || !columnHasSpace;
      btn.setAttribute(
        'aria-label',
        `Column ${col + 1}, Row ${row + 1}${
          val === 0 ? ', Crimson' : val === 1 ? ', Satinwood' : ', empty'
        }`
      );
    }
  }
};
