/*
 * Rule tests for engine.js. Run with:  janggi-5/tests/run.sh
 * Each section below matches a section of RULES.md.
 */
(function () {
  'use strict';
  const CJ = globalThis.Janggi5;
  const { WHITE, BLACK, MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE } = CJ;

  let passed = 0;
  const failures = [];

  function test(name, fn) {
    try {
      fn();
      passed++;
    } catch (e) {
      failures.push(name + '\n      ' + (e && e.message ? e.message : e));
    }
  }

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assertion failed');
  }

  function eq(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
  }

  function throws(fn, pattern) {
    let threw = false;
    try {
      fn();
    } catch (e) {
      threw = true;
      if (pattern && !pattern.test(e.message)) throw new Error('wrong error: ' + e.message);
    }
    if (!threw) throw new Error('expected an error');
  }

  // Where a piece on `from` can go with `card`, as sorted square names.
  function dests(pieces, from, card) {
    const g = CJ.customGame({ pieces: pieces });
    return CJ.pieceDestinations(g.board, CJ.sq(from), card).map(CJ.squareName).sort();
  }

  function names(list) {
    return list.slice().sort();
  }

  const ORDER_A = [MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE];
  const ORDER_B = [GIRAFFE, ELEPHANT, BABOON, HORSE, MOUSE];

  function started(first) {
    let g = CJ.newGame({ first: first === undefined ? WHITE : first });
    g = CJ.arrange(g, WHITE, ORDER_A);
    g = CJ.arrange(g, BLACK, ORDER_B);
    return g;
  }

  // Play the first legal move (or a skip) — enough to move the game along.
  function playAny(g) {
    return CJ.applyMove(g, CJ.legalMoves(g)[0]);
  }

  // Play the first legal move that does not end the game, so long sequences can be checked.
  function playQuiet(g) {
    for (const m of CJ.legalMoves(g)) {
      const next = CJ.applyMove(g, m);
      if (!next.result) return next;
    }
    throw new Error('every move ends the game');
  }

  /* ================= Board and setup ================= */

  test('starting position: White K C1, P B1 C2 D1; Black k C5, p B5 C4 D5', () => {
    const g = CJ.newGame();
    eq(CJ.boardToString(g.board), [
      '5  . p k p .',
      '4  . . p . .',
      '3  . . . . .',
      '2  . . P . .',
      '1  . P K P .',
      '   A B C D E',
    ].join('\n'));
  });

  test('a new game starts with both players arranging, nobody can move yet', () => {
    const g = CJ.newGame();
    eq(CJ.phase(g), 'arrange');
    eq(CJ.needsArrangement(g), [WHITE, BLACK]);
    eq(CJ.legalMoves(g), []);
    throws(() => CJ.applyMove(g, { from: CJ.sq('C2'), to: CJ.sq('C3') }), /arranged first/);
  });

  test('still cannot move while only one player has arranged', () => {
    const g = CJ.arrange(CJ.newGame(), WHITE, ORDER_A);
    eq(CJ.phase(g), 'arrange');
    eq(CJ.needsArrangement(g), [BLACK]);
  });

  test('an arrangement must use all five cards exactly once', () => {
    const g = CJ.newGame();
    throws(() => CJ.arrange(g, WHITE, [0, 1, 2, 3]), /all 5 cards/);
    throws(() => CJ.arrange(g, WHITE, [0, 0, 1, 2, 3]), /exactly once/);
    throws(() => CJ.arrange(g, WHITE, [0, 1, 2, 3, 5]), /exactly once/);
  });

  test('cannot rearrange in the middle of a cycle', () => {
    const g = started();
    throws(() => CJ.arrange(g, WHITE, ORDER_B), /does not need/);
  });

  test('coin toss: the chosen first player moves first (White)', () => {
    const g = started(WHITE);
    eq(CJ.phase(g), 'move');
    eq(g.toMove, WHITE);
  });

  test('coin toss: the chosen first player moves first (Black)', () => {
    const g = started(BLACK);
    eq(g.toMove, BLACK);
  });

  test('first player plays 5 cards in the first cycle, second player only 4', () => {
    eq(started(WHITE).hands.map((h) => h.length), [5, 4]);
    eq(started(BLACK).hands.map((h) => h.length), [4, 5]);
  });

  test('both first cards are flipped only once both players have arranged', () => {
    const half = CJ.arrange(CJ.newGame(), WHITE, ORDER_A);
    eq(CJ.viewFor(half, BLACK).opponent.faceUp, null, 'Black must not see White\'s card yet');
    const g = CJ.arrange(half, BLACK, ORDER_B);
    eq(CJ.viewFor(g, BLACK).opponent.faceUp, MOUSE);
    eq(CJ.viewFor(g, WHITE).opponent.faceUp, GIRAFFE);
  });

  /* ================= Movement cards ================= */

  test('Mouse: one square up, down, left or right', () => {
    eq(dests({ C3: 'K' }, 'C3', MOUSE), names(['C4', 'C2', 'B3', 'D3']));
    eq(dests({ A1: 'K' }, 'A1', MOUSE), names(['A2', 'B1']));
  });

  test('Mouse: cannot land on own piece, can capture enemy', () => {
    eq(dests({ C3: 'K', C4: 'P', D3: 'p' }, 'C3', MOUSE), names(['C2', 'B3', 'D3']));
  });

  test('Horse: L-shape, all 8 from the centre, 2 from a corner', () => {
    eq(dests({ C3: 'K' }, 'C3', HORSE), names(['A2', 'A4', 'B1', 'B5', 'D1', 'D5', 'E2', 'E4']));
    eq(dests({ A1: 'K' }, 'A1', HORSE), names(['B3', 'C2']));
  });

  test('Horse: jumps over pieces in the way', () => {
    const boxed = { C3: 'K', B3: 'P', D3: 'P', C2: 'P', C4: 'p', B2: 'p', D4: 'p', B4: 'p' };
    eq(dests(boxed, 'C3', HORSE).length, 8);
  });

  test('Horse: cannot land on own piece, can capture enemy', () => {
    eq(dests({ A1: 'K', B3: 'P', C2: 'p' }, 'A1', HORSE), ['C2']);
  });

  test('Baboon: any of the 8 surrounding squares', () => {
    eq(dests({ C3: 'K' }, 'C3', BABOON), names(['B2', 'B3', 'B4', 'C2', 'C4', 'D2', 'D3', 'D4']));
    eq(dests({ A1: 'K' }, 'A1', BABOON), names(['A2', 'B1', 'B2']));
    eq(dests({ A1: 'K', A2: 'P', B2: 'p' }, 'A1', BABOON), names(['B1', 'B2']));
  });

  test('Elephant: 1 or 2 squares diagonally, the player chooses', () => {
    eq(dests({ C3: 'K' }, 'C3', ELEPHANT), names(['B2', 'A1', 'D2', 'E1', 'B4', 'A5', 'D4', 'E5']));
    eq(dests({ A1: 'K' }, 'A1', ELEPHANT), names(['B2', 'C3']));
    eq(dests({ B1: 'K' }, 'B1', ELEPHANT), names(['A2', 'C2', 'D3']));
  });

  test('Elephant: own piece on the 1st square blocks that whole diagonal', () => {
    eq(dests({ C3: 'K', D4: 'P' }, 'C3', ELEPHANT), names(['B2', 'A1', 'D2', 'E1', 'B4', 'A5']));
  });

  test('Elephant: enemy on the 1st square is captured and the Elephant stops there', () => {
    eq(dests({ C3: 'K', D4: 'p' }, 'C3', ELEPHANT), names(['B2', 'A1', 'D2', 'E1', 'B4', 'A5', 'D4']));
  });

  test('Elephant: own piece on the 2nd square allows only 1 step', () => {
    eq(dests({ C3: 'K', E5: 'P' }, 'C3', ELEPHANT), names(['B2', 'A1', 'D2', 'E1', 'B4', 'A5', 'D4']));
  });

  test('Elephant: enemy on the 2nd square can be captured', () => {
    eq(dests({ C3: 'K', E5: 'p' }, 'C3', ELEPHANT), names(['B2', 'A1', 'D2', 'E1', 'B4', 'A5', 'D4', 'E5']));
  });

  test('Giraffe: exactly 2 squares in a straight line (not diagonal)', () => {
    eq(dests({ C3: 'K' }, 'C3', GIRAFFE), names(['A3', 'E3', 'C1', 'C5']));
    eq(dests({ A1: 'K' }, 'A1', GIRAFFE), names(['A3', 'C1']));
    eq(dests({ B2: 'K' }, 'B2', GIRAFFE), names(['B4', 'D2']));
  });

  test('Giraffe: jumps over the piece in between (own or enemy)', () => {
    eq(dests({ C3: 'K', C4: 'P', D3: 'p' }, 'C3', GIRAFFE), names(['A3', 'E3', 'C1', 'C5']));
  });

  test('Giraffe: cannot land on own piece, can capture enemy', () => {
    eq(dests({ C3: 'K', C5: 'P', E3: 'p' }, 'C3', GIRAFFE), names(['A3', 'E3', 'C1']));
  });

  test('Pawns and the King move exactly the same way', () => {
    for (let card = 0; card < 5; card++) {
      eq(dests({ C3: 'P' }, 'C3', card), dests({ C3: 'K' }, 'C3', card), CJ.CARD_NAMES[card]);
    }
  });

  /* ================= A turn ================= */

  test('the player chooses which piece moves: any piece may use the card', () => {
    const g = started(); // White's first card is Mouse; the King on C1 is boxed in by its own Pawns
    const froms = new Set(CJ.legalMoves(g).map((m) => CJ.squareName(m.from)));
    eq(names([...froms]), names(['B1', 'C2', 'D1']));
    const horse = CJ.customGame({
      pieces: { C1: 'K', B1: 'P', C2: 'P', D1: 'P', C5: 'k', B5: 'p', C4: 'p', D5: 'p' },
      orders: [[HORSE, MOUSE, BABOON, ELEPHANT, GIRAFFE], ORDER_B],
    });
    const hFroms = new Set(CJ.legalMoves(horse).map((m) => CJ.squareName(m.from)));
    eq(names([...hFroms]), names(['B1', 'C1', 'C2', 'D1']), 'with the Horse, every piece can move');
  });

  test('the card decides how the piece moves: moves with another card are rejected', () => {
    const g = started(); // Mouse
    throws(() => CJ.applyMove(g, { from: CJ.sq('C2'), to: CJ.sq('C4') }), /Illegal move/); // a Giraffe move
    throws(() => CJ.applyMove(g, { card: GIRAFFE, from: CJ.sq('C2'), to: CJ.sq('C4') }), /must play Mouse/);
  });

  test('cards are played strictly in the arranged order', () => {
    let g = started();
    const whiteCards = [];
    const blackCards = [];
    for (let i = 0; i < 8 && !g.result; i++) {
      (g.toMove === WHITE ? whiteCards : blackCards).push(CJ.nextCard(g, g.toMove));
      g = playAny(g);
    }
    eq(whiteCards, ORDER_A.slice(0, 4));
    eq(blackCards, ORDER_B.slice(0, 4));
  });

  test('after a card is played, the next one is flipped and the opponent sees it', () => {
    let g = started();
    g = playAny(g); // White plays Mouse, flips Horse
    eq(CJ.viewFor(g, BLACK).opponent.faceUp, HORSE);
  });

  test('the opponent sees used cards and unplayed cards, but not the hidden order', () => {
    let g = started();
    g = playAny(g); // White used Mouse
    g = playAny(g); // Black used Giraffe
    const v = CJ.viewFor(g, BLACK).opponent;
    eq(v.used, [MOUSE]);
    eq(v.unplayed, [HORSE, BABOON, ELEPHANT, GIRAFFE]);
    eq(v.cardsLeftThisCycle, 4);
    assert(!('order' in v), 'opponent order must not be visible');
    eq(CJ.viewFor(g, WHITE).me.order, ORDER_A, 'you always see your own order');
  });

  test('moving onto an enemy piece captures it', () => {
    let g = CJ.customGame({
      pieces: { C1: 'K', C3: 'P', C4: 'p', E5: 'k' },
      orders: [ORDER_A, ORDER_B],
    });
    g = CJ.applyMove(g, { from: CJ.sq('C3'), to: CJ.sq('C4') });
    eq(g.board[CJ.sq('C4')], CJ.PAWN);
    eq(g.board.filter((p) => p < 0).length, 1, 'Black has only the King left');
    eq(g.lastMove.captured, -CJ.PAWN);
  });

  test('after the last card the player rearranges all five before the opponent moves', () => {
    let g = started(); // White first: 5 cards; Black second: 4 cards
    for (let i = 0; i < 8; i++) g = playQuiet(g); // White plays 4, Black plays 4
    // Black's 4th card ended Black's first cycle, so Black rearranges before White's 5th move.
    eq(CJ.needsArrangement(g), [BLACK]);
    eq(g.toMove, WHITE);
    throws(() => playAny(g), /arranged first/);
    eq(CJ.viewFor(g, WHITE).opponent.faceUp, null, 'nothing flipped while Black rearranges');
    g = CJ.arrange(g, BLACK, [BABOON, MOUSE, GIRAFFE, HORSE, ELEPHANT]);
    eq(CJ.viewFor(g, WHITE).opponent.faceUp, BABOON, 'only the new first card is flipped');
    eq(CJ.viewFor(g, WHITE).opponent.used, []);
  });

  test('a game that ends on the last card of a cycle shows no face-up card', () => {
    // From a real game: Black's 5th and last card (Baboon) captures the White King on D3.
    let g = CJ.customGame({
      pieces: { C5: 'k', D5: 'p', E4: 'p', D3: 'K', C3: 'P', D1: 'P' },
      orders: [[GIRAFFE, MOUSE, HORSE, BABOON, ELEPHANT], [MOUSE, GIRAFFE, ELEPHANT, HORSE, BABOON]],
      index: [0, 4], toMove: BLACK, first: BLACK, moves: [6, 6],
    });
    g = CJ.applyMove(g, { from: CJ.sq('E4'), to: CJ.sq('D3') });
    eq(g.result, { winner: BLACK, reason: 'king-captured' });
    const o = CJ.viewFor(g, WHITE).opponent;
    eq(o.faceUp, null, 'no card left to show');
    eq(o.cardsLeftThisCycle, 0);
    eq(o.used, [MOUSE, GIRAFFE, ELEPHANT, HORSE, BABOON]);

    // Same in a 4-card first cycle: the sitting-out 5th card must stay hidden.
    let h = CJ.customGame({
      pieces: { C5: 'k', E4: 'p', D3: 'K', D1: 'P' },
      orders: [[GIRAFFE, MOUSE, HORSE, BABOON, ELEPHANT], [MOUSE, GIRAFFE, HORSE, BABOON, ELEPHANT]],
      index: [0, 3], length: [5, 4], toMove: BLACK, first: WHITE, moves: [4, 3],
    });
    h = CJ.applyMove(h, { from: CJ.sq('E4'), to: CJ.sq('D3') });
    eq(h.result, { winner: BLACK, reason: 'king-captured' });
    eq(CJ.viewFor(h, WHITE).opponent.faceUp, null, 'the sitting-out Elephant is not revealed');
  });

  test('second player: the 5th card sits out in the first cycle', () => {
    let g = started(); // Black's order ends with Mouse, which must never be played in cycle 1
    const blackCards = [];
    while (!CJ.needsArrangement(g).includes(BLACK)) {
      if (g.toMove === BLACK) blackCards.push(CJ.nextCard(g, BLACK));
      g = playAny(g);
      if (CJ.needsArrangement(g).includes(WHITE)) g = CJ.arrange(g, WHITE, ORDER_A);
    }
    eq(blackCards, [GIRAFFE, ELEPHANT, BABOON, HORSE]);
  });

  test('reshuffle points: first player after moves 5, 10, 15; second player after 4, 9, 14', () => {
    let g = started();
    const reshuffles = [[], []];
    while (!g.result && g.ply < 30) {
      const p = g.toMove;
      g = playQuiet(g);
      if (CJ.needsArrangement(g).includes(p)) {
        reshuffles[p].push(g.moves[p]);
        g = CJ.arrange(g, p, ORDER_A);
      }
    }
    eq(reshuffles[WHITE], [5, 10, 15]);
    eq(reshuffles[BLACK], [4, 9, 14]);
  });

  test('if a move is possible the player must move: skipping is rejected', () => {
    const g = started();
    throws(() => CJ.applyMove(g, { from: -1, to: -1 }), /cannot be skipped/);
  });

  test('if no piece can use the card, the turn is skipped and the card is still used', () => {
    // Giraffe from B2, D2, B4, D4 lands only on each other or off the board.
    let g = CJ.customGame({
      pieces: { B2: 'K', D2: 'P', B4: 'P', D4: 'P', E5: 'k' },
      orders: [[GIRAFFE, MOUSE, HORSE, BABOON, ELEPHANT], ORDER_B],
    });
    const moves = CJ.legalMoves(g);
    eq(moves.length, 1);
    assert(CJ.isSkip(moves[0]), 'only a skip is possible');
    const before = g.board.slice();
    g = CJ.applyMove(g, moves[0]);
    eq(g.board, before, 'board unchanged');
    eq(CJ.nextCard(g, WHITE), MOUSE, 'the Giraffe was used up');
    eq(g.moves[WHITE], 1, 'a skipped turn still counts as a move');
    eq(g.toMove, BLACK);
  });

  /* ================= Winning and draws ================= */

  test('capturing the enemy King wins immediately', () => {
    let g = CJ.customGame({ pieces: { C1: 'K', C3: 'P', C4: 'k' }, orders: [ORDER_A, ORDER_B] });
    g = CJ.applyMove(g, { from: CJ.sq('C3'), to: CJ.sq('C4') });
    eq(g.result, { winner: WHITE, reason: 'king-captured' });
    eq(CJ.phase(g), 'over');
  });

  test('moving your King onto the enemy King\'s start square wins immediately, even if it could be captured', () => {
    // Black pawns on B5 and D5 could take the King next turn, but the game is already over.
    let g = CJ.customGame({ pieces: { C4: 'K', B5: 'p', D5: 'p', A5: 'k' }, orders: [ORDER_A, ORDER_B] });
    g = CJ.applyMove(g, { from: CJ.sq('C4'), to: CJ.sq('C5') });
    eq(g.result, { winner: WHITE, reason: 'reached-start' });
  });

  test('Black wins by moving its King onto C1', () => {
    let g = CJ.customGame({ pieces: { E1: 'K', C2: 'k' }, orders: [ORDER_A, ORDER_A], toMove: BLACK });
    g = CJ.applyMove(g, { from: CJ.sq('C2'), to: CJ.sq('C1') });
    eq(g.result, { winner: BLACK, reason: 'reached-start' });
  });

  test('a Pawn on the enemy King\'s start square does not win', () => {
    let g = CJ.customGame({ pieces: { A1: 'K', C4: 'P', E5: 'k' }, orders: [ORDER_A, ORDER_B] });
    g = CJ.applyMove(g, { from: CJ.sq('C4'), to: CJ.sq('C5') });
    eq(g.result, null);
  });

  test('no moves or rearranging once the game is over', () => {
    let g = CJ.customGame({ pieces: { C1: 'K', C3: 'P', C4: 'k' }, orders: [ORDER_A, ORDER_B] });
    g = CJ.applyMove(g, { from: CJ.sq('C3'), to: CJ.sq('C4') });
    eq(CJ.legalMoves(g), []);
    throws(() => CJ.applyMove(g, { from: CJ.sq('C1'), to: CJ.sq('C2') }), /over/);
    throws(() => CJ.arrange(g, BLACK, ORDER_A), /over/);
  });

  test('draw once each side has made 20 moves', () => {
    const spec = { pieces: { A1: 'K', E5: 'k' }, orders: [ORDER_A, ORDER_A], index: [2, 2] };
    let g = CJ.customGame(Object.assign({ moves: [19, 19] }, spec));
    g = playAny(g); // White's 20th
    eq(g.result, null, 'Black still has a move');
    g = playAny(g); // Black's 20th
    eq(g.result, { winner: null, reason: 'move-limit' });
    eq(CJ.needsArrangement(g), [], 'no rearranging after the game ends');
  });

  test('a win on the very last move counts as a win, not a draw', () => {
    // Black's 20th move would end the game in a draw, but it captures the King with a Mouse.
    let g = CJ.customGame({ pieces: { A1: 'K', A2: 'k' }, orders: [ORDER_A, ORDER_A], moves: [20, 19], toMove: BLACK });
    g = CJ.applyMove(g, { from: CJ.sq('A2'), to: CJ.sq('A1') });
    eq(g.result, { winner: BLACK, reason: 'king-captured' });
  });

  test('the move limit can be changed (e.g. 40 each)', () => {
    eq(CJ.newGame().maxMovesEach, 20);
    eq(CJ.newGame({ maxMovesEach: 40 }).maxMovesEach, 40);
  });

  /* ================= Random games: rules hold in every game ================= */

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(rand) {
    const a = [0, 1, 2, 3, 4];
    for (let i = 4; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const stats = { games: 0, white: 0, black: 0, draw: 0, 'king-captured': 0, 'reached-start': 0, 'move-limit': 0, plies: 0 };

  test('10,000 random games: every rule holds throughout', () => {
    const rand = rng(12345);
    for (let n = 0; n < 10000; n++) {
      const first = rand() < 0.5 ? WHITE : BLACK;
      let g = CJ.newGame({ first: first });
      g = CJ.arrange(g, WHITE, shuffled(rand));
      g = CJ.arrange(g, BLACK, shuffled(rand));
      const cycleCards = [[], []];
      const cycleOrders = [g.hands[0].order, g.hands[1].order];
      const cycleLengths = [g.hands[0].length, g.hands[1].length];
      let pieces = 8;
      while (!g.result) {
        for (const p of CJ.needsArrangement(g)) {
          eq(cycleCards[p], cycleOrders[p].slice(0, cycleLengths[p]), 'cards played in order, each once per cycle');
          const order = shuffled(rand);
          g = CJ.arrange(g, p, order);
          cycleCards[p] = [];
          cycleOrders[p] = order;
          cycleLengths[p] = 5;
        }
        const p = g.toMove;
        const moves = CJ.legalMoves(g);
        assert(moves.length > 0, 'there is always a move or a skip');
        const m = moves[Math.floor(rand() * moves.length)];
        cycleCards[p].push(m.card);
        g = CJ.applyMove(g, m);
        const count = g.board.filter((x) => x !== 0).length;
        assert(count === pieces || count === pieces - 1, 'at most one piece captured per move');
        pieces = count;
        eq(g.ply, g.moves[0] + g.moves[1]);
        assert(Math.abs(g.moves[0] - g.moves[1]) <= 1, 'players alternate');
        const kings = [g.board.indexOf(CJ.KING), g.board.indexOf(-CJ.KING)];
        if (!g.result) assert(kings[0] >= 0 && kings[1] >= 0, 'both Kings on the board while the game is on');
      }
      assert(g.ply <= 40, 'game ends within 20 moves each');
      if (g.result.reason === 'move-limit') eq(g.ply, 40);
      if (g.result.reason === 'king-captured') assert(g.board.indexOf(g.result.winner === WHITE ? -CJ.KING : CJ.KING) < 0);
      if (g.result.reason === 'reached-start') {
        eq(g.board[CJ.KING_START[1 - g.result.winner]], g.result.winner === WHITE ? CJ.KING : -CJ.KING);
      }
      stats.games++;
      stats.plies += g.ply;
      stats[g.result.reason]++;
      if (g.result.winner === null) stats.draw++;
      else if (g.result.winner === first) stats.white++; // "white" here = first player
      else stats.black++;
    }
  });

  /* ================= Report ================= */

  print('');
  print('Janggi 5 rule tests: ' + passed + ' passed, ' + failures.length + ' failed');
  for (const f of failures) print('  FAIL: ' + f);
  if (stats.games) {
    const pct = (k) => (100 * stats[k] / stats.games).toFixed(1) + '%';
    print('');
    print('Random-play results over ' + stats.games + ' games (both sides moving at random):');
    print('  first player wins ' + pct('white') + ', second player wins ' + pct('black') + ', draws ' + pct('draw'));
    print('  by King capture ' + pct('king-captured') + ', by reaching the start square ' + pct('reached-start') +
      ', by move limit ' + pct('move-limit') + '; average length ' + (stats.plies / stats.games).toFixed(1) + ' moves');
  }
  if (failures.length) throw new Error(failures.length + ' test(s) failed');
})();
