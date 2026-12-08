/* Loop 12 — page logic: levels, drawing on the grid, timer, submit and leaderboard. */
(() => {
  'use strict';

  const { geometry, generatePuzzle, isValid } = window.Loop;

  // Difficulty presets. clueFraction = share of squares that show a number
  // (always kept above 25% and below 50%).
  const LEVELS = [
    { id: 'easy', name: 'Easy', n: 5, clueFraction: 0.48 },
    { id: 'medium', name: 'Medium', n: 8, clueFraction: 0.42 },
    { id: 'hard', name: 'Hard', n: 12, clueFraction: 0.37 },
  ];

  const PENALTY_MS = 10_000;
  const MAX_SCORE_MS = 3 * 60 * 60 * 1000; // the online table accepts times up to 3 hours
  const FAIL_MSG = 'Recheck your puzzle, one of the conditions is unsatisfied';
  const S = 60; // square size in SVG units
  const M = 22; // margin around the grid
  const EMPTY = 0;
  const FENCE = 1;
  const CROSS = 2;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const $ = (sel) => document.querySelector(sel);
  const els = {
    board: $('#board'),
    start: $('#start-screen'),
    startBtn: $('#start-btn'),
    levelLabel: $('#level'),
    levels: [...document.querySelectorAll('[data-level]')],
    timer: $('#timer'),
    tools: [...document.querySelectorAll('[data-tool]')],
    undo: $('#undo'),
    clear: $('#clear'),
    actions: $('#actions'),
    submit: $('#submit'),
    msg: $('#msg'),
    giveUp: $('#giveup'),
    result: $('#result'),
    resultTitle: $('#result-title'),
    resultDetail: $('#result-detail'),
    initialsWrap: $('#initials-wrap'),
    initials: [...document.querySelectorAll('.initial')],
    save: $('#save-score'),
    next: $('#next-btn'),
    scoresTitle: $('#scores-title'),
    leaderboard: $('#leaderboard'),
  };

  const params = new URLSearchParams(location.search);
  // Add ?seed=123 to the URL to replay the same puzzles.
  const seedParam = params.get('seed');

  function initialLevel() {
    let saved = null;
    try {
      saved = localStorage.getItem('loop20.level');
    } catch {}
    return LEVELS.find((l) => l.id === params.get('level')) || LEVELS.find((l) => l.id === saved) || LEVELS[0];
  }

  const state = {
    level: initialLevel(),
    puzzle: null,
    g: null,
    marks: null, // per edge: EMPTY, FENCE or CROSS
    tool: 'fence',
    history: [], // undo stack of strokes: [[edge, previousMark], ...]
    stroke: null,
    running: false,
    starting: false,
    startedAt: 0,
    penaltyMs: 0,
    finalMs: 0,
    wrong: 0,
    timerId: 0,
    count: 0,
  };

  // ---------- Building puzzles in the background ----------

  let worker = null;
  const jobs = new Map();
  let jobId = 0;

  const buildHere = (level, seed) => generatePuzzle(level.n, level.clueFraction, seed);

  try {
    worker = new Worker('worker.js?v=2'); // keep in step with the ?v= in index.html
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      if (!job) return;
      jobs.delete(data.id);
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data.puzzle);
    };
    // If workers aren't allowed (e.g. the page was opened as a file), build on the page instead.
    worker.onerror = (evt) => {
      evt.preventDefault();
      worker = null;
      for (const job of jobs.values()) {
        try {
          job.resolve(buildHere(job.level, job.seed));
        } catch (err) {
          job.reject(err);
        }
      }
      jobs.clear();
    };
  } catch {
    worker = null;
  }

  function buildPuzzle(level) {
    const seed = seedParam != null ? Number(seedParam) + state.count++ : undefined;
    if (!worker) {
      return new Promise((resolve, reject) =>
        setTimeout(() => {
          try {
            resolve(buildHere(level, seed));
          } catch (err) {
            reject(err);
          }
        }, 20)
      );
    }
    return new Promise((resolve, reject) => {
      const id = ++jobId;
      jobs.set(id, { resolve, reject, level, seed });
      worker.postMessage({ id, n: level.n, clueFraction: level.clueFraction, seed });
    });
  }

  // The next puzzle is built while you play, so "New puzzle" is instant.
  let upcoming = null; // { levelId, promise }
  function prefetch() {
    if (upcoming && upcoming.levelId === state.level.id) return;
    const promise = buildPuzzle(state.level);
    promise.catch(() => {});
    upcoming = { levelId: state.level.id, promise };
  }
  function takePuzzle() {
    prefetch();
    const { promise } = upcoming;
    upcoming = null;
    return promise;
  }

  // ---------- Leaderboard: one top 10 per level ----------

  const LIMIT = 10;

  // Saved in this browser only. Used when no online leaderboard is set up.
  const LocalLeaderboard = {
    online: false,
    key: (level) => `loop20.leaderboard.${level}`,
    async list(level) {
      try {
        const data = JSON.parse(localStorage.getItem(this.key(level)));
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    },
    async add(level, name, ms) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const list = await this.list(level);
      list.push({ id, name, ms });
      list.sort((a, b) => a.ms - b.ms);
      try {
        localStorage.setItem(this.key(level), JSON.stringify(list.slice(0, LIMIT)));
      } catch {}
      return id;
    },
  };

  // Shared by everyone, stored in the same Supabase project as Cipher 26 (table loop_scores).
  function makeOnlineLeaderboard({ supabaseUrl, supabaseKey }) {
    const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/loop_scores`;
    const headers = { apikey: supabaseKey, 'Content-Type': 'application/json' };
    // Older "anon" keys are JWTs and also go in the Authorization header.
    if (supabaseKey.startsWith('eyJ')) headers.Authorization = `Bearer ${supabaseKey}`;

    return {
      online: true,
      async list(level) {
        const query = `select=id,name,ms&level=eq.${encodeURIComponent(level)}&order=ms.asc,created_at.asc&limit=${LIMIT}`;
        const res = await fetch(`${endpoint}?${query}`, { headers });
        if (!res.ok) throw new Error(`Leaderboard read failed (${res.status})`);
        return res.json();
      },
      async add(level, name, ms) {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { ...headers, Prefer: 'return=representation' },
          body: JSON.stringify({ level, name, ms }),
        });
        if (!res.ok) throw new Error(`Leaderboard save failed (${res.status})`);
        const [row] = await res.json();
        return row.id;
      },
    };
  }

  const config = window.CIPHER_CONFIG || {};
  const Leaderboard = config.supabaseUrl && config.supabaseKey ? makeOnlineLeaderboard(config) : LocalLeaderboard;

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

  function fmt(ms) {
    const tenths = Math.floor(ms / 100);
    const m = Math.floor(tenths / 600);
    const s = Math.floor(tenths / 10) % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths % 10}`;
  }

  let boardRequest = 0;
  async function renderLeaderboard(highlightId) {
    const level = state.level;
    const request = ++boardRequest;
    els.scoresTitle.textContent = `High scores · ${level.name}`;
    let list;
    try {
      list = await Leaderboard.list(level.id);
    } catch (err) {
      console.error(err);
      list = null;
    }
    if (request !== boardRequest) return; // the level changed while loading
    if (!list) {
      els.leaderboard.innerHTML = '<li class="empty">Couldn\'t load scores.<br>Check your connection.</li>';
      return;
    }
    els.leaderboard.innerHTML = list.length
      ? list
          .map(
            (e, i) =>
              `<li class="${e.id === highlightId ? 'new' : ''}"><span class="rank">${i + 1}.</span>` +
              `<span>${esc(e.name)}</span><span>${fmt(e.ms)}</span></li>`
          )
          .join('')
      : '<li class="empty">No scores yet.<br>Be the first!</li>';
  }

  // ---------- Drawing the board ----------

  const svgEl = (tag, attrs, parent) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (parent) parent.append(el);
    return el;
  };
  const dotXY = (v) => {
    const W = state.g.W;
    return [M + (v % W) * S, M + Math.floor(v / W) * S];
  };

  let edgeEls = [];
  let clueEls = [];

  function renderBoard(clues) {
    const { n, E, V, edgeVerts } = state.g;
    const size = n * S + 2 * M;
    const svg = els.board;
    svg.innerHTML = '';
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.dataset.size = n;

    const cells = svgEl('g', {}, svg);
    clueEls = [];
    for (let cell = 0; cell < n * n; cell++) {
      const x = M + (cell % n) * S;
      const y = M + Math.floor(cell / n) * S;
      svgEl('rect', { class: 'cell', x: x + 2, y: y + 2, width: S - 4, height: S - 4, rx: 4 }, cells);
      if (clues && clues[cell] >= 0) {
        const t = svgEl('text', { class: 'clue', x: x + S / 2, y: y + S / 2 + 2 }, cells);
        t.textContent = clues[cell];
        clueEls[cell] = t;
      }
    }

    const edges = svgEl('g', {}, svg);
    edgeEls = [];
    for (let e = 0; e < E; e++) {
      const [x1, y1] = dotXY(edgeVerts[2 * e]);
      const [x2, y2] = dotXY(edgeVerts[2 * e + 1]);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const grp = svgEl('g', { class: 'edge' }, edges);
      svgEl('line', { class: 'guide', x1, y1, x2, y2 }, grp);
      svgEl('line', { class: 'fence', x1, y1, x2, y2 }, grp);
      const k = 7;
      svgEl('path', { class: 'cross', d: `M${mx - k} ${my - k}L${mx + k} ${my + k}M${mx + k} ${my - k}L${mx - k} ${my + k}` }, grp);
      edgeEls.push(grp);
    }

    const dots = svgEl('g', {}, svg);
    for (let v = 0; v < V; v++) {
      const [cx, cy] = dotXY(v);
      svgEl('circle', { class: 'dot', cx, cy, r: 4.5 }, dots);
    }
  }

  function paintEdge(e) {
    const el = edgeEls[e];
    el.classList.toggle('is-fence', state.marks[e] === FENCE);
    el.classList.toggle('is-cross', state.marks[e] === CROSS);
  }

  // Dims a number once it has exactly enough fences, turns it red if it has too many.
  function updateClues() {
    const { cellEdges } = state.g;
    state.puzzle.clues.forEach((k, cell) => {
      if (k < 0) return;
      let fences = 0;
      for (const e of cellEdges[cell]) if (state.marks[e] === FENCE) fences++;
      clueEls[cell].classList.toggle('done', k > 0 && fences === k);
      clueEls[cell].classList.toggle('over', fences > k);
    });
  }

  function updateButtons() {
    els.undo.disabled = !state.running || !state.history.length;
    els.clear.disabled = !state.running || !state.marks.some((m) => m !== EMPTY);
    els.levels.forEach((b) => (b.disabled = state.running || state.starting));
  }

  // ---------- Input: tap, drag, right-click ----------

  // Finds the grid line nearest to the pointer, or -1 if none is close enough.
  function edgeAt(evt, maxDist) {
    const pt = els.board.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const p = pt.matrixTransform(els.board.getScreenCTM().inverse());
    const { n, hEdge, vEdge } = state.g;
    const gx = (p.x - M) / S;
    const gy = (p.y - M) / S;
    let best = -1;
    let dist = Infinity;
    const hr = Math.round(gy);
    const hc = Math.floor(gx);
    if (hr >= 0 && hr <= n && hc >= 0 && hc < n) {
      best = hEdge(hr, hc);
      dist = Math.abs(gy - hr);
    }
    const vc = Math.round(gx);
    const vr = Math.floor(gy);
    if (vr >= 0 && vr < n && vc >= 0 && vc <= n && Math.abs(gx - vc) < dist) {
      best = vEdge(vr, vc);
      dist = Math.abs(gx - vc);
    }
    return dist <= maxDist ? best : -1;
  }

  function setMark(e, value) {
    if (state.marks[e] === value) return;
    state.stroke.push([e, state.marks[e]]);
    state.marks[e] = value;
    paintEdge(e);
  }

  let drag = null; // { from, to, last }

  els.board.addEventListener('pointerdown', (evt) => {
    if (!state.running || !evt.isPrimary || (evt.button !== 0 && evt.button !== 2)) return;
    const e = edgeAt(evt, 0.42);
    if (e < 0) return;
    evt.preventDefault();
    const useCross = evt.button === 2 || state.tool === 'cross';
    const target = useCross ? CROSS : FENCE;
    const from = state.marks[e];
    const to = from === target ? EMPTY : target;
    state.stroke = [];
    setMark(e, to);
    // Dragging changes every line that started in the same state as the first one.
    drag = { from, to, last: e };
    els.board.setPointerCapture(evt.pointerId);
    updateClues();
  });

  els.board.addEventListener('pointermove', (evt) => {
    if (!drag || !evt.isPrimary) return;
    const e = edgeAt(evt, 0.3);
    if (e < 0 || e === drag.last) return;
    drag.last = e;
    if (state.marks[e] === drag.from) {
      setMark(e, drag.to);
      updateClues();
    }
  });

  const endStroke = () => {
    if (!drag) return;
    drag = null;
    if (state.stroke.length) state.history.push(state.stroke);
    state.stroke = null;
    updateButtons();
    setMsg('');
  };
  els.board.addEventListener('pointerup', endStroke);
  els.board.addEventListener('pointercancel', endStroke);
  els.board.addEventListener('contextmenu', (evt) => evt.preventDefault());

  els.tools.forEach((btn) =>
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.tool;
      els.tools.forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
    })
  );

  function undo() {
    if (!state.running) return;
    const stroke = state.history.pop();
    if (!stroke) return;
    for (let i = stroke.length - 1; i >= 0; i--) {
      const [e, prev] = stroke[i];
      state.marks[e] = prev;
      paintEdge(e);
    }
    updateClues();
    updateButtons();
  }

  function clearBoard() {
    if (!state.running) return;
    state.stroke = [];
    state.marks.forEach((m, e) => m !== EMPTY && setMark(e, EMPTY));
    if (state.stroke.length) state.history.push(state.stroke);
    state.stroke = null;
    updateClues();
    updateButtons();
  }

  els.undo.addEventListener('click', undo);
  els.clear.addEventListener('click', clearBoard);
  document.addEventListener('keydown', (evt) => {
    if ((evt.metaKey || evt.ctrlKey) && evt.key.toLowerCase() === 'z' && state.running) {
      evt.preventDefault();
      undo();
    }
  });

  // ---------- Timer ----------

  const elapsed = () => performance.now() - state.startedAt + state.penaltyMs;
  const tick = () => (els.timer.textContent = fmt(elapsed()));

  function retrigger(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth; // restart the CSS animation
    el.classList.add(cls);
  }

  // ---------- Levels ----------

  function showLevel() {
    const { level } = state;
    state.g = geometry(level.n);
    els.levelLabel.textContent = `${level.name} ${level.n}×${level.n}`;
    els.levels.forEach((b) => {
      const on = b.dataset.level === level.id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    renderBoard(null); // empty grid behind the start button
    els.board.classList.remove('solved', 'revealed', 'locked');
    els.start.hidden = false;
    els.result.hidden = true;
    els.actions.hidden = true;
    els.timer.textContent = fmt(0);
    renderLeaderboard();
    prefetch();
  }

  els.levels.forEach((btn) =>
    btn.addEventListener('click', () => {
      if (state.running || state.starting) return;
      const level = LEVELS.find((l) => l.id === btn.dataset.level);
      if (!level || level === state.level) return;
      state.level = level;
      try {
        localStorage.setItem('loop20.level', level.id);
      } catch {}
      showLevel();
      els.startBtn.focus();
    })
  );

  // ---------- Round flow ----------

  function setMsg(text, kind = '') {
    els.msg.textContent = text;
    els.msg.className = `msg ${kind}`;
  }

  async function startRound() {
    if (state.starting) return;
    state.starting = true;
    updateButtons();
    els.start.hidden = false;
    els.result.hidden = true;
    els.startBtn.disabled = true;
    els.startBtn.textContent = 'Building…';
    let puzzle;
    try {
      puzzle = await takePuzzle();
    } catch (err) {
      console.error(err);
      state.starting = false;
      els.startBtn.disabled = false;
      els.startBtn.textContent = 'Try again';
      updateButtons();
      return;
    }
    state.starting = false;
    els.startBtn.disabled = false;
    els.startBtn.textContent = 'Press start';

    state.puzzle = puzzle;
    state.marks = new Int8Array(state.g.E);
    state.history = [];

    renderBoard(puzzle.clues);
    els.board.classList.remove('solved', 'revealed', 'locked');
    els.start.hidden = true;
    els.actions.hidden = false;
    setMsg('');

    state.penaltyMs = 0;
    state.wrong = 0;
    state.running = true;
    state.startedAt = performance.now();
    clearInterval(state.timerId);
    state.timerId = setInterval(tick, 100);
    tick();
    updateClues();
    updateButtons();
    prefetch();
  }

  function finish() {
    state.running = false;
    clearInterval(state.timerId);
    state.finalMs = elapsed();
    els.timer.textContent = fmt(state.finalMs);
    els.board.classList.add('locked');
    els.actions.hidden = true;
    els.result.hidden = false;
    els.result.querySelector('.result-note')?.remove();
    updateButtons();
  }

  els.submit.addEventListener('click', () => {
    if (!state.running) return;
    const lines = Array.from(state.marks, (m) => (m === FENCE ? 1 : 0));
    // Checks the rules and the numbers directly, so any valid loop counts as solved.
    if (isValid(state.g, state.puzzle.clues, lines)) {
      win();
      return;
    }
    state.wrong++;
    state.penaltyMs += PENALTY_MS;
    tick();
    setMsg(FAIL_MSG, 'bad');
    retrigger(els.msg, 'shake');
    retrigger(els.timer, 'penalty');
  });

  async function win() {
    finish();
    els.board.classList.add('solved');
    els.result.className = 'result win';
    els.resultTitle.textContent = 'Loop closed!';
    const misses = state.wrong ? ` with ${state.wrong} wrong submission${state.wrong === 1 ? '' : 's'}` : ' first try';
    els.resultDetail.innerHTML = `Solved in <b>${fmt(state.finalMs)}</b>${misses}.`;
    els.initialsWrap.hidden = true;
    els.result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    let list = [];
    try {
      list = await Leaderboard.list(state.level.id);
    } catch (err) {
      console.error(err); // can't check: offer to save anyway
    }
    const qualifies = state.finalMs <= MAX_SCORE_MS && (list.length < LIMIT || state.finalMs < list[list.length - 1].ms);
    els.initialsWrap.hidden = !qualifies;
    if (qualifies) {
      let last = '';
      try {
        last = localStorage.getItem('rocket.initials') || localStorage.getItem('cipher26.initials') || '';
      } catch {}
      els.initials.forEach((inp, i) => (inp.value = last[i] || ''));
      updateSaveButton();
      els.initials[0].focus({ preventScroll: true });
    } else {
      els.resultDetail.innerHTML += ` Not quite fast enough for the ${state.level.name} top 10.`;
      els.next.focus({ preventScroll: true });
    }
  }

  els.giveUp.addEventListener('click', () => {
    if (!state.running) return;
    finish();
    state.puzzle.solution.forEach((line, e) => {
      state.marks[e] = line ? FENCE : EMPTY;
      paintEdge(e);
    });
    updateClues();
    els.board.classList.add('revealed');
    els.result.className = 'result lose';
    els.resultTitle.textContent = 'Loop revealed';
    els.resultDetail.textContent = 'Here is the answer. Try a new puzzle!';
    els.initialsWrap.hidden = true;
    els.next.focus({ preventScroll: true });
  });

  // ---------- Arcade-style initials ----------

  const initialsValue = () => els.initials.map((i) => i.value).join('');
  const updateSaveButton = () => (els.save.disabled = !/^[A-Z]{3}$/.test(initialsValue()) || !!els.save.dataset.busy);

  els.initials.forEach((inp, idx) => {
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('input', () => {
      const letters = inp.value.toUpperCase().replace(/[^A-Z]/g, '');
      const spread = letters.length > 2 ? letters.slice(0, 3 - idx) : letters.slice(-1);
      let last = idx;
      [...spread].forEach((ch, k) => {
        els.initials[idx + k].value = ch;
        last = idx + k;
      });
      if (!spread) inp.value = '';
      els.initials[Math.min(last + (spread ? 1 : 0), 2)].focus();
      updateSaveButton();
    });
    inp.addEventListener('keydown', (e) => {
      const prev = els.initials[idx - 1];
      const next = els.initials[idx + 1];
      if (e.key === 'Backspace' && !inp.value && prev) {
        e.preventDefault();
        prev.value = '';
        prev.focus();
      } else if (e.key === 'ArrowLeft' && prev) {
        prev.focus();
      } else if (e.key === 'ArrowRight' && next) {
        next.focus();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const code = inp.value ? inp.value.charCodeAt(0) - 65 : e.key === 'ArrowUp' ? 25 : 0;
        const step = e.key === 'ArrowUp' ? 1 : -1;
        inp.value = String.fromCharCode(65 + ((code + step + 26) % 26));
        inp.select();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        saveScore();
      }
      updateSaveButton();
    });
  });

  function setResultNote(text) {
    let note = els.result.querySelector('.result-note');
    if (!note) {
      note = document.createElement('p');
      note.className = 'msg bad result-note';
      els.initialsWrap.append(note);
    }
    note.textContent = text;
  }

  async function saveScore() {
    const name = initialsValue();
    if (!/^[A-Z]{3}$/.test(name) || els.save.dataset.busy) return;
    els.save.dataset.busy = '1';
    els.save.disabled = true;
    els.save.textContent = 'Saving…';
    try {
      const id = await Leaderboard.add(state.level.id, name, Math.round(state.finalMs));
      try {
        localStorage.setItem('rocket.initials', name);
      } catch {}
      els.initialsWrap.hidden = true;
      await renderLeaderboard(id);
      els.next.focus({ preventScroll: true });
    } catch (err) {
      console.error(err);
      setResultNote("Couldn't save your score. Try again in a moment.");
    } finally {
      delete els.save.dataset.busy;
      els.save.textContent = 'Save score';
      updateSaveButton();
    }
  }

  // ---------- Wire up ----------

  els.startBtn.addEventListener('click', startRound);
  els.next.addEventListener('click', startRound);
  els.save.addEventListener('click', saveScore);

  showLevel();
  els.startBtn.focus();
  if (Leaderboard.online) setInterval(() => !state.running && renderLeaderboard(), 30_000); // pick up other players' scores
})();
