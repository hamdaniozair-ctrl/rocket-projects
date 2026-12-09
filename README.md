# Rocket Projects

Small timed puzzle and strategy games with shared online leaderboards.

Live at https://hamdaniozair-ctrl.github.io/rocket-projects/

| Game | What it is |
| --- | --- |
| [Cipher 26](cipher-26/) | 26 cards and a set of rules. Exactly one group of four cards fits every rule: type its letters in alphabetical order as fast as you can. |
| [Loop 12](loop-12/) | Draw one closed fence loop along the grid lines so every number shows how many of its square's sides are fences. Easy 5×5, Medium 8×8, Hard 12×12. (It used to be called Loop 20; `loop-20/` forwards old links.) |
| [Janggi 5](janggi-5/) | A 5×5 strategy game against the computer (Medium or Hard). Arrange five movement cards in a secret order, then capture the enemy King or reach its starting square. |
| [Flags 15](flags-15/) | A flag memory game with 3 rounds. Each round, 10 flags flash by 3 times. Then you find 5 of them among 25 within 30 seconds, and each round's wrong answers look more alike. |

In Cipher 26 and Loop 12 a wrong answer adds 10 seconds. In Janggi 5 only wins count, timed on the player's own turns. The fastest times go on a top 10 with three-letter initials. Flags 15 ranks by flags found (out of 15), and ties go to the fastest total answer time.

## Files

| Path | What it does |
| --- | --- |
| `index.html` | Home page linking to each game |
| `config.js` | Supabase settings, shared by every page |
| `site.js` | On every page: records page opens and game clicks, and adds the ✉ "message the developer" button |
| `supabase/site-setup.sql` | Creates the tables for those events and messages |
| `supabase/queries.sql` | Saved queries: Janggi 5 records, visits, clicks and messages |
| `cipher-26/` | Cipher 26: `game.js` deals cards and makes rules with one answer, `app.js` runs the page |
| `loop-12/` | Loop 12: `loop.js` makes and checks puzzles, `worker.js` builds them in the background, `app.js` runs the page |
| `*/supabase-setup.sql` | Creates each game's tables and their access rules |
| `janggi-5/` | Janggi 5: `engine.js` rules, `ai.js` computer players (Medium, Hard), `ai-worker.js` runs them in the background, `opening-book.js` Hard's opening mix, `app.js` runs the page, `RULES.md` the rules, `tests/` the tests |
| `janggi-5/solver/` | Offline tools: the C solver (`build.sh` compiles it and checks it against `engine.js`) and `make-opening-book.js` |
| `flags-15/` | Flags 15: `app.js` runs the page, `generator.js` picks each round's flags and decoys, `flags/` holds the 197 flag images and `data/` their similarity data. `dev/` has the tools that rebuild that data and two test pages. See `flags-15/README.md` |
| `janggi-5/dev/server.py` | Local test server: serves the site on port 8027 and saves test notes to `janggi-5/test-notes/` (git-ignored) |

## Tests

Janggi 5's rule and computer-player tests run with the JavaScript engine built into macOS:

```bash
janggi-5/tests/run.sh
```

To play-test Janggi 5 with the notes panel, run the test server and open http://localhost:8027/janggi-5/:

```bash
python3 janggi-5/dev/server.py
```

After changing `ai.js`'s position scoring, rebuild the opening mix (takes about 3 minutes):

```bash
cd janggi-5 && /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc engine.js ai.js solver/make-opening-book.js -- 8 > opening-book.js
```

Flags 15's round generator tests:

```bash
flags-15/tests/run.sh
```

## Run it locally

```bash
python3 -m http.server 8026
```

Then open http://localhost:8026. Add `?seed=5` to a game's address to replay the same puzzles.

On localhost, `site.js` and Janggi 5 send nothing to Supabase (page opens, clicks, messages, game records, Janggi 5 top-10 times), so testing doesn't count as real use. Each one is printed to the browser console instead. Add `?live=1` to the address to send them for real.

## Leaderboards and data

With `config.js` empty, scores are kept in each player's own browser. To share them, create a free Supabase project, run each game's `supabase-setup.sql` and `supabase/site-setup.sql` in its SQL Editor, and paste the project URL and publishable key into `config.js`. The publishable key is meant to be public: the database rules only let visitors read the top 10s and add rows. Janggi 5 game records, page events and messages can be added but not read by visitors; read them in the Supabase dashboard with `supabase/queries.sql`.

## Updating Janggi 5

Raise `APP_VERSION` in `janggi-5/app.js` whenever `ai.js` changes how the computer plays, so the saved queries can compare old and new versions. Also raise the `?v=` numbers in `janggi-5/index.html`, `app.js` and `ai-worker.js` for files you change.

## Updating Flags 15

Raise `APP_VERSION` in `flags-15/app.js` when the timings, rules or generator change, so the saved queries (18–20) can compare versions. Also raise the `?v=` numbers in `flags-15/index.html` for files you change.

## Updating Loop 12

`loop-12/index.html` and `loop-12/app.js` load the scripts with `?v=2`. Raise that number whenever you change those files, so returning players get the new version instead of an old copy their browser saved.
