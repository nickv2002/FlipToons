import { describe, expect, test } from 'bun:test'
import { buildNewMatch } from '../match'
import { applyMatchAction } from '../matchActions'
import { makeRng } from '../rng'
import type { Season } from '../cards/types'
import type { Match } from '../state'
import { NET_DIFFICULTY, prepareMatchDecision, scoreMatchWithNet } from './index'
import { buildMatchAdapter } from './matchAdapter'
import { decodeWeights, encodeWeights, featuresOf, hideUnseen, inputCount, loadWeights, scoreWithNet, seasonOf, supportsValueNet, weightCount } from './valueNet'

const SEASONS: Season[] = [1, 2, 'both']
const SEATS = [2, 3, 4]

// Whoever is up first in the opening Market phase.
function atMarket(seed: number, seats = 2, season: Season = 1): { match: Match; seat: string } {
  let match = buildNewMatch(seed, seats, season)
  for (let guard = 0; match.shared.phase !== 'market' && guard < 20; guard++) {
    const owing = match.players.find((p) => p.pendingPostFameChoice || p.pendingOnHireChoice)
    if (!owing) match = applyMatchAction(match, 'p0', { kind: 'advanceFlip' }).match
    else match = applyMatchAction(match, owing.playerId, buildMatchAdapter(owing.playerId).legalCandidates(match)[0]!).match
  }
  return { match, seat: match.turnOrder[match.activePlayerIndex]! }
}

describe('shipped weights', () => {
  for (const season of SEASONS) {
    for (const seats of SEATS) {
      test(`season ${season} at ${seats} seats load and fit the current card list`, async () => {
        const weights = await loadWeights(season, seats)
        expect(weights.length).toBe(weightCount(seats))
        expect(weights.every(Number.isFinite)).toBe(true)
      })
    }
  }

  test('a file of the wrong size is refused instead of misread', () => {
    expect(() => decodeWeights(new ArrayBuffer(100), 2)).toThrow(/retrain/)
  })

  test('survive the round trip through the file format', () => {
    const rng = makeRng(3)
    const weights = Float32Array.from({ length: weightCount(2) }, () => rng() * 4 - 2)
    const back = decodeWeights(encodeWeights(weights).buffer as ArrayBuffer, 2)
    expect(weights.every((w, i) => Math.abs(w - back[i]!) < 1e-4)).toBe(true)
  })
})

describe('featuresOf', () => {
  test('stays inside the input range at every table size', () => {
    for (const seats of SEATS) {
      const { match } = atMarket(4, seats, 'both')
      for (let seat = 0; seat < seats; seat++) {
        const { index, value } = featuresOf(match, seat)
        expect(Math.max(...index)).toBeLessThan(inputCount(seats))
        expect(value.every(Number.isFinite)).toBe(true)
      }
    }
  })

  test('is finite even when the host set the fame threshold to 0', () => {
    const { match } = atMarket(4)
    const zero = { ...match, shared: { ...match.shared, fameToTriggerEndgame: 0 } }
    expect(featuresOf(zero, 0).value.every(Number.isFinite)).toBe(true)
  })

  test('cannot see anything a player cannot: draw order never changes it', () => {
    const { match } = atMarket(5, 3)
    const sorted = (m: Match) => {
      const { index, value } = featuresOf(m, 1)
      return index.map((n, k) => [n, value[k]]).sort((x, y) => x[0]! - y[0]!)
    }
    expect(sorted(hideUnseen(match, makeRng(9)))).toEqual(sorted(match))
  })
})

test('hideUnseen keeps every zone the same cards', () => {
  const { match } = atMarket(6)
  const dealt = hideUnseen(match, makeRng(1))
  expect(dealt.shared.toonDeck).not.toEqual(match.shared.toonDeck)
  expect([...dealt.shared.toonDeck].sort()).toEqual([...match.shared.toonDeck].sort())
  expect(dealt.players.map((p) => [...p.deck].sort())).toEqual(match.players.map((p) => [...p.deck].sort()))
})

describe('scoreMatchWithNet', () => {
  test('ranks exactly the legal actions, best first, at every difficulty', async () => {
    const { match, seat } = atMarket(7)
    const { at, candidates } = prepareMatchDecision(match, seat)
    const key = (action: unknown) => JSON.stringify(action)
    for (const difficulty of Object.keys(NET_DIFFICULTY) as (keyof typeof NET_DIFFICULTY)[]) {
      const scored = await scoreMatchWithNet(at, seat, difficulty)
      expect(scored.map((s) => key(s.action)).sort()).toEqual(candidates.map(key).sort())
      const scores = scored.map((s) => s.score)
      expect(scores).toEqual([...scores].sort((x, y) => y - x))
    }
  })

  test('finishes a full game at every table size', async () => {
    for (const seats of SEATS) {
      const weights = await loadWeights(1, seats)
      const rng = makeRng(8)
      let match = buildNewMatch(8, seats, 1)
      for (let step = 0; match.shared.phase !== 'ended' && step < 3000; step++) {
        const id = match.turnOrder.find((p) => buildMatchAdapter(p).legalCandidates(match).length > 0)
        const action = id ? scoreWithNet(weights, match, id, { rng })[0]!.action : ({ kind: 'advanceFlip' } as const)
        match = applyMatchAction(match, id ?? 'p0', action).match
      }
      expect(match.shared.phase).toBe('ended')
    }
  })
})

test('only covers what it was trained for: no Big Button', () => {
  expect(supportsValueNet(buildNewMatch(1, 2, 1))).toBe(true)
  expect(supportsValueNet(buildNewMatch(1, 2, 1, { bigButton: 'grid' }))).toBe(false)
})

test('seasonOf reads the season back off the cards', () => {
  for (const season of SEASONS) for (const seats of SEATS) expect(seasonOf(buildNewMatch(3, seats, season))).toBe(season)
})
