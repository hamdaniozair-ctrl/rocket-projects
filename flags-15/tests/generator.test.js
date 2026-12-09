// Flags 15 generator tests. Run with tests/run.sh (macOS JavaScriptCore).
// Generates many games and checks every rule, plus that difficulty rises.
var G = Flags15Generator, D = window.FLAG_DATA;
var fails = 0;
function ok(cond, msg) { if (!cond) { fails++; print('FAIL ' + msg); } }

// Same seed -> same game; different seed -> different game.
var a = JSON.stringify(G.generate(D, { seed: 'test-1' }));
ok(a === JSON.stringify(G.generate(D, { seed: 'test-1' })), 'seeded game is reproducible');
ok(a !== JSON.stringify(G.generate(D, { seed: 'test-2' })), 'different seeds differ');

var N = 1500, sums = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], repeatTotal = 0, usage = {};
for (var i = 0; i < N; i++) {
  var game = G.generate(D, { seed: 'run-' + i });
  var errs = G.check(game, D);
  if (errs.length) { ok(false, 'seed run-' + i + ': ' + errs.join('; ')); if (fails > 10) break; }
  game.rounds.forEach(function (r, k) {
    sums[k][0] += r.stats.avgDecoyScore; sums[k][1] += r.stats.twins;
    sums[k][2] += r.stats.similar; sums[k][3] += r.stats.unrelated;
    if (k === 0) ok(r.stats.twins === 0 && r.stats.similar === 0, 'round 1 has only unrelated decoys (' + i + ')');
    if (k === 1) ok(r.stats.twins === 0, 'round 2 has no twin decoys (' + i + ')');
    r.shown.forEach(function (c) { usage[c] = (usage[c] || 0) + 1; });
  });
  repeatTotal += game.rounds[2].stats.repeats;
}

print('Average per round over ' + N + ' games:');
sums.forEach(function (s, k) {
  print('  Round ' + (k + 1) + ': decoy closeness ' + (s[0] / N).toFixed(1) + '/100, twins ' + (s[1] / N).toFixed(1) +
        ', similar ' + (s[2] / N).toFixed(1) + ', unrelated ' + (s[3] / N).toFixed(1));
});
print('  Round 3 repeats from earlier rounds: ' + (repeatTotal / N).toFixed(2) + ' per game');
var neverShown = D.codes.filter(function (c) { return !usage[c]; });
print('  Flags never shown in ' + N + ' games: ' + (neverShown.join(' ') || 'none'));

ok(sums[0][0] < sums[1][0] && sums[1][0] < sums[2][0], 'decoys get closer each round');
ok(sums[2][1] / N >= 8, 'round 3 averages at least 8 twin decoys');

// Settings: no repeats when round3Repeats = 0.
for (i = 0; i < 200; i++) {
  var g0 = G.generate(D, { seed: 'norep-' + i, round3Repeats: 0 });
  ok(g0.rounds[2].stats.repeats === 0 && G.check(g0, D).length === 0, 'round3Repeats 0 respected');
}

print(fails ? fails + ' FAILED' : 'All generator tests passed');
if (fails) throw new Error('tests failed');
