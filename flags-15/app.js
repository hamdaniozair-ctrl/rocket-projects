/* Flags 15 — page logic: walkthrough, rounds, flashing the sequence, picking,
 * scoring and the top 10. Which flags appear where comes from generator.js.
 *
 * Test mode: on localhost nothing is sent to Supabase (see ../site.js) and the
 * top 10 is kept in this browser, unless the address has ?live=1.
 * Add ?seed=abc to replay the same game.
 */
(function () {
  'use strict';

  const APP_VERSION = '1';  // raise when the rules, timings or generator change
  const FLASH_MS = 850;     // each flag is on screen this long
  const GAP_MS = 50;        // blank between flags
  const PASSES = 3;         // times the sequence plays
  const PASS_PAUSE_MS = 1300;
  const ANSWER_MS = 30000;
  const LIMIT = 10;

  const D = window.FLAG_DATA;
  const G = window.Flags15Generator;
  const byCode = {};
  D.flags.forEach((f) => (byCode[f.code] = f));
  const $ = (id) => document.getElementById(id);
  const src = (c) => byCode[c].file;
  const nameOf = (c) => byCode[c].name;
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

  const LEVELS = [
    { name: 'Easy', cls: 'l1', text: 'The other flags look nothing like the ones you\'re about to see.' },
    { name: 'Medium', cls: 'l2', text: 'Some of the other flags share colours or designs with the ones you\'re about to see.' },
    { name: 'Hard', cls: 'l3', text: 'Near-twins everywhere, and a few flags from earlier rounds may come back to trick you.' },
  ];

  const els = {
    round: $('hud-round'), score: $('hud-score'), time: $('hud-time'),
    startArt: $('start-art'), startBtn: $('start-btn'),
    introRound: $('intro-round'), introLevel: $('intro-level'), introText: $('intro-text'),
    ready: $('ready-btn'), loading: $('loading'),
    pass: $('watch-pass'), dots: $('watch-dots'), stage: $('stage'),
    pickMsg: $('pick-msg'), pickCount: $('pick-count'), timebar: $('timebar-fill'), grid: $('grid'),
    submit: $('submit-btn'), roundResult: $('round-result'), next: $('next-btn'), recap: $('sequence-recap'),
    endScore: $('end-score'), endRounds: $('end-rounds'), endDetail: $('end-detail'),
    initialsWrap: $('initials-wrap'), initials: [...document.querySelectorAll('.initial')],
    save: $('save-score'), saveMsg: $('save-msg'), again: $('again-btn'),
    leaderboard: $('leaderboard'),
  };

  const SCREENS = ['start', 'intro', 'watch', 'pick', 'end'];
  function show(name) {
    SCREENS.forEach((s) => ($('scr-' + s).hidden = s !== name));
  }

  function fmt(ms) {
    const tenths = Math.floor(ms / 100);
    const m = Math.floor(tenths / 600);
    const s = Math.floor(tenths / 10) % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths % 10}`;
  }
  const secs = (ms) => (Math.floor(ms / 100) / 10).toFixed(1) + 's'; // rounds down, like the HUD clock

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }

  function retrigger(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  // ---------- Images: load and decode before a round, so 0.85s flashes are instant ----------

  const imgCache = {};
  function loadImg(code) {
    if (!imgCache[code]) {
      const im = new Image();
      im.alt = '';
      im.draggable = false;
      im.src = src(code);
      imgCache[code] = im.decode().catch(() => {}).then(() => im);
    }
    return imgCache[code];
  }
  const preload = (codes) => Promise.all(codes.map(loadImg));

  // ---------- Game state ----------

  const urlSeed = new URLSearchParams(location.search).get('seed');
  let game = null;
  let st = null; // { k, results: [{ score, ms, picks }], totalMs, gameId }

  function newGame() {
    game = G.generate(D, { seed: !game && urlSeed ? urlSeed : undefined });
    st = { k: 0, results: [], totalMs: 0, gameId: uuid() };
    els.score.textContent = '0 / 15';
    els.time.textContent = fmt(0);
    // Start loading round 1 straight away.
    preload(roundCodes(game.rounds[0]));
  }

  const roundCodes = (r) => r.shown.concat(r.grid.map((c) => c.code));

  // ---------- Round intro ----------

  async function showIntro() {
    const r = game.rounds[st.k];
    const lv = LEVELS[st.k];
    els.round.textContent = `${st.k + 1} / 3`;
    els.introRound.textContent = `ROUND ${st.k + 1}`;
    els.introLevel.textContent = lv.name.toUpperCase();
    els.introLevel.className = 'intro-level ' + lv.cls;
    els.introText.textContent = lv.text;
    show('intro');
    els.ready.disabled = true;
    els.loading.textContent = 'Loading flags…';
    await preload(roundCodes(r));
    if (game.rounds[st.k] !== r) return;
    els.loading.textContent = '';
    els.ready.disabled = false;
    els.ready.focus({ preventScroll: true });
    // Load the next round in the background while this one is played.
    if (game.rounds[st.k + 1]) preload(roundCodes(game.rounds[st.k + 1]));
  }

  // ---------- Watching the sequence ----------

  let runId = 0;

  // The whole sequence is a fixed schedule (ms from the start) played on animation
  // frames. Timers (setTimeout) can drift or be slowed by the browser; this can't
  // drift, and each flag is on screen for FLASH_MS to within one frame. While the
  // tab is hidden, time stops counting, so switching away pauses the sequence
  // instead of skipping flags.
  function buildSchedule(count) {
    const steps = [];
    let t = 0;
    [3, 2, 1].forEach((n) => { steps.push({ at: t, kind: 'count', n }); t += 650; });
    for (let pass = 1; pass <= PASSES; pass++) {
      for (let i = 0; i < count; i++) {
        steps.push({ at: t, kind: 'flag', pass, i });
        t += FLASH_MS;
        steps.push({ at: t, kind: 'blank', pass, i });
        t += GAP_MS;
      }
      if (pass < PASSES) {
        steps.push({ at: t, kind: 'between', pass });
        t += PASS_PAUSE_MS;
      }
    }
    steps.push({ at: t + 300, kind: 'end' });
    return steps;
  }

  async function watch() {
    const id = ++runId;
    const r = game.rounds[st.k];
    const imgs = await preload(r.shown);
    if (id !== runId) return;
    show('watch');
    els.stage.replaceChildren();
    els.dots.innerHTML = r.shown.map(() => '<span></span>').join('');
    const dots = [...els.dots.children];
    els.pass.textContent = 'Get ready';

    function apply(step) {
      if (step.kind === 'count') {
        // Drawn inside the stage like the flags: no overlay or transform, which
        // could leave a stray line behind when the digit changed.
        els.stage.innerHTML = `<p class="count">${step.n}</p>`;
      } else if (step.kind === 'flag') {
        els.pass.textContent = `Viewing ${step.pass} of ${PASSES}`;
        dots.forEach((d, j) => (d.className = j < step.i ? 'done' : j === step.i ? 'on' : ''));
        els.stage.replaceChildren(imgs[step.i]);
      } else if (step.kind === 'blank') {
        els.stage.replaceChildren();
        if (step.i === imgs.length - 1) dots.forEach((d) => (d.className = 'done'));
      } else if (step.kind === 'between') {
        els.stage.innerHTML = `<p class="between">Again<br>${step.pass + 1} of ${PASSES}</p>`;
      }
    }

    const steps = buildSchedule(imgs.length);
    let next = 0;
    let elapsed = 0;
    let prev = performance.now();
    let rafId = 0;
    let timerId = 0;
    await new Promise((resolve) => {
      // Runs on every animation frame; a backup timer keeps it going where frames
      // are paused (e.g. a browser window covered by another one).
      function frame() {
        cancelAnimationFrame(rafId);
        clearTimeout(timerId);
        if (id !== runId) return resolve();
        const now = performance.now();
        if (!document.hidden) elapsed += Math.max(0, now - prev);
        prev = now;
        while (next < steps.length && steps[next].at <= elapsed) apply(steps[next++]);
        if (next >= steps.length) return resolve();
        rafId = requestAnimationFrame(frame);
        timerId = setTimeout(frame, 40);
      }
      frame();
    });
    if (id === runId) pick();
  }

  // ---------- Picking 5 of 25 ----------

  let picking = null; // { picks: Set, t0, raf, done }

  function pick() {
    const r = game.rounds[st.k];
    show('pick');
    els.pickMsg.textContent = 'Pick the 5 flags you saw';
    els.roundResult.textContent = '';
    els.next.hidden = true;
    els.submit.hidden = false;
    els.submit.disabled = true;
    els.recap.hidden = true;
    els.timebar.classList.remove('low');

    const cells = r.grid.slice().sort((a, b) => a.pos - b.pos);
    els.grid.innerHTML = cells
      .map((c, i) => `<button type="button" class="cell" data-code="${c.code}" aria-pressed="false" aria-label="Flag ${i + 1}">` +
        `<img src="${src(c.code)}" alt="" draggable="false"></button>`)
      .join('');

    picking = { picks: new Set(), t0: performance.now(), raf: 0, done: false };
    updatePickCount();
    const tick = () => {
      if (!picking || picking.done) return;
      const used = performance.now() - picking.t0;
      const left = Math.max(0, ANSWER_MS - used);
      els.timebar.style.transform = `scaleX(${left / ANSWER_MS})`;
      els.timebar.classList.toggle('low', left < 5000);
      els.time.textContent = fmt(st.totalMs + Math.min(used, ANSWER_MS));
      if (left <= 0) return finishRound(true);
      picking.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  function updatePickCount() {
    const n = picking.picks.size;
    els.pickCount.textContent = `${n} / 5`;
    els.submit.disabled = n !== 5;
  }

  els.grid.addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell || !picking || picking.done) return;
    const c = cell.dataset.code;
    if (picking.picks.has(c)) picking.picks.delete(c);
    else if (picking.picks.size < 5) picking.picks.add(c);
    else return retrigger(els.pickCount, 'bump');
    cell.classList.toggle('sel', picking.picks.has(c));
    cell.setAttribute('aria-pressed', String(picking.picks.has(c)));
    updatePickCount();
    if (picking.picks.size === 5) els.submit.focus({ preventScroll: true });
  });

  function finishRound(timedOut) {
    if (!picking || picking.done) return;
    picking.done = true;
    cancelAnimationFrame(picking.raf);
    const r = game.rounds[st.k];
    const ms = Math.round(Math.min(ANSWER_MS, performance.now() - picking.t0));
    const picks = [...picking.picks];
    const score = picks.filter((c) => r.targets.includes(c)).length;
    st.results.push({ score, ms, picks });
    st.totalMs += ms;
    els.time.textContent = fmt(st.totalMs);
    els.timebar.style.transform = 'scaleX(0)';

    // Reveal: right / wrong / missed, with names on the ones that matter.
    els.grid.querySelectorAll('.cell').forEach((cell) => {
      const c = cell.dataset.code;
      const target = r.targets.includes(c);
      const picked = picking.picks.has(c);
      cell.classList.remove('sel');
      cell.disabled = true;
      if (picked) cell.classList.add(target ? 'right' : 'wrong');
      else if (target) cell.classList.add('missed');
      else cell.classList.add('dim');
      if (picked || target) cell.insertAdjacentHTML('beforeend', `<span class="nm">${esc(nameOf(c))}</span>`);
      cell.title = nameOf(c);
    });

    const total = st.results.reduce((t, x) => t + x.score, 0);
    els.score.textContent = `${total} / 15`;
    retrigger(els.score, 'bump');
    els.pickMsg.textContent = timedOut ? 'Time\'s up!' : 'Round over';
    els.pickCount.textContent = `+${score}`;
    els.roundResult.innerHTML = `<b class="${score === 5 ? 'good' : ''}">${score} / 5</b> found` +
      (timedOut ? ' before time ran out.' : ` in ${secs(ms)}.`) +
      (score < 5 ? ' Dashed = ones you missed.' : ' Perfect round!');
    els.submit.hidden = true;
    els.next.hidden = false;
    els.next.textContent = st.k < 2 ? `Round ${st.k + 2} ▶` : 'Final score ▶';
    els.next.focus({ preventScroll: true });

    els.recap.innerHTML = '<p>The sequence was (green = in the grid):</p><div class="recap-row">' +
      r.shown.map((c) => `<figure class="${r.targets.includes(c) ? 't' : ''}"><div class="box"><img src="${src(c)}" alt=""></div>` +
        `<figcaption>${esc(nameOf(c))}</figcaption></figure>`).join('') + '</div>';
    els.recap.hidden = false;
  }

  els.submit.addEventListener('click', () => finishRound(false));
  els.next.addEventListener('click', () => {
    if (st.k < 2) {
      st.k++;
      showIntro();
    } else {
      endGame();
    }
  });

  // ---------- End of game ----------

  async function endGame() {
    const score = st.results.reduce((t, x) => t + x.score, 0);
    const ms = st.totalMs;
    show('end');
    els.round.textContent = 'Done';
    els.endScore.innerHTML = `${score}<small> / 15</small>`;
    els.endRounds.innerHTML = st.results
      .map((x, i) => `<div><span>Round ${i + 1}</span><b>${x.score} / 5</b></div>`).join('');
    els.endDetail.innerHTML = `Total answer time <b>${fmt(ms)}</b>.` +
      (score === 15 ? ' A perfect game!' : score >= 12 ? ' Sharp eyes!' : '');
    els.initialsWrap.hidden = true;
    els.saveMsg.textContent = '';
    saveGame(score, ms);

    let list = [];
    try {
      list = await Leaderboard.list();
    } catch (err) {
      console.error(err); // can't check: offer to save anyway
    }
    const last = list[list.length - 1];
    const qualifies = score >= 1 && (list.length < LIMIT || score > last.score || (score === last.score && ms < last.ms));
    if (qualifies) {
      pendingScore = { score, ms };
      let lastName = '';
      try { lastName = localStorage.getItem('rocket.initials') || ''; } catch (e) { /* storage blocked */ }
      els.initials.forEach((inp, i) => (inp.value = lastName[i] || ''));
      els.initialsWrap.hidden = false;
      updateSaveButton();
      els.initials[0].focus({ preventScroll: true });
    } else {
      els.endDetail.innerHTML += ' Not quite enough for the top 10 this time.';
      els.again.focus({ preventScroll: true });
    }
  }

  // One row per finished game in the private flags_games table (see supabase-setup.sql).
  // Holds every round's flags and picks, so we can see which flags fool people.
  function saveGame(score, ms) {
    if (!window.Rocket) return;
    window.Rocket.insert('flags_games', {
      game_id: st.gameId,
      score,
      ms,
      seed: game.seed,
      flash_ms: FLASH_MS,
      record: {
        gap_ms: GAP_MS,
        rounds: game.rounds.map((r, i) => ({
          shown: r.shown,
          targets: r.targets,
          grid: r.grid.slice().sort((a, b) => a.pos - b.pos).map((c) => c.code),
          picks: st.results[i].picks,
          ms: st.results[i].ms,
        })),
      },
      app_version: APP_VERSION,
    }, { keepalive: true }).catch((err) => console.warn(err));
  }

  els.again.addEventListener('click', () => {
    newGame();
    showIntro();
  });

  // ---------- Top 10: most flags, then fastest total answer time ----------

  const better = (a, b) => b.score - a.score || a.ms - b.ms;

  // Kept in this browser. Used when the site has no Supabase settings, and on
  // localhost (unless the address has ?live=1) so test games stay off the real board.
  const LocalLeaderboard = {
    key: 'flags15.leaderboard',
    async list() {
      try {
        const data = JSON.parse(localStorage.getItem(this.key));
        return Array.isArray(data) ? data : [];
      } catch (e) {
        return [];
      }
    },
    async add(name, score, ms) {
      const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const list = await this.list();
      list.push({ id, name, score, ms });
      list.sort(better);
      try { localStorage.setItem(this.key, JSON.stringify(list.slice(0, LIMIT))); } catch (e) { /* storage blocked */ }
      return id;
    },
  };

  // Shared by everyone: table flags_scores in the site's Supabase project.
  function makeOnlineLeaderboard(cfg) {
    const endpoint = cfg.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/flags_scores';
    const headers = { apikey: cfg.supabaseKey, 'Content-Type': 'application/json' };
    if (cfg.supabaseKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + cfg.supabaseKey;
    return {
      async list() {
        const query = `select=id,name,score,ms&order=score.desc,ms.asc,created_at.asc&limit=${LIMIT}`;
        const res = await fetch(`${endpoint}?${query}`, { headers });
        if (!res.ok) throw new Error(`Leaderboard read failed (${res.status})`);
        return res.json();
      },
      async add(name, score, ms) {
        const res = await fetch(endpoint + '?select=id', {
          method: 'POST',
          headers: Object.assign({}, headers, { Prefer: 'return=representation' }),
          body: JSON.stringify({ game_id: st.gameId, name, score, ms }),
        });
        if (!res.ok) throw new Error(`Leaderboard save failed (${res.status})`);
        const rows = await res.json();
        return rows[0].id;
      },
    };
  }

  const Leaderboard = window.Rocket && window.Rocket.live ? makeOnlineLeaderboard(window.CIPHER_CONFIG) : LocalLeaderboard;
  let pendingScore = null;
  let boardRequest = 0;

  async function renderLeaderboard(highlightId) {
    const request = ++boardRequest;
    let list;
    try {
      list = await Leaderboard.list();
    } catch (err) {
      console.error(err);
      list = null;
    }
    if (request !== boardRequest) return;
    if (!list) {
      els.leaderboard.innerHTML = '<li class="empty">Couldn\'t load the top 10.<br>Check your connection.</li>';
      return;
    }
    els.leaderboard.innerHTML = list.length
      ? list.map((e, i) =>
          `<li class="${String(e.id) === String(highlightId) ? 'new' : ''}"><span class="rank">${i + 1}.</span>` +
          `<span>${esc(e.name)}</span><span>${e.score}</span><span class="t">${fmt(e.ms)}</span></li>`).join('')
      : '<li class="empty">No scores yet.<br>Be the first!</li>';
  }

  // ---------- Arcade-style initials (same behaviour as the other games) ----------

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

  async function saveScore() {
    const name = initialsValue();
    if (!pendingScore || !/^[A-Z]{3}$/.test(name) || els.save.dataset.busy) return;
    els.save.dataset.busy = '1';
    els.save.disabled = true;
    els.save.textContent = 'Saving…';
    els.saveMsg.textContent = '';
    try {
      const id = await Leaderboard.add(name, pendingScore.score, pendingScore.ms);
      try { localStorage.setItem('rocket.initials', name); } catch (e) { /* storage blocked */ }
      pendingScore = null;
      els.initialsWrap.hidden = true;
      await renderLeaderboard(id);
      els.again.focus({ preventScroll: true });
    } catch (err) {
      console.error(err);
      els.saveMsg.textContent = 'Couldn\'t save your score. Try again in a moment.';
    } finally {
      delete els.save.dataset.busy;
      els.save.textContent = 'Save score';
      updateSaveButton();
    }
  }
  els.save.addEventListener('click', saveScore);

  // ---------- First-visit walkthrough ----------

  const TUTORIAL_KEY = 'flags15.tutorialSeen';
  const flagImg = (c, extra) => `<img src="${src(c)}" alt="" ${extra || ''}>`;

  const SLIDES = [
    {
      title: 'Watch closely',
      text: '<b>10 flags</b> flash up one at a time, under a second each. The same 10 play <b>3 times</b>, always in the same order.',
      pic: () => '<div class="tut-flash">' + ['gh', 'fr', 'jp'].map((c) => flagImg(c)).join('') + '</div>' +
        '<span class="tut-label">…then the next one</span>',
    },
    {
      title: 'Find the five',
      text: 'Then <b>25 flags</b> appear. Exactly <b>5</b> of them were in the sequence. Tap them within <b>30 seconds</b>, then hit Submit.',
      pic: () => {
        const codes = ['fr', 'jp', 'ke', 'se', 'ar', 'in', 'gr', 'za', 'mx', 'kr', 'pt', 'ca', 'tr', 'cl', 'ng',
                       'ua', 'br', 'np', 'jm', 'ch', 'et', 'pk', 'au', 'bt', 'eg'];
        const hits = new Set(['jp', 'ca', 'br', 'np', 'kr']);
        return '<div class="tut-grid">' + codes.map((c) => `<div class="${hits.has(c) ? 'hit' : ''}">${flagImg(c)}</div>`).join('') + '</div>';
      },
    },
    {
      title: 'Beware lookalikes',
      text: 'Each round gets harder: the wrong flags look <b>more and more like</b> the ones you saw. Round 3 is full of near-twins.',
      pic: () => '<div class="tut-pair">' +
        `<figure>${flagImg('td')}<figcaption>Chad</figcaption></figure>` +
        `<figure>${flagImg('ro')}<figcaption>Romania</figcaption></figure></div>` +
        '<span class="tut-label">Spot the difference? Neither can most people.</span>',
    },
    {
      title: 'Score 15',
      text: '<b>1 point</b> for each flag you find, 3 rounds of 5. Ties on the top 10 go to whoever answered <b>fastest</b>.',
      pic: () => '<div class="tut-score">15</div><div class="tut-rounds"><span>R1 · 5</span><span>R2 · 5</span><span>R3 · 5</span></div>',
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
    tut.step.textContent = `${n + 1} / ${SLIDES.length}`;
    tut.title.textContent = slide.title;
    tut.text.innerHTML = slide.text;
    tut.dots.innerHTML = SLIDES.map((_, i) => `<span class="${i === n ? 'on' : ''}"></span>`).join('');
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
    if (!$('scr-start').hidden) els.startBtn.focus();
  });
  tut.next.addEventListener('click', () => { if (tut.at < SLIDES.length - 1) showSlide(tut.at + 1); else closeTutorial(); });
  tut.back.addEventListener('click', () => { if (tut.at > 0) showSlide(tut.at - 1); });
  tut.skip.addEventListener('click', closeTutorial);
  tut.dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') tut.next.click();
    else if (e.key === 'ArrowLeft') tut.back.click();
  });
  document.querySelectorAll('[data-tutorial]').forEach((b) => b.addEventListener('click', openTutorial));

  // ---------- Start screen ----------

  function drawStartArt() {
    const picks = G.makeRng(String(Date.now()));
    const pool = D.codes.slice();
    const spots = [[18, 62, -9], [70, 18, -3], [128, 70, 5], [176, 22, 10], [196, 92, -6]];
    els.startArt.innerHTML = spots.map(([x, y, rot]) => {
      const c = pool.splice(Math.floor(picks() * pool.length), 1)[0];
      return `<img src="${src(c)}" alt="" style="left:${x}px;top:${y}px;transform:rotate(${rot}deg)">`;
    }).join('');
  }

  els.startBtn.addEventListener('click', () => {
    newGame();
    showIntro();
  });
  els.ready.addEventListener('click', watch);

  // ---------- Go ----------

  show('start');
  drawStartArt();
  renderLeaderboard();
  let firstVisit = true;
  try { firstVisit = !localStorage.getItem(TUTORIAL_KEY); } catch (e) { /* storage blocked */ }
  if (firstVisit) openTutorial(); else els.startBtn.focus();
  if (Leaderboard !== LocalLeaderboard) {
    setInterval(() => { if (!$('scr-start').hidden || !$('scr-end').hidden) renderLeaderboard(); }, 30000);
  }
})();
