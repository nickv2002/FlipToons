import { describe, expect, test } from 'bun:test'
import { applyAction, buildNewGameState } from '../../../../packages/engine/actions'
import { buildNewMatch, deckPlacementTargets } from '../../../../packages/engine/match'
import { applyMatchAction } from '../../../../packages/engine/matchActions'
import type { MatchAction } from '../../../../packages/engine/matchActions'
import { buildMatchAdapter } from '../../../../packages/engine/ai/matchAdapter'
import { emptyGrid, getSlot, setSlot } from '../../../../packages/engine/grid'
import type { Match } from '../../../../packages/engine/state'
import { planStep, showsAtOnce, TIMINGS } from './plan'
import { diffTables, isNewGame, tableOfGame, tableOfMatch } from './tableDiff'
import type { Move, Seat, Table } from './tableDiff'

const seat = (playerId: string, over: Partial<Seat> = {}): Seat => ({
  playerId,
  deck: [],
  grid: emptyGrid(),
  dismissed: [],
  pendingDeckPlacement: null,
  bigButtonFaceUp: true,
  ...over,
})

const market = (slots: (string | null)[], seqs: (number | null)[]) => ({ prices: slots.map((_, i) => i + 3), slots, insertionSeq: seqs })

const table = (over: Partial<Table> = {}): Table => ({
  round: 1,
  ended: false,
  activeId: 'a',
  resetEffect: null,
  market: market(['bee', 'bee', 'dog'], [1, 2, 3]),
  toonDeck: ['fox', 'owl', 'pig'],
  nextInsertionSeq: 4,
  players: [seat('a'), seat('b')],
  ...over,
})

function gridWith(...cards: string[]) {
  const grid = emptyGrid()
  cards.forEach((id, i) => setSlot(grid, { section: 'base', row: Math.floor(i / 3), col: i % 3 }, { cards: [id], faceUp: [true] }))
  return grid
}

describe('diffTables', () => {
  test('tells which of two identical market cards was hired, and by whom', () => {
    const prev = table({ players: [seat('a', { deck: ['bee'] }), seat('b', { deck: ['bee'] })] })
    const next = table({ market: market(['bee', null, 'dog'], [1, null, 3]), players: [seat('a', { deck: ['bee', 'bee'] }), prev.players[1]] })
    expect(diffTables(prev, next).moves).toEqual([{ kind: 'hire', playerId: 'a', cardId: 'bee', slotIndex: 1 }])
  })

  test('sees the last hire of a round through the next deal', () => {
    const prev = table({ players: [seat('a', { deck: ['cat'], grid: gridWith('bee', 'ant') }), seat('b', { grid: gridWith('cow') })] })
    const next = table({
      round: 2,
      market: market(['bee', 'bee', 'fox'], [1, 2, 4]),
      toonDeck: ['owl', 'pig'],
      nextInsertionSeq: 5,
      players: [seat('a', { deck: ['ant'], grid: gridWith('dog', 'cat', 'bee') }), seat('b', { grid: gridWith('cow') })],
    })
    const diff = diffTables(prev, next)
    expect(diff.boundary).toBe(true)
    expect(diff.moves).toEqual([{ kind: 'hire', playerId: 'a', cardId: 'dog', slotIndex: 2 }])
    expect(diff.marketNew).toEqual([2])
    expect(diff.marketLeft).toEqual([])
  })

  test('a card the Flip drew from the toon deck is not a hire, even when a twin decayed', () => {
    const prev = table({ toonDeck: ['fox', 'dog', 'pig'], players: [seat('a', { deck: ['snake', 'ant'] }), seat('b')] })
    const next = table({
      round: 2,
      market: market(['bee', 'bee', 'fox'], [1, 2, 4]),
      toonDeck: ['pig'],
      nextInsertionSeq: 5,
      players: [seat('a', { grid: gridWith('snake', 'dog'), dismissed: ['ant'] }), seat('b')],
    })
    const diff = diffTables(prev, next)
    expect(diff.moves).toEqual([])
    expect(diff.marketLeft).toEqual([2])
  })

  test('finds the copy that was dismissed', () => {
    const prev = table({ players: [seat('a', { grid: gridWith('bee', 'ant', 'bee') }), seat('b')] })
    const after = gridWith('bee', 'ant', 'bee')
    setSlot(after, { section: 'base', row: 0, col: 2 }, null)
    const next = table({ players: [seat('a', { grid: after, dismissed: ['bee'] }), seat('b')] })
    expect(diffTables(prev, next).moves).toEqual([{ kind: 'dismiss', playerId: 'a', cardId: 'bee', pos: { section: 'base', row: 0, col: 2 }, index: 0 }])
  })

  test("a Raccoon takes a card back out of someone's dismissed pile", () => {
    const prev = table({ market: market(['raccoon', 'bee', 'dog'], [1, 2, 3]), players: [seat('a'), seat('b', { dismissed: ['ant', 'owl'] })] })
    const next = table({ market: market([null, 'bee', 'dog'], [null, 2, 3]), players: [seat('a', { deck: ['raccoon', 'owl'] }), seat('b', { dismissed: ['ant'] })] })
    expect(diffTables(prev, next).moves).toEqual([
      { kind: 'hire', playerId: 'a', cardId: 'raccoon', slotIndex: 0 },
      { kind: 'recover', playerId: 'a', cardId: 'owl', fromPlayerId: 'b' },
    ])
  })

  test('a Pig is hired first, then sent to the deck it was given to', () => {
    const start = table({ market: market(['pig', 'bee', 'dog'], [1, 2, 3]) })
    const gap = market([null, 'bee', 'dog'], [null, 2, 3])
    const holding = table({ market: gap, players: [seat('a', { pendingDeckPlacement: { cardId: 'pig', source: 'hire' } }), seat('b')] })
    const given = table({ market: gap, players: [seat('a'), seat('b', { deck: ['pig'] })] })
    const kept = table({ market: gap, players: [seat('a', { deck: ['pig'] }), seat('b')] })
    const returned = table({ market: gap, toonDeck: ['pig', 'fox', 'owl', 'pig'] })
    expect(diffTables(start, holding).moves).toEqual([{ kind: 'hire', playerId: 'a', cardId: 'pig', slotIndex: 0 }])
    expect(diffTables(holding, given).moves).toEqual([{ kind: 'place', playerId: 'a', cardId: 'pig', from: 'deck', toPlayerId: 'b' }])
    expect(diffTables(holding, kept).moves).toEqual([])
    expect(diffTables(holding, returned).moves).toEqual([{ kind: 'place', playerId: 'a', cardId: 'pig', from: 'deck', toPlayerId: null }])
  })

  test('a rematch is a new game', () => {
    expect(isNewGame(table({ round: 4 }), table({ round: 1 }))).toBe(true)
    expect(isNewGame(table({ ended: true }), table())).toBe(true)
    expect(isNewGame(table(), table({ round: 2 }))).toBe(false)
  })
})

// Plays real games at random and checks the diff against the action that was
// actually taken, including the ones that run straight into the next round.
describe('diffTables over whole matches', () => {
  const settle = (match: Match): Match => {
    let next = match
    while (next.shared.phase === 'flip' || next.shared.phase === 'finalFlip') next = applyMatchAction(next, next.turnOrder[0], { kind: 'advanceFlip' }).match
    return next
  }

  for (const [seats, season, bigButton] of [
    [2, 1, null],
    [3, 2, null],
    [4, 1, 'grid'],
    [4, 2, 'market'],
  ] as const) {
    test(`${seats} seats, season ${season}, Big Button ${bigButton}`, () => {
      let hires = 0
      let lastHires = 0
      let dismissals = 0
      for (let seed = 1; seed <= 12; seed++) {
        let random = seed * 7919
        const pick = <T>(items: T[]): T => items[(random = (random * 48271) % 2147483647) % items.length]
        let match = settle(buildNewMatch(seed, seats, season, { bigButton }))
        for (let step = 0; step < 400 && match.shared.phase !== 'ended'; step++) {
          const options = match.players.flatMap((p) => buildMatchAdapter(p.playerId).legalCandidates(match).map((action) => ({ playerId: p.playerId, action })))
          if (options.length === 0) throw new Error(`nobody can move in ${match.shared.phase}`)
          const { playerId, action } = pick(options)
          const prev = match
          match = settle(applyMatchAction(prev, playerId, action).match)
          const diff = diffTables(tableOfMatch(prev), tableOfMatch(match))
          check(prev, playerId, action, diff.moves)
          if (action.kind === 'hire') {
            hires++
            if (diff.boundary) lastHires++
          }
          if (action.kind === 'dismiss') dismissals++
        }
      }
      expect(hires).toBeGreaterThan(50)
      expect(lastHires).toBeGreaterThan(5)
      expect(dismissals).toBeGreaterThan(10)
    })
  }

  function check(prev: Match, playerId: string, action: MatchAction, moves: Move[]) {
    const hired = moves.filter((m) => m.kind === 'hire')
    if (action.kind === 'hire') {
      expect(hired).toContainEqual({ kind: 'hire', playerId, cardId: prev.shared.market.slots[action.slotIndex]!, slotIndex: action.slotIndex })
      expect(hired).toHaveLength(1)
    } else if (action.kind === 'dismiss') {
      const cardId = getSlot(prev.players.find((p) => p.playerId === playerId)!.grid, action.pos)!.cards[action.index]
      expect(moves.some((m) => m.kind === 'dismiss' && m.playerId === playerId && m.cardId === cardId)).toBe(true)
      expect(hired.length).toBeLessThanOrEqual(1)
    } else {
      expect(hired).toEqual([])
    }
    if (action.kind === 'resolveDeckPlacement') expect(deckPlacementTargets(prev)).toContainEqual(action.target)
    expect(moves.filter((m) => m.kind === 'place').length).toBeLessThanOrEqual(1)
  }
})

test('solo: the last hire of a round is told apart from the market decay', () => {
  let state = applyAction(buildNewGameState(5, 'normal', 1), { kind: 'flip' }).state
  let hires = 0
  for (let step = 0; step < 60 && state.phase === 'market' && !state.pendingPostMarketChoice; step++) {
    const prev = state
    const slotIndex = prev.market.slots.findIndex((id, i) => id !== null && id !== 'horse' && id !== 'butterfly' && prev.market.prices[i] <= prev.fame)
    state = applyAction(prev, slotIndex >= 0 ? { kind: 'hire', slotIndex } : { kind: 'endMarket' }).state
    const hired = diffTables(tableOfGame(prev), tableOfGame(state)).moves.filter((m) => m.kind === 'hire')
    expect(hired).toEqual(slotIndex >= 0 ? [{ kind: 'hire', playerId: prev.playerId, cardId: prev.market.slots[slotIndex]!, slotIndex }] : [])
    hires += hired.length
  }
  expect(hires).toBeGreaterThan(3)
})

describe('planStep', () => {
  const hire = diffTables(table(), table({ market: market(['bee', 'bee', null], [1, 2, null]), players: [seat('a', { deck: ['dog'] }), seat('b')] }))
  const lastHire = { ...hire, boundary: true }

  test('your own move never waits, except for a new deal', () => {
    expect(showsAtOnce(hire, 'a', 'a')).toBe(true)
    expect(showsAtOnce(hire, 'a', 'b')).toBe(false)
    expect(showsAtOnce(lastHire, 'a', 'a')).toBe(false)
    const own = planStep(lastHire, TIMINGS.slow, { atOnce: false, me: 'a', backlog: 0, gridRows: 2 })
    expect(own.before).toBeLessThan(800)
  })

  test('a dismissal has its own timing, and leaves a hire its own', () => {
    const next = table({ players: [seat('a', { dismissed: ['bee'] }), seat('b')] })
    const dismissal = diffTables(table({ players: [seat('a', { grid: gridWith('bee') }), seat('b')] }), next)
    for (const timing of [TIMINGS.slow, TIMINGS.fast]) {
      const opts = { atOnce: false, me: 'b', backlog: 0, gridRows: 2 }
      expect(planStep(dismissal, timing, opts).flights).toEqual([{ delay: 0, lift: timing.hold, travel: timing.fade }])
      expect(planStep(hire, timing, opts).flights).toEqual([{ delay: 0, lift: timing.lift, travel: timing.travel }])
    }
    // Your own is already done, so it only has to be seen, not waited for.
    expect(planStep(dismissal, TIMINGS.slow, { atOnce: true, me: 'a', backlog: 0, gridRows: 2 }).before).toBe(0)
  })

  test("someone else's move is shown before its result, and hurries when others wait", () => {
    const calm = planStep(hire, TIMINGS.slow, { atOnce: false, me: 'b', backlog: 0, gridRows: 2 })
    expect(calm.before).toBe(TIMINGS.slow.lift + TIMINGS.slow.travel)
    expect(planStep(hire, TIMINGS.slow, { atOnce: false, me: 'b', backlog: 3, gridRows: 2 }).before).toBeLessThan(calm.before / 2)
  })
})
