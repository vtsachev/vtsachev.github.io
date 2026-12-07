const COLS = 7;
const ROWS = 6;
const AXES = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1]
];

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
  seatLabels: ['Red', 'Yellow'],
  seatBadges: ['●', '●'],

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
      const columnHasSpace = board.cells[col] === null;
      const btn = buttons[i];
      const winIdx = winLine.indexOf(i);
      const isJustDropped = Boolean(opts.animateLast && board.lastMove === i && val !== null);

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
          val === 0 ? ', Red' : val === 1 ? ', Yellow' : ', empty'
        }`
      );
    }
  }
};
