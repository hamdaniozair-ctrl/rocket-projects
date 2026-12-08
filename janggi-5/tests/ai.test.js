/*
 * Tests for ai.js. Run with:  janggi-5/tests/run.sh
 *   1. The fast search rules match engine.js exactly.
 *   2. Both levels only ever make legal moves and legal orders, from the view alone.
 *   3. Behaviour checks: takes wins, spots forcing orders, blocks threats.
 *   4. Timing of each decision (printed, not a pass/fail).
 */
(function () {
  'use strict';
  const CJ = globalThis.Janggi5;
  const AI = globalThis.Janggi5AI;
  const I = AI.internals;
  const { WHITE, BLACK, MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE } = CJ;

  let passed = 0;
  const failures = [];
  function test(name, fn) {
    try { fn(); passed++; } catch (e) { failures.push(name + '\n      ' + (e && e.message ? e.message : e)); }
  }
  function assert(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
  function eq(a, b, m) {
    const x = JSON.stringify(a), y = JSON.stringify(b);
    if (x !== y) throw new Error((m ? m + ': ' : '') + 'expected ' + y + ', got ' + x);
  }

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
  function shuffled(r) {
    const a = [0, 1, 2, 3, 4];
    for (let i = 4; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // Full (both hands known) compact state from an engine state.
  function compact(g) {
    const S = I.boardState({ board: g.board, toMove: g.toMove, moves: g.moves });
    for (const p of [WHITE, BLACK]) {
      const h = g.hands[p];
      const q = h.order.slice(h.index, h.length);
      I.setHand(S, p, q, 0, q.length, false);
    }
    return S;
  }

  /* ---------- 1. same rules as engine.js ---------- */

  test('fast search rules match engine.js on 3,000 random games', () => {
    const r = rng(99);
    const F = new Int8Array(64), T = new Int8Array(64);
    let positions = 0;
    for (let n = 0; n < 3000; n++) {
      let g = CJ.newGame({ first: r() < 0.5 ? WHITE : BLACK });
      g = CJ.arrange(g, WHITE, shuffled(r));
      g = CJ.arrange(g, BLACK, shuffled(r));
      while (!g.result) {
        for (const p of CJ.needsArrangement(g)) g = CJ.arrange(g, p, shuffled(r));
        const S = compact(g);
        const me = g.toMove;
        const card = CJ.nextCard(g, me);
        let k = I.genMoves(S, me, card, F, T);
        const fast = [];
        for (let i = 0; i < k; i++) fast.push(F[i] + ',' + T[i]);
        const legal = CJ.legalMoves(g);
        const slow = legal.filter((m) => m.from >= 0).map((m) => m.from + ',' + m.to);
        eq(fast.sort(), slow.sort(), 'moves at ' + CJ.boardToString(g.board));
        for (const m of legal) {
          const C = S.slice();
          const win = I.applyMove(C, m.from, m.to);
          const next = CJ.applyMove(g, m);
          eq(!!win, !!(next.result && next.result.winner === me), 'win flag');
          eq(C[I.OCC], compact(Object.assign({}, next, { hands: g.hands })).at(I.OCC), 'white squares');
          const b = I.HAND + I.HS * me;
          if (!next.result) eq(C[b + I.N] === 0 && C[b + I.LEFT] === 5, next.hands[me].order === null, 'reshuffle point');
        }
        positions++;
        g = CJ.applyMove(g, legal[Math.floor(r() * legal.length)]);
      }
    }
    assert(positions > 50000, 'checked ' + positions);
  });

  /* ---------- 2. legal decisions from the view alone ---------- */

  function playGame(levels, seed, onDecision) {
    const r = rng(seed);
    let g = CJ.newGame({ first: r() < 0.5 ? WHITE : BLACK });
    while (!g.result) {
      for (const p of CJ.needsArrangement(g)) {
        const view = CJ.viewFor(g, p);
        const t0 = Date.now();
        const res = AI.chooseArrangement(view, levels[p], r);
        if (onDecision) onDecision('order', levels[p], Date.now() - t0, res, view);
        g = CJ.arrange(g, p, res.order); // throws if not a valid order
      }
      const p = g.toMove;
      const view = CJ.viewFor(g, p);
      const t0 = Date.now();
      const res = AI.chooseMove(view, levels[p], r);
      if (onDecision) onDecision('move', levels[p], Date.now() - t0, res, view);
      g = CJ.applyMove(g, res.move); // throws if illegal
    }
    return g;
  }

  const timings = {};
  function record(kind, level, ms) {
    const k = level + ' ' + kind;
    timings[k] = timings[k] || [];
    timings[k].push(ms);
  }

  const results = { 'hard vs medium': [0, 0, 0] };

  test('Medium and Hard play complete games with only legal moves and orders', () => {
    // Short thinking time so the test runs quickly; the logic is the same.
    const saved = Object.assign({}, AI.HARD);
    Object.assign(AI.HARD, { proofMs: 100, orderMs: 200, moveMs: 150 });
    try { playTestGames(); } finally { Object.assign(AI.HARD, saved); }
  });

  function playTestGames() {
    for (let s = 1; s <= 6; s++) {
      const levels = s % 2 ? ['hard', 'medium'] : ['medium', 'hard'];
      const g = playGame(levels, s, (kind, level, ms) => record(kind, level, ms));
      const hardSide = levels[0] === 'hard' ? WHITE : BLACK;
      const tally = results['hard vs medium'];
      if (g.result.winner === null) tally[2]++;
      else if (g.result.winner === hardSide) tally[0]++;
      else tally[1]++;
    }
  }

  /* ---------- 3. behaviour ---------- */

  const ORDER = [MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE];

  function viewOf(spec, viewer) {
    return CJ.viewFor(CJ.customGame(spec), viewer);
  }

  test('both levels take an immediate win', () => {
    for (const level of ['medium', 'hard']) {
      const view = viewOf({ pieces: { C3: 'K', C4: 'k', A1: 'p', E1: 'p' }, orders: [ORDER, ORDER] }, WHITE);
      const res = AI.chooseMove(view, level, rng(1));
      eq([res.move.from, res.move.to], [CJ.sq('C3'), CJ.sq('C4')], level);
    }
  });

  test('both levels block a King capture they can see coming (opponent face-up card)', () => {
    // White King on C1, Black Pawn on C3 holds a Giraffe face up: C3 -> C1 captures next move.
    // White plays the Mouse and must step the King off the C-file or take the Pawn.
    for (const level of ['medium', 'hard']) {
      const spec = { pieces: { C1: 'K', E1: 'P', C3: 'p', A5: 'k' }, orders: [ORDER, [GIRAFFE, MOUSE, HORSE, BABOON, ELEPHANT]] };
      const g = CJ.customGame(spec);
      const res = AI.chooseMove(CJ.viewFor(g, WHITE), level, rng(2));
      const next = CJ.applyMove(g, res.move);
      const threats = CJ.legalMoves(next).some((m) => m.to === next.board.indexOf(CJ.KING));
      assert(!threats, level + ' left its King capturable with ' + CJ.moveToString(Object.assign({ card: MOUSE }, res.move)));
    }
  });

  test('Hard plays a forcing order when one exists', () => {
    // Black King on C3 can Giraffe-jump to C1 and win. White, to move, holds only a Mouse face up
    // and has no piece that can reach C3 or C1-blockers... any order starting with Giraffe wins.
    const g0 = CJ.customGame({
      pieces: { A5: 'K', B5: 'P', C3: 'k', E4: 'p' },
      orders: [[MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE], null],
      toMove: WHITE,
    });
    const res = AI.chooseArrangement(CJ.viewFor(g0, BLACK), 'hard', rng(3));
    assert(/forcing/.test(res.reasoning.summary), res.reasoning.summary);
    let g = CJ.arrange(g0, BLACK, res.order);
    g = CJ.applyMove(g, CJ.legalMoves(g)[0]);
    // Black's first card wins at once or the plan continues; play Hard out for a few moves.
    for (let i = 0; i < 6 && !g.result; i++) {
      for (const p of CJ.needsArrangement(g)) g = CJ.arrange(g, p, ORDER);
      const p = g.toMove;
      const mv = p === BLACK ? AI.chooseMove(CJ.viewFor(g, BLACK), 'hard', rng(i)).move : CJ.legalMoves(g)[0];
      g = CJ.applyMove(g, mv);
    }
    eq(g.result && g.result.winner, BLACK);
  });

  test('Hard order choice is a mix: repeated identical decisions do not always pick the same order', () => {
    let g = CJ.newGame();
    g = CJ.arrange(g, WHITE, ORDER);
    g = CJ.arrange(g, BLACK, [GIRAFFE, ELEPHANT, BABOON, HORSE, MOUSE]);
    for (let i = 0; i < 8; i++) {
      for (const p of CJ.needsArrangement(g)) g = CJ.arrange(g, p, ORDER);
      // play a move that does not end the game
      const quiet = CJ.legalMoves(g).filter((m) => !CJ.applyMove(g, m).result);
      g = CJ.applyMove(g, quiet[i % quiet.length]);
    }
    // Black now has to rearrange (after its 4th move).
    eq(CJ.needsArrangement(g), [BLACK]);
    const view = CJ.viewFor(g, BLACK);
    const picks = new Set();
    const r = rng(11);
    for (let i = 0; i < 12; i++) picks.add(AI.chooseArrangement(view, 'hard', r).order.join(''));
    const res = AI.chooseArrangement(view, 'hard', r);
    if (!/forcing/.test(res.reasoning.summary)) assert(picks.size > 1, 'always picked ' + [...picks][0] + ' — ' + res.reasoning.summary);
  });

  test('the computer cannot see hidden cards: decisions are identical for any hidden order', () => {
    const base = { pieces: { C1: 'K', B1: 'P', C2: 'P', D1: 'P', C5: 'k', B5: 'p', C4: 'p', D5: 'p' }, toMove: BLACK };
    const a = CJ.customGame(Object.assign({ orders: [[MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE], ORDER] }, base));
    const b = CJ.customGame(Object.assign({ orders: [[MOUSE, GIRAFFE, ELEPHANT, BABOON, HORSE], ORDER] }, base));
    for (const level of ['medium', 'hard']) {
      const ra = AI.chooseMove(CJ.viewFor(a, BLACK), level, rng(5));
      const rb = AI.chooseMove(CJ.viewFor(b, BLACK), level, rng(5));
      eq(ra.move, rb.move, level);
    }
  });

  /* ---------- report ---------- */

  print('');
  print('Janggi 5 AI tests: ' + passed + ' passed, ' + failures.length + ' failed');
  for (const f of failures) print('  FAIL: ' + f);
  print('');
  print('Decision times (ms, Hard on a shortened test budget): median / slowest over the test games');
  for (const k of Object.keys(timings).sort()) {
    const t = timings[k].slice().sort((x, y) => x - y);
    print('  ' + k.padEnd(14) + ' ' + String(t[Math.floor(t.length / 2)]).padStart(6) + ' / ' + String(t[t.length - 1]).padStart(6) + '   (' + t.length + ' decisions)');
  }
  const t = results['hard vs medium'];
  print('Hard vs Medium in the test games: Hard won ' + t[0] + ', Medium won ' + t[1] + ', draws ' + t[2]);
  if (failures.length) throw new Error(failures.length + ' test(s) failed');
})();
