# Flags 15

Memory game, inspired by a Devil's Plan S3 game. There are 3 rounds. Each round shows 10 flags, one at a time, and plays that same sequence 3 times. Then a 5×5 grid of 25 flags appears: 5 of the shown flags plus 20 decoys. The player has 30 s to find the 5, scoring 1 point per flag. The decoys get more alike each round.

## Playing it

`index.html`, `style.css` and `app.js` are the game page.
- **Walkthrough:** 4 slides, shown on the first visit and from the "How to play" links.
- **Timing:** each flag shows for 0.85 s, with a 0.05 s blank between flags. The order plays 3 times, with a short "Again" pause between viewings, and then you get 30 s to pick.
- **Clock:** the sequence follows a fixed schedule on animation frames, so its timing can't drift. It pauses while the tab is hidden.
- **After each round:** the grid shows right, wrong and missed flags, then the sequence with every flag's name.
- **Top 10:** most flags found, then the fastest total answer time. It's stored in the `flags_scores` table.
- **Game records:** every finished game is saved to the private `flags_games` table, with every round's flags and picks. Queries 18–20 in `../supabase/queries.sql` use these records to find which flags fool people.
- **Before going live:** run `supabase-setup.sql` in Supabase. On localhost nothing is sent and the Top 10 stays in your browser. Add `?live=1` to the address to send for real, or `?seed=abc` to replay a game.

## Folder

- `flags/`: 197 flags (193 UN members, plus Vatican City, Palestine, Kosovo and Taiwan), stored as the original SVGs from flagcdn.com (Wikimedia Commons artwork) at each flag's official proportions.
- `data/catalogue.json`: one entry per flag with its name, size, aspect, design family, lookalike sets, colour palette, twins, similar flags and nearest neighbours.
- `data/flags-data.js`: the same data plus the 195×195 similarity scores and tiers, for the browser.
- `generator.js`: builds a seeded 3-round game: the 10 shown flags, the 5 targets, and the 25-flag grid with each flag's position. `check()` lists any rule broken.
- `tests/run.sh`: generates 1,500 games and checks every rule, and that difficulty rises each round.
- `dev/preview.html`: visual check of the groups.
- `dev/rounds.html`: generator test bench. It shows each round's sequence, targets and grid with labelled decoys, and plays a round with adjustable flash time, gap and answer time. Add `?seed=abc` to replay a game.

Open them at http://localhost:8026/flags-15/dev/… with the `rocket-projects` preview running.

## Round rules (generator.js)

| Round | Decoys | Shown flags |
|---|---|---|
| 1 Easy | 20 unrelated to all 10 shown | random, no two twins |
| 2 Medium | about 12 similar to a shown flag, rest the closest-looking non-twins | random, no two twins |
| 3 Hard | about 12 twins of shown flags (targets first), about 8 similar | picked from flags that have twins |

- Nothing repeats within a round.
- Rounds 1 and 2 never reuse flags.
- Round 3 may reuse up to 3 earlier flags as decoys, and only when they're twins or similar. Set the limit with `round3Repeats`.

## Rebuilding the data

```
cd dev
python3 download_flags.py <scratch-png-dir>        # flags/ + data/catalogue-base.json
<venv-with-pillow-numpy>/bin/python similarity.py <scratch-png-dir>   # data/similarity.json
python3 build_catalogue.py                         # data/catalogue.json + data/flags-data.js
```

Hand-made groups live in `dev/groups.py`. Edit them there and re-run `build_catalogue.py`.

## Similarity tiers

- **twin**: in the same lookalike set, or a computed score of 62 or more with 85%+ matching colours. Used for Round 3 decoys.
- **similar**: a score of 50 or more, or the same design family with a score of 44 or more. Used for Round 2.
- **unrelated**: everything else. Used for Round 1.

The computed score (0–100) is built from three parts:
- 45% colour layout: the colour at each spot, compared in CIELAB;
- 30% colour palette: the share of each named colour;
- 25% structure: where the stripe and shape edges sit.

Colour layout and structure are also compared with one flag rotated or mirrored, at ×0.92. So Belgium↔Germany and Peru↔Austria count as alike, but a twin in the same orientation still ranks higher.
