const COLS = 7;
const ROWS = 6;
const AXES = [
  [0, 1],  // Horizontal
  [1, 0],  // Vertical
  [1, 1],  // Diagonal down-right
  [-1, 1]  // Diagonal up-right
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

export const Connect4 = {
  id: 'connect4',
  name: 'Connect Four',
  seatLabels: ['Red', 'Yellow'],
  seatBadges: ['●', '●'],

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

    let targetRow = -1;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (board.cells[r * COLS + colIndex] === null) {
        targetRow = r;
        break;
      }
    }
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

  render(containerEl, board, _mySeat, canAct, onMove) {
    containerEl.className = 'board-c4';
    if (containerEl.children.length !== ROWS * COLS || containerEl.dataset.engine !== 'connect4') {
      containerEl.dataset.engine = 'connect4';
      containerEl.innerHTML = '';
      for (let i = 0; i < ROWS * COLS; i++) {
        const col = i % COLS;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'c4-cell';
        btn.dataset.col = String(col);
        btn.addEventListener('click', () => onMove(col));
        containerEl.appendChild(btn);
      }
    }

    const winSet = new Set(board.winLine || []);
    const buttons = containerEl.children;

    for (let i = 0; i < ROWS * COLS; i++) {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const val = board.cells[i];
      const columnHasSpace = board.cells[col] === null;
      const btn = buttons[i];

      btn.classList.toggle('seat-0', val === 0);
      btn.classList.toggle('seat-1', val === 1);
      btn.classList.toggle('last-move', board.lastMove === i);
      btn.classList.toggle('win-cell', winSet.has(i));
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