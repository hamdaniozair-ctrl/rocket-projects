/*
 * Prints positions from random games played by engine.js, each with its legal
 * moves and what each move leads to, for `solver check` to compare against.
 *
 * Line format:  toMove ply whiteSquares blackSquares whiteKing blackKing whiteCards blackCards|moves
 *   squares are bitmasks (bit i = square i, A1 = 0 ... E5 = 24)
 *   cards are the remaining cards this cycle in order, as digits (0 Mouse ... 4 Giraffe)
 *   moves are "from,to,X;" sorted by from then to, where X is
 *     W the mover wins, D draw by move limit, R the mover must rearrange, N nothing special
 *
 * Run: jsc ../engine.js crosscheck.js -- GAMES SEED
 */
(function () {
  'use strict';
  const CJ = globalThis.Janggi5;
  const args = globalThis.arguments || [];
  const games = Number(args[0] || 3000);
  let seed = Number(args[1] || 7) >>> 0;

  function rand() {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function shuffled() {
    const a = [0, 1, 2, 3, 4];
    for (let i = 4; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function describe(g) {
    let w = 0, b = 0, wk = -1, bk = -1;
    for (let i = 0; i < 25; i++) {
      const p = g.board[i];
      if (p > 0) w |= 1 << i;
      if (p < 0) b |= 1 << i;
      if (p === CJ.KING) wk = i;
      if (p === -CJ.KING) bk = i;
    }
    const seq = (h) => h.order.slice(h.index, h.length).join('');
    const mover = g.toMove;
    const moves = CJ.legalMoves(g).map((m) => {
      const next = CJ.applyMove(g, m);
      let x = 'N';
      if (next.result) x = next.result.winner === mover ? 'W' : 'D';
      else if (next.hands[mover].order === null) x = 'R';
      return { f: m.from, t: m.to, x: x };
    });
    moves.sort((a, b) => (a.f - b.f) || (a.t - b.t));
    return [g.toMove, g.ply, w >>> 0, b >>> 0, wk, bk, seq(g.hands[0]), seq(g.hands[1])].join(' ') +
      '|' + moves.map((m) => m.f + ',' + m.t + ',' + m.x + ';').join('');
  }

  function emitGame(g) {
    while (!g.result) {
      for (const p of CJ.needsArrangement(g)) g = CJ.arrange(g, p, shuffled());
      print(describe(g));
      const moves = CJ.legalMoves(g);
      g = CJ.applyMove(g, moves[Math.floor(rand() * moves.length)]);
    }
  }

  for (let n = 0; n < games; n++) {
    let g = CJ.newGame({ first: rand() < 0.5 ? CJ.WHITE : CJ.BLACK });
    g = CJ.arrange(g, CJ.WHITE, shuffled());
    g = CJ.arrange(g, CJ.BLACK, shuffled());
    emitGame(g);
  }

  // Random-looking crowded positions too, including the rare Giraffe skip.
  const skip = CJ.customGame({
    pieces: { B2: 'K', D2: 'P', B4: 'P', D4: 'P', E5: 'k', A5: 'p' },
    orders: [[4, 0, 1, 2, 3], [0, 1, 2, 3, 4]],
  });
  print(describe(skip));
})();
