/* Flags 15 - round generator.
 *
 * A game is 3 rounds. Each round:
 *   - 10 "shown" flags (played in the same order 3 times),
 *   - 5 of them are the "targets",
 *   - a 5x5 grid of 25 flags = the 5 targets + 20 decoys, in random positions.
 * The other 5 shown flags never appear in the grid (they'd be correct answers).
 *
 * Difficulty comes from the decoys, using the similarity tiers built by
 * dev/build_catalogue.py (0 unrelated, 1 similar, 2 twin):
 *   Round 1  decoys unrelated to every shown flag
 *   Round 2  ~12 decoys similar to a shown flag (no twins), rest not twins
 *   Round 3  ~12 decoys that are twins of a shown flag, ~8 similar, and
 *            shown flags are picked from those that have twins
 *
 * Repeats: nothing repeats within a round. Rounds 1-2 only use flags never
 * seen earlier in the game. Round 3 may reuse up to `round3Repeats` flags
 * from earlier rounds as decoys (only when that gives it a twin/similar decoy).
 *
 * Seeded: the same seed always gives the same game.
 *
 * Usage:  const game = Flags15Generator.generate(window.FLAG_DATA, { seed: 'abc' });
 * Works in the browser and in jsc (no DOM use).
 */
(function (global) {
  'use strict';

  var DEFAULTS = {
    shown: 10,
    targets: 5,
    grid: 25,
    round3Repeats: 3,
    rounds: [
      { name: 'Easy',   twins: 0,  similar: 0,  maxTier: 0 },
      { name: 'Medium', twins: 0,  similar: 12, maxTier: 1 },
      { name: 'Hard',   twins: 12, similar: 8,  maxTier: 2, preferTwinShown: true },
    ],
  };

  // ---- seeded random -------------------------------------------------------
  function hashSeed(s) {
    s = String(s);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  function makeRng(seed) {
    var a = hashSeed(seed);
    return function () { // mulberry32
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function randomSeed() { return Math.random().toString(36).slice(2, 10); }

  // ---- similarity lookups --------------------------------------------------
  function Sim(data) {
    var n = data.codes.length, idx = {};
    data.codes.forEach(function (c, i) { idx[c] = i; });
    this.codes = data.codes;
    this.tier = function (a, b) { return a === b ? 3 : +data.tier[idx[a] * n + idx[b]]; };
    this.score = function (a, b) { return data.score[idx[a]][idx[b]]; };
  }
  // Highest tier / score between flag d and any flag in list.
  Sim.prototype.maxTier = function (d, list) {
    var m = 0; for (var i = 0; i < list.length; i++) m = Math.max(m, this.tier(d, list[i])); return m;
  };
  Sim.prototype.closest = function (d, list) {
    var best = null, bs = -1;
    for (var i = 0; i < list.length; i++) { var s = this.score(d, list[i]); if (s > bs) { bs = s; best = list[i]; } }
    return { code: best, score: bs };
  };

  // ---- one round -----------------------------------------------------------
  function pickShown(sim, fresh, cfg, spec, rnd, repeatPool) {
    var order = shuffle(fresh, rnd);
    if (spec.preferTwinShown) {
      // Flags with more available twins first (random among equals).
      var avail = fresh.concat(repeatPool);
      var tw = {};
      order.forEach(function (c) {
        tw[c] = avail.filter(function (d) { return d !== c && sim.tier(c, d) === 2; }).length;
      });
      order.sort(function (a, b) { return Math.min(tw[b], 3) - Math.min(tw[a], 3); });
    }
    var shown = [];
    // Never put two twins in the same sequence (they'd blur into one memory
    // and steal each other's decoys).
    for (var i = 0; i < order.length && shown.length < cfg.shown; i++) {
      if (sim.maxTier(order[i], shown) < 2) shown.push(order[i]);
    }
    for (i = 0; i < order.length && shown.length < cfg.shown; i++) {
      if (shown.indexOf(order[i]) < 0) shown.push(order[i]);
    }
    return shown;
  }

  function pickDecoys(sim, fresh, repeatPool, shown, targets, cfg, spec, rnd, repeatsAllowed) {
    var need = cfg.grid - cfg.targets;
    var chosen = [], taken = {}, repeatsUsed = 0;
    shown.forEach(function (c) { taken[c] = true; });
    var isRepeat = {};
    repeatPool.forEach(function (c) { isRepeat[c] = true; });
    var freshShuf = shuffle(fresh, rnd), repShuf = shuffle(repeatPool, rnd);

    function canUse(c) {
      if (taken[c]) return false;
      if (isRepeat[c] && repeatsUsed >= repeatsAllowed) return false;
      return sim.maxTier(c, shown) <= spec.maxTier;
    }
    function take(c) {
      taken[c] = true; chosen.push(c); if (isRepeat[c]) repeatsUsed++;
    }
    // Round-robin over shown flags (targets first): give each one a decoy of
    // the wanted tier, so the lookalikes are spread over the sequence.
    function fillTier(tier, count) {
      var anchors = shuffle(targets, rnd).concat(shuffle(shown.filter(function (s) { return targets.indexOf(s) < 0; }), rnd));
      var added = 0, progress = true;
      while (added < count && progress) {
        progress = false;
        for (var a = 0; a < anchors.length && added < count; a++) {
          var s = anchors[a], pick = null;
          var lists = [freshShuf, repShuf];
          for (var l = 0; l < lists.length && !pick; l++) {
            for (var k = 0; k < lists[l].length; k++) {
              var c = lists[l][k];
              if (canUse(c) && sim.tier(c, s) === tier) { pick = c; break; }
            }
          }
          if (pick) { take(pick); added++; progress = true; }
        }
      }
    }
    if (spec.twins) fillTier(2, spec.twins);
    if (spec.similar) fillTier(1, spec.similar + Math.max(0, spec.twins - chosen.length));

    // Fill the rest from fresh flags only.
    var rest = freshShuf.filter(function (c) { return canUse(c) && !isRepeat[c]; });
    if (spec.maxTier >= 1) {
      // Medium/hard: fillers are the closest-looking remaining flags, with some randomness.
      rest.sort(function (a, b) {
        return sim.closest(b, shown).score - sim.closest(a, shown).score;
      });
      rest = shuffle(rest.slice(0, Math.max(need * 2, 30)), rnd);
    }
    for (var i = 0; i < rest.length && chosen.length < need; i++) take(rest[i]);

    // Safety net (only if constraints were impossible): any unused fresh flag.
    for (i = 0; i < freshShuf.length && chosen.length < need; i++) {
      if (!taken[freshShuf[i]]) take(freshShuf[i]);
    }
    return chosen;
  }

  function buildRound(sim, number, spec, cfg, fresh, seen, rnd) {
    var repeatPool = number === 3 && cfg.round3Repeats > 0 ? seen.slice() : [];
    var shown = pickShown(sim, fresh, cfg, spec, rnd, repeatPool);
    var targets = shuffle(shown, rnd).slice(0, cfg.targets);
    var freshLeft = fresh.filter(function (c) { return shown.indexOf(c) < 0; });
    var decoys = pickDecoys(sim, freshLeft, repeatPool, shown, targets, cfg, spec, rnd,
                            number === 3 ? cfg.round3Repeats : 0);

    var seenSet = {}; seen.forEach(function (c) { seenSet[c] = true; });
    var cells = targets.map(function (c) { return { code: c, target: true }; })
      .concat(decoys.map(function (c) {
        var cl = sim.closest(c, shown);
        return { code: c, target: false, tier: sim.maxTier(c, shown), like: cl.code, score: cl.score,
                 likeIsTarget: targets.indexOf(cl.code) >= 0, repeat: !!seenSet[c] };
      }));
    var side = Math.round(Math.sqrt(cfg.grid));
    var grid = shuffle(cells, rnd).map(function (cell, pos) {
      cell.pos = pos; cell.row = Math.floor(pos / side); cell.col = pos % side; return cell;
    });

    var ds = grid.filter(function (c) { return !c.target; });
    var stats = {
      twins: ds.filter(function (c) { return c.tier === 2; }).length,
      similar: ds.filter(function (c) { return c.tier === 1; }).length,
      unrelated: ds.filter(function (c) { return c.tier === 0; }).length,
      repeats: ds.filter(function (c) { return c.repeat; }).length,
      avgDecoyScore: Math.round(ds.reduce(function (t, c) { return t + c.score; }, 0) / ds.length),
    };
    return { number: number, name: spec.name, shown: shown, targets: targets, grid: grid, stats: stats };
  }

  function generate(data, opts) {
    opts = opts || {};
    var cfg = {};
    Object.keys(DEFAULTS).forEach(function (k) { cfg[k] = opts[k] !== undefined ? opts[k] : DEFAULTS[k]; });
    var seed = opts.seed !== undefined && opts.seed !== '' ? String(opts.seed) : randomSeed();
    var rnd = makeRng(seed);
    var sim = new Sim(data);

    var fresh = data.codes.slice(), seen = [], rounds = [];
    for (var r = 0; r < cfg.rounds.length; r++) {
      var round = buildRound(sim, r + 1, cfg.rounds[r], cfg, fresh, seen, rnd);
      rounds.push(round);
      var used = round.shown.concat(round.grid.map(function (c) { return c.code; }));
      used.forEach(function (c) { if (seen.indexOf(c) < 0) seen.push(c); });
      fresh = fresh.filter(function (c) { return used.indexOf(c) < 0; });
    }
    return { seed: seed, settings: { round3Repeats: cfg.round3Repeats }, rounds: rounds };
  }

  // Returns a list of rule violations (empty = valid). Used by tests and the test page.
  function check(game, data) {
    var errs = [], valid = {}, seen = {};
    data.codes.forEach(function (c) { valid[c] = true; });
    game.rounds.forEach(function (r) {
      var p = 'Round ' + r.number + ': ';
      var codes = r.grid.map(function (c) { return c.code; });
      var all = r.shown.concat(codes);
      if (r.shown.length !== 10) errs.push(p + 'shown ' + r.shown.length);
      if (r.grid.length !== 25) errs.push(p + 'grid ' + r.grid.length);
      if (new Set(r.shown).size !== r.shown.length) errs.push(p + 'repeat in shown');
      if (new Set(codes).size !== codes.length) errs.push(p + 'repeat in grid');
      if (r.targets.length !== 5) errs.push(p + 'targets ' + r.targets.length);
      r.targets.forEach(function (t) { if (r.shown.indexOf(t) < 0) errs.push(p + 'target not shown ' + t); });
      r.grid.forEach(function (c) {
        if (!c.target && r.shown.indexOf(c.code) >= 0) errs.push(p + 'shown flag used as decoy ' + c.code);
        if (c.target !== (r.targets.indexOf(c.code) >= 0)) errs.push(p + 'target flag wrong ' + c.code);
      });
      if (new Set(r.grid.map(function (c) { return c.pos; })).size !== 25) errs.push(p + 'positions');
      all.forEach(function (c) { if (!valid[c]) errs.push(p + 'unknown flag ' + c); });
      r.shown.forEach(function (c) { if (seen[c]) errs.push(p + 'shown flag seen in an earlier round ' + c); });
      var reps = codes.filter(function (c) { return seen[c]; });
      if (r.number < 3 && reps.length) errs.push(p + 'repeats ' + reps.join(','));
      if (r.number === 3 && reps.length > game.settings.round3Repeats) errs.push(p + 'too many repeats ' + reps.length);
      all.forEach(function (c) { seen[c] = true; });
    });
    return errs;
  }

  global.Flags15Generator = { generate: generate, check: check, DEFAULTS: DEFAULTS, makeRng: makeRng };
})(typeof window !== 'undefined' ? window : this);
