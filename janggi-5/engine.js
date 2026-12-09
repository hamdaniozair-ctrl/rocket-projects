/*
 * Janggi 5 — rules engine (no DOM code in here).
 *
 * The full rules are in RULES.md next to this file. In short:
 *   - 5×5 board, squares named like chess (A1 bottom-left, E5 top-right).
 *   - Each side has a King and three Pawns. White starts on rank 1, Black on rank 5.
 *   - Each side holds the same five movement cards and secretly arranges them
 *     in an order. You must play your cards in that order; the card decides how
 *     a piece moves, you decide which piece moves.
 *   - The opponent can always see your next card (it is face up).
 *   - After the last card of a cycle you rearrange all five. The player who goes
 *     second only plays four cards in their first cycle (the 5th sits out).
 *   - Win by capturing the enemy King, or by moving your King onto the enemy
 *     King's starting square. Draw once each side has made 20 moves.
 *
 * How the code is laid out:
 *   - The board is an array of 25 numbers. Square index = rank * 5 + file,
 *     so A1 = 0, E1 = 4, A2 = 5, C3 = 12, E5 = 24.
 *   - Pieces: 0 empty, +1 White Pawn, +2 White King, -1 Black Pawn, -2 Black King.
 *   - Players: 0 = White, 1 = Black.
 *   - Cards: 0 Mouse, 1 Horse, 2 Baboon, 3 Elephant, 4 Giraffe.
 *   - A game state is a plain object. Every function returns a new state and
 *     never changes the one it was given, so states can be kept and compared.
 *
 * The same file runs in the browser (window.Janggi5), in jsc for the tests,
 * and in the strategy solver, so there is only one copy of the rules.
 */
(function (root) {
  'use strict';

  const SIZE = 5;
  const SQUARES = SIZE * SIZE;

  const WHITE = 0;
  const BLACK = 1;
  const PLAYER_NAMES = ['White', 'Black'];

  const EMPTY = 0;
  const PAWN = 1;
  const KING = 2;

  const MOUSE = 0;
  const HORSE = 1;
  const BABOON = 2;
  const ELEPHANT = 3;
  const GIRAFFE = 4;
  const CARD_NAMES = ['Mouse', 'Horse', 'Baboon', 'Elephant', 'Giraffe'];
  const CARD_COUNT = 5;

  const DEFAULT_MAX_MOVES_EACH = 20;

  // Reaching this square with your King wins: it is where the enemy King starts.
  const KING_START = [sq('C1'), sq('C5')];

  /* ---------- squares ---------- */

  function sq(name) {
    if (typeof name !== 'string' || name.length !== 2) throw new Error('Bad square: ' + name);
    const file = name.toUpperCase().charCodeAt(0) - 65;
    const rank = name.charCodeAt(1) - 49;
    if (file < 0 || file >= SIZE || rank < 0 || rank >= SIZE) throw new Error('Bad square: ' + name);
    return rank * SIZE + file;
  }

  function squareName(i) {
    return String.fromCharCode(65 + (i % SIZE)) + String(Math.floor(i / SIZE) + 1);
  }

  function onBoard(file, rank) {
    return file >= 0 && file < SIZE && rank >= 0 && rank < SIZE;
  }

  /* ---------- movement tables (built once) ---------- */

  const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ALL_EIGHT = ORTHOGONAL.concat(DIAGONAL);
  const L_SHAPES = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

  // For cards that are never blocked (Mouse, Horse, Baboon, Giraffe), the
  // squares a piece could land on from each square.
  function jumpTable(offsets) {
    const table = [];
    for (let i = 0; i < SQUARES; i++) {
      const f = i % SIZE;
      const r = Math.floor(i / SIZE);
      const list = [];
      for (const [df, dr] of offsets) {
        if (onBoard(f + df, r + dr)) list.push((r + dr) * SIZE + (f + df));
      }
      table.push(list);
    }
    return table;
  }

  const JUMPS = [];
  JUMPS[MOUSE] = jumpTable(ORTHOGONAL);
  JUMPS[HORSE] = jumpTable(L_SHAPES);
  JUMPS[BABOON] = jumpTable(ALL_EIGHT);
  JUMPS[GIRAFFE] = jumpTable(ORTHOGONAL.map(([df, dr]) => [2 * df, 2 * dr]));

  // Elephant slides diagonally and can be blocked, so for each square store
  // each diagonal as [first square, second square or -1].
  const ELEPHANT_RAYS = [];
  for (let i = 0; i < SQUARES; i++) {
    const f = i % SIZE;
    const r = Math.floor(i / SIZE);
    const rays = [];
    for (const [df, dr] of DIAGONAL) {
      if (!onBoard(f + df, r + dr)) continue;
      const one = (r + dr) * SIZE + (f + df);
      const two = onBoard(f + 2 * df, r + 2 * dr) ? (r + 2 * dr) * SIZE + (f + 2 * df) : -1;
      rays.push([one, two]);
    }
    ELEPHANT_RAYS.push(rays);
  }

  /* ---------- pieces ---------- */

  function ownerOf(piece) {
    if (piece > 0) return WHITE;
    if (piece < 0) return BLACK;
    return -1;
  }

  function makePiece(player, kind) {
    return player === WHITE ? kind : -kind;
  }

  /* ---------- creating games ---------- */

  function standardBoard() {
    const board = new Array(SQUARES).fill(EMPTY);
    board[sq('C1')] = makePiece(WHITE, KING);
    board[sq('B1')] = makePiece(WHITE, PAWN);
    board[sq('C2')] = makePiece(WHITE, PAWN);
    board[sq('D1')] = makePiece(WHITE, PAWN);
    board[sq('C5')] = makePiece(BLACK, KING);
    board[sq('B5')] = makePiece(BLACK, PAWN);
    board[sq('C4')] = makePiece(BLACK, PAWN);
    board[sq('D5')] = makePiece(BLACK, PAWN);
    return board;
  }

  /**
   * Start a new game. The coin toss has already happened: `first` is the
   * player who moves first (White by default). Both players then arrange
   * their cards with arrange() before anyone moves.
   */
  function newGame(options) {
    const opts = options || {};
    const first = opts.first === undefined ? WHITE : opts.first;
    if (first !== WHITE && first !== BLACK) throw new Error('first must be 0 (White) or 1 (Black)');
    const second = 1 - first;
    const hands = [null, null];
    hands[first] = { order: null, index: 0, length: CARD_COUNT, cycle: 0 };
    hands[second] = { order: null, index: 0, length: CARD_COUNT - 1, cycle: 0 };
    return {
      board: standardBoard(),
      toMove: first,
      first: first,
      hands: hands,
      moves: [0, 0],
      ply: 0,
      maxMovesEach: opts.maxMovesEach || DEFAULT_MAX_MOVES_EACH,
      result: null,
      lastMove: null,
    };
  }

  /**
   * Build any position, mainly for tests and analysis.
   *   pieces: { A1: 'K', B2: 'P', C5: 'k', D4: 'p' }  (upper case White, lower case Black)
   *   orders: [whiteOrder, blackOrder]  each an array of 5 card numbers, or null if that
   *           player still has to arrange
   *   index, length, moves, toMove, first, maxMovesEach, ply: optional overrides
   */
  function customGame(spec) {
    const board = new Array(SQUARES).fill(EMPTY);
    for (const name of Object.keys(spec.pieces)) {
      const code = spec.pieces[name];
      const kind = code.toUpperCase() === 'K' ? KING : code.toUpperCase() === 'P' ? PAWN : 0;
      if (!kind) throw new Error('Bad piece code: ' + code);
      board[sq(name)] = makePiece(code === code.toUpperCase() ? WHITE : BLACK, kind);
    }
    const orders = spec.orders || [null, null];
    const index = spec.index || [0, 0];
    const length = spec.length || [CARD_COUNT, CARD_COUNT];
    const hands = [0, 1].map((p) => {
      if (orders[p]) checkOrder(orders[p]);
      return { order: orders[p] ? orders[p].slice() : null, index: index[p], length: length[p], cycle: 0 };
    });
    const moves = spec.moves || [0, 0];
    return {
      board: board,
      toMove: spec.toMove === undefined ? WHITE : spec.toMove,
      first: spec.first === undefined ? WHITE : spec.first,
      hands: hands,
      moves: moves.slice(),
      ply: spec.ply === undefined ? moves[0] + moves[1] : spec.ply,
      maxMovesEach: spec.maxMovesEach || DEFAULT_MAX_MOVES_EACH,
      result: null,
      lastMove: null,
    };
  }

  function cloneState(s) {
    return {
      board: s.board.slice(),
      toMove: s.toMove,
      first: s.first,
      hands: s.hands.map((h) => ({ order: h.order ? h.order.slice() : null, index: h.index, length: h.length, cycle: h.cycle })),
      moves: s.moves.slice(),
      ply: s.ply,
      maxMovesEach: s.maxMovesEach,
      result: s.result,
      lastMove: s.lastMove,
    };
  }

  /* ---------- phases ---------- */

  /** 'over', 'arrange' (someone must arrange their cards) or 'move'. */
  function phase(s) {
    if (s.result) return 'over';
    if (s.hands[0].order === null || s.hands[1].order === null) return 'arrange';
    return 'move';
  }

  /** Players who still have to arrange their cards right now. */
  function needsArrangement(s) {
    if (s.result) return [];
    return [WHITE, BLACK].filter((p) => s.hands[p].order === null);
  }

  /** The card the player must play next, or null while they are arranging. */
  function nextCard(s, player) {
    const h = s.hands[player];
    return h.order === null ? null : h.order[h.index];
  }

  /* ---------- arranging cards ---------- */

  function checkOrder(order) {
    if (!Array.isArray(order) || order.length !== CARD_COUNT) throw new Error('An order must list all 5 cards');
    const seen = new Array(CARD_COUNT).fill(false);
    for (const c of order) {
      if (!Number.isInteger(c) || c < 0 || c >= CARD_COUNT || seen[c]) throw new Error('An order must use each card exactly once');
      seen[c] = true;
    }
  }

  /**
   * The player lays their five cards face down in `order` and flips the first.
   * For the second player's first cycle, only the first four are played.
   */
  function arrange(s, player, order) {
    if (s.result) throw new Error('The game is over');
    if (s.hands[player].order !== null) throw new Error(PLAYER_NAMES[player] + ' does not need to arrange cards now');
    checkOrder(order);
    const next = cloneState(s);
    next.hands[player].order = order.slice();
    next.hands[player].index = 0;
    return next;
  }

  /* ---------- moves ---------- */

  /** Squares a piece on `from` can reach with `card` (empty or enemy-occupied). */
  function pieceDestinations(board, from, card) {
    const me = ownerOf(board[from]);
    const out = [];
    if (card === ELEPHANT) {
      for (const [one, two] of ELEPHANT_RAYS[from]) {
        const first = board[one];
        if (first !== EMPTY) {
          if (ownerOf(first) !== me) out.push(one); // capture, and the Elephant stops here
          continue;
        }
        out.push(one);
        if (two >= 0 && ownerOf(board[two]) !== me) out.push(two);
      }
      return out;
    }
    const targets = JUMPS[card][from];
    for (let i = 0; i < targets.length; i++) {
      if (ownerOf(board[targets[i]]) !== me) out.push(targets[i]);
    }
    return out;
  }

  /**
   * Every legal move for the player to move. A move is { card, from, to }.
   * If no piece can use the card, the only legal move is a skip: { card, from: -1, to: -1 }.
   */
  function legalMoves(s) {
    if (phase(s) !== 'move') return [];
    const player = s.toMove;
    const card = nextCard(s, player);
    const moves = [];
    for (let from = 0; from < SQUARES; from++) {
      if (ownerOf(s.board[from]) !== player) continue;
      for (const to of pieceDestinations(s.board, from, card)) moves.push({ card: card, from: from, to: to });
    }
    if (moves.length === 0) moves.push({ card: card, from: -1, to: -1 });
    return moves;
  }

  function isSkip(move) {
    return move.from === -1;
  }

  /** Play a move and return the new state. Throws if the move is not legal. */
  function applyMove(s, move) {
    if (phase(s) !== 'move') throw new Error(s.result ? 'The game is over' : 'Cards must be arranged first');
    const player = s.toMove;
    const card = nextCard(s, player);
    if (move.card !== undefined && move.card !== card) {
      throw new Error(PLAYER_NAMES[player] + ' must play ' + CARD_NAMES[card] + ', not ' + CARD_NAMES[move.card]);
    }
    const legal = legalMoves(s);
    const found = legal.some((m) => m.from === move.from && m.to === move.to);
    if (!found) {
      if (isSkip(move)) throw new Error('A move is possible, so the turn cannot be skipped');
      throw new Error('Illegal move: ' + moveToString({ card: card, from: move.from, to: move.to }));
    }

    const next = cloneState(s);
    const played = { card: card, from: move.from, to: move.to, player: player, captured: EMPTY };

    if (!isSkip(move)) {
      const piece = next.board[move.from];
      played.captured = next.board[move.to];
      next.board[move.to] = piece;
      next.board[move.from] = EMPTY;
      if (Math.abs(played.captured) === KING) {
        next.result = { winner: player, reason: 'king-captured' };
      } else if (Math.abs(piece) === KING && move.to === KING_START[1 - player]) {
        next.result = { winner: player, reason: 'reached-start' };
      }
    }

    next.lastMove = played;
    next.moves[player] += 1;
    next.ply += 1;
    if (!next.result && next.moves[WHITE] >= next.maxMovesEach && next.moves[BLACK] >= next.maxMovesEach) {
      next.result = { winner: null, reason: 'move-limit' };
    }

    // Use up the card; after the last card of the cycle, the player rearranges.
    const hand = next.hands[player];
    hand.index += 1;
    if (hand.index >= hand.length && !next.result) {
      hand.order = null;
      hand.index = 0;
      hand.length = CARD_COUNT;
      hand.cycle += 1;
    }

    next.toMove = 1 - player;
    return next;
  }

  /* ---------- what each player can see ---------- */

  /**
   * Everything `viewer` is allowed to know. Their own order is visible; for the
   * opponent only the face-up next card, the cards already used this cycle and
   * the cards still unplayed (in an unknown order).
   */
  function viewFor(s, viewer) {
    const mine = s.hands[viewer];
    const theirs = s.hands[1 - viewer];
    // At the very start both arrange in secret, so nothing is flipped until both are done.
    const startPending = s.ply === 0 && phase(s) === 'arrange';
    let opponent;
    if (theirs.order === null || startPending) {
      opponent = { arranging: true, faceUp: null, used: [], unplayed: [0, 1, 2, 3, 4], cycleLength: theirs.length, cardsLeftThisCycle: theirs.length };
    } else {
      const used = theirs.order.slice(0, theirs.index);
      const unplayed = [0, 1, 2, 3, 4].filter((c) => used.indexOf(c) < 0);
      opponent = {
        arranging: false,
        // null once the cycle is used up: only possible when the game ended on its last card
        // (otherwise the player would be rearranging).
        faceUp: theirs.index < theirs.length ? theirs.order[theirs.index] : null,
        used: used,
        unplayed: unplayed, // includes the face-up card; in a 4-card cycle one of these is never played
        cycleLength: theirs.length,
        cardsLeftThisCycle: theirs.length - theirs.index,
      };
    }
    return {
      viewer: viewer,
      board: s.board.slice(),
      toMove: s.toMove,
      phase: phase(s),
      moves: s.moves.slice(),
      maxMovesEach: s.maxMovesEach,
      result: s.result,
      lastMove: s.lastMove,
      me: { order: mine.order ? mine.order.slice() : null, index: mine.index, cycleLength: mine.length },
      opponent: opponent,
    };
  }

  /* ---------- text helpers ---------- */

  function moveToString(m) {
    if (m.from === -1) return CARD_NAMES[m.card] + ' (no legal move, skipped)';
    return CARD_NAMES[m.card] + ' ' + squareName(m.from) + '-' + squareName(m.to);
  }

  function boardToString(board) {
    const symbol = { 0: '.', 1: 'P', 2: 'K', '-1': 'p', '-2': 'k' };
    const lines = [];
    for (let r = SIZE - 1; r >= 0; r--) {
      const row = [];
      for (let f = 0; f < SIZE; f++) row.push(symbol[board[r * SIZE + f]]);
      lines.push((r + 1) + '  ' + row.join(' '));
    }
    lines.push('   A B C D E');
    return lines.join('\n');
  }

  const api = {
    SIZE, SQUARES, WHITE, BLACK, PLAYER_NAMES,
    EMPTY, PAWN, KING,
    MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE, CARD_NAMES, CARD_COUNT,
    DEFAULT_MAX_MOVES_EACH, KING_START,
    sq, squareName, ownerOf,
    newGame, customGame, cloneState,
    phase, needsArrangement, nextCard,
    arrange, pieceDestinations, legalMoves, applyMove, isSkip,
    viewFor, moveToString, boardToString,
  };

  root.Janggi5 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
