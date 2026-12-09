/*
 * Janggi 5 — page controller. Rules live in engine.js, the computer in ai.js
 * (run in ai-worker.js so the page never freezes while it thinks).
 *
 * You are White (bottom). The computer is Black (top) and only ever gets
 * Janggi5.viewFor(game, BLACK) — never your hidden order.
 *
 * Test mode (only when the page runs on localhost): shows the computer's
 * reasoning and a notes box. Notes go to the local dev server
 * (janggi-5/dev/server.py), which saves them in janggi-5/test-notes/.
 */
(function () {
  'use strict';
  const CJ = window.Janggi5;
  const AI = window.Janggi5AI;
  const HUMAN = CJ.WHITE, COMP = CJ.BLACK;
  const TEST_MODE = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const NOTES_KEY = 'janggi-5-test-notes';
  // Saved with every game record. Raise it whenever ai.js changes how the computer plays,
  // so the queries can compare the old and new computer players.
  const APP_VERSION = 'ai-1';
  const LEVEL_NAME = { medium: 'Medium', hard: 'Hard' };

  const CARD_INFO = [
    { name: 'Mouse', desc: '1 square up, down, left or right' },
    { name: 'Horse', desc: 'L-shape (2 + 1), jumps over pieces' },
    { name: 'Baboon', desc: 'Any of the 8 squares around it' },
    { name: 'Elephant', desc: '1 or 2 diagonally; stops at the first piece' },
    { name: 'Giraffe', desc: 'Exactly 2 in a straight line, jumps the middle' },
  ];

  const $ = (id) => document.getElementById(id);
  const els = {
    board: $('board'), status: $('status'), start: $('start-screen'), startBtn: $('start-btn'),
    skip: $('skip-btn'), newBtn: $('new-btn'), myHand: $('my-hand'), aiHand: $('ai-hand'),
    myNote: $('my-hand-note'), aiNote: $('ai-hand-note'), hudLevel: $('hud-level'), hudMoves: $('hud-moves'), hudTime: $('hud-time'),
    scoreEntry: $('score-entry'), initials: [...document.querySelectorAll('.initial')], saveScore: $('save-score'), scoreMsg: $('score-msg'),
    scoresTitle: $('scores-title'), leaderboard: $('leaderboard'),
    arrange: $('arrange'), arrangeHelp: $('arrange-help'), arrangeSlots: $('arrange-slots'), arrangePool: $('arrange-pool'),
    arrangeOk: $('arrange-ok'), arrangeReset: $('arrange-reset'), arrangeRandom: $('arrange-random'),
    guide: $('card-guide'), log: $('log'), thinking: $('thinking'),
    noteText: $('note-text'), noteSave: $('note-save'), noteDownload: $('note-download'), noteMsg: $('note-msg'), noteList: $('note-list'),
  };

  let level = 'hard';
  let firstChoice = 'coin';
  let game = null;
  let gameId = '';
  let log = [];           // { text, cls }
  let record = null;      // the whole game: who went first, every card order, every move
  let selected = -1;
  let arrangeSel = [];
  let aiBusy = false;
  let lastReasoning = [];

  /* ---------- card pictures ---------- */

  function diagram(card) {
    const g = CJ.customGame({ pieces: { C3: 'K' } });
    const dests = new Set(CJ.pieceDestinations(g.board, CJ.sq('C3'), card));
    const cell = 10, gap = 1, size = 5 * cell + 4 * gap;
    let out = '<svg class="diagram" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">';
    const xy = (i) => [(i % 5) * (cell + gap), (4 - Math.floor(i / 5)) * (cell + gap)];
    for (let i = 0; i < 25; i++) {
      const [x, y] = xy(i);
      const fill = dests.has(i) ? '#ffd23f' : '#2a3050';
      out += '<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" rx="2" fill="' + fill + '"/>';
    }
    const c = xy(12).map((v) => v + cell / 2);
    if (card === CJ.ELEPHANT) {
      for (const corner of [0, 4, 20, 24]) {
        const p = xy(corner).map((v) => v + cell / 2);
        out += '<line x1="' + c[0] + '" y1="' + c[1] + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="#ffd23f" stroke-width="1.2" opacity="0.6"/>';
      }
    }
    if (card === CJ.GIRAFFE || card === CJ.HORSE) {
      // small "jumps" marks on the squares it passes over
      const over = card === CJ.GIRAFFE ? [7, 11, 13, 17] : [];
      for (const i of over) {
        const [x, y] = xy(i);
        out += '<rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="' + (cell - 4) + '" height="' + (cell - 4) + '" rx="1" fill="none" stroke="#8a90b2" stroke-dasharray="1.5 1.5"/>';
      }
    }
    out += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="3.6" fill="#3ee0cf"/>';
    return out + '</svg>';
  }

  function cardHtml(card, cls, pos, extra) {
    const info = CARD_INFO[card];
    return '<div class="card ' + (cls || '') + '" title="' + info.name + ': ' + info.desc + '">' +
      (pos ? '<span class="pos">' + pos + '</span>' : '') +
      '<span class="name">' + info.name + '</span>' + diagram(card) + (extra || '') + '</div>';
  }

  function renderGuide() {
    els.guide.innerHTML = CARD_INFO.map((info, c) => cardHtml(c, '', '', '<span class="desc">' + info.desc + '</span>')).join('');
  }

  /* ---------- board ---------- */

  function legalFrom(sqIndex) {
    if (!game || game.toMove !== HUMAN || CJ.phase(game) !== 'move') return [];
    return CJ.legalMoves(game).filter((m) => m.from === sqIndex);
  }

  function renderBoard() {
    const board = game ? game.board : CJ.newGame().board;
    const last = game && game.lastMove;
    const myTurn = game && !game.result && game.toMove === HUMAN && CJ.phase(game) === 'move' && !aiBusy;
    const targets = new Map();
    if (myTurn && selected >= 0) for (const m of legalFrom(selected)) targets.set(m.to, m);
    let html = '';
    for (let r = 4; r >= 0; r--) {
      html += '<div class="coord">' + (r + 1) + '</div>';
      for (let f = 0; f < 5; f++) {
        const i = r * 5 + f;
        const cls = ['sq'];
        if ((r + f) % 2 === 0) cls.push('dark');
        if (i === CJ.KING_START[COMP]) cls.push('goal-mine');
        if (i === CJ.KING_START[HUMAN]) cls.push('goal-theirs');
        if (last && last.from >= 0 && (i === last.from || i === last.to)) cls.push('last');
        if (myTurn && CJ.ownerOf(board[i]) === HUMAN && legalFrom(i).length) cls.push('selectable');
        if (i === selected) cls.push('selected');
        if (targets.has(i)) { cls.push('target'); if (board[i] < 0) cls.push('capture'); }
        const p = board[i];
        let piece = '';
        if (p) {
          const side = p > 0 ? 'white' : 'black';
          const king = Math.abs(p) === CJ.KING;
          piece = '<span class="piece ' + side + (king ? ' king' : ' pawn') + '">' + (king ? '♚' : '') + '</span>';
        }
        const label = CJ.squareName(i) + (p ? (p > 0 ? ' your ' : ' computer ') + (Math.abs(p) === CJ.KING ? 'King' : 'Pawn') : '');
        html += '<button type="button" class="' + cls.join(' ') + '" data-sq="' + i + '" aria-label="' + label + '">' + piece + '</button>';
      }
    }
    html += '<div class="coord"></div>' + ['A', 'B', 'C', 'D', 'E'].map((l) => '<div class="coord">' + l + '</div>').join('');
    els.board.innerHTML = html;
  }

  els.board.addEventListener('click', (e) => {
    const btn = e.target.closest('.sq');
    if (!btn || !game || game.result || aiBusy) return;
    if (game.toMove !== HUMAN || CJ.phase(game) !== 'move') return;
    const i = Number(btn.dataset.sq);
    if (selected >= 0) {
      const m = legalFrom(selected).find((x) => x.to === i);
      if (m) { playMove(HUMAN, m); return; }
    }
    selected = CJ.ownerOf(game.board[i]) === HUMAN && legalFrom(i).length ? (selected === i ? -1 : i) : -1;
    renderBoard();
  });

  els.skip.addEventListener('click', () => {
    const moves = CJ.legalMoves(game);
    if (moves.length === 1 && CJ.isSkip(moves[0])) playMove(HUMAN, moves[0]);
  });

  /* ---------- hands ---------- */

  function renderHands() {
    if (!game) { els.myHand.innerHTML = ''; els.aiHand.innerHTML = ''; return; }
    // Yours
    const h = game.hands[HUMAN];
    if (h.order === null) {
      els.myHand.innerHTML = '<div class="card empty">…</div>'.repeat(5);
      els.myNote.textContent = game.result ? '' : '· arranging';
    } else {
      els.myHand.innerHTML = h.order.map((c, i) => {
        let cls = '';
        if (i >= h.length) cls = 'sitout';
        else if (i < h.index) cls = 'used';
        else if (i === h.index) cls = 'next';
        else cls = 'secret';
        return cardHtml(c, cls, String(i + 1));
      }).join('');
      els.myNote.textContent = '· 🔒 = hidden from the computer';
    }
    // Computer's (only what you are allowed to see)
    const o = CJ.viewFor(game, HUMAN).opponent;
    if (o.arranging) {
      els.aiHand.innerHTML = '<div class="card back">?</div>'.repeat(5);
      els.aiNote.textContent = game.result ? '' : game.hands[COMP].order ? '· order locked in' : '· arranging';
    } else {
      let html = o.used.map((c, i) => cardHtml(c, 'used', String(i + 1))).join('');
      // faceUp is null when the game ended on the computer's last card of a cycle.
      if (o.faceUp !== null) html += cardHtml(o.faceUp, 'next', String(o.used.length + 1));
      const backs = Math.max(0, o.cardsLeftThisCycle - 1);
      for (let i = 0; i < backs; i++) html += '<div class="card back"><span class="pos">' + (o.used.length + 2 + i) + '</span>?</div>';
      if (o.cycleLength === 4) html += '<div class="card back sitout">?</div>';
      els.aiHand.innerHTML = html;
      const rest = o.unplayed.filter((c) => c !== o.faceUp).map((c) => CARD_INFO[c].name);
      if (o.faceUp === null) els.aiNote.textContent = '· played every card of this cycle';
      else if (o.cardsLeftThisCycle === 1) els.aiNote.textContent = '· last card of this cycle';
      else els.aiNote.textContent = '· still to come, order hidden: ' + rest.join(', ') + (o.cycleLength === 4 ? ' (one of these sits out)' : '');
    }
  }

  /* ---------- arranging ---------- */

  function showArrange() {
    arrangeSel = [];
    const len = game.hands[HUMAN].length;
    const o = CJ.viewFor(game, HUMAN).opponent;
    let help = 'Tap the cards in the order you want to play them.';
    if (len === 4) help += ' You are going second, so only your first 4 cards are played this cycle; the 5th sits out.';
    if (!o.arranging) help += ' The computer\'s next card is the ' + CARD_INFO[o.faceUp].name + '.';
    else help += ' The computer is arranging its cards at the same time.';
    els.arrangeHelp.textContent = help;
    els.arrange.hidden = false;
    renderArrange();
  }

  function renderArrange() {
    const len = game.hands[HUMAN].length;
    let slots = '';
    for (let i = 0; i < 5; i++) {
      const c = arrangeSel[i];
      if (c === undefined) slots += '<div class="card empty">' + (i + 1) + (i >= len ? '<br>sits out' : '') + '</div>';
      else slots += cardHtml(c, i >= len ? 'sitout' : '', String(i + 1)).replace('class="card', 'data-slot="' + i + '" class="card');
    }
    els.arrangeSlots.innerHTML = slots;
    els.arrangePool.innerHTML = [0, 1, 2, 3, 4].map((c) =>
      cardHtml(c, arrangeSel.includes(c) ? 'picked' : '').replace('class="card', 'data-card="' + c + '" class="card')).join('');
    els.arrangeOk.disabled = arrangeSel.length !== 5;
  }

  els.arrangePool.addEventListener('click', (e) => {
    const el = e.target.closest('[data-card]');
    if (!el) return;
    const c = Number(el.dataset.card);
    if (!arrangeSel.includes(c) && arrangeSel.length < 5) arrangeSel.push(c);
    renderArrange();
  });
  els.arrangeSlots.addEventListener('click', (e) => {
    const el = e.target.closest('[data-slot]');
    if (!el) return;
    arrangeSel.splice(Number(el.dataset.slot), 1);
    renderArrange();
  });
  els.arrangeReset.addEventListener('click', () => { arrangeSel = []; renderArrange(); });
  els.arrangeRandom.addEventListener('click', () => {
    const a = [0, 1, 2, 3, 4];
    for (let i = 4; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    arrangeSel = a;
    renderArrange();
  });
  els.arrangeOk.addEventListener('click', () => {
    if (arrangeSel.length !== 5 || !game || !CJ.needsArrangement(game).includes(HUMAN)) return;
    game = CJ.arrange(game, HUMAN, arrangeSel.slice());
    record.orders.push({ by: 'player', ply: game.ply, order: arrangeSel.map((c) => CARD_INFO[c].name) });
    addLog('You locked in a new order.', 'sys');
    els.arrange.hidden = true;
    afterChange();
  });

  /* ---------- computer ---------- */

  let worker = null;
  let nextId = 1;
  const pending = new Map();

  function initWorker() {
    try {
      worker = new Worker('ai-worker.js?v=2');
      worker.onmessage = ({ data }) => {
        const p = pending.get(data.id);
        if (!p) return;
        pending.delete(data.id);
        if (data.error) p.reject(new Error(data.error)); else p.resolve(data.result);
      };
      worker.onerror = () => {
        // Workers not allowed (e.g. opened as a file): think on the page instead.
        worker = null;
        for (const [id, p] of pending) { pending.delete(id); p.resolve(runHere(p.kind, p.view, p.level)); }
      };
    } catch (err) {
      worker = null;
    }
  }

  function runHere(kind, view, lvl) {
    return kind === 'order' ? AI.chooseArrangement(view, lvl) : AI.chooseMove(view, lvl);
  }

  function askComputer(kind, view, lvl) {
    if (!worker) return new Promise((resolve) => setTimeout(() => resolve(runHere(kind, view, lvl)), 30));
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject, kind, view, level: lvl });
      worker.postMessage({ id, kind, view, level: lvl });
    });
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function computerArranges() {
    if (aiBusy) return;
    aiBusy = true;
    const myGame = gameId;
    render();
    const t0 = Date.now();
    try {
      const res = await askComputer('order', CJ.viewFor(game, COMP), level);
      await wait(Math.max(0, 500 - (Date.now() - t0)));
      if (myGame !== gameId) return;
      game = CJ.arrange(game, COMP, res.order);
      record.orders.push({ by: 'computer', ply: game.ply, order: res.order.map((c) => CARD_INFO[c].name) });
      noteReasoning(res.reasoning);
      addLog('Computer locked in a new order.', 'sys');
    } catch (err) {
      showError(err);
      return;
    } finally {
      if (myGame === gameId) aiBusy = false;
    }
    afterChange();
  }

  async function computerMoves() {
    if (aiBusy) return;
    aiBusy = true;
    const myGame = gameId;
    render();
    const t0 = Date.now();
    try {
      const res = await askComputer('move', CJ.viewFor(game, COMP), level);
      await wait(Math.max(0, 600 - (Date.now() - t0)));
      if (myGame !== gameId) return;
      noteReasoning(res.reasoning);
      aiBusy = false;
      playMove(COMP, res.move);
    } catch (err) {
      showError(err);
    } finally {
      if (myGame === gameId) aiBusy = false;
    }
  }

  function showError(err) {
    console.error(err);
    els.status.textContent = 'Something went wrong with the computer player: ' + err.message.split('\n')[0];
    els.status.className = 'status lose';
  }

  /* ---------- playing ---------- */

  function playMove(player, move) {
    const card = CJ.nextCard(game, player);
    const captured = move.from >= 0 ? game.board[move.to] : 0;
    game = CJ.applyMove(game, move);
    selected = -1;
    const who = player === HUMAN ? 'You' : 'Computer';
    let text = who + ': ' + CARD_INFO[card].name + ' ';
    if (move.from < 0) text += '— no legal move, skipped';
    else {
      const moved = Math.abs(game.board[move.to]) === CJ.KING ? 'King ' : '';
      text += moved + CJ.squareName(move.from) + '→' + CJ.squareName(move.to);
      if (captured) text += ' ×' + (Math.abs(captured) === CJ.KING ? 'King' : 'Pawn');
    }
    record.moves.push({
      by: player === HUMAN ? 'player' : 'computer',
      card: CARD_INFO[card].name,
      from: move.from < 0 ? null : CJ.squareName(move.from),
      to: move.to < 0 ? null : CJ.squareName(move.to),
      capture: captured ? (Math.abs(captured) === CJ.KING ? 'King' : 'Pawn') : null,
    });
    addLog(text, player === HUMAN ? '' : 'ai', game.ply);
    afterChange();
  }

  function afterChange() {
    try {
      render();
    } catch (err) {
      console.error(err); // a drawing problem must never stop the game from finishing or being saved
    }
    if (!game) return;
    if (game.result) { finish(); return; }
    const need = CJ.needsArrangement(game);
    if (need.includes(COMP)) computerArranges();
    if (need.includes(HUMAN) && els.arrange.hidden) showArrange();
    if (need.length) return;
    if (game.toMove === COMP) computerMoves();
  }

  function finish() {
    const r = game.result;
    let text;
    if (r.winner === null) text = 'Draw — both sides made 20 moves.';
    else {
      const how = r.reason === 'king-captured' ? 'captured the King' : 'reached the enemy King\'s starting square';
      text = r.winner === HUMAN ? 'You win! You ' + how + '.' : 'The computer wins — it ' + how + '.';
    }
    addLog(text, 'sys');
    updateClock(); // stops your clock
    const ms = Math.round(playerMs());
    els.status.innerHTML = escapeHtml(text) + (r.winner === HUMAN ? ' Your time: <b>' + fmt(ms) + '</b>.' : '');
    els.status.className = 'status ' + (r.winner === HUMAN ? 'win' : r.winner === null ? '' : 'lose');
    els.newBtn.hidden = false;
    els.arrange.hidden = true;
    const result = r.winner === null ? 'draw' : r.winner === HUMAN ? 'win' : 'loss';
    saveGame(result, r.reason, ms);
    if (TEST_MODE) postJson('/api/games', Object.assign({ result: text, playerMs: ms }, record)).catch(() => {});
    if (result === 'win') offerScore(ms);
  }

  // One row per finished game in the private janggi_games table (see supabase-setup.sql).
  function saveGame(result, reason, ms) {
    if (!window.Rocket) return;
    window.Rocket.insert('janggi_games', {
      game_id: record.gameUuid,
      level: level,
      result: result,
      reason: reason,
      player_first: record.first === 'player',
      plies: game.ply,
      player_ms: ms,
      record: { first: record.first, orders: record.orders, moves: record.moves },
      app_version: APP_VERSION,
    }, { keepalive: true }).catch((err) => console.warn(err));
  }

  function startGame() {
    const first = firstChoice === 'me' ? HUMAN : firstChoice === 'ai' ? COMP : (Math.random() < 0.5 ? HUMAN : COMP);
    game = CJ.newGame({ first: first });
    gameId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    log = [];
    lastReasoning = [];
    selected = -1;
    aiBusy = false;
    record = { gameId: gameId, gameUuid: uuid(), startedAt: new Date().toISOString(), level: level, first: first === HUMAN ? 'player' : 'computer', orders: [], moves: [] };
    resetClock();
    els.scoreEntry.hidden = true;
    showBoardFor(level);
    const tossed = firstChoice === 'coin' ? 'Coin toss: ' : '';
    addLog(tossed + (first === HUMAN ? 'you move first.' : 'the computer moves first.'), 'sys');
    els.start.hidden = true;
    els.newBtn.hidden = true;
    els.status.className = 'status';
    els.hudLevel.textContent = LEVEL_NAME[level];
    if (TEST_MODE) els.thinking.innerHTML = '<p class="hint">Shown here after the computer decides.</p>';
    showArrange();
    afterChange();
  }

  /* ---------- your clock: runs only while it's your turn ---------- */

  let clockMs = 0;      // time banked from earlier turns
  let clockSince = 0;   // when the current turn started (0 = paused)
  let clockTick = null;

  // Your turn = arranging your cards, or moving while the computer isn't busy.
  function yourTurn() {
    if (!game || game.result) return false;
    const need = CJ.needsArrangement(game);
    if (need.includes(HUMAN)) return true;
    return need.length === 0 && game.toMove === HUMAN;
  }

  function playerMs() {
    return clockMs + (clockSince ? performance.now() - clockSince : 0);
  }

  function updateClock() {
    const running = yourTurn();
    if (running && !clockSince) {
      clockSince = performance.now();
      clockTick = setInterval(showClock, 100);
    } else if (!running && clockSince) {
      clockMs += performance.now() - clockSince;
      clockSince = 0;
      clearInterval(clockTick);
    }
    showClock();
  }

  function resetClock() {
    clearInterval(clockTick);
    clockMs = 0;
    clockSince = 0;
    showClock();
  }

  function showClock() {
    els.hudTime.textContent = fmt(playerMs());
  }

  function fmt(ms) {
    const tenths = Math.floor(ms / 100);
    const m = Math.floor(tenths / 600);
    const s = Math.floor(tenths / 10) % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + (tenths % 10);
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* ---------- Top 10 per level: wins, ranked by your time ---------- */

  const LIMIT = 10;

  // Kept in this browser. Used when the site has no Supabase settings, and on
  // localhost (unless the address has ?live=1) so test games stay off the real board.
  const LocalLeaderboard = {
    key: (lvl) => 'janggi5.leaderboard.' + lvl,
    async list(lvl) {
      try {
        const data = JSON.parse(localStorage.getItem(this.key(lvl)));
        return Array.isArray(data) ? data : [];
      } catch (e) {
        return [];
      }
    },
    async add(lvl, name, ms, moves) {
      const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const list = await this.list(lvl);
      list.push({ id: id, name: name, ms: ms, moves: moves });
      list.sort((a, b) => a.ms - b.ms);
      try { localStorage.setItem(this.key(lvl), JSON.stringify(list.slice(0, LIMIT))); } catch (e) { /* storage blocked */ }
      return id;
    },
  };

  // Shared by everyone: table janggi_scores in the site's Supabase project.
  function makeOnlineLeaderboard(cfg) {
    const endpoint = cfg.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/janggi_scores';
    const headers = { apikey: cfg.supabaseKey, 'Content-Type': 'application/json' };
    if (cfg.supabaseKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + cfg.supabaseKey;
    return {
      async list(lvl) {
        const query = 'select=id,name,ms,moves&level=eq.' + encodeURIComponent(lvl) + '&order=ms.asc,created_at.asc&limit=' + LIMIT;
        const res = await fetch(endpoint + '?' + query, { headers: headers });
        if (!res.ok) throw new Error('Leaderboard read failed (' + res.status + ')');
        return res.json();
      },
      async add(lvl, name, ms, moves) {
        const res = await fetch(endpoint + '?select=id', {
          method: 'POST',
          headers: Object.assign({}, headers, { Prefer: 'return=representation' }),
          body: JSON.stringify({ game_id: record.gameUuid, level: lvl, name: name, ms: ms, moves: moves }),
        });
        if (!res.ok) throw new Error('Leaderboard save failed (' + res.status + ')');
        const rows = await res.json();
        return rows[0].id;
      },
    };
  }

  const Leaderboard = window.Rocket && window.Rocket.live ? makeOnlineLeaderboard(window.CIPHER_CONFIG) : LocalLeaderboard;

  let boardLevel = level;
  let boardRequest = 0;
  let pendingScore = null; // { level, ms, moves } waiting for initials

  function showBoardFor(lvl, highlightId) {
    boardLevel = lvl;
    document.querySelectorAll('[data-board]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.board === lvl)));
    renderLeaderboard(highlightId);
  }

  async function renderLeaderboard(highlightId) {
    const lvl = boardLevel;
    const request = ++boardRequest;
    let list;
    try {
      list = await Leaderboard.list(lvl);
    } catch (err) {
      console.error(err);
      list = null;
    }
    if (request !== boardRequest) return; // switched level while loading
    if (!list) {
      els.leaderboard.innerHTML = '<li class="empty">Couldn\'t load the top 10.<br>Check your connection.</li>';
      return;
    }
    els.leaderboard.innerHTML = list.length
      ? list.map((e, i) =>
          '<li class="' + (String(e.id) === String(highlightId) ? 'new' : '') + '"><span class="rank">' + (i + 1) + '.</span>' +
          '<span>' + escapeHtml(e.name) + '</span><span>' + fmt(e.ms) + '</span></li>').join('')
      : '<li class="empty">No wins yet.<br>Be the first!</li>';
  }

  async function offerScore(ms) {
    const lvl = level;
    const moves = game.moves[HUMAN];
    showBoardFor(lvl);
    if (ms < 1000 || ms > 10800000) return;
    let list = [];
    try { list = await Leaderboard.list(lvl); } catch (err) { console.error(err); /* can't check: offer anyway */ }
    const qualifies = list.length < LIMIT || ms < list[list.length - 1].ms;
    if (!qualifies) {
      els.status.innerHTML += ' Not quite fast enough for the ' + LEVEL_NAME[lvl] + ' top 10.';
      return;
    }
    pendingScore = { level: lvl, ms: ms, moves: moves };
    let last = '';
    try { last = localStorage.getItem('rocket.initials') || ''; } catch (e) { /* storage blocked */ }
    els.initials.forEach((inp, i) => { inp.value = last[i] || ''; });
    els.scoreMsg.textContent = '';
    els.scoreEntry.querySelector('.field-label').textContent = 'New ' + LEVEL_NAME[lvl] + ' top 10 time! Enter your initials';
    els.scoreEntry.hidden = false;
    updateSaveButton();
    els.initials[0].focus({ preventScroll: true });
    els.scoreEntry.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  const initialsValue = () => els.initials.map((i) => i.value).join('');
  const updateSaveButton = () => { els.saveScore.disabled = !/^[A-Z]{3}$/.test(initialsValue()) || !!els.saveScore.dataset.busy; };

  // Arcade-style boxes: typing moves along, Backspace goes back, ↑/↓ cycle letters.
  els.initials.forEach((inp, idx) => {
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('input', () => {
      const letters = inp.value.toUpperCase().replace(/[^A-Z]/g, '');
      const spread = letters.length > 2 ? letters.slice(0, 3 - idx) : letters.slice(-1);
      let last = idx;
      [...spread].forEach((ch, k) => { els.initials[idx + k].value = ch; last = idx + k; });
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

  async function saveScore() {
    const name = initialsValue();
    if (!pendingScore || !/^[A-Z]{3}$/.test(name) || els.saveScore.dataset.busy) return;
    els.saveScore.dataset.busy = '1';
    els.saveScore.textContent = 'Saving…';
    updateSaveButton();
    try {
      const p = pendingScore;
      const id = await Leaderboard.add(p.level, name, Math.round(p.ms), p.moves);
      try { localStorage.setItem('rocket.initials', name); } catch (e) { /* storage blocked */ }
      pendingScore = null;
      els.scoreEntry.hidden = true;
      showBoardFor(p.level, id);
      els.newBtn.focus({ preventScroll: true });
    } catch (err) {
      console.error(err);
      els.scoreMsg.textContent = 'Couldn\'t save your time. Try again in a moment.';
    } finally {
      delete els.saveScore.dataset.busy;
      els.saveScore.textContent = 'Save time';
      updateSaveButton();
    }
  }
  els.saveScore.addEventListener('click', saveScore);

  document.querySelectorAll('[data-board]').forEach((b) => b.addEventListener('click', () => showBoardFor(b.dataset.board)));

  /* ---------- status, log, HUD ---------- */

  function render() {
    renderBoard();
    renderHands();
    if (!game) return;
    const most = Math.max(game.moves[0], game.moves[1]);
    els.hudMoves.textContent = most + ' / ' + game.maxMovesEach;
    updateClock();
    els.skip.hidden = true;
    if (game.result) return;
    const need = CJ.needsArrangement(game);
    let s;
    if (need.includes(HUMAN)) s = game.ply === 0 ? 'Arrange your cards below.' : 'Your cycle is over: arrange your cards for the next one below.';
    else if (need.includes(COMP)) s = '<span class="thinking-dots">Computer is arranging its cards</span>';
    else if (game.toMove === COMP) s = '<span class="thinking-dots">Computer is thinking</span>';
    else {
      const card = CARD_INFO[CJ.nextCard(game, HUMAN)].name;
      const moves = CJ.legalMoves(game);
      if (moves.length === 1 && CJ.isSkip(moves[0])) {
        s = 'No piece can use your ' + card + '. Your turn is skipped.';
        els.skip.hidden = false;
      } else s = 'Your move: play the <b>' + card + '</b>. Tap a piece, then a yellow square.';
    }
    els.status.innerHTML = s;
  }

  // n = move number. Grey info lines have none, so they don't shift the numbering.
  function addLog(text, cls, n) {
    log.push({ text: text, cls: cls || '', n: n });
    els.log.innerHTML = log.map((l) => '<li class="' + l.cls + '"' + (l.n ? ' value="' + l.n + '"' : '') + '>' + escapeHtml(l.text) + '</li>').join('');
    els.log.scrollTop = els.log.scrollHeight;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- test mode: computer's reasoning ---------- */

  function noteReasoning(r) {
    if (!r) return;
    lastReasoning.push(Object.assign({ atMove: game.ply }, r));
    if (lastReasoning.length > 6) lastReasoning.shift();
    if (record) { record.reasoning = record.reasoning || []; record.reasoning.push(Object.assign({ atMove: game.ply }, r)); }
    if (!TEST_MODE) return;
    const pct = (x) => (x === undefined ? '' : Math.round(x * 100) + '%');
    const rows = (r.top || []).map((t) => {
      const label = t.order || t.move;
      const cols = [];
      if (t.chance !== undefined) cols.push('picked ' + pct(t.chance));
      if (t.winChance !== undefined) cols.push('win ' + pct(t.winChance));
      if (t.worstCase !== undefined) cols.push('worst ' + pct(t.worstCase));
      if (t.score !== undefined) cols.push('score ' + t.score);
      if (t.forcedWinIn !== undefined) cols.push('forced win in ' + t.forcedWinIn);
      return '<tr><td class="' + (label === r.chosen ? 'chosen' : '') + '">' + escapeHtml(label) + '</td><td class="num">' + cols.join(' · ') + '</td></tr>';
    }).join('');
    els.thinking.innerHTML = '<p><b>' + r.level + ', ' + (r.kind === 'order' ? 'card order' : 'move') + ':</b> ' + escapeHtml(r.summary) +
      (r.ms !== undefined ? ' <small>(' + r.ms + 'ms)</small>' : '') + '</p>' +
      '<p>Chose: <span class="chosen">' + escapeHtml(r.chosen) + '</span></p>' +
      (rows ? '<table>' + rows + '</table>' : '');
  }

  /* ---------- test mode: notes ---------- */

  function postJson(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); });
  }

  function loadNotes() {
    try { return JSON.parse(localStorage.getItem(NOTES_KEY) || '[]'); } catch (e) { return []; }
  }

  function storeNotes(list) {
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(list)); } catch (e) { /* storage blocked: notes still go to the server */ }
  }

  function renderNotes() {
    const list = loadNotes();
    els.noteList.innerHTML = list.slice().reverse().map((n) =>
      '<li>' + escapeHtml(n.text) + '<br><small>' + escapeHtml(n.where) + '</small></li>').join('');
  }

  function snapshot() {
    if (!game) return { where: 'before a game' };
    return {
      gameId: gameId,
      level: level,
      first: record.first,
      move: game.ply,
      board: CJ.boardToString(game.board),
      yourOrder: game.hands[HUMAN].order && game.hands[HUMAN].order.map((c) => CARD_INFO[c].name),
      yourNextIndex: game.hands[HUMAN].index,
      computerOrder: game.hands[COMP].order && game.hands[COMP].order.map((c) => CARD_INFO[c].name),
      computerNextIndex: game.hands[COMP].index,
      result: game.result,
      log: log.map((l) => l.text),
      orders: record.orders,
      recentReasoning: lastReasoning,
    };
  }

  els.noteSave.addEventListener('click', async () => {
    const text = els.noteText.value.trim();
    if (!text) { els.noteMsg.textContent = 'Write something first.'; return; }
    const snap = snapshot();
    const where = game ? LEVEL_NAME[level] + ' game ' + gameId + ', after move ' + game.ply : 'no game';
    const note = { savedAt: new Date().toISOString(), text: text, where: where, context: snap };
    const list = loadNotes();
    list.push(note);
    storeNotes(list);
    els.noteText.value = '';
    renderNotes();
    try {
      await postJson('/api/notes', note);
      els.noteMsg.textContent = 'Saved to janggi-5/test-notes/notes.md.';
    } catch (e) {
      els.noteMsg.textContent = 'Saved in this browser only (the test server isn\'t running). Use "Download all" to keep them.';
    }
  });

  els.noteDownload.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(loadNotes(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'janggi-5-notes.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ---------- first-visit walkthrough ---------- */

  const TUTORIAL_KEY = 'janggi5.tutorialSeen';

  // A small board drawn with the real board's styles. pieces: { C1: 'K', B1: 'P', C5: 'k', … }
  // (capitals are yours, lower case the computer's).
  function miniBoard(pieces, opts) {
    opts = opts || {};
    let html = '<div class="mini-board">';
    for (let r = 4; r >= 0; r--) {
      for (let f = 0; f < 5; f++) {
        const i = r * 5 + f;
        const name = CJ.squareName(i);
        const cls = ['sq'];
        if ((r + f) % 2 === 0) cls.push('dark');
        if (i === CJ.KING_START[COMP]) cls.push('goal-mine');
        if (name === opts.selected) cls.push('selected');
        if ((opts.targets || []).includes(name)) cls.push('target');
        const p = pieces[name];
        let piece = '';
        if (p) {
          const king = p.toUpperCase() === 'K';
          piece = '<span class="piece ' + (p === p.toUpperCase() ? 'white' : 'black') + (king ? ' king' : ' pawn') + '">' + (king ? '♚' : '') + '</span>';
        }
        html += '<div class="' + cls.join(' ') + '">' + piece + '</div>';
      }
    }
    return html + '</div>';
  }

  const START = { B1: 'P', C1: 'K', D1: 'P', C2: 'P', B5: 'p', C5: 'k', D5: 'p', C4: 'p' };

  const SLIDES = [
    {
      title: 'Reach the star',
      text: 'You\'re White, at the bottom. <b>Win</b> by capturing the computer\'s King, or by moving your King onto its starting square <b>★</b>.',
      pic: () => miniBoard({ B1: 'P', C2: 'P', C4: 'K', B5: 'p', D5: 'p', E3: 'k' }, { selected: 'C4', targets: ['C5'] }) +
        '<span class="tut-label">One step from the ★ = one move from winning</span>',
    },
    {
      title: 'Cards move pieces',
      text: 'There are 5 cards. Each turn you play one: <b>you pick the piece</b>, the card decides how it moves. Yellow squares show where it can go.',
      pic: () => '<div class="tut-cards">' + [0, 1, 2, 3, 4].map((c) => cardHtml(c, '')).join('') + '</div>',
    },
    {
      title: 'Set your order',
      text: 'Before play, put your 5 cards in an order <b>in secret</b>. You must play them in that order, then arrange them again for the next 5 turns.',
      pic: () => '<span class="tut-label"><span class="dot white"></span>Your order</span>' +
        '<div class="tut-cards">' + [2, 0, 4, 1, 3].map((c, i) => cardHtml(c, i === 0 ? 'next' : 'secret', String(i + 1))).join('') + '</div>',
    },
    {
      title: 'Next card: face up',
      text: 'You can always see the computer\'s <b>next</b> card, and it sees yours. The rest stay hidden, so think about what could come next.',
      pic: () => '<span class="tut-label"><span class="dot black"></span>Computer\'s order</span>' +
        '<div class="tut-cards">' + cardHtml(3, 'next', '1') +
        [2, 3, 4, 5].map((n) => '<div class="card back"><span class="pos">' + n + '</span>?</div>').join('') + '</div>',
    },
    {
      title: 'Tap, then tap',
      text: 'On your turn, tap a piece, then a yellow square. Your clock only runs on your turn: <b>win fast</b> to make the Top 10.',
      pic: () => miniBoard(START, { selected: 'C2', targets: ['B2', 'D2', 'C3'] }) +
        '<span class="tut-label">Playing the Mouse: 1 square up, down, left or right</span>',
    },
  ];

  const tut = {
    dlg: $('tutorial'), pic: $('tut-pic'), step: $('tut-step'), title: $('tut-title'), text: $('tut-text'),
    dots: $('tut-dots'), back: $('tut-back'), next: $('tut-next'), skip: $('tut-skip'), at: 0,
  };

  function showSlide(n) {
    tut.at = n;
    const slide = SLIDES[n];
    tut.pic.innerHTML = slide.pic();
    tut.step.textContent = (n + 1) + ' / ' + SLIDES.length;
    tut.title.textContent = slide.title;
    tut.text.innerHTML = slide.text;
    tut.dots.innerHTML = SLIDES.map((_, i) => '<span class="' + (i === n ? 'on' : '') + '"></span>').join('');
    tut.back.style.visibility = n === 0 ? 'hidden' : 'visible';
    tut.next.textContent = n === SLIDES.length - 1 ? 'Let\'s play' : 'Next';
  }

  function openTutorial() {
    showSlide(0);
    if (typeof tut.dlg.showModal === 'function') tut.dlg.showModal(); else tut.dlg.setAttribute('open', '');
    tut.next.focus();
  }

  function closeTutorial() {
    if (typeof tut.dlg.close === 'function') tut.dlg.close(); else tut.dlg.removeAttribute('open');
  }

  tut.dlg.addEventListener('close', () => {
    try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch (e) { /* storage blocked */ }
  });
  tut.next.addEventListener('click', () => { if (tut.at < SLIDES.length - 1) showSlide(tut.at + 1); else closeTutorial(); });
  tut.back.addEventListener('click', () => { if (tut.at > 0) showSlide(tut.at - 1); });
  tut.skip.addEventListener('click', closeTutorial);
  tut.dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') tut.next.click();
    else if (e.key === 'ArrowLeft') tut.back.click();
  });
  document.querySelectorAll('[data-tutorial]').forEach((b) => b.addEventListener('click', openTutorial));

  function firstVisit() {
    try { return !localStorage.getItem(TUTORIAL_KEY); } catch (e) { return true; }
  }

  /* ---------- setup ---------- */

  function bindSeg(attr, set) {
    document.querySelectorAll('[data-' + attr + ']').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-' + attr + ']').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        set(btn.dataset[attr]);
      });
    });
  }
  bindSeg('level', (v) => { level = v; showBoardFor(v); });
  bindSeg('first', (v) => { firstChoice = v; });
  els.startBtn.addEventListener('click', startGame);
  els.newBtn.addEventListener('click', () => {
    gameId = ''; // ignore any answer still coming from the computer
    aiBusy = false;
    els.start.hidden = false;
    els.newBtn.hidden = true;
    els.arrange.hidden = true;
  });

  if (TEST_MODE) {
    document.querySelectorAll('.test-only').forEach((el) => { el.hidden = false; });
    $('reveal-thinking').addEventListener('change', (e) => { els.thinking.hidden = !e.target.checked; });
    // For automated play-testing from the browser console.
    window.janggi5Test = {
      get game() { return game; },
      // Start a game, then jump to a position built with Janggi5.customGame and play on from it.
      load(position) {
        startGame();
        gameId = 'test-' + Date.now(); // ignore the computer's answer for the replaced start
        aiBusy = false;
        game = position;
        els.arrange.hidden = true;
        afterChange();
      },
    };
    renderNotes();
  }

  renderGuide();
  initWorker();
  render();
  showBoardFor(level);
  if (firstVisit()) openTutorial();
})();
