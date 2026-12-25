# The match bot: a value network

`valueNet.ts` plays every multiplayer match. It is a small neural network that estimates a seat's chance of winning from a position. To choose a move, the bot applies each legal action once and picks the result it rates highest. This is the approach used by the digital Race for the Galaxy, and by TD-Gammon before it.

There is one network per season choice (1, 2, both) and player count (2, 3, 4), in `weights/`, and another nine (`-button`) for Big Button matches, each covering both reset effects. A match downloads only the one it needs (32-60 KB).

## It doesn't use hidden information

The network's inputs are all public: the cards each seat owns, dismissed piles, the market, fame, the round, and how many cards are left. Before trying a move, `hideUnseen` reshuffles the toon deck and everyone's deck, so a refill revealed while trying a hire is a plausible card rather than the real next one.

The Monte Carlo bot (`core.ts`) does peek. Its playouts start from the real match, including the real deck order and shuffle seeds, so every playout sees the true next flip (200 out of 200 in a direct check). Re-dealing the hidden cards for each playout dropped its win rate against the unmodified version to 30% in season 1 and 35% in season 2 (40 games each). Remember this when comparing against it: it is stronger than its search alone would make it.

## Training

```
bun run packages/engine/ai/train-value-net.ts <1|2|both> <2|3|4> [games] [workers]
```

The network starts from random weights and plays itself, with some random moves mixed in. After each batch, every position is nudged toward a blend of the final result and what the network thought of the positions that followed (temporal-difference learning, lambda 0.8). The shipped files used 200,000 games at 2 seats, 120,000 at 3 and 100,000 at 4, with 4 workers each. That took 13-20 minutes per file with three training at once.

The exception is `s2-p3.bin`: a second run with a different seed (`makeRng(11)` in `train-value-net.ts`) and 250,000 games. The first file only drew level with the Monte Carlo bot. Two other changes were tried there and did not help: lambda 0.95 and 96 hidden units.

The Big Button networks start from the finished ordinary ones, with a few extra inputs (whose button is unspent, who has answered in the Final Flip), so train the ordinary one first:

```
bun run packages/engine/ai/train-value-net.ts <1|2|both> <2|3|4> 150000 4 button
```

That took 10-25 minutes per file with three training at once. What a button press does is mostly luck, so those moves are averaged over 100 re-deals instead of 1-8 (`chanceSamples`). On a single re-deal the bot would press it whenever that one deal happened to look good.

**Retrain all eighteen when** a card is added, removed or renamed, a card's effect or a rule changes, or `featuresOf` changes. A changed card list or input count makes `decodeWeights` throw (and `valueNet.test.ts` fail). A changed effect or rule does NOT: the bot just quietly plays by the old rules.

## Measuring

```
bun run packages/engine/ai/bench-value-net.ts net-extreme mc-extreme 24 1,2,both 2
```

Win rate of `net-extreme` against a table of `mc-extreme` (95% margin, number of games):

| Seats | Even | Season 1         | Season 2         | Both             |
| ----- | ---- | ---------------- | ---------------- | ---------------- |
| 2     | 50%  | 65.6% ±16.5 (32) | 78.1% ±14.3 (32) | 71.9% ±15.6 (32) |
| 3     | 33%  | 83.3% ±17.2 (18) | 65.5% ±10.2 (84) | 72.2% ±20.7 (18) |
| 4     | 25%  | 45.0% ±15.4 (40) | 55.7% ±10.4 (88) | 42.2% ±12.1 (64) |

The network takes about 4 ms per decision on one core; `mc-extreme` takes 12-24 seconds. Against `fair-extreme`, the same search without the peeking, it won 63.0% ±18.2 at 3 seats in season 2 (27 games).

Big Button matches, with the `-button` networks (add `grid` or `market` as the last argument, after workers and first seed):

| Reset | Seats | Even | Season 1 | Season 2 | Both | All |
| --- | --- | --- | --- | --- | --- | --- |
| Grid | 2 | 50% | 66.1% ±12.4 (56) | 63.6% ±14.2 (44) | 71.4% ±16.7 (28) | 66.4% ±8.2 (128) |
| Grid | 3 | 33% | 63.3% ±17.2 (30) | 63.3% ±17.2 (30) | 56.1% ±12.0 (66) | 59.5% ±8.6 (126) |
| Grid | 4 | 25% | 50.0% ±28.3 (12) | 66.7% ±26.7 (12) | 38.5% ±13.2 (52) | 44.7% ±11.2 (76) |
| Market | 2 | 50% | 83.3% ±21.1 (12) | 83.3% ±21.1 (12) | 66.7% ±26.7 (12) | 77.8% ±13.6 (36) |
| Market | 3 | 33% | 100% (12) | 66.7% ±26.7 (12) | 75.0% ±24.5 (12) | 80.6% ±12.9 (36) |
| Market | 4 | 25% | 66.7% ±26.7 (12) | 50.0% ±28.3 (12) | 75.0% ±24.5 (12) | 63.9% ±15.7 (36) |

The 12-game cells say little alone; go by the last column. The peeking helps `mc-extreme` most with the grid reset, where it sees the exact cards it would flip. Against `fair-extreme` there, at 2 seats in season 2, the network won 85.0% ±15.6 (20 games).

## Planning the turn

Extreme also plays out up to two more of its own moves this turn before judging a candidate (`lookahead` in `scoreWithNet`). It's a small gain: averaged over all eighteen networks, about 1.5 points more wins than judging each move alone (1,000 games each, 4.7 standard errors above even). It is skipped while a Big Button move is on offer, because a reset can't be judged the same way. The Monte Carlo tables above were measured without it.

`both-p4-button.bin` was then trained for another 120,000 games from its first version, at a quarter of the learning rate. That beat the first version 27.2% to an even 25% (5,000 games). The Monte Carlo table above used the first version.

## Playing out close calls

When its best moves score within 0.06 of each other, Extreme plays each of them (four at most) out to the next deal on the same re-dealt cards, with every seat choosing by the network, and picks the best average (`playOut`). It does up to 100 of these per move, or as many as fit in 0.55 seconds, which is inside the pause a bot makes anyway. A slower device does fewer.

With 32 play-outs per move it won 5.7 points more often on average than without them, over 13 of the 18 networks (400 games each, ahead in all 13). The shipped version, against the same bot without play-outs, on a machine that was busy with other work:

| Match             | Win rate         | Even |
| ----------------- | ---------------- | ---- |
| 2 seats, both     | 53.8% ±6.3 (240) | 50%  |
| 3 seats, season 2 | 31.4% ±6.3 (210) | 33%  |
| 4 seats, season 1 | 34.0% ±6.6 (200) | 25%  |
| 4 seats, both     | 31.0% ±6.4 (200) | 25%  |

Looking two deals ahead instead of one, or playing out more candidate moves, did not help.

## Difficulty

Easier levels add random error to each move's score (in log-odds) before picking. The settings are in `NET_DIFFICULTY` (`index.ts`). The bot is very sensitive to it. Against the full-strength bot at 2 seats (200 games per season choice):

| Error | Win rate, by season choice (1 / 2 / both) |
| ----- | ----------------------------------------- |
| 0.2   | 33.5% / 30.5% / 29.0%                     |
| 0.4   | 13.5% / 13.5% / 13.0%                     |
| 0.8   | 4.0% / 5.0% / 4.0%                        |
| 1.5   | 1.5% / 1.0% / 0.0%                        |

Easy and normal were set by playing the Monte Carlo bot at the same level (2 seats, 24 games per season, so roughly ±15-20 points):

| Match-up                   | Season 1 | Season 2 |
| -------------------------- | -------- | -------- |
| 0.2 vs Monte Carlo easy    | 79.2%    | 66.7%    |
| 0.4 vs Monte Carlo easy    | 58.3%    | 62.5%    |
| 0.8 vs Monte Carlo easy    | 16.7%    | 37.5%    |
| 0.15 vs Monte Carlo normal | 66.7%    | 75.0%    |
| 0.3 vs Monte Carlo normal  | 50.0%    | 66.7%    |

Extreme averages 8 re-deals per move instead of 1. Against a single re-deal at 2 seats that scored 52.3% / 46.0% / 54.0% (300 games each, ±6): no clear gain, kept because it costs only a few milliseconds.
