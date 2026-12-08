/*
 * Janggi 5 — computer players (no DOM code in here).
 *
 * The computer only ever gets a "view" from engine.viewFor(): its own cards,
 * your face-up card, the cards you have used, and the board. It never sees
 * your hidden order.
 *
 * Two levels:
 *
 *   Medium — plays like a sensible human who only reasons about what they can see.
 *     It plans with its own card order and your face-up card, and ignores what
 *     your hidden cards might do after that.
 *
 *   Hard — reasons about everything you might be holding.
 *     Choosing an order: it first looks for an order that wins whatever your
 *     hidden cards are (a "forcing" order) and always plays it if one exists.
 *     Otherwise it scores each of its 120 orders against each order you could
 *     be holding (at most 24), works out the best mix of orders (game theory:
 *     the mix you cannot exploit), and picks at random from that mix.
 *     Moving: plays a guaranteed win if it finds one; otherwise the move with
 *     the best average result over every order you could be holding.
 *
 * How the search works:
 *   A fast copy of the rules on a compact state (an Int32Array). Each side's
 *   hand is a queue of known upcoming cards plus a pool of cards still to come
 *   this cycle whose order is not known. When a card is needed that is not
 *   known yet, its owner picks it at that moment ("lazy" card). In a Medium
 *   search, unknown opponent cards are simply ignored: the opponent passes.
 *   The same rules are checked against engine.js in tests/ai.test.js.
 */
(function (root) {
  'use strict';

  const MOUSE = 0, HORSE = 1, BABOON = 2, ELEPHANT = 3, GIRAFFE = 4;
  const CARD_NAMES = ['Mouse', 'Horse', 'Baboon', 'Elephant', 'Giraffe'];
  const KING_START = [2, 22]; // C1, C5
  const ALL_CARDS = 31;
  const WIN = 100000;
  const WIN_MIN = WIN - 1000; // any score above this is a forced win
  const INF = 1000000;

  /* ---------- tables ---------- */

  function onBoard(f, r) { return f >= 0 && f < 5 && r >= 0 && r < 5; }
  const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const LSH = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

  const JUMP = [[], [], [], [], []];
  const ERAY1 = [], ERAY2 = [];
  for (let s = 0; s < 25; s++) {
    const f = s % 5, r = (s / 5) | 0;
    const mask = (offs, k) => offs.reduce((m, [df, dr]) => onBoard(f + k * df, r + k * dr) ? m | (1 << ((r + k * dr) * 5 + f + k * df)) : m, 0);
    JUMP[MOUSE][s] = mask(ORTH, 1);
    JUMP[HORSE][s] = mask(LSH, 1);
    JUMP[BABOON][s] = mask(ORTH, 1) | mask(DIAG, 1);
    JUMP[GIRAFFE][s] = mask(ORTH, 2);
    JUMP[ELEPHANT][s] = 0;
    const one = [], two = [];
    for (const [df, dr] of DIAG) {
      if (!onBoard(f + df, r + dr)) continue;
      one.push((r + dr) * 5 + f + df);
      two.push(onBoard(f + 2 * df, r + 2 * dr) ? (r + 2 * dr) * 5 + f + 2 * df : -1);
    }
    ERAY1.push(one);
    ERAY2.push(two);
  }

  const PERMS = [];
  (function build(prefix, used) {
    if (prefix.length === 5) { PERMS.push(prefix.slice()); return; }
    for (let c = 0; c < 5; c++) if (!(used & (1 << c))) { prefix.push(c); build(prefix, used | (1 << c)); prefix.pop(); }
  })([], 0);

  function cheb(a, b) {
    return Math.max(Math.abs((a % 5) - (b % 5)), Math.abs(((a / 5) | 0) - ((b / 5) | 0)));
  }

  function popcnt(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }

  /* ---------- compact state ---------- */
  // [0,1] squares of White, Black   [2,3] King squares   [4] to move   [5] moves played
  // [6..15] White hand, [16..25] Black hand: 5 queue slots, head, count, pool, left,
  //         next (1 + index into PERMS of an order already fixed for the next cycle, or 0)
  // [26,27] "frozen": that side's unknown cards are ignored (it passes instead)
  const OCC = 0, KING = 2, TOMOVE = 4, PLY = 5, HAND = 6, HS = 10;
  const HEAD = 5, N = 6, POOL = 7, LEFT = 8, NEXT = 9;
  const FROZEN = 26, SLEN = 28;

  const MAXD = 128;
  const ST = [];
  const MF = [], MT = [], ORD = [], SCORE = [];
  for (let d = 0; d < MAXD; d++) {
    ST.push(new Int32Array(SLEN));
    MF.push(new Int8Array(64));
    MT.push(new Int8Array(64));
    ORD.push(new Int8Array(64));
    SCORE.push(new Int32Array(64));
  }
  const TF = new Int8Array(64), TT_ = new Int8Array(64);

  // search settings (set by the callers below)
  let maxPly = 40;     // draw when this many moves have been played
  let horizon = 40;    // stop and evaluate at this many moves played
  let evalMode = true; // false: only proven wins count, everything else scores 0
  let commitSide = -1; // this side must commit a whole order when it reshuffles (sound proofs)
  let nodes = 0;
  let deadline = Infinity; // stop searching after this time (ms since 1970)
  let aborted = false;     // set when the deadline passes; that search's result is thrown away

  /* ---------- rules on the compact state ---------- */

  function genMoves(S, me, card, F, T) {
    const mine = S[OCC + me], theirs = S[OCC + (me ^ 1)];
    let n = 0, pcs = mine;
    while (pcs) {
      const f = 31 - Math.clz32(pcs & -pcs);
      pcs &= pcs - 1;
      if (card === ELEPHANT) {
        const r1 = ERAY1[f], r2 = ERAY2[f];
        for (let i = 0; i < r1.length; i++) {
          const one = r1[i], b1 = 1 << one;
          if (mine & b1) continue;
          F[n] = f; T[n] = one; n++;
          if (theirs & b1) continue; // captured: the Elephant stops
          const two = r2[i];
          if (two >= 0 && !(mine & (1 << two))) { F[n] = f; T[n] = two; n++; }
        }
      } else {
        let d = JUMP[card][f] & ~mine;
        while (d) {
          const t = 31 - Math.clz32(d & -d);
          d &= d - 1;
          F[n] = f; T[n] = t; n++;
        }
      }
    }
    return n;
  }

  /* Play a move (f = -1 skips). Uses up the card and passes the turn. Returns 1 if the mover won. */
  function applyMove(S, f, t) {
    const me = S[TOMOVE], op = me ^ 1;
    let win = 0;
    if (f >= 0) {
      const tb = 1 << t;
      if (S[OCC + op] & tb) {
        S[OCC + op] &= ~tb;
        if (t === S[KING + op]) win = 1;
      }
      S[OCC + me] = (S[OCC + me] & ~(1 << f)) | tb;
      if (f === S[KING + me]) {
        S[KING + me] = t;
        if (t === KING_START[op]) win = 1;
      }
    }
    const b = HAND + HS * me;
    S[b + HEAD]++;
    S[b + N]--;
    S[b + LEFT]--;
    if (S[b + LEFT] === 0) { // cycle over: all five cards come back
      S[b + LEFT] = 5;
      S[b + HEAD] = 0;
      if (S[b + NEXT] > 0) { // the next order is already fixed (one of the cases being tested)
        const p = PERMS[S[b + NEXT] - 1];
        for (let j = 0; j < 5; j++) S[b + j] = p[j];
        S[b + N] = 5;
        S[b + POOL] = 0;
        S[b + NEXT] = 0;
      } else {
        S[b + POOL] = ALL_CARDS;
        S[b + N] = 0;
      }
    }
    S[PLY]++;
    S[TOMOVE] = op;
    return win;
  }

  function faceUp(S, p) {
    const b = HAND + HS * p;
    return S[b + N] > 0 ? S[b + S[b + HEAD]] : -1;
  }

  function canWinNow(S, p) {
    const card = faceUp(S, p);
    if (card < 0) return false;
    const n = genMoves(S, p, card, TF, TT_);
    const kOp = S[KING + (p ^ 1)], kMe = S[KING + p], goal = KING_START[p ^ 1];
    for (let i = 0; i < n; i++) if (TT_[i] === kOp || (TF[i] === kMe && TT_[i] === goal)) return true;
    return false;
  }

  /* ---------- position score (from the side to move) ---------- */

  function evaluate(S, me) {
    const op = me ^ 1;
    let s = 100 * (popcnt(S[OCC + me]) - popcnt(S[OCC + op]));
    s += 20 * (cheb(S[KING + op], KING_START[me]) - cheb(S[KING + me], KING_START[op]));
    if (canWinNow(S, op)) s -= 400; // their face-up card threatens to win next move
    return s;
  }

  /* ---------- memory table ---------- */

  const TT_BITS = 20;
  const TT_MASK = (1 << TT_BITS) - 1;
  const tt = new Int32Array((1 << TT_BITS) * 4);
  const EXACT = 1, LOWER = 2, UPPER = 3;
  let k1 = 0, k2 = 0, kIdx = 0;

  function handCode(S, b) {
    let c = 0;
    const h = S[b + HEAD], n = S[b + N];
    for (let i = 0; i < n; i++) c = c * 6 + S[b + h + i] + 1;
    return c | (S[b + POOL] << 13) | (S[b + LEFT] << 18) | (S[b + NEXT] << 21);
  }

  function mix(h, k) {
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    return (Math.imul(h, 5) + 0xe6546b64) | 0;
  }

  function fmix(h) {
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    return h ^ (h >>> 16);
  }

  function computeKey(S) {
    const a = S[OCC], b = S[OCC + 1];
    const c = S[KING] | (S[KING + 1] << 5) | (S[TOMOVE] << 10) | (S[PLY] << 11) | (S[FROZEN] << 18) | (S[FROZEN + 1] << 19);
    const w = handCode(S, HAND), k = handCode(S, HAND + HS);
    let h = 0x12345678;
    h = mix(h, a); h = mix(h, b); h = mix(h, c); h = mix(h, w); h = mix(h, k);
    let g = 0x7654321;
    g = mix(g, k); g = mix(g, c); g = mix(g, w); g = mix(g, b); g = mix(g, a);
    k1 = fmix(h);
    k2 = fmix(g) ^ c;
    kIdx = (k1 & TT_MASK) * 4;
  }

  function clearMemory() { tt.fill(0); }

  /* ---------- search ---------- */

  function negamax(d, alpha, beta) {
    nodes++;
    if ((nodes & 4095) === 0 && Date.now() > deadline) aborted = true;
    if (aborted) return 0;
    const S = ST[d];
    const me = S[TOMOVE], op = me ^ 1, ply = S[PLY];
    if (ply >= maxPly) return 0;
    const b = HAND + HS * me;

    if (S[b + N] === 0) {
      const C = ST[d + 1];
      C.set(S);
      if (S[FROZEN + me]) { // unknown card that this search ignores: the side passes
        C[TOMOVE] = op;
        C[PLY] = ply + 1;
        return -negamax(d + 1, -beta, -alpha);
      }
      // Nobody knows this card yet. Scoring search: stop here and score the position.
      // Proof search: assume the owner picks the card that suits them best.
      if (evalMode) return evaluate(S, me);
      return chooseCardNow(d, alpha, beta);
    }

    const card = S[b + S[b + HEAD]];
    const F = MF[d], T = MT[d];
    let n = genMoves(S, me, card, F, T);
    const kOp = S[KING + op], kMe = S[KING + me], goal = KING_START[op];
    for (let i = 0; i < n; i++) if (T[i] === kOp || (F[i] === kMe && T[i] === goal)) return WIN - ply;
    if (n === 0) { F[0] = -1; T[0] = -1; n = 1; }
    if (ply >= horizon) return evalMode ? evaluate(S, me) : 0;

    computeKey(S);
    const e = kIdx, c1 = k1, c2 = k2;
    let ttBest = -1;
    if (tt[e] === c1 && tt[e + 1] === c2 && (tt[e + 3] & 3)) {
      const v = tt[e + 2], fl = tt[e + 3] & 3;
      if (fl === EXACT) return v;
      if (fl === LOWER && v >= beta) return v;
      if (fl === UPPER && v <= alpha) return v;
      ttBest = (tt[e + 3] >> 2) - 1;
    }

    // Move order: remembered best, then captures, then King steps toward the goal.
    const O = ORD[d], SC = SCORE[d];
    const theirs = S[OCC + op];
    const ttMove = ttBest >= 0 ? ttBest >> 3 : -1;
    for (let i = 0; i < n; i++) {
      let sc = 0;
      if (i === ttMove) sc = 1000000;
      else if (F[i] >= 0) {
        if (theirs & (1 << T[i])) sc = 1000;
        if (F[i] === kMe) sc += 10 * (cheb(F[i], goal) - cheb(T[i], goal));
      }
      let j = i;
      while (j > 0 && SCORE[d][j - 1] < sc) { SC[j] = SC[j - 1]; O[j] = O[j - 1]; j--; }
      SC[j] = sc;
      O[j] = i;
    }

    const alpha0 = alpha;
    let best = -INF, bestCode = 0;
    const C = ST[d + 1];
    for (let k = 0; k < n; k++) {
      const i = O[k];
      C.set(S);
      applyMove(C, F[i], T[i]);
      let v;
      if (C[PLY] >= maxPly) {
        v = 0;
        if (v > best) { best = v; bestCode = i << 3; }
      } else if (!evalMode && C[b + N] === 0 && !C[FROZEN + me]) {
        // Proof search: the mover flips a card that is not fixed yet, so they choose it.
        const r = flipChoices(d, b, me, alpha, beta, i, ttBest);
        v = r;
        if (v > best) { best = v; bestCode = flipCode; }
      } else {
        v = -negamax(d + 1, -beta, -alpha);
        if (v > best) { best = v; bestCode = i << 3; }
      }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }

    if (aborted) return 0;
    const flag = best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT;
    tt[e] = c1;
    tt[e + 1] = c2;
    tt[e + 2] = best;
    tt[e + 3] = flag | ((bestCode + 1) << 2);
    return best;
  }

  let flipCode = 0;

  // After move i, the mover (side `me`, hand at b) picks what to flip. ST[d+1] holds the position.
  function flipChoices(d, b, me, alpha, beta, i, ttBest) {
    const C = ST[d + 1];
    const pool = C[b + POOL];
    let best = -INF, code = i << 3;
    if (me === commitSide && C[b + LEFT] === 5 && pool === ALL_CARDS) {
      // A full reshuffle by the side that must commit: choose a whole order at once.
      const saved = ST[MAXD - 1 - d];
      saved.set(C);
      for (let p = 0; p < 120; p++) {
        C.set(saved);
        for (let j = 0; j < 5; j++) C[b + j] = PERMS[p][j];
        C[b + HEAD] = 0;
        C[b + N] = 5;
        C[b + POOL] = 0;
        const v = -negamax(d + 1, -beta, -alpha);
        if (v > best) { best = v; code = (i << 3) | 7; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
      }
      C.set(saved);
      flipCode = code;
      return best;
    }
    const first = ttBest >= 0 && (ttBest >> 3) === i && (ttBest & 7) > 0 && (ttBest & 7) < 6 ? (ttBest & 7) - 1 : -1;
    for (let k = -1; k < 5; k++) {
      const c = k < 0 ? first : k;
      if (c < 0 || (k >= 0 && c === first) || !(pool & (1 << c))) continue;
      C[b] = c;
      C[b + HEAD] = 0;
      C[b + N] = 1;
      C[b + POOL] = pool & ~(1 << c);
      const v = -negamax(d + 1, -beta, -alpha);
      if (v > best) { best = v; code = (i << 3) | (c + 1); }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    C[b + POOL] = pool;
    flipCode = code;
    return best;
  }

  // The side to move has no known card yet (e.g. at the very start): it picks one now.
  function chooseCardNow(d, alpha, beta) {
    const S = ST[d], C = ST[d + 1];
    const me = S[TOMOVE], b = HAND + HS * me;
    const pool = S[b + POOL];
    let best = -INF;
    for (let c = 0; c < 5; c++) {
      if (!(pool & (1 << c))) continue;
      C.set(S);
      C[b] = c;
      C[b + HEAD] = 0;
      C[b + N] = 1;
      C[b + POOL] = pool & ~(1 << c);
      const v = negamax(d + 1, alpha, beta); // same player still to move
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  /* Exact value (for the side to move) of every legal move from S. */
  function scoreRootMoves(S) {
    const me = S[TOMOVE], op = me ^ 1, b = HAND + HS * me;
    const F = new Int8Array(64), T = new Int8Array(64);
    let n = genMoves(S, me, faceUp(S, me), F, T);
    if (n === 0) { F[0] = -1; T[0] = -1; n = 1; }
    const out = [];
    for (let i = 0; i < n; i++) {
      const f = F[i], t = T[i];
      let v;
      if (f >= 0 && (t === S[KING + op] || (f === S[KING + me] && t === KING_START[op]))) {
        v = WIN - S[PLY];
      } else {
        const C = ST[1];
        C.set(S);
        applyMove(C, f, t);
        if (C[PLY] >= maxPly) v = 0;
        else if (!evalMode && C[b + N] === 0 && !C[FROZEN + me]) v = flipChoices(0, b, me, -INF, INF, i, -1);
        else v = -negamax(1, -INF, INF);
      }
      out.push({ from: f, to: t, value: v });
    }
    return out;
  }

  /* Value for the side to move. */
  function searchValue(S) {
    ST[0].set(S);
    return negamax(0, -INF, INF);
  }

  /* ---------- building search states from what the computer can see ---------- */

  function cardMask(list) { return list.reduce((m, c) => m | (1 << c), 0); }

  function boardState(view) {
    const S = new Int32Array(SLEN);
    for (let i = 0; i < 25; i++) {
      const p = view.board[i];
      if (p > 0) S[OCC] |= 1 << i;
      if (p < 0) S[OCC + 1] |= 1 << i;
      if (p === 2) S[KING] = i;
      if (p === -2) S[KING + 1] = i;
    }
    S[TOMOVE] = view.toMove;
    S[PLY] = view.moves[0] + view.moves[1];
    return S;
  }

  function setHand(S, p, queue, pool, left, frozen, next) {
    const b = HAND + HS * p;
    for (let i = 0; i < 5; i++) S[b + i] = i < queue.length ? queue[i] : 0;
    S[b + HEAD] = 0;
    S[b + N] = queue.length;
    S[b + POOL] = pool;
    S[b + LEFT] = left;
    S[b + NEXT] = next === undefined || next < 0 ? 0 : next + 1;
    S[FROZEN + p] = frozen ? 1 : 0;
  }

  /*
   * One "case" for the opponent's unknown cards: { cards, next }.
   *   - mid-cycle: `cards` is one possible order of their hidden cards after the face-up one
   *   - about to reshuffle (only the face-up card left): `next` is one possible next order
   *   - arranging at the start: `cards` is one possible opening order
   * null means "unknown" (proof searches, and Medium).
   */
  function setOpponent(S, view, cse, frozen) {
    const op = 1 - view.viewer, o = view.opponent;
    if (o.arranging) {
      if (cse) setHand(S, op, cse.cards.slice(0, o.cycleLength), 0, o.cycleLength, frozen);
      else setHand(S, op, [], ALL_CARDS, o.cycleLength, frozen);
      return;
    }
    const queue = [o.faceUp].concat(cse ? cse.cards : []);
    setHand(S, op, queue, cardMask(o.unplayed) & ~cardMask(queue), o.cardsLeftThisCycle, frozen, cse ? cse.next : -1);
  }

  function setMine(S, view, queue) {
    setHand(S, view.viewer, queue, 0, queue.length, false);
  }

  function orderedSelections(pool, k) {
    const out = [];
    (function rec(prefix, rest) {
      if (prefix.length === k) { out.push(prefix.slice()); return; }
      for (let i = 0; i < rest.length; i++) {
        prefix.push(rest[i]);
        rec(prefix, rest.slice(0, i).concat(rest.slice(i + 1)));
        prefix.pop();
      }
    })([], pool);
    return out;
  }

  // Every case for what the opponent could be holding (see setOpponent).
  function possibleCases(view) {
    const o = view.opponent;
    if (o.arranging) return orderedSelections([0, 1, 2, 3, 4], o.cycleLength).map((c) => ({ cards: c, next: -1 }));
    const k = o.cardsLeftThisCycle - 1;
    if (k === 0) return PERMS.map((p, i) => ({ cards: [], next: i }));
    return orderedSelections(o.unplayed.filter((c) => c !== o.faceUp), k).map((c) => ({ cards: c, next: -1 }));
  }

  // How many cards each side can play within `depth` moves from now (plus the one after,
  // which the position score looks at). Cases that agree on these cards score the same.
  function cardsUsed(view, depth) {
    const counts = [1, 1];
    let side = view.toMove;
    for (let i = 0; i < depth; i++) { counts[side]++; side = 1 - side; }
    return counts;
  }

  function caseKey(view, cse, count) {
    if (!cse) return '';
    const o = view.opponent;
    const seq = o.arranging ? cse.cards : [o.faceUp].concat(cse.cards, cse.next >= 0 ? PERMS[cse.next] : []);
    return seq.slice(0, count).join('');
  }

  function winChance(v) {
    if (v >= WIN_MIN) return 1;
    if (v <= -WIN_MIN) return 0;
    return 1 / (1 + Math.exp(-v / 250));
  }

  function plyOf(view) { return view.moves[0] + view.moves[1]; }

  function startBudget(endTime) { deadline = endTime; aborted = false; }
  function endBudget() { deadline = Infinity; aborted = false; }

  function setLimits(view, depth, proof) {
    maxPly = 2 * view.maxMovesEach;
    horizon = Math.min(maxPly, plyOf(view) + depth);
    evalMode = !proof;
    commitSide = proof ? view.viewer : -1;
  }

  function moveName(m) {
    const sq = (i) => String.fromCharCode(65 + (i % 5)) + (((i / 5) | 0) + 1);
    return m.from < 0 ? 'skip' : sq(m.from) + '-' + sq(m.to);
  }

  function orderName(order, len) {
    return order.slice(0, len === undefined ? 5 : len).map((c) => CARD_NAMES[c]).join(', ');
  }

  // Pick uniformly among the best items (within `margin` of the top score).
  function pickBest(items, key, margin, rng) {
    const top = Math.max(...items.map(key));
    if (top >= WIN_MIN) margin = 0; // a forced win: always take the fastest one
    const near = items.filter((x) => key(x) >= top - margin);
    return near[Math.floor(rng() * near.length)];
  }

  /* ---------- solving a matrix game (rows maximise, columns minimise) ---------- */

  function solveMatrix(A, iterations) {
    const R = A.length, C = A[0].length;
    const rReg = new Float64Array(R), cReg = new Float64Array(C);
    const rSum = new Float64Array(R), cSum = new Float64Array(C);
    const x = new Float64Array(R), y = new Float64Array(C);
    const strat = (reg, out) => {
      let s = 0;
      for (let i = 0; i < reg.length; i++) s += reg[i] > 0 ? reg[i] : 0;
      for (let i = 0; i < reg.length; i++) out[i] = s > 0 ? Math.max(reg[i], 0) / s : 1 / reg.length;
    };
    for (let it = 1; it <= iterations; it++) {
      strat(rReg, x);
      strat(cReg, y);
      // value of each row against y, each column against x
      let v = 0;
      const rv = new Float64Array(R), cv = new Float64Array(C);
      for (let i = 0; i < R; i++) {
        let s = 0;
        for (let j = 0; j < C; j++) s += A[i][j] * y[j];
        rv[i] = s;
        v += x[i] * s;
      }
      for (let j = 0; j < C; j++) {
        let s = 0;
        for (let i = 0; i < R; i++) s += A[i][j] * x[i];
        cv[j] = s;
      }
      for (let i = 0; i < R; i++) { rReg[i] = Math.max(0, rReg[i] + rv[i] - v); rSum[i] += it * x[i]; }
      for (let j = 0; j < C; j++) { cReg[j] = Math.max(0, cReg[j] + v - cv[j]); cSum[j] += it * y[j]; }
    }
    const norm = (a) => { const s = a.reduce((p, q) => p + q, 0); return Array.from(a, (q) => q / s); };
    const xs = norm(rSum), ys = norm(cSum);
    const rowValue = A.map((row) => row.reduce((s, a, j) => s + a * ys[j], 0));
    const colValue = A[0].map((_, j) => A.reduce((s, row, i) => s + row[j] * xs[i], 0));
    const lower = Math.min(...colValue); // what our mix guarantees whatever they hold
    const upper = Math.max(...rowValue);
    return { x: xs, y: ys, rowValue: rowValue, value: (lower + upper) / 2, lower: lower, upper: upper };
  }

  /* ---------- settings ---------- */

  // Hard searches deeper and deeper until its time budget runs out, then uses the
  // deepest search that finished. Depths are in moves (both sides counted).
  const HARD = {
    proofDepths: [2, 4, 6, 8, 10], // looking for a guaranteed win
    orderDepths: [2, 4, 6, 8],     // scoring card orders
    moveDepths: [2, 4, 6, 8],      // scoring moves
    proofMs: 1200,
    orderMs: 2500,
    moveMs: 1500,
    matrixIterations: 3000,
    nearBest: 0.02,      // orders within 2% win chance of the best are all "optimal"
    exploreShare: 0.2,   // share of picks spread evenly over the optimal orders
  };
  const MEDIUM = {
    planDepth: 10,       // its own cards for the rest of the cycle
    margin: 15,          // treats moves/orders this close as equally good, picks one at random
  };

  /* ---------- Medium ---------- */

  function mediumArrange(view, rng) {
    const me = view.viewer, len = view.me.cycleLength;
    const S0 = boardState(view);
    setOpponent(S0, view, null, true);
    setLimits(view, Math.min(MEDIUM.planDepth, 2 * len), false);
    clearMemory();
    const seen = new Map();
    const scored = [];
    for (const perm of PERMS) {
      const key = perm.slice(0, len).join('');
      if (seen.has(key)) continue;
      const S = S0.slice();
      setMine(S, view, perm.slice(0, len));
      let v = searchValue(S);
      if (S[TOMOVE] !== me) v = -v;
      seen.set(key, true);
      scored.push({ order: perm, value: v });
    }
    const pick = pickBest(scored, (x) => x.value, MEDIUM.margin, rng);
    scored.sort((a, b) => b.value - a.value);
    return {
      order: pick.order.slice(),
      reasoning: {
        level: 'Medium',
        kind: 'order',
        summary: 'Planned its own ' + len + ' cards' + (view.opponent.arranging ? ' (your cards unknown, ignored)' : ' against your face-up ' + CARD_NAMES[view.opponent.faceUp] + ' only') + '.',
        top: scored.slice(0, 6).map((x) => ({ order: orderName(x.order, len), score: x.value })),
        chosen: orderName(pick.order, len),
      },
    };
  }

  function mediumMove(view, rng) {
    const S = boardState(view);
    const mine = view.me.order.slice(view.me.index, view.me.cycleLength);
    setMine(S, view, mine);
    setOpponent(S, view, null, true);
    setLimits(view, Math.min(MEDIUM.planDepth, 2 * mine.length), false);
    clearMemory();
    ST[0].set(S);
    const moves = scoreRootMoves(S);
    const pick = pickBest(moves, (m) => m.value, MEDIUM.margin, rng);
    moves.sort((a, b) => b.value - a.value);
    return {
      move: { from: pick.from, to: pick.to },
      reasoning: {
        level: 'Medium',
        kind: 'move',
        summary: 'Looked at its own remaining cards and your face-up ' + CARD_NAMES[view.opponent.faceUp] + '; ignored your hidden cards.',
        top: moves.slice(0, 6).map((m) => ({ move: moveName(m), score: m.value })),
        chosen: moveName(pick),
      },
    };
  }

  /* ---------- Hard ---------- */

  // Win chance of each of our orders (rows) against each case of the opponent's cards
  // (columns), looking `depth` moves ahead. Returns null if the time budget ran out.
  function buildOrderMatrix(view, rows, cases, depth) {
    const me = view.viewer, len = view.me.cycleLength;
    setLimits(view, depth, false);
    clearMemory();
    const used = cardsUsed(view, depth);
    const cache = new Map();
    const M = [];
    for (const perm of rows) {
      const row = [];
      const rowKey = perm.slice(0, Math.min(len, used[me])).join('');
      for (const h of cases) {
        const key = rowKey + '|' + caseKey(view, h, used[1 - me]);
        let w = cache.get(key);
        if (w === undefined) {
          const S = boardState(view);
          setMine(S, view, perm.slice(0, len));
          setOpponent(S, view, h, false);
          let v = searchValue(S);
          if (aborted) return null;
          if (S[TOMOVE] !== me) v = -v;
          w = winChance(v);
          cache.set(key, w);
        }
        row.push(w);
      }
      M.push(row);
    }
    return M;
  }

  // Our distinct orders for a cycle of `len` cards (the 5th card only matters if len is 5).
  function distinctOrders(len) {
    const rows = [], seen = new Set();
    for (const perm of PERMS) {
      const key = perm.slice(0, len).join('');
      if (!seen.has(key)) { seen.add(key); rows.push(perm); }
    }
    return rows;
  }

  function hardArrange(view, rng) {
    const me = view.viewer, len = view.me.cycleLength;
    const t0 = Date.now();
    const rows = distinctOrders(len);

    // Opening: both sides arrange blind. Use the pre-computed mix if there is one.
    if (view.opponent.arranging && plyOf(view) === 0 && root.Janggi5OpeningBook) {
      const book = root.Janggi5OpeningBook;
      const mixKey = view.toMove === me ? 'first' : 'second';
      const mixTable = book[mixKey];
      const r = rng();
      let acc = 0, chosen = mixTable[mixTable.length - 1];
      for (const entry of mixTable) { acc += entry.p; if (r <= acc) { chosen = entry; break; } }
      return {
        order: chosen.order.slice(),
        reasoning: {
          level: 'Hard', kind: 'order',
          summary: 'Opening: picked from its pre-computed best mix of opening orders (as the ' + mixKey + ' player).',
          top: mixTable.slice(0, 6).map((e) => ({ order: orderName(e.order, len), chance: e.p })),
          chosen: orderName(chosen.order, len),
        },
      };
    }

    // 1. Is there an order that wins whatever the opponent holds? (shortest wins first)
    let proofs = [];
    const S0 = boardState(view);
    setOpponent(S0, view, null, false);
    const proofEnd = Date.now() + HARD.proofMs;
    for (const depth of HARD.proofDepths) {
      startBudget(proofEnd);
      setLimits(view, depth, true);
      clearMemory();
      const mineUsed = cardsUsed(view, depth)[me];
      const cache = new Map();
      for (const perm of rows) {
        const key = perm.slice(0, Math.min(len, mineUsed)).join('');
        let v = cache.get(key);
        if (v === undefined) {
          const S = S0.slice();
          setMine(S, view, perm.slice(0, len));
          v = searchValue(S);
          if (aborted) break;
          if (S[TOMOVE] !== me) v = -v;
          cache.set(key, v);
        }
        if (v >= WIN_MIN) proofs.push({ order: perm, value: v });
      }
      if (proofs.length || aborted || plyOf(view) + depth >= 2 * view.maxMovesEach) break;
    }
    endBudget();
    if (proofs.length) {
      const pick = pickBest(proofs, (x) => x.value, 0, rng);
      return {
        order: pick.order.slice(),
        reasoning: {
          level: 'Hard', kind: 'order',
          summary: 'Found ' + proofs.length + ' forcing order(s): wins within ' + (WIN - pick.value - plyOf(view)) + ' moves whatever you hold.',
          top: proofs.slice(0, 6).map((x) => ({ order: orderName(x.order, len), forcedWinIn: WIN - x.value - plyOf(view) })),
          chosen: orderName(pick.order, len),
          ms: Date.now() - t0,
        },
      };
    }

    // 2. Score every order against every order the opponent could hold, then mix.
    const hidden = possibleCases(view);
    let A = null, usedDepth = 0;
    const orderEnd = Date.now() + HARD.orderMs;
    for (const depth of HARD.orderDepths) {
      startBudget(A ? orderEnd : Infinity); // the shallowest pass always finishes
      const M = buildOrderMatrix(view, rows, hidden, depth);
      if (!M) break;
      A = M;
      usedDepth = depth;
      if (plyOf(view) + depth >= 2 * view.maxMovesEach) break;
    }
    endBudget();
    const eq = solveMatrix(A, HARD.matrixIterations);
    const optimal = [];
    rows.forEach((perm, i) => {
      if (eq.rowValue[i] >= eq.upper - HARD.nearBest || eq.x[i] > 0.01) optimal.push(i);
    });
    const prob = rows.map((_, i) => (1 - HARD.exploreShare) * eq.x[i] + (optimal.includes(i) ? HARD.exploreShare / optimal.length : 0));
    const total = prob.reduce((a, b) => a + b, 0);
    let r = rng() * total, chosenIdx = optimal[0];
    for (let i = 0; i < rows.length; i++) { r -= prob[i]; if (r <= 0) { chosenIdx = i; break; } }
    const ranked = rows.map((perm, i) => ({ i: i, perm: perm, p: prob[i] / total, v: eq.rowValue[i] }))
      .sort((a, b) => b.p - a.p || b.v - a.v);
    return {
      order: rows[chosenIdx].slice(),
      reasoning: {
        level: 'Hard', kind: 'order',
        summary: 'No forcing order. Scored ' + rows.length + ' orders against ' + hidden.length + ' possible hidden order(s) of yours, looking ' +
          usedDepth + ' moves ahead; ' + optimal.length + ' count as optimal. Expected win chance ' + Math.round(100 * eq.value) + '%.',
        top: ranked.slice(0, 6).map((x) => ({ order: orderName(x.perm, len), chance: x.p, winChance: x.v })),
        chosen: orderName(rows[chosenIdx], len),
        ms: Date.now() - t0,
      },
    };
  }

  function hardMove(view, rng) {
    const t0 = Date.now();
    const mine = view.me.order.slice(view.me.index, view.me.cycleLength);

    // 1. A win that works whatever the opponent's hidden cards are (shortest first).
    const P = boardState(view);
    setMine(P, view, mine);
    setOpponent(P, view, null, false);
    let proven = [];
    const proofEnd = Date.now() + HARD.proofMs;
    for (const depth of HARD.proofDepths) {
      startBudget(proofEnd);
      setLimits(view, depth, true);
      clearMemory();
      ST[0].set(P);
      const scored = scoreRootMoves(P);
      if (aborted) break;
      proven = scored.filter((m) => m.value >= WIN_MIN);
      if (proven.length || plyOf(view) + depth >= 2 * view.maxMovesEach) break;
    }
    endBudget();
    if (proven.length) {
      const pick = pickBest(proven, (m) => m.value, 0, rng);
      return {
        move: { from: pick.from, to: pick.to },
        reasoning: {
          level: 'Hard', kind: 'move',
          summary: 'Forced win found: wins within ' + (WIN - pick.value - plyOf(view)) + ' moves whatever you hold.',
          top: proven.slice(0, 6).map((m) => ({ move: moveName(m), forcedWinIn: WIN - m.value - plyOf(view) })),
          chosen: moveName(pick),
          ms: Date.now() - t0,
        },
      };
    }

    // 2. Best average over every order the opponent could hold.
    const hidden = possibleCases(view);
    let totals = null, usedDepth = 0;
    const moveEnd = Date.now() + HARD.moveMs;
    for (const depth of HARD.moveDepths) {
      startBudget(totals ? moveEnd : Infinity); // the shallowest pass always finishes
      setLimits(view, depth, false);
      clearMemory();
      const theirUsed = cardsUsed(view, depth)[1 - view.viewer];
      const cache = new Map();
      let sums = null;
      for (const h of hidden) {
        const key = caseKey(view, h, theirUsed);
        let scored = cache.get(key);
        if (!scored) {
          const S = boardState(view);
          setMine(S, view, mine);
          setOpponent(S, view, h, false);
          ST[0].set(S);
          scored = scoreRootMoves(S);
          if (aborted) break;
          cache.set(key, scored);
        }
        if (!sums) sums = scored.map((m) => ({ from: m.from, to: m.to, sum: 0, worst: 1 }));
        scored.forEach((m, i) => {
          const w = winChance(m.value);
          sums[i].sum += w;
          sums[i].worst = Math.min(sums[i].worst, w);
        });
      }
      if (aborted) break;
      totals = sums;
      usedDepth = depth;
      if (plyOf(view) + depth >= 2 * view.maxMovesEach) break;
    }
    endBudget();
    totals.forEach((m) => { m.avg = m.sum / hidden.length; });
    const pick = pickBest(totals, (m) => m.avg + 0.001 * m.worst, 0.0005, rng);
    totals.sort((a, b) => b.avg - a.avg);
    return {
      move: { from: pick.from, to: pick.to },
      reasoning: {
        level: 'Hard', kind: 'move',
        summary: 'Averaged each move over ' + hidden.length + ' possible hidden order(s) of yours, looking ' + usedDepth + ' moves ahead.',
        top: totals.slice(0, 6).map((m) => ({ move: moveName(m), winChance: m.avg, worstCase: m.worst })),
        chosen: moveName(pick),
        ms: Date.now() - t0,
      },
    };
  }

  /* ---------- public ---------- */

  function chooseArrangement(view, level, rng) {
    const r = rng || Math.random;
    return level === 'hard' ? hardArrange(view, r) : mediumArrange(view, r);
  }

  function chooseMove(view, level, rng) {
    const r = rng || Math.random;
    return level === 'hard' ? hardMove(view, r) : mediumMove(view, r);
  }

  const api = {
    chooseArrangement, chooseMove,
    HARD, MEDIUM, PERMS, CARD_NAMES,
    // exposed for tests and the opening-book builder
    internals: {
      SLEN, HAND, HS, N, HEAD, POOL, LEFT, NEXT, OCC, KING, TOMOVE, PLY, WIN, WIN_MIN,
      genMoves, applyMove, boardState, setHand, setMine, setOpponent, possibleCases,
      searchValue, scoreRootMoves, clearMemory, solveMatrix, winChance, buildOrderMatrix, distinctOrders,
      setLimits, setSearch: (o) => { maxPly = o.maxPly; horizon = o.horizon; evalMode = o.evalMode; commitSide = o.commitSide === undefined ? -1 : o.commitSide; },
      nodes: () => nodes, resetNodes: () => { nodes = 0; },
    },
  };
  root.Janggi5AI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
