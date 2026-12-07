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

function createMarkSvg(seat) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', 'ttt-mark');
  svg.setAttribute('aria-hidden', 'true');

  if (seat === 0) {
    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M 14 14 L 50 50');
    p1.setAttribute('class', 'ttt-stroke stroke-1');

    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M 50 14 L 14 50');
    p2.setAttribute('class', 'ttt-stroke stroke-2');

    svg.append(p1, p2);
  } else {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '32');
    circle.setAttribute('cy', '32');
    circle.setAttribute('r', '20');
    circle.setAttribute('class', 'ttt-stroke stroke-1');
    svg.appendChild(circle);
  }

  return svg;
}

export const TicTacToe = {
  id: 'tictactoe',
  name: 'Tic-Tac-Toe',
  seatLabels: ['X', 'O'],
  seatBadges: ['X', 'O'],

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
          val === 0 ? ', X' : val === 1 ? ', O' : ', empty'
        }`
      );
    }
  }
};
