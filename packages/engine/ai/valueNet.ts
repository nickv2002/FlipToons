// The match bot: a small neural network that looks at a position and answers
// "how likely is this seat to win from here?". Same idea as the Race for the
// Galaxy AI (and TD-Gammon before it): trained offline by temporal-difference
// self-play (train-value-net.ts), then used at decision time by applying each
// legal action and picking the best-looking result. That takes milliseconds
// where the Monte Carlo search in core.ts takes seconds, and it plays stronger.
// Extreme also plays its closest calls out to the next deal (playOut). See VALUE-NET.md for measurements and for
// when the weights need retraining.
//
// Unlike the Monte Carlo search, it never uses hidden information: draw piles
// are reshuffled before a candidate is applied (hideUnseen), so a decision
// can't depend on what a refill or the next flip is really going to be.
//
// Scope: 2-4 seats, any season choice, with or without the Big Button. Big
// Button matches have their own weights: the same inputs plus a few more.
import { applyMatchAction } from '../matchActions'
import type { MatchAction } from '../matchActions'
import { makeRng, shuffle } from '../rng'
import type { Rng } from '../rng'
import { cardsById } from '../setup'
import type { Season } from '../cards/types'
import type { Match, PlayerId } from '../state'
import type { Grid } from '../types'
import type { ScoredAction } from './core'
import { buildMatchAdapter } from './matchAdapter'

const cards = cardsById()
// Input order. Sorted so it doesn't depend on card-table order — but ADDING or
// renaming a card still shifts it, which invalidates every weights file.
const cardIds = Object.keys(cards).sort()
const cardIndex = new Map(cardIds.map((id, i) => [id, i]))
const CARDS = cardIds.length

export const HIDDEN = 48
const SEAT_SCALARS = 7
const TABLE_SCALARS = 7
const CARD_SCALE = 0.5 // keeps a typical copy count in the same rough range as the scalars

// Big Button inputs go AFTER all the others, so a Big Button network can start
// training from the finished ordinary one (train-value-net.ts).
const BUTTON_SEAT_SCALARS = 4
const BUTTON_TABLE_SCALARS = 4

export const inputCount = (seats: number, bigButton = false) =>
  CARDS * (2 * seats + 1) + SEAT_SCALARS * seats + TABLE_SCALARS + (bigButton ? BUTTON_SEAT_SCALARS * seats + BUTTON_TABLE_SCALARS : 0)
// input->hidden, hidden biases, hidden->output, output bias
export const weightCount = (seats: number, bigButton = false) => inputCount(seats, bigButton) * HIDDEN + HIDDEN + HIDDEN + 1

// Sparse input vector: only a few dozen of the several hundred inputs are ever nonzero.
export type Features = { index: number[]; value: number[] }

function gridCards(grid: Grid): string[] {
  return [...grid.base, ...grid.extraRows].flatMap((row) => row.flatMap((slot) => slot?.cards ?? []))
}

// Public information only. A seat's deck and grid are counted together: which
// cards it owns is public, the order they'll come out in is not, and the grid
// goes back into the deck at Cleanup anyway.
export function featuresOf(match: Match, seatIndex: number): Features {
  const seats = match.players.length
  const { shared } = match
  const threshold = shared.fameToTriggerEndgame || 1 // host-typed, so 0 is possible
  const values = new Map<number, number>()
  const add = (i: number, v: number) => {
    if (v !== 0) values.set(i, (values.get(i) ?? 0) + v)
  }
  const addCard = (block: number, id: string) => add(block * CARDS + cardIndex.get(id)!, CARD_SCALE)
  const seatBase = CARDS * (2 * seats + 1)

  for (let offset = 0; offset < seats; offset++) {
    // Own seat first, then opponents in turn order.
    const index = (seatIndex + offset) % seats
    const player = match.players[index]!
    const owned = [...player.deck, ...gridCards(player.grid)]
    for (const id of owned) addCard(offset, id)
    for (const id of player.dismissed) addCard(seats + offset, id)
    const base = seatBase + SEAT_SCALARS * offset
    add(base, owned.length / 10)
    add(base + 1, player.fame / 10)
    add(base + 2, player.fameGeneratedThisRound / threshold)
    add(base + 3, player.actionsRemaining / 2)
    add(base + 4, player.fameGeneratedThisRound >= shared.fameToTriggerEndgame ? 1 : 0)
    add(base + 5, shared.criticsChoiceHolder === player.playerId ? 1 : 0)
    add(base + 6, match.firstPlayerIndex === index ? 1 : 0)
  }
  for (const id of shared.market.slots) if (id !== null) addCard(2 * seats, id)

  const base = seatBase + SEAT_SCALARS * seats
  add(base, shared.round / 10)
  add(base + 1, shared.toonDeck.length / 30)
  add(base + 2, shared.toonDeckDepleted ? 1 : 0)
  add(base + 3, shared.endgameTriggered ? 1 : 0)
  add(base + 4, shared.phase === 'market' ? 1 : 0)
  add(base + 5, match.activePlayerIndex === seatIndex ? 1 : 0)
  add(base + 6, shared.fameToTriggerEndgame / 30)

  if (shared.resetEffect !== null) {
    // Both reset effects share a network, but an unspent button is worth
    // something different under each, so each has its own inputs for it.
    const grid = shared.resetEffect === 'grid'
    const buttons = inputCount(seats)
    for (let offset = 0; offset < seats; offset++) {
      const player = match.players[(seatIndex + offset) % seats]!
      const at = buttons + BUTTON_SEAT_SCALARS * offset
      add(at + (grid ? 0 : 1), player.bigButtonFaceUp ? 1 : 0)
      add(at + 2, shared.gridReset?.asked.includes(player.playerId) ? 1 : 0)
      add(at + 3, shared.gridReset?.optedIn.includes(player.playerId) ? 1 : 0)
    }
    const table = buttons + BUTTON_SEAT_SCALARS * seats
    const own = match.players[seatIndex]!
    add(table + (grid ? 0 : 1), 1)
    add(table + 2, shared.phase === 'gridReset' ? 1 : 0)
    // RESET: GRID is only allowed before the turn's first action.
    add(table + 3, grid && own.bigButtonFaceUp && shared.phase === 'market' && !own.actedThisMarketPhase ? 1 : 0)
  }

  return { index: [...values.keys()], value: [...values.values()] }
}

// Win probability in (0, 1). `hidden` receives the hidden-layer activations,
// which training needs for backpropagation.
export function predict(weights: Float32Array, features: Features, hidden = new Float32Array(HIDDEN)): number {
  const outputBias = weights.length - 1
  const outputs = outputBias - HIDDEN
  const biases = outputs - HIDDEN
  for (let h = 0; h < HIDDEN; h++) hidden[h] = weights[biases + h]!
  for (let k = 0; k < features.index.length; k++) {
    const row = features.index[k]! * HIDDEN
    const v = features.value[k]!
    for (let h = 0; h < HIDDEN; h++) hidden[h]! += v * weights[row + h]!
  }
  let z = weights[outputBias]!
  for (let h = 0; h < HIDDEN; h++) {
    hidden[h] = Math.tanh(hidden[h]!)
    z += hidden[h]! * weights[outputs + h]!
  }
  return 1 / (1 + Math.exp(-z))
}

// Re-deals everything a player can't see: the toon deck's order, each deck's
// order, and the seeds that decide future shuffles.
export function hideUnseen(match: Match, rng: Rng): Match {
  return {
    ...match,
    shared: { ...match.shared, toonDeck: shuffle(match.shared.toonDeck, rng) },
    players: match.players.map((p) => ({ ...p, deck: shuffle(p.deck, rng), rng: Math.floor(rng() * 2 ** 32) })),
  }
}

export type NetOptions = {
  rng: Rng
  samples?: number // re-deals averaged per candidate, smoothing over which card a refill happens to reveal
  chanceSamples?: number // the same, for Big Button moves, whose whole result is a fresh deal
  lookahead?: number // how many of its own following moves this turn to play out before judging a candidate
  noise?: number // stddev added to each score's log-odds — how the easier difficulties are made
}

// Judged on a single deal, a reset would get picked whenever that one deal
// happened to be lucky, so these are averaged over many more.
const isMostlyLuck = (action: MatchAction) => action.kind === 'useBigButton' || action.kind === 'bigButtonDecision'

// The last Final Flip decision settles the match, so there's nothing to estimate.
export function valueFor(weights: Float32Array, match: Match, seatIndex: number): number {
  if (match.shared.phase !== 'ended') return predict(weights, featuresOf(match, seatIndex))
  const { winnerId } = match.shared
  return winnerId === null ? 1 / match.players.length : winnerId === match.players[seatIndex]!.playerId ? 1 : 0
}

// The best position this seat can reach by carrying on with its turn. Each move
// is chosen knowing which refill the one before revealed, as in a real turn.
function valueAfterTurn(weights: Float32Array, match: Match, seatId: PlayerId, seatIndex: number, lookahead: number): number {
  const next = lookahead === 0 || match.shared.phase === 'ended' ? [] : buildMatchAdapter(seatId).legalCandidates(match).filter((action) => !isMostlyLuck(action))
  if (next.length === 0) return valueFor(weights, match, seatIndex)
  return Math.max(...next.map((action) => valueAfterTurn(weights, applyMatchAction(match, seatId, action).match, seatId, seatIndex, lookahead - 1)))
}

const logit = (p: number) => Math.log(p / (1 - p))
const gaussian = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())

// The rest of `round` and the next deal, with every seat making the move its
// network likes best, judged once the Market opens again. `start` can already
// be past `round`, if the move being tried ended it.
function playToNextDeal(weights: Float32Array, start: Match, round: number, seatIndex: number, rng: Rng): number {
  let match = start
  const adapters = match.players.map((p) => buildMatchAdapter(p.playerId))
  for (let step = 0; step < 200 && match.shared.phase !== 'ended'; step++) {
    if (match.shared.round > round && match.shared.phase === 'market') break
    const seat = adapters.findIndex((adapter) => adapter.legalCandidates(match).length > 0)
    const id = match.players[Math.max(seat, 0)]!.playerId
    const action: MatchAction = seat === -1 ? { kind: 'advanceFlip' } : scoreWithNet(weights, match, id, { rng, chanceSamples: 4 })[0]!.action
    match = applyMatchAction(match, id, action).match
  }
  return valueFor(weights, match, seatIndex)
}

// Moves this close to the best one are worth playing out.
const CLOSE_CALL = 0.06
const MAX_PLAYED_OUT = 4

// Re-ranks the close calls at the top of `ranked` by playing each one out, on
// the same deals. Stops at `playouts` or when `budgetMs` is up, so a slow phone
// plays a little worse instead of taking longer.
export function playOut(weights: Float32Array, match: Match, seatId: PlayerId, ranked: ScoredAction<MatchAction>[], { rng, playouts, budgetMs }: { rng: Rng; playouts: number; budgetMs: number }): ScoredAction<MatchAction>[] {
  const close = ranked.filter((c) => c.score > ranked[0]!.score - CLOSE_CALL).slice(0, MAX_PLAYED_OUT)
  if (close.length < 2) return ranked
  const seatIndex = match.players.findIndex((p) => p.playerId === seatId)
  const totals = close.map(() => 0)
  const deadline = performance.now() + budgetMs
  let played = 0
  while (played < playouts && performance.now() < deadline) {
    const dealt = hideUnseen(match, rng)
    const seed = Math.floor(rng() * 2 ** 32)
    close.forEach((c, i) => (totals[i]! += playToNextDeal(weights, applyMatchAction(dealt, seatId, c.action).match, match.shared.round, seatIndex, makeRng(seed))))
    played++
  }
  // Too few to be better than the network's own opinion.
  if (played < 8) return ranked
  return [...close.map((c, i) => ({ action: c.action, score: totals[i]! / played })).sort((a, b) => b.score - a.score), ...ranked.slice(close.length)]
}

// Highest first; ties keep legalCandidates' order, same as core.ts. `match`
// must already be at a real decision for this seat.
export function scoreWithNet(weights: Float32Array, match: Match, seatId: PlayerId, { rng, samples = 1, chanceSamples = 100, lookahead = 0, noise = 0 }: NetOptions): ScoredAction<MatchAction>[] {
  const candidates = buildMatchAdapter(seatId).legalCandidates(match)
  if (candidates.length === 1) return [{ action: candidates[0]!, score: NaN }] // nothing to compare it against
  const seatIndex = match.players.findIndex((p) => p.playerId === seatId)
  // A reset is judged without looking ahead, so while one is on offer the other
  // moves are too. Otherwise they'd have an unfair edge.
  const depth = candidates.some(isMostlyLuck) ? 0 : lookahead
  const totals = candidates.map(() => 0)
  const counts = candidates.map((action) => (isMostlyLuck(action) ? Math.max(samples, chanceSamples) : samples))
  for (let s = 0; s < Math.max(...counts); s++) {
    const dealt = hideUnseen(match, rng) // one deal shared by every candidate, so luck cancels out of the comparison
    candidates.forEach((action, i) => {
      if (s < counts[i]!) totals[i]! += valueAfterTurn(weights, applyMatchAction(dealt, seatId, action).match, seatId, seatIndex, depth)
    })
  }
  return candidates
    .map((action, i) => {
      const mean = totals[i]! / counts[i]!
      if (noise === 0) return { action, score: mean }
      const bounded = Math.min(0.999, Math.max(0.001, mean)) // a settled match can average exactly 0 or 1
      return { action, score: 1 / (1 + Math.exp(-(logit(bounded) + noise * gaussian(rng)))) }
    })
    .sort((a, b) => b.score - a.score)
}

export function supportsValueNet(match: Match): boolean {
  return match.players.length >= 2 && match.players.length <= 4
}

// A Match doesn't record which season it was set up with, but its cards say.
export function seasonOf(match: Match): Season {
  const seasons = new Set<number>()
  const see = (ids: (string | null)[]) => ids.forEach((id) => id !== null && seasons.add(cards[id]!.season))
  see(match.shared.toonDeck)
  see(match.shared.market.slots)
  for (const p of match.players) see([...p.deck, ...gridCards(p.grid), ...p.dismissed])
  return seasons.size > 1 ? 'both' : seasons.has(2) ? 2 : 1
}

// Weights file: one float32 scale, then every weight as an int16 multiple of it.
export function encodeWeights(weights: Float32Array): Uint8Array {
  const scale = weights.reduce((max, w) => Math.max(max, Math.abs(w)), 0) / 32767
  const bytes = new Uint8Array(4 + weights.length * 2)
  new Float32Array(bytes.buffer, 0, 1)[0] = scale
  new Int16Array(bytes.buffer, 4).set(weights.map((w) => Math.round(w / scale)))
  return bytes
}

export function decodeWeights(buffer: ArrayBuffer, seats: number, bigButton = false): Float32Array {
  const expected = 4 + weightCount(seats, bigButton) * 2
  if (buffer.byteLength !== expected) {
    throw new Error(`ai/valueNet.ts: weights are ${buffer.byteLength} bytes, expected ${expected} — the card list or inputs changed, retrain (see VALUE-NET.md)`)
  }
  const scale = new Float32Array(buffer, 0, 1)[0]!
  return Float32Array.from(new Int16Array(buffer, 4), (w) => w * scale)
}

// Spelled out one by one because Vite only finds and ships assets written as a
// literal `new URL('...', import.meta.url)`.
const WEIGHT_URLS: Record<string, URL> = {
  '1-2': new URL('./weights/s1-p2.bin', import.meta.url),
  '1-3': new URL('./weights/s1-p3.bin', import.meta.url),
  '1-4': new URL('./weights/s1-p4.bin', import.meta.url),
  '2-2': new URL('./weights/s2-p2.bin', import.meta.url),
  '2-3': new URL('./weights/s2-p3.bin', import.meta.url),
  '2-4': new URL('./weights/s2-p4.bin', import.meta.url),
  'both-2': new URL('./weights/both-p2.bin', import.meta.url),
  'both-3': new URL('./weights/both-p3.bin', import.meta.url),
  'both-4': new URL('./weights/both-p4.bin', import.meta.url),
  '1-2-button': new URL('./weights/s1-p2-button.bin', import.meta.url),
  '1-3-button': new URL('./weights/s1-p3-button.bin', import.meta.url),
  '1-4-button': new URL('./weights/s1-p4-button.bin', import.meta.url),
  '2-2-button': new URL('./weights/s2-p2-button.bin', import.meta.url),
  '2-3-button': new URL('./weights/s2-p3-button.bin', import.meta.url),
  '2-4-button': new URL('./weights/s2-p4-button.bin', import.meta.url),
  'both-2-button': new URL('./weights/both-p2-button.bin', import.meta.url),
  'both-3-button': new URL('./weights/both-p3-button.bin', import.meta.url),
  'both-4-button': new URL('./weights/both-p4-button.bin', import.meta.url),
}

const loaded = new Map<string, Promise<Float32Array>>()

export function loadWeights(season: Season, seats: number, bigButton = false): Promise<Float32Array> {
  const key = `${season}-${seats}${bigButton ? '-button' : ''}`
  let weights = loaded.get(key)
  if (!weights) {
    weights = fetch(WEIGHT_URLS[key]!, { signal: AbortSignal.timeout(15_000) })
      .then((res) => {
        if (!res.ok) throw new Error(`ai/valueNet.ts: couldn't load bot weights (${res.status})`)
        return res.arrayBuffer()
      })
      .then((buffer) => decodeWeights(buffer, seats, bigButton))
    // Don't cache a failure: a dropped connection should be retryable.
    weights.catch(() => loaded.delete(key))
    loaded.set(key, weights)
  }
  return weights
}
