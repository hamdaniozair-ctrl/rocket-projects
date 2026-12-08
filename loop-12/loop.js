/*
 * Loop 12 — puzzle engine (no DOM code in here, so it also runs in a Web Worker).
 *
 * The board is an n×n grid of squares. Fences go on the lines between the
 * dots. A solution is one closed loop of fences: every dot touches 0 or 2
 * fences, and all fences belong to the same loop. A number in a square says
 * how many of that square's four sides are fences.
 *
 * How puzzles are generated:
 *   1. Start with every square inside the loop and carve random bites in from
 *      the edges (never leaving holes), so the loop winds across the whole
 *      board. Loops that leave a side or corner empty are thrown away.
 *   2. Reveal a few random numbers, then let the logic solver work. Whenever it
 *      gets stuck, reveal one more number next to the part it can't work out.
 *   3. Once the solver can work out every line, try hiding numbers again and
 *      keep each one hidden if the puzzle can still be solved by logic alone.
 *
 * Because the solver only makes moves that are forced, a puzzle it can finish
 * has exactly one solution, and a person can reach it without guessing.
 *
 * Edges are numbered: horizontal edges first (row r of dots, column c),
 * then vertical edges. Edge state while solving: -1 unknown, 0 no fence, 1 fence.
 */
(function (root) {
  'use strict';

  // ---------- Randomness (seedable so a puzzle can be replayed) ----------

  function makeRng(seed) {
    if (seed == null || Number.isNaN(seed)) return Math.random;
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- Grid geometry ----------

  const geomCache = new Map();

  function geometry(n) {
    if (geomCache.has(n)) return geomCache.get(n);
    const W = n + 1; // dots per row
    const H = W * n; // number of horizontal edges
    const E = H + n * W;
    const hEdge = (r, c) => r * n + c; // dot (r,c) → (r,c+1)
    const vEdge = (r, c) => H + r * W + c; // dot (r,c) → (r+1,c)

    const cellEdges = [];
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) cellEdges.push([hEdge(r, c), hEdge(r + 1, c), vEdge(r, c), vEdge(r, c + 1)]);

    const edgeVerts = new Int32Array(E * 2);
    for (let r = 0; r <= n; r++)
      for (let c = 0; c < n; c++) {
        const e = hEdge(r, c);
        edgeVerts[2 * e] = r * W + c;
        edgeVerts[2 * e + 1] = r * W + c + 1;
      }
    for (let r = 0; r < n; r++)
      for (let c = 0; c <= n; c++) {
        const e = vEdge(r, c);
        edgeVerts[2 * e] = r * W + c;
        edgeVerts[2 * e + 1] = (r + 1) * W + c;
      }

    const vertEdges = Array.from({ length: W * W }, () => []);
    for (let e = 0; e < E; e++) {
      vertEdges[edgeVerts[2 * e]].push(e);
      vertEdges[edgeVerts[2 * e + 1]].push(e);
    }

    // The squares on either side of each edge (-1 = off the board).
    const edgeCells = new Int32Array(E * 2).fill(-1);
    cellEdges.forEach((es, cell) =>
      es.forEach((e) => {
        if (edgeCells[2 * e] === -1) edgeCells[2 * e] = cell;
        else edgeCells[2 * e + 1] = cell;
      })
    );

    // The edge joining two dots, or -1 if they aren't next to each other.
    function edgeBetween(u, v) {
      const ru = Math.floor(u / W);
      const cu = u % W;
      const rv = Math.floor(v / W);
      const cv = v % W;
      if (ru === rv && Math.abs(cu - cv) === 1) return hEdge(ru, Math.min(cu, cv));
      if (cu === cv && Math.abs(ru - rv) === 1) return vEdge(Math.min(ru, rv), cu);
      return -1;
    }

    const g = { n, W, H, E, V: W * W, N: n * n, hEdge, vEdge, cellEdges, edgeVerts, vertEdges, edgeCells, edgeBetween };
    geomCache.set(n, g);
    return g;
  }

  // ---------- Random loop ----------

  function neighbours(n, cell) {
    const r = Math.floor(cell / n);
    const c = cell % n;
    const out = [];
    if (r > 0) out.push(cell - n);
    if (r < n - 1) out.push(cell + n);
    if (c > 0) out.push(cell - 1);
    if (c < n - 1) out.push(cell + 1);
    return out;
  }

  // A connected blob's outline is one simple loop if the blob has no holes
  // and never touches itself only at a corner.
  function regionOk(n, inside) {
    for (let r = 1; r < n; r++)
      for (let c = 1; c < n; c++) {
        const a = inside[(r - 1) * n + c - 1];
        const b = inside[(r - 1) * n + c];
        const d = inside[r * n + c - 1];
        const e = inside[r * n + c];
        if (a === e && b === d && a !== b) return false;
      }
    const N = n * n;
    const seen = new Uint8Array(N);
    const stack = [];
    let outside = 0;
    for (let cell = 0; cell < N; cell++) {
      if (inside[cell]) continue;
      outside++;
      const r = Math.floor(cell / n);
      const c = cell % n;
      if (r === 0 || c === 0 || r === n - 1 || c === n - 1) {
        seen[cell] = 1;
        stack.push(cell);
      }
    }
    let reached = stack.length;
    while (stack.length) {
      for (const nb of neighbours(n, stack.pop())) {
        if (!inside[nb] && !seen[nb]) {
          seen[nb] = 1;
          reached++;
          stack.push(nb);
        }
      }
    }
    return reached === outside;
  }

  function insideConnected(n, inside) {
    const N = n * n;
    let first = -1;
    let total = 0;
    for (let cell = 0; cell < N; cell++)
      if (inside[cell]) {
        total++;
        if (first < 0) first = cell;
      }
    if (!total) return false;
    const seen = new Uint8Array(N);
    const stack = [first];
    seen[first] = 1;
    let reached = 1;
    while (stack.length)
      for (const nb of neighbours(n, stack.pop()))
        if (inside[nb] && !seen[nb]) {
          seen[nb] = 1;
          reached++;
          stack.push(nb);
        }
    return reached === total;
  }

  // True if the loop reaches all four sides of the board and passes within one
  // square of every square, so no corner or side is left empty.
  function spansGrid(n, inside) {
    const N = n * n;
    let top = false;
    let bottom = false;
    let left = false;
    let right = false;
    const touched = new Uint8Array(N); // squares with at least one fence
    for (let cell = 0; cell < N; cell++) {
      const r = Math.floor(cell / n);
      const c = cell % n;
      if (inside[cell]) {
        if (r === 0) top = true;
        if (r === n - 1) bottom = true;
        if (c === 0) left = true;
        if (c === n - 1) right = true;
      }
      const onEdge = r === 0 || c === 0 || r === n - 1 || c === n - 1;
      if ((inside[cell] && onEdge) || neighbours(n, cell).some((nb) => inside[nb] !== inside[cell])) touched[cell] = 1;
    }
    if (!(top && bottom && left && right)) return false;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        let near = false;
        for (let dr = -1; dr <= 1 && !near; dr++)
          for (let dc = -1; dc <= 1 && !near; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < n && cc >= 0 && cc < n && touched[rr * n + cc]) near = true;
          }
        if (!near) return false;
      }
    return true;
  }

  // By how many sides a square already touches the outside. Squares open on
  // one side are carved most often, so bites reach deep into the board.
  const CARVE_WEIGHT = [0, 4, 1, 0.3, 0];

  // Starts with the whole board inside the loop and carves random bites in
  // from the edges until 40–60% is left. Keeps only loops that span the grid.
  function randomRegion(n, rng) {
    const N = n * n;
    for (;;) {
      const target = Math.round(N * (0.4 + rng() * 0.2));
      const inside = new Uint8Array(N).fill(1);
      let size = N;
      let fails = 0;
      while (size > target && fails < 4 * N) {
        const options = [];
        const weights = [];
        let total = 0;
        for (let cell = 0; cell < N; cell++) {
          if (!inside[cell]) continue;
          const r = Math.floor(cell / n);
          const c = cell % n;
          let open = (r === 0) + (r === n - 1) + (c === 0) + (c === n - 1);
          for (const nb of neighbours(n, cell)) open += 1 - inside[nb];
          if (!open) continue;
          const w = CARVE_WEIGHT[Math.min(open, 4)];
          if (!w) continue;
          options.push(cell);
          weights.push(w);
          total += w;
        }
        if (!options.length) break;
        let pickAt = rng() * total;
        let k = 0;
        while (k < options.length - 1 && (pickAt -= weights[k]) > 0) k++;
        const cell = options[k];
        inside[cell] = 0;
        if (regionOk(n, inside) && insideConnected(n, inside)) size--;
        else {
          inside[cell] = 1;
          fails++;
        }
      }
      if (size <= target + 1 && spansGrid(n, inside)) return inside;
    }
  }

  function linesFromRegion(g, inside) {
    const lines = new Int8Array(g.E);
    for (let e = 0; e < g.E; e++) {
      const a = g.edgeCells[2 * e];
      const b = g.edgeCells[2 * e + 1];
      lines[e] = (a < 0 ? 0 : inside[a]) !== (b < 0 ? 0 : inside[b]) ? 1 : 0;
    }
    return lines;
  }

  // ---------- Checking a finished answer ----------

  // `lines[e] === 1` means a fence. Returns true if it is one closed loop that
  // fits every number. Used to check a player's answer, so any valid loop is
  // accepted, even one different from the generated answer.
  function isValid(g, clues, lines) {
    for (let cell = 0; cell < clues.length; cell++) {
      if (clues[cell] < 0) continue;
      let k = 0;
      for (const e of g.cellEdges[cell]) if (lines[e] === 1) k++;
      if (k !== clues[cell]) return false;
    }
    let total = 0;
    let first = -1;
    for (let v = 0; v < g.V; v++) {
      let deg = 0;
      for (const e of g.vertEdges[v]) if (lines[e] === 1) deg++;
      if (deg !== 0 && deg !== 2) return false;
    }
    for (let e = 0; e < g.E; e++) {
      if (lines[e] === 1) {
        total++;
        if (first < 0) first = e;
      }
    }
    if (!total) return false;
    // Every fence must be reachable from the first one (a single loop).
    const seen = new Uint8Array(g.E);
    const stack = [first];
    seen[first] = 1;
    let count = 0;
    while (stack.length) {
      const e = stack.pop();
      count++;
      for (const v of [g.edgeVerts[2 * e], g.edgeVerts[2 * e + 1]])
        for (const f of g.vertEdges[v])
          if (lines[f] === 1 && !seen[f]) {
            seen[f] = 1;
            stack.push(f);
          }
    }
    return count === total;
  }

  // ---------- Solver ----------
  //
  // Keeps running counts so each rule is a quick check:
  //   cf/cu  fences / unknown edges around each square
  //   vf/vu  fences / unknown edges at each dot
  //   mate   for a dot at the end of a fence path, the dot at the other end
  //   plen   that path's length
  // Changes are pushed onto a work queue, so only squares and dots next to a
  // change get looked at again.

  class Solver {
    constructor(g, clues) {
      this.g = g;
      this.clues = clues;
      const { E, V, N } = g;
      this.st = new Int8Array(E).fill(-1);
      this.vf = new Int8Array(V);
      this.vu = new Int8Array(V);
      for (let v = 0; v < V; v++) this.vu[v] = g.vertEdges[v].length;
      this.cf = new Int8Array(N);
      this.cu = new Int8Array(N).fill(4);
      this.mate = new Int32Array(V).fill(-1);
      this.plen = new Int32Array(V);
      this.fences = 0;
      this.closed = 0;
      this.unknown = E;
      this.queue = new Int32Array(N + V);
      this.qn = 0;
      this.inq = new Uint8Array(N + V);
      this.trail = new Int32Array(E);
      this.tp = 0;
      for (let x = 0; x < N + V; x++) this.push(x);
    }

    push(x) {
      if (!this.inq[x]) {
        this.inq[x] = 1;
        this.queue[this.qn++] = x;
      }
    }

    snapshot(buf) {
      if (!buf) {
        const { E, V, N } = this.g;
        buf = {
          st: new Int8Array(E),
          vf: new Int8Array(V),
          vu: new Int8Array(V),
          cf: new Int8Array(N),
          cu: new Int8Array(N),
          mate: new Int32Array(V),
          plen: new Int32Array(V),
        };
      }
      buf.st.set(this.st);
      buf.vf.set(this.vf);
      buf.vu.set(this.vu);
      buf.cf.set(this.cf);
      buf.cu.set(this.cu);
      buf.mate.set(this.mate);
      buf.plen.set(this.plen);
      buf.fences = this.fences;
      buf.closed = this.closed;
      buf.unknown = this.unknown;
      buf.tp = this.tp;
      return buf;
    }

    restore(buf) {
      this.st.set(buf.st);
      this.vf.set(buf.vf);
      this.vu.set(buf.vu);
      this.cf.set(buf.cf);
      this.cu.set(buf.cu);
      this.mate.set(buf.mate);
      this.plen.set(buf.plen);
      this.fences = buf.fences;
      this.closed = buf.closed;
      this.unknown = buf.unknown;
      this.tp = buf.tp;
      for (let i = 0; i < this.qn; i++) this.inq[this.queue[i]] = 0;
      this.qn = 0;
    }

    // Sets an edge. Returns false if that breaks a rule.
    assign(e, val) {
      const st = this.st;
      if (st[e] === val) return true;
      if (st[e] !== -1) return false;
      const { edgeVerts, edgeCells, N } = this.g;
      st[e] = val;
      this.unknown--;
      this.trail[this.tp++] = e;
      const a = edgeVerts[2 * e];
      const b = edgeVerts[2 * e + 1];
      const c1 = edgeCells[2 * e];
      const c2 = edgeCells[2 * e + 1];
      this.vu[a]--;
      this.vu[b]--;
      if (c1 >= 0) this.cu[c1]--;
      if (c2 >= 0) this.cu[c2]--;
      if (val === 1) {
        this.vf[a]++;
        this.vf[b]++;
        if (c1 >= 0) this.cf[c1]++;
        if (c2 >= 0) this.cf[c2]++;
        if (!this.link(a, b)) return false;
      }
      this.push(N + a);
      this.push(N + b);
      if (c1 >= 0) this.push(c1);
      if (c2 >= 0) this.push(c2);
      return true;
    }

    // Joins the fence paths at dots a and b after a new fence a–b.
    link(a, b) {
      const { vf, mate, plen } = this;
      if (this.closed) return false; // the loop is already closed: no more fences allowed
      this.fences++;
      if (vf[a] > 2 || vf[b] > 2) return false;
      let endA = a;
      let lenA = 0;
      if (vf[a] === 2) {
        endA = mate[a];
        lenA = plen[a];
        mate[a] = -1;
      }
      let endB = b;
      let lenB = 0;
      if (vf[b] === 2) {
        endB = mate[b];
        lenB = plen[b];
        mate[b] = -1;
      }
      if (endA === b) {
        // This fence closes a loop. It must contain every fence.
        if (lenA + 1 !== this.fences) return false;
        this.closed = 1;
        return true;
      }
      const len = lenA + lenB + 1;
      mate[endA] = endB;
      mate[endB] = endA;
      plen[endA] = plen[endB] = len;
      // Joining the two ends now would close a loop that leaves other fences out.
      if (len < this.fences) {
        const f = this.g.edgeBetween(endA, endB);
        if (f >= 0 && this.st[f] === -1 && !this.assign(f, 0)) return false;
      }
      return true;
    }

    setAll(es, val) {
      for (const e of es) if (this.st[e] === -1 && !this.assign(e, val)) return false;
      return true;
    }

    // Applies forced moves until nothing changes. Returns false on a contradiction.
    propagate() {
      const { N, cellEdges, vertEdges, E } = this.g;
      const { clues, cf, cu, vf, vu } = this;
      for (;;) {
        while (this.qn > 0) {
          const x = this.queue[--this.qn];
          this.inq[x] = 0;
          if (x < N) {
            const k = clues[x];
            if (k < 0) continue;
            const L = cf[x];
            const U = cu[x];
            if (L > k || L + U < k) return false;
            if (U) {
              if (L === k) {
                if (!this.setAll(cellEdges[x], 0)) return false;
              } else if (L + U === k) {
                if (!this.setAll(cellEdges[x], 1)) return false;
              }
            }
          } else {
            const v = x - N;
            const L = vf[v];
            const U = vu[v];
            if (L > 2) return false;
            if (!U) {
              if (L === 1) return false;
              continue;
            }
            if (L === 2) {
              if (!this.setAll(vertEdges[v], 0)) return false;
            } else if (U === 1 && L <= 1) {
              if (!this.setAll(vertEdges[v], L)) return false; // the last open edge: fence if L is 1, else none
            }
          }
        }
        if (!this.closed || !this.unknown) return true;
        // The loop is closed, so every other edge is empty.
        for (let e = 0; e < E; e++) if (this.st[e] === -1 && !this.assign(e, 0)) return false;
      }
    }

    // A path's two ends can't be joined while other fences exist outside it.
    closureRule() {
      const { vf, mate, plen, st } = this;
      let changed = false;
      for (let v = 0; v < this.g.V; v++) {
        if (vf[v] !== 1 || plen[v] >= this.fences) continue;
        const f = this.g.edgeBetween(v, mate[v]);
        if (f >= 0 && st[f] === -1) {
          if (!this.assign(f, 0)) return -1;
          changed = true;
        }
      }
      return changed ? 1 : 0;
    }

    // Logic-only solve: forced moves plus "what if" trials (try an edge each
    // way; if one way breaks a rule, the other is forced; anything both ways
    // agree on is forced too). Returns 1 solved, 0 stuck, -1 no solution.
    deduce() {
      const { E } = this.g;
      if (!this.propagate()) return -1;
      const base = this.snapshot();
      const changes = new Int32Array(E);
      const values = new Int8Array(E);
      for (;;) {
        if (!this.unknown) return this.closed ? 1 : -1;
        const cr = this.closureRule();
        if (cr < 0 || !this.propagate()) return -1;
        if (cr > 0) continue;

        let progress = false;
        for (let e = 0; e < E; e++) {
          if (this.st[e] !== -1) continue;
          this.snapshot(base);
          const ok1 = this.assign(e, 1) && this.propagate();
          let nc = 0;
          if (ok1) {
            for (let i = base.tp; i < this.tp; i++) {
              const f = this.trail[i];
              changes[nc] = f;
              values[nc++] = this.st[f];
            }
          }
          this.restore(base);
          const ok0 = this.assign(e, 0) && this.propagate();
          if (!ok1 && !ok0) return -1;
          if (!ok1) {
            progress = true; // e must be empty; keep what followed from that
            continue;
          }
          if (!ok0) {
            this.restore(base); // e must be a fence
            if (!this.assign(e, 1) || !this.propagate()) return -1;
            progress = true;
            continue;
          }
          // Both ways work: keep only what they agree on.
          let common = 0;
          for (let i = 0; i < nc; i++) if (changes[i] !== e && this.st[changes[i]] === values[i]) changes[common++] = changes[i];
          if (!common) {
            this.restore(base);
            continue;
          }
          const keep = [];
          for (let i = 0; i < common; i++) keep.push(changes[i], this.st[changes[i]]);
          this.restore(base);
          for (let i = 0; i < keep.length; i += 2) if (!this.assign(keep[i], keep[i + 1])) return -1;
          if (!this.propagate()) return -1;
          progress = true;
        }
        if (!progress) return 0;
      }
    }
  }

  // Solves by logic alone. status: 1 solved (so the answer is unique), 0 stuck, -1 impossible.
  function solveLogic(g, clues) {
    const s = new Solver(g, Int8Array.from(clues));
    const status = s.deduce();
    return { status, lines: status === 1 ? Array.from(s.st) : null };
  }

  // Counts solutions by trying both options whenever logic gets stuck,
  // stopping once `limit` are found. Used for testing.
  function countSolutions(g, clues, limit = 2) {
    const s = new Solver(g, Int8Array.from(clues));
    let count = 0;
    let solution = null;
    const pick = () => {
      // Prefer extending the end of a path: it forces the most.
      for (let v = 0; v < g.V; v++) {
        if (s.vf[v] !== 1) continue;
        for (const e of g.vertEdges[v]) if (s.st[e] === -1) return e;
      }
      for (let e = 0; e < g.E; e++) if (s.st[e] === -1) return e;
      return -1;
    };
    const search = () => {
      if (s.deduce() < 0) return;
      const e = pick();
      if (e < 0) {
        if (isValid(g, clues, s.st)) {
          count++;
          if (!solution) solution = Array.from(s.st);
        }
        return;
      }
      const snap = s.snapshot();
      for (const val of [1, 0]) {
        if (count >= limit) return;
        if (s.assign(e, val)) search();
        s.restore(snap);
      }
    };
    search();
    return { count, solution };
  }

  // ---------- Puzzle generation ----------

  // Revealed squares must be more than 25% and less than 50% of the board.
  function clueRange(n) {
    const N = n * n;
    return { min: Math.floor(N / 4) + 1, max: Math.ceil(N / 2) - 1 };
  }

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // Builds a puzzle that logic alone can solve, with about clueFraction of the
  // squares revealed. Some loops need more numbers than others, so it keeps
  // trying new loops for up to timeBudget ms and returns the one closest to
  // the target (big boards only; small ones hit the target straight away).
  function generatePuzzle(n, clueFraction, seed, timeBudget = 2500) {
    const rng = makeRng(seed);
    const g = geometry(n);
    const N = g.N;
    const { min, max } = clueRange(n);
    const target = Math.min(max, Math.max(min, Math.round(N * clueFraction)));
    const goodEnough = target + Math.max(1, Math.round(N * 0.02));
    const t0 = now();
    let best = null;

    for (let attempt = 0; attempt < 50; attempt++) {
      if (best && (best.count <= goodEnough || now() - t0 > timeBudget)) break;
      const lines = linesFromRegion(g, randomRegion(n, rng));
      const full = new Int8Array(N);
      for (let cell = 0; cell < N; cell++) for (const e of g.cellEdges[cell]) full[cell] += lines[e];

      // 1. Reveal numbers until logic can finish the puzzle.
      const clues = new Int8Array(N).fill(-1);
      let count = 0;
      for (const cell of shuffle(rng, [...Array(N).keys()]).slice(0, Math.round(target * 0.6))) {
        clues[cell] = full[cell];
        count++;
      }
      const s = new Solver(g, clues);
      for (;;) {
        const r = s.deduce();
        if (r === 1) break;
        if (r < 0) throw new Error('Solver contradiction');
        // Stuck: reveal a hidden number next to an edge it can't work out yet.
        const options = [];
        for (let cell = 0; cell < N; cell++) if (clues[cell] < 0 && s.cu[cell] > 0) options.push(cell);
        const cell = options[Math.floor(rng() * options.length)];
        clues[cell] = full[cell];
        count++;
        s.push(cell);
      }
      // Safety check: the only solution must be the loop we started from.
      if (s.st.some((v, e) => v !== lines[e])) throw new Error('Solver mismatch');

      // 2. Hide numbers again while logic can still solve it. Try 0s first:
      //    they give a lot away, so fewer of them makes a better puzzle.
      const shownCells = shuffle(rng, [...Array(N).keys()].filter((c) => clues[c] >= 0));
      const shown = shownCells.filter((c) => clues[c] === 0).concat(shownCells.filter((c) => clues[c] > 0));
      for (const cell of shown) {
        if (count <= target) break;
        if (count <= max && now() - t0 > 2 * timeBudget) break;
        clues[cell] = -1;
        if (solveLogic(g, clues).status === 1) count--;
        else clues[cell] = full[cell];
      }
      if (count > max) continue; // too many numbers needed: try another loop

      // 3. Top up to the target so every puzzle of a level shows about as many
      //    numbers (extra numbers never hurt uniqueness).
      for (const cell of shuffle(rng, [...Array(N).keys()])) {
        if (count >= target) break;
        if (clues[cell] < 0) {
          clues[cell] = full[cell];
          count++;
        }
      }
      if (!best || count < best.count) best = { count, puzzle: { n, clues: Array.from(clues), solution: Array.from(lines) } };
    }
    if (best) return best.puzzle;
    throw new Error('Could not generate a puzzle');
  }

  const api = { spansGrid, geometry, generatePuzzle, countSolutions, solveLogic, isValid, clueRange, linesFromRegion, regionOk, makeRng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Loop = api;
})(typeof window !== 'undefined' ? window : globalThis);
