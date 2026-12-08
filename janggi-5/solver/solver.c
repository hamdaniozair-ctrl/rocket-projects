/*
 * Janggi 5 solver — perfect-information version.
 *
 * Here both players can see each other's full card order, so there is no
 * hidden information and every position has an exact value:
 *   +1  the player to move can force a win
 *    0  best play from both sides ends in a draw
 *   -1  the player to move loses against best play
 *
 * The rules are the same as ../engine.js (checked by `solver check`, see
 * crosscheck.js). Only what affects the result is kept in a position:
 *   - which squares each side occupies, and where each King is
 *   - each side's remaining cards this cycle, in order (the first is face up)
 *   - whose turn it is and how many moves have been played (for the draw limit)
 * When a player's cycle runs out they choose a new order of all five cards;
 * in this version that is simply part of their move (move + new order).
 *
 * Build:  cc -O3 -o solver solver.c      (or ./build.sh)
 * Usage:
 *   solver check < lines.txt            compare move generation with the JS engine
 *   solver solve WHITE BLACK [plies]    solve the start position for one pair of orders,
 *                                       e.g. solver solve MHBEG GEBH 40  (White moves first)
 *   solver horizon WHITE BLACK MAX      solve with a draw after 2, 4, ... MAX moves, timing each
 *   options: -t N   memory table of 2^N buckets (32 bytes each), default 24 (512 MB)
 *
 * Cards are written as letters: M Mouse, H Horse, B Baboon, E Elephant, G Giraffe.
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

enum { MOUSE, HORSE, BABOON, ELEPHANT, GIRAFFE };
static const char CARD_LETTERS[] = "MHBEG";
static const int KING_START[2] = { 2, 22 }; /* C1 (White's King start), C5 (Black's) */

static uint32_t JUMP[5][25];     /* landing squares for Mouse, Horse, Baboon, Giraffe */
static int8_t ERAY[25][4][2];    /* Elephant diagonals: first square, second square or -1 */
static int ERAYN[25];
static uint8_t PERMS[120][5];    /* every order of the five cards */
static int MAXPLY = 40;          /* draw once this many moves (both sides) have been played */

typedef struct {
  uint32_t occ[2];   /* squares occupied by White (0) and Black (1), Kings included */
  int8_t king[2];    /* each King's square */
  uint8_t seq[2][5]; /* remaining cards this cycle; seq[p][0] is the face-up card */
  uint8_t len[2];
  uint8_t toMove;
  uint8_t ply;
} State;

/* ---------------- tables ---------------- */

static int on_board(int f, int r) { return f >= 0 && f < 5 && r >= 0 && r < 5; }

static void init_tables(void) {
  static const int ORTH[4][2] = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } };
  static const int DIAG[4][2] = { { 1, 1 }, { 1, -1 }, { -1, 1 }, { -1, -1 } };
  static const int LSH[8][2] = { { 1, 2 }, { 2, 1 }, { -1, 2 }, { -2, 1 }, { 1, -2 }, { 2, -1 }, { -1, -2 }, { -2, -1 } };
  for (int s = 0; s < 25; s++) {
    int f = s % 5, r = s / 5;
    uint32_t m;
    m = 0;
    for (int i = 0; i < 4; i++)
      if (on_board(f + ORTH[i][0], r + ORTH[i][1])) m |= 1u << ((r + ORTH[i][1]) * 5 + f + ORTH[i][0]);
    JUMP[MOUSE][s] = m;
    m = 0;
    for (int i = 0; i < 8; i++)
      if (on_board(f + LSH[i][0], r + LSH[i][1])) m |= 1u << ((r + LSH[i][1]) * 5 + f + LSH[i][0]);
    JUMP[HORSE][s] = m;
    m = JUMP[MOUSE][s];
    for (int i = 0; i < 4; i++)
      if (on_board(f + DIAG[i][0], r + DIAG[i][1])) m |= 1u << ((r + DIAG[i][1]) * 5 + f + DIAG[i][0]);
    JUMP[BABOON][s] = m;
    m = 0;
    for (int i = 0; i < 4; i++)
      if (on_board(f + 2 * ORTH[i][0], r + 2 * ORTH[i][1])) m |= 1u << ((r + 2 * ORTH[i][1]) * 5 + f + 2 * ORTH[i][0]);
    JUMP[GIRAFFE][s] = m;
    int n = 0;
    for (int i = 0; i < 4; i++) {
      int df = DIAG[i][0], dr = DIAG[i][1];
      if (!on_board(f + df, r + dr)) continue;
      ERAY[s][n][0] = (int8_t)((r + dr) * 5 + f + df);
      ERAY[s][n][1] = on_board(f + 2 * df, r + 2 * dr) ? (int8_t)((r + 2 * dr) * 5 + f + 2 * df) : -1;
      n++;
    }
    ERAYN[s] = n;
  }
  int k = 0;
  for (int a = 0; a < 5; a++)
    for (int b = 0; b < 5; b++)
      for (int c = 0; c < 5; c++)
        for (int d = 0; d < 5; d++) {
          if (a == b || a == c || a == d || b == c || b == d || c == d) continue;
          int e = 10 - a - b - c - d;
          PERMS[k][0] = a; PERMS[k][1] = b; PERMS[k][2] = c; PERMS[k][3] = d; PERMS[k][4] = e;
          k++;
        }
}

/* ---------------- rules ---------------- */

/* All moves for the player to move with their face-up card. Returns the count (0 = must skip). */
static int gen_moves(const State *s, int8_t *F, int8_t *T) {
  int me = s->toMove, op = 1 - me;
  int card = s->seq[me][0];
  uint32_t mine = s->occ[me], theirs = s->occ[op];
  int n = 0;
  uint32_t pcs = mine;
  while (pcs) {
    int f = __builtin_ctz(pcs);
    pcs &= pcs - 1;
    if (card == ELEPHANT) {
      for (int i = 0; i < ERAYN[f]; i++) {
        int one = ERAY[f][i][0], two = ERAY[f][i][1];
        uint32_t b1 = 1u << one;
        if (mine & b1) continue;
        F[n] = (int8_t)f; T[n] = (int8_t)one; n++;
        if (theirs & b1) continue; /* captured: the Elephant stops */
        if (two >= 0 && !(mine & (1u << two))) { F[n] = (int8_t)f; T[n] = (int8_t)two; n++; }
      }
    } else {
      uint32_t d = JUMP[card][f] & ~mine;
      while (d) {
        F[n] = (int8_t)f; T[n] = (int8_t)__builtin_ctz(d); n++;
        d &= d - 1;
      }
    }
  }
  return n;
}

static int is_winning_move(const State *s, int f, int t) {
  int me = s->toMove, op = 1 - me;
  if (f < 0) return 0;
  return t == s->king[op] || (f == s->king[me] && t == KING_START[op]);
}

/* Play a move (f = -1 for a skip). Uses up the card and passes the turn. Returns 1 if the mover won. */
static int apply_move(State *s, int f, int t) {
  int me = s->toMove, op = 1 - me, win = 0;
  if (f >= 0) {
    uint32_t tb = 1u << t;
    if (s->occ[op] & tb) {
      s->occ[op] &= ~tb;
      if (t == s->king[op]) win = 1;
    }
    s->occ[me] = (s->occ[me] & ~(1u << f)) | tb;
    if (f == s->king[me]) {
      s->king[me] = (int8_t)t;
      if (t == KING_START[op]) win = 1;
    }
  }
  memmove(s->seq[me], s->seq[me] + 1, 4);
  s->len[me]--;
  s->ply++;
  s->toMove = (uint8_t)op;
  return win;
}

/* ---------------- memory table ---------------- */

typedef struct {
  uint64_t a;
  uint32_t b;
  uint8_t vf;    /* value + 1 in bits 0-1, bound type in bits 2-3 */
  uint8_t depth; /* moves left before the draw limit when stored */
  uint16_t best; /* best action: move index * 120 + order index */
} Entry;

enum { EXACT = 1, LOWER = 2, UPPER = 3 };

static Entry *TT;
static uint64_t TT_BUCKETS;
static uint64_t nodes;

static uint32_t seq_code(const State *s, int p) {
  uint32_t c = 0, m = 1;
  for (int i = 0; i < s->len[p]; i++) { c += (uint32_t)(s->seq[p][i] + 1) * m; m *= 6; }
  return c;
}

static void make_key(const State *s, uint64_t *a, uint32_t *b) {
  *a = (uint64_t)s->occ[0] | ((uint64_t)s->occ[1] << 25) | ((uint64_t)s->king[0] << 50) |
       ((uint64_t)s->king[1] << 55) | ((uint64_t)s->toMove << 60);
  *b = seq_code(s, 0) | (seq_code(s, 1) << 13) | ((uint32_t)s->ply << 26);
}

static Entry *bucket_for(uint64_t a, uint32_t b) {
  uint64_t h = a * 0x9E3779B97F4A7C15ULL ^ ((uint64_t)b * 0xC2B2AE3D27D4EB4FULL);
  h ^= h >> 31;
  return &TT[(h & (TT_BUCKETS - 1)) * 2];
}

static void tt_alloc(int log2buckets) {
  TT_BUCKETS = 1ULL << log2buckets;
  TT = calloc(TT_BUCKETS * 2, sizeof(Entry));
  if (!TT) { fprintf(stderr, "out of memory\n"); exit(1); }
}

static void tt_clear(void) { memset(TT, 0, TT_BUCKETS * 2 * sizeof(Entry)); }

/* ---------------- search ---------------- */

static int search(const State *s, int alpha, int beta) {
  nodes++;
  int me = s->toMove, op = 1 - me;
  int8_t F[48], T[48];
  int n = gen_moves(s, F, T);
  if (n == 0) { F[0] = -1; T[0] = -1; n = 1; }
  for (int i = 0; i < n; i++)
    if (is_winning_move(s, F[i], T[i])) return 1;

  uint64_t ka; uint32_t kb;
  make_key(s, &ka, &kb);
  Entry *bk = bucket_for(ka, kb);
  int ttBest = -1;
  for (int j = 0; j < 2; j++) {
    if (bk[j].a == ka && bk[j].b == kb && bk[j].vf) {
      int v = (bk[j].vf & 3) - 1, flag = bk[j].vf >> 2;
      if (flag == EXACT) return v;
      if (flag == LOWER && v >= beta) return v;
      if (flag == UPPER && v <= alpha) return v;
      ttBest = bk[j].best;
      break;
    }
  }

  /* Order: remembered best move, then captures, then the rest. */
  int order[48], k = 0;
  int ttMove = ttBest >= 0 ? ttBest / 120 : -1;
  if (ttMove >= 0 && ttMove < n) order[k++] = ttMove;
  for (int i = 0; i < n; i++) if (i != ttMove && F[i] >= 0 && (s->occ[op] >> T[i] & 1)) order[k++] = i;
  for (int i = 0; i < n; i++) if (i != ttMove && !(F[i] >= 0 && (s->occ[op] >> T[i] & 1))) order[k++] = i;

  int alpha0 = alpha, best = -2, bestAct = 0;
  for (int oi = 0; oi < n; oi++) {
    int mi = order[oi];
    State c = *s;
    apply_move(&c, F[mi], T[mi]);
    if (c.ply >= MAXPLY) {
      if (0 > best) { best = 0; bestAct = mi * 120; }
      if (0 > alpha) alpha = 0;
      if (alpha >= beta) break;
      continue;
    }
    if (c.len[me] == 0) {
      int firstPerm = (mi == ttMove && ttBest >= 0) ? ttBest % 120 : 0;
      for (int pk = 0; pk < 120; pk++) {
        int p = pk == 0 ? firstPerm : (pk == firstPerm ? 0 : pk);
        State d = c;
        memcpy(d.seq[me], PERMS[p], 5);
        d.len[me] = 5;
        int v = -search(&d, -beta, -alpha);
        if (v > best) { best = v; bestAct = mi * 120 + p; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
      }
      if (alpha >= beta) break;
    } else {
      int v = -search(&c, -beta, -alpha);
      if (v > best) { best = v; bestAct = mi * 120; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
  }

  int flag = best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT;
  uint8_t depth = (uint8_t)(MAXPLY - s->ply);
  Entry *slot = (bk[0].depth <= depth || (bk[0].a == ka && bk[0].b == kb)) ? &bk[0] : &bk[1];
  slot->a = ka; slot->b = kb;
  slot->vf = (uint8_t)((best + 1) | (flag << 2));
  slot->depth = depth;
  slot->best = (uint16_t)bestAct;
  return best;
}

/* ---------------- helpers ---------------- */

static int parse_order(const char *txt, uint8_t *out, int need) {
  int n = (int)strlen(txt), used = 0;
  if (n < need || n > 5) return -1;
  for (int i = 0; i < n; i++) {
    const char *p = strchr(CARD_LETTERS, txt[i]);
    if (!p || !txt[i]) return -1;
    int c = (int)(p - CARD_LETTERS);
    if (used & (1 << c)) return -1;
    used |= 1 << c;
    out[i] = (uint8_t)c;
  }
  return n;
}

static void start_state(State *s, const uint8_t *w, const uint8_t *b) {
  memset(s, 0, sizeof *s);
  s->occ[0] = (1u << 1) | (1u << 2) | (1u << 3) | (1u << 7);      /* B1 C1 D1 C2 */
  s->occ[1] = (1u << 21) | (1u << 22) | (1u << 23) | (1u << 17);  /* B5 C5 D5 C4 */
  s->king[0] = 2;
  s->king[1] = 22;
  memcpy(s->seq[0], w, 5); s->len[0] = 5; /* White moves first: 5 cards */
  memcpy(s->seq[1], b, 4); s->len[1] = 4; /* Black second: only 4 cards in the first cycle */
  s->toMove = 0;
  s->ply = 0;
}

static double now(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return ts.tv_sec + ts.tv_nsec / 1e9;
}

static const char *result_name(int v) { return v > 0 ? "White wins" : v < 0 ? "Black wins" : "Draw"; }

/* ---------------- check mode ---------------- */

typedef struct { int f, t; char x; } CheckMove;

static int cmp_moves(const void *a, const void *b) {
  const CheckMove *x = a, *y = b;
  return x->f != y->f ? x->f - y->f : x->t - y->t;
}

static int run_check(void) {
  char line[4096];
  long total = 0, bad = 0;
  while (fgets(line, sizeof line, stdin)) {
    int toMove, ply, wk, bk;
    unsigned wocc, bocc;
    char ws[8], bs[8], expected[3000];
    if (sscanf(line, "%d %d %u %u %d %d %7[0-9] %7[0-9]|%2999s", &toMove, &ply, &wocc, &bocc, &wk, &bk, ws, bs, expected) != 9) continue;
    State s;
    memset(&s, 0, sizeof s);
    s.toMove = (uint8_t)toMove; s.ply = (uint8_t)ply;
    s.occ[0] = wocc; s.occ[1] = bocc;
    s.king[0] = (int8_t)wk; s.king[1] = (int8_t)bk;
    s.len[0] = (uint8_t)strlen(ws); s.len[1] = (uint8_t)strlen(bs);
    for (int i = 0; i < s.len[0]; i++) s.seq[0][i] = (uint8_t)(ws[i] - '0');
    for (int i = 0; i < s.len[1]; i++) s.seq[1][i] = (uint8_t)(bs[i] - '0');

    int8_t F[48], T[48];
    int n = gen_moves(&s, F, T);
    if (n == 0) { F[0] = -1; T[0] = -1; n = 1; }
    CheckMove mv[48];
    for (int i = 0; i < n; i++) {
      State c = s;
      int win = apply_move(&c, F[i], T[i]);
      char x = win ? 'W' : c.ply >= MAXPLY ? 'D' : c.len[toMove] == 0 ? 'R' : 'N';
      mv[i].f = F[i]; mv[i].t = T[i]; mv[i].x = x;
    }
    qsort(mv, (size_t)n, sizeof mv[0], cmp_moves);
    char actual[3000];
    int pos = 0;
    for (int i = 0; i < n; i++) pos += snprintf(actual + pos, sizeof actual - (size_t)pos, "%d,%d,%c;", mv[i].f, mv[i].t, mv[i].x);
    total++;
    if (strcmp(actual, expected) != 0) {
      if (bad < 5) printf("MISMATCH\n  state    %.*s\n  engine   %s\n  solver   %s\n", (int)(strchr(line, '|') - line), line, expected, actual);
      bad++;
    }
  }
  printf("checked %ld positions: %ld mismatches\n", total, bad);
  return (bad || total == 0) ? 1 : 0;
}

/* ---------------- main ---------------- */

int main(int argc, char **argv) {
  int ttlog = 24;
  int ai = 1;
  while (ai < argc && argv[ai][0] == '-') {
    if (!strcmp(argv[ai], "-t") && ai + 1 < argc) { ttlog = atoi(argv[ai + 1]); ai += 2; }
    else { fprintf(stderr, "unknown option %s\n", argv[ai]); return 2; }
  }
  init_tables();
  if (ai >= argc) { fprintf(stderr, "usage: solver check | solve W B [plies] | horizon W B MAX\n"); return 2; }
  const char *mode = argv[ai];

  if (!strcmp(mode, "check")) return run_check();

  if ((!strcmp(mode, "solve") || !strcmp(mode, "horizon")) && ai + 2 < argc) {
    uint8_t w[5], b[5];
    if (parse_order(argv[ai + 1], w, 5) != 5) { fprintf(stderr, "White order must use all five letters MHBEG\n"); return 2; }
    if (parse_order(argv[ai + 2], b, 4) < 4) { fprintf(stderr, "Black order needs at least four different letters\n"); return 2; }
    int maxp = ai + 3 < argc ? atoi(argv[ai + 3]) : 40;
    tt_alloc(ttlog);
    int from = !strcmp(mode, "solve") ? maxp : 2;
    for (int h = from; h <= maxp; h += 2) {
      MAXPLY = h;
      tt_clear();
      nodes = 0;
      State s;
      start_state(&s, w, b);
      double t0 = now();
      int v = search(&s, -1, 1);
      double dt = now() - t0;
      printf("draw after %2d moves: %-10s  %12llu positions searched  %8.2fs\n", h, result_name(v), (unsigned long long)nodes, dt);
      fflush(stdout);
    }
    return 0;
  }
  /* sample N MAXH SEED: random order pairs; for each, find the shortest move limit at which
     someone can force a win (a forced win within H moves is still a win with a longer limit). */
  if (!strcmp(mode, "sample") && ai + 2 < argc) {
    int count = atoi(argv[ai + 1]), maxh = atoi(argv[ai + 2]);
    uint64_t rs = ai + 3 < argc ? strtoull(argv[ai + 3], 0, 10) : 1;
    tt_alloc(ttlog);
    for (int k = 0; k < count; k++) {
      rs = rs * 6364136223846793005ULL + 1442695040888963407ULL;
      int wi = (int)((rs >> 33) % 120);
      rs = rs * 6364136223846793005ULL + 1442695040888963407ULL;
      int bi = (int)((rs >> 33) % 120);
      char wn[6] = { 0 }, bn[5] = { 0 };
      for (int i = 0; i < 5; i++) wn[i] = CARD_LETTERS[PERMS[wi][i]];
      for (int i = 0; i < 4; i++) bn[i] = CARD_LETTERS[PERMS[bi][i]];
      double t0 = now();
      uint64_t total = 0;
      int v = 0, h;
      for (h = 1; h <= maxh; h++) {
        MAXPLY = h;
        tt_clear();
        nodes = 0;
        State s;
        start_state(&s, PERMS[wi], PERMS[bi]);
        v = search(&s, -1, 1);
        total += nodes;
        if (v != 0) break;
      }
      printf("White %s  Black %s  ->  %-10s %s %2d moves  %12llu positions  %7.2fs\n", wn, bn,
             v ? result_name(v) : "no win", v ? "within" : "found in", v ? h : maxh,
             (unsigned long long)total, now() - t0);
      fflush(stdout);
    }
    return 0;
  }

  fprintf(stderr, "usage: solver check | solve W B [plies] | horizon W B MAX | sample N MAXH [SEED]\n");
  return 2;
}
