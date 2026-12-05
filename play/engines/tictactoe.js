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

export const TicTacToe = {
  id: 'tictactoe',
  name: 'Tic-Tac-Toe',
  seatLabels: ['X', 'O'],
  seatBadges: ['X', 'O'],

  initialState(startingSeat = 0) {
    return {
      cells: Array(9).fill(null),
      turn: startingSeat,
      winner: null,
      winLine: null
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
      winLine
    };
  },

  render(containerEl, board, _mySeat, canAct, onMove) {
    containerEl.className = 'board-ttt';
    if (containerEl.children.length !== 9 || containerEl.dataset.engine !== 'tictactoe') {
      containerEl.dataset.engine = 'tictactoe';
      containerEl.innerHTML = '';
      for (let i = 0; i < 9; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ttt-cell';
        btn.dataset.index = String(i);
        btn.addEventListener('click', () => onMove(i));
        containerEl.appendChild(btn);
      }
    }

    const winSet = new Set(board.winLine || []);
    const buttons = containerEl.children;

    for (let i = 0; i < 9; i++) {
      const val = board.cells[i];
      const btn = buttons[i];
      btn.textContent = val === 0 ? 'X' : val === 1 ? 'O' : '';
      btn.classList.toggle('seat-0', val === 0);
      btn.classList.toggle('seat-1', val === 1);
      btn.classList.toggle('win-cell', winSet.has(i));
      btn.disabled = !canAct || val !== null;
      btn.setAttribute(
        'aria-label',
        `Row ${Math.floor(i / 3) + 1}, Column ${(i % 3) + 1}${
          val === 0 ? ', X' : val === 1 ? ', O' : ', empty'
        }`
      );
    }
  }
};