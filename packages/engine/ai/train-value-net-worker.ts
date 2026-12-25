// Plays batches of self-play games for train-value-net.ts and returns every
// position seen, each labelled with its TD(lambda) target.
import type { Season } from '../cards/types'
import { buildNewMatch } from '../match'
import { applyMatchAction } from '../matchActions'
import { makeRng } from '../rng'
import type { ResetEffect } from '../state'
import { buildMatchAdapter } from './matchAdapter'
import { featuresOf, predict, scoreWithNet } from './valueNet'
import type { Features } from './valueNet'

export type SelfPlayTask = { weights: Float32Array; seeds: number[]; explore: number; lambda: number }
export type SelfPlayResult = { samples: { features: Features; target: number }[]; ended: number }

const MAX_STEPS = 3000
const SEASONS: Season[] = [1, 2, 'both']
const BUTTONS: (ResetEffect | null)[] = [null, 'grid', null, 'market']

function selfPlay({ weights, seeds, explore, lambda }: SelfPlayTask): SelfPlayResult {
  const samples: SelfPlayResult['samples'] = []
  let ended = 0
  for (const seed of seeds) {
    const rng = makeRng(seed ^ 0x5bd1e995)
    // An even mix of table sizes and season choices, half of them with the Big Button.
    const seats = 2 + (seed % 3)
    const season = SEASONS[Math.floor(seed / 3) % 3]!
    const bigButton = BUTTONS[Math.floor(seed / 9) % 4]!
    // Mostly the real threshold, plus some variety, since a host can change it.
    const fameToTriggerEndgame = rng() < 0.8 ? 30 : 6 + Math.floor(rng() * 40)
    let match = buildNewMatch(seed, seats, season, { fameToTriggerEndgame, bigButton })
    const adapters = match.players.map((p) => buildMatchAdapter(p.playerId))
    const seen: Features[][] = match.players.map(() => [])
    for (let step = 0; match.shared.phase !== 'ended' && step < MAX_STEPS; step++) {
      const seat = adapters.findIndex((a) => a.legalCandidates(match).length > 0)
      if (seat === -1) {
        match = applyMatchAction(match, 'p0', { kind: 'advanceFlip' }).match
        if (match.shared.phase !== 'ended') seen.forEach((list, s) => list.push(featuresOf(match, s)))
        continue
      }
      const id = match.players[seat]!.playerId
      const legal = adapters[seat]!.legalCandidates(match)
      const action = rng() < explore ? legal[Math.floor(rng() * legal.length)]! : scoreWithNet(weights, match, id, { rng, chanceSamples: 12 })[0]!.action
      match = applyMatchAction(match, id, action).match
      if (match.shared.phase !== 'ended') seen[seat]!.push(featuresOf(match, seat))
    }
    if (match.shared.phase !== 'ended') continue
    ended++
    seen.forEach((list, s) => {
      const winner = match.shared.winnerId
      let target = winner === null ? 1 / seats : winner === match.players[s]!.playerId ? 1 : 0
      for (let i = list.length - 1; i >= 0; i--) {
        samples.push({ features: list[i]!, target })
        target = lambda * target + (1 - lambda) * predict(weights, list[i]!)
      }
    })
  }
  return { samples, ended }
}

// Declared locally because the engine package has no webworker lib.
declare const self: {
  onmessage: ((event: { data: SelfPlayTask }) => void) | null
  postMessage: (data: SelfPlayResult) => void
}

self.onmessage = (event) => self.postMessage(selfPlay(event.data))
