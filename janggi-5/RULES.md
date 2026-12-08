# Janggi 5 rules

A Janggi-style game where hidden card sequences decide how your pieces move.
`engine.js` implements exactly these rules, and `tests/engine.test.js` checks each one.

## Board and pieces

5×5 board, chess notation (files A–E, ranks 1–5).

```
5   .  p  k  p  .     Black
4   .  .  p  .  .
3   .  .  .  .  .
2   .  .  P  .  .
1   .  P  K  P  .     White
    A  B  C  D  E
```

- **White:** King C1, Pawns B1, C2, D1
- **Black:** King C5, Pawns B5, C4, D5

Pawns and the King move the same way. The only difference is that the King decides the game.

## The five movement cards

Each player has one of each.

| Card | Movement |
|---|---|
| **Mouse** | 1 square orthogonally |
| **Horse** | L-shape (2 + 1), jumps over pieces |
| **Baboon** | Any of the 8 surrounding squares |
| **Elephant** | 1 or 2 squares diagonally, player's choice. It can't jump: it stops at the first piece in its path, capturing it if it's an enemy. |
| **Giraffe** | Exactly 2 squares orthogonally, jumping any piece in between |

No card lets a piece land on its own side's piece.

## Setup

1. A coin toss decides who moves first.
2. Each player secretly arranges all 5 cards face down. When both are done, both flip their first card.
3. In the first cycle the second player plays only their first 4 cards; the 5th sits out. Their order therefore also chooses which card sits out.

## A turn

1. Play your face-up card and move any one of your pieces with it.
2. Flip your next card. Your opponent can see it.
3. Moving onto an enemy piece captures it.
4. If any piece can legally use the card, you must move. Only if no piece can is the turn skipped. The card still counts as used, and the skip counts as a move.
5. After the last card of your cycle, rearrange all five face down and flip the new first card. This happens before your opponent's next move.

The first player rearranges after moves 5, 10 and 15. The second player rearranges after moves 4, 9 and 14.

## Winning and draws

You win immediately if you:
- capture the enemy King, or
- move your King onto the enemy King's starting square (C5 for White, C1 for Black). This wins even if your King could be captured on the next move.

The game is a draw once each player has made 20 moves (40 in total) without a winner. A win on the final move still counts as a win.

## What each player can see

- Your own full order.
- The opponent's face-up next card.
- The cards the opponent has already used this cycle, and so which are left. Only the order of the remaining cards is hidden.

## Notes

- The Giraffe never moves diagonally; the Elephant covers diagonals.
- The coin toss happens before cards are arranged, so the second player knows their first cycle is 4 cards.

- A skip is very rare. It only happens with the Giraffe, when all four of a player's pieces sit on B2, D2, B4 and D4. No other card can ever leave a player without a move.
- The move limit is a setting (`maxMovesEach`), so it can be raised to 40 each later.
