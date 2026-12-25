// Single-game worker for bench-value-net.ts. As in the other benches, every
// real decision is made by the seat that owns it (BENCHMARK-METHODOLOGY.md).
import type { Season } from '../cards/types'
import { buildNewMatch } from '../match'
import { applyMatchAction } from '../matchActions'
import type { MatchAction } from '../matchActions'
import { makeRng } from '../rng'
import type { Rng } from '../rng'
import type { Match, PlayerId, ResetEffect } from '../state'
import { chooseBestMatchAction, evaluateMatchActionAt, EXTREME_PLAYOUTS, INTERACTIVE_SIMULATIONS, NET_DIFFICULTY } from './index'
import type { MatchDifficulty } from './index'
import { buildMatchAdapter } from './matchAdapter'
import { hideUnseen, loadWeights, playOut, scoreWithNet } from './valueNet'

export type ValueNetBenchTask = { seed: number; season: Season; seats: number; a: string; b: string; seatOfA: number; bigButton: ResetEffect | null }
export type ValueNetBenchResult = { score: number | null; msA: number; decisionsA: number; msB: number; decisionsB: number }

const MAX_STEPS = 3000

// 'net-hard' = the shipped network bot at that difficulty; 'net:0.5x2' = noise
// 0.5, 2 samples ('net:0x8x2' also looks 2 moves ahead); 'mc-hard' = the Monte Carlo search at that difficulty, which
// sees the real upcoming cards; 'fair-hard' = the same search with the hidden
// cards re-dealt for every playout.
function choose(spec: string, weights: Float32Array, match: Match, seat: PlayerId, rng: Rng): MatchAction {
  if (spec.startsWith('mc-')) return chooseBestMatchAction(match, seat, { difficulty: spec.slice(3) as MatchDifficulty, rng })
  if (spec.startsWith('fair-')) {
    const difficulty = spec.slice('fair-'.length) as MatchDifficulty
    const legal = buildMatchAdapter(seat).legalCandidates(match)
    const totals = legal.map(() => 0)
    for (let i = 0; i < INTERACTIVE_SIMULATIONS[difficulty]; i++) {
      const dealt = hideUnseen(match, rng)
      legal.forEach((action, k) => (totals[k]! += evaluateMatchActionAt(dealt, seat, action, { difficulty, simulations: 1, rng })))
    }
    return legal[totals.indexOf(Math.max(...totals))]!
  }
  if (spec === 'net-extreme') return playOut(weights, match, seat, scoreWithNet(weights, match, seat, { rng, ...NET_DIFFICULTY.extreme }), { rng, ...EXTREME_PLAYOUTS })[0]!.action
  if (spec.startsWith('net-')) return scoreWithNet(weights, match, seat, { rng, ...NET_DIFFICULTY[spec.slice(4) as MatchDifficulty] })[0]!.action
  const [noise, samples, lookahead] = spec.slice('net:'.length).split('x').map(Number)
  return scoreWithNet(weights, match, seat, { rng, noise, samples: samples ?? 1, lookahead })[0]!.action
}

async function runGame({ seed, season, seats, a, b, seatOfA, bigButton }: ValueNetBenchTask): Promise<ValueNetBenchResult> {
  const weights = await loadWeights(season, seats, bigButton !== null)
  const rng = makeRng(seed * 31 + 5)
  let match = buildNewMatch(seed, seats, season, { bigButton })
  const adapters = match.players.map((p) => buildMatchAdapter(p.playerId))
  const ms = [0, 0]
  const decisions = [0, 0]
  for (let step = 0; match.shared.phase !== 'ended' && step < MAX_STEPS; step++) {
    const seat = adapters.findIndex((adapter) => adapter.legalCandidates(match).length > 0)
    if (seat === -1) {
      match = applyMatchAction(match, 'p0', { kind: 'advanceFlip' }).match
      continue
    }
    const id = match.players[seat]!.playerId
    const legal = adapters[seat]!.legalCandidates(match)
    let action = legal[0]!
    if (legal.length > 1) {
      const side = seat === seatOfA ? 0 : 1
      const startedAt = performance.now()
      action = choose(side === 0 ? a : b, weights, match, id, rng)
      ms[side]! += performance.now() - startedAt
      decisions[side]!++
    }
    match = applyMatchAction(match, id, action).match
  }
  const { phase, winnerId } = match.shared
  const score = phase !== 'ended' ? null : winnerId === null ? 1 / seats : winnerId === match.players[seatOfA]!.playerId ? 1 : 0
  return { score, msA: ms[0]!, decisionsA: decisions[0]!, msB: ms[1]!, decisionsB: decisions[1]! }
}

declare const self: {
  onmessage: ((event: { data: ValueNetBenchTask }) => void) | null
  postMessage: (data: ValueNetBenchResult) => void
}

self.onmessage = (event) => {
  void runGame(event.data).then(self.postMessage)
}
