import { describe, expect, test } from 'bun:test'
import { applyAction, buildNewGameState } from './actions'
import type { CardId } from './cards/types'
import { emptyGrid, placeCardFaceUp } from './grid'
import { computePendingChoice, buildEffectChoices } from './hireChoices'
import type { LogEvent } from './logEvents'
import { buildNewMatch, playerIndex } from './match'
import { applyMatchAction } from './matchActions'
import type { LogLine, MatchAction } from './matchActions'
import { summarizeLog } from './matchSummary'
import type { SummaryLine } from './matchSummary'
import { listDismissEntries } from './phases'
import { cardsById } from './setup'
import type { EngineLogLine, Match, PlayerState } from './state'
import { viewOf } from './state'

const cards = cardsById()

// Drives a match through the real action surface, keeping its log.
class Table {
  log: LogLine[] = []
  constructor(public match: Match) {}
  act(playerId: string, action: MatchAction): this {
    const result = applyMatchAction(this.match, playerId, action)
    this.match = result.match
    this.log.push(...result.logLines)
    return this
  }
  flip(): this {
    return this.act(this.match.turnOrder[0], { kind: 'advanceFlip' })
  }
  get active(): string {
    return this.match.turnOrder[this.match.activePlayerIndex]
  }
  get rounds() {
    return summarizeLog(this.log)
  }
  player(round: number, playerId: string) {
    return this.rounds.find((r) => r.round === round)!.players.find((p) => p.playerId === playerId)!
  }
  edit(playerId: string, change: Partial<PlayerState>): this {
    const i = playerIndex(this.match, playerId)
    this.match = { ...this.match, players: this.match.players.map((p, j) => (i === j ? { ...p, ...change } : p)) }
    return this
  }
  stockMarket(...ids: string[]): this {
    const { market } = this.match.shared
    this.match = { ...this.match, shared: { ...this.match.shared, market: { ...market, slots: market.slots.map((c, i) => (ids[i] as CardId) ?? c) } } }
    return this
  }
}

function gridOf(...ids: string[]) {
  const grid = emptyGrid()
  ids.forEach((id, i) => placeCardFaceUp(grid, { section: 'base', row: i < 3 ? 0 : 1, col: i % 3 }, id as CardId))
  return grid
}

// Season 2 has no Skunk, so its Market phase always opens straight away.
function atMarket(seats = 2, options: Parameters<typeof buildNewMatch>[3] = {}): Table {
  return new Table(buildNewMatch(7, seats, 2, { fameToTriggerEndgame: 999, firstPlayerIndex: 0, ...options })).flip()
}

describe('summarizeLog', () => {
  test('groups by round, then by seat in that round’s turn order, with fame', () => {
    const t = atMarket(3, { firstPlayerIndex: 1 })
    expect(t.rounds).toHaveLength(1)
    expect(t.rounds[0].players.map((p) => p.playerId)).toEqual(['p1', 'p2', 'p0'])
    for (const p of t.match.players) expect(t.player(1, p.playerId).fame).toBe(p.fameGeneratedThisRound)
    expect(t.rounds[0].players.map((p) => p.note)).toEqual(['waiting', 'waiting', 'waiting'])
  })

  test('one action’s lines can finish a round; the lines of the next go to the next', () => {
    const t = atMarket()
    t.act('p0', { kind: 'endTurn' }).act('p1', { kind: 'endTurn' }).flip()
    expect(t.rounds.map((r) => r.round)).toEqual([1, 2])
    expect(t.rounds[0].players.map((p) => p.note)).toEqual(['passed', 'passed'])
    // The first-player marker moved on.
    expect(t.rounds[1].players.map((p) => p.playerId)).toEqual(['p1', 'p0'])
  })

  test('solo splits one dispatch’s lines across the boundary the same way', () => {
    const lines: SummaryLine[] = []
    let state = buildNewGameState(3, 'normal', 1)
    const dispatch = (action: Parameters<typeof applyAction>[1]) => {
      const result = applyAction(state, action)
      const boundary = result.logLines.findIndex((l) => l.events?.some((e) => e.kind === 'roundStart'))
      result.logLines.forEach((l: EngineLogLine, i) => lines.push({ ...l, round: boundary >= 0 && i >= boundary ? result.state.round : state.round }))
      state = result.state
    }
    dispatch({ kind: 'flip' })
    dispatch({ kind: 'endMarket' })
    const [first, second] = summarizeLog(lines)
    expect(first.players[0].note).toBe('passed')
    expect(second.round).toBe(2)
    expect(second.players[0].fame).toBe(state.fameGeneratedThisRound)
    expect(second.players[0].note).toBe('waiting')
  })

  test('a turn that ended by itself says why, without inventing an action', () => {
    const t = atMarket().edit('p1', { fame: 0, grid: gridOf('bear') })
    t.act('p0', { kind: 'endTurn' })
    const { rows, note } = t.player(1, 'p1')
    expect(note).toBe('broke')
    expect(rows.filter((r) => r.kind === 'action')).toEqual([])
  })

  test('a turn that ran out of actions lists them and adds no note', () => {
    const t = atMarket().edit('p0', { fame: 50, grid: gridOf('bear', 'hen') })
    const [first] = listDismissEntries(viewOf(t.match, 0))
    t.stockMarket('fox').act('p0', { kind: 'hire', slotIndex: 0 })
    t.act('p0', { kind: 'dismiss', pos: first.pos, index: first.stackIndex })
    const me = t.player(1, 'p0')
    expect(me.note).toBeNull()
    expect(me.rows).toEqual([
      { kind: 'action', number: 1, verb: 'hire', cardId: 'fox', cost: t.match.shared.market.prices[0], outcomes: [] },
      { kind: 'action', number: 2, verb: 'dismiss', cardId: 'bear', cost: 5, outcomes: [] },
    ])
    expect(t.active).toBe('p1')
  })

  test('a Peacock’s extra action is a third numbered row', () => {
    const t = atMarket().edit('p0', { fame: 60 }).stockMarket('peacock', 'fox', 'hen')
    for (const slotIndex of [0, 1, 2]) t.act('p0', { kind: 'hire', slotIndex })
    const { rows } = t.player(1, 'p0')
    expect(rows.map((r) => r.kind === 'action' && [r.number, r.cardId])).toEqual([[1, 'peacock'], [2, 'fox'], [3, 'hen']])
    expect(rows[0]).toMatchObject({ outcomes: [{ kind: 'gainedFame', amount: 2 }, { kind: 'extraAction', amount: 1 }] })
  })

  test('a mid-turn grid reset shows the fame before and after, and updates the round’s fame', () => {
    const t = atMarket(2, { bigButton: 'grid' })
    const before = t.match.players[0].fameGeneratedThisRound
    t.act('p0', { kind: 'useBigButton' })
    const after = t.match.players[0].fameGeneratedThisRound
    const me = t.player(1, 'p0')
    expect(me.fame).toBe(after)
    expect(me.rows[0]).toMatchObject({ kind: 'bigButton', use: 'grid', fameBefore: before, fameAfter: after })
  })

  test('a market reset is a row of its own and does not count as an action', () => {
    const t = atMarket(2, { bigButton: 'market' }).edit('p0', { fame: 50 })
    t.act('p0', { kind: 'useBigButton' }).stockMarket('fox').act('p0', { kind: 'hire', slotIndex: 0 })
    expect(t.player(1, 'p0').rows).toMatchObject([{ kind: 'bigButton', use: 'market' }, { kind: 'action', number: 1 }])
  })

  test.each(['market', 'grid'] as const)('a %s reset as the turn’s only move is in the summary and in the text log', (bigButton) => {
    const t = atMarket(2, { bigButton })
    t.act('p0', { kind: 'useBigButton' }).act('p0', { kind: 'endTurn' })
    const me = t.player(1, 'p0')
    expect(me.rows).toMatchObject([{ kind: 'bigButton', use: bigButton }])
    expect(me.note).toBeNull()
    expect(t.log.filter((l) => l.playerId === 'p0' && l.text.startsWith('used the Big Button'))).toHaveLength(1)
  })

  test('the Skunk’s forced dismissal is listed before the turn', () => {
    for (let seed = 1; seed < 50; seed++) {
      const t = new Table(buildNewMatch(seed, 2, 1, { fameToTriggerEndgame: 999 })).flip()
      const owing = t.match.players.find((p) => p.pendingPostFameChoice)
      if (!owing) continue
      const target = owing.pendingPostFameChoice!.options[0]
      t.act(owing.playerId, { kind: 'resolvePostFameChoice', pos: target.pos, index: target.index })
      const me = t.player(1, owing.playerId)
      expect(me.rows).toEqual([{ kind: 'ability', cardId: 'skunk', outcomes: [{ kind: 'dismissed', cardId: target.cardId, cost: 0 }] }])
      expect(me.note).toBe('waiting')
      return
    }
    throw new Error('no seed raised the Skunk')
  })

  test('Firefly’s bonus is credited to the lowest scorer only', () => {
    for (let seed = 1; seed < 80; seed++) {
      const t = new Table(buildNewMatch(seed, 2, 2, { fameToTriggerEndgame: 999 })).flip()
      const paid = t.match.players.filter((p) => p.fame !== p.fameGeneratedThisRound)
      if (paid.length === 0) continue
      const credited = t.rounds[0].players.filter((p) => p.rows.some((r) => r.kind === 'ability' && r.cardId === 'firefly'))
      expect(credited.map((p) => p.playerId)).toEqual(paid.map((p) => p.playerId))
      return
    }
    throw new Error('no seed paid out a Firefly')
  })

  test('Butterfly’s dismissal belongs to its hire, with its cost', () => {
    const t = atMarket().edit('p0', { fame: 50, grid: gridOf('caterpillar', 'bear') }).stockMarket('butterfly')
    const pending = computePendingChoice(viewOf(t.match, 0), cards.butterfly.onHire, cards)!
    t.act('p0', { kind: 'hire', slotIndex: 0, choices: buildEffectChoices(pending, pending.options[0]) })
    const cost = pending.kind === 'dismissByName' ? pending.cost : -1
    expect(t.player(1, 'p0').rows).toMatchObject([{ cardId: 'butterfly', outcomes: [{ kind: 'dismissed', cardId: 'caterpillar', cost }] }])
  })

  test('the Pig’s deck folds into the hire that brought it', () => {
    const t = atMarket().edit('p0', { fame: 50 }).stockMarket('pig')
    t.act('p0', { kind: 'hire', slotIndex: 0 }).act('p0', { kind: 'resolveDeckPlacement', target: { kind: 'player', playerId: 'p1' } })
    expect(t.player(1, 'p0').rows).toMatchObject([{ kind: 'action', cardId: 'pig', outcomes: [{ kind: 'placedInDeck', playerId: 'p1' }] }])
  })

  test('an Alligator eating its neighbour is its own row, even right after hiring another Alligator', () => {
    const t = atMarket().edit('p0', { fame: 50, actionsRemaining: 1, grid: gridOf('alligator', 'bear') }).stockMarket('alligator')
    t.act('p0', { kind: 'hire', slotIndex: 0 })
    expect(t.player(1, 'p0').rows).toMatchObject([
      { kind: 'action', cardId: 'alligator', outcomes: [] },
      { kind: 'ability', cardId: 'alligator', outcomes: [{ kind: 'dismissed', cardId: 'bear', cost: 0 }] },
    ])
  })

  test('the endgame and Critic’s Choice sit in their round, and the Final Flip gets its own', () => {
    const t = atMarket(2, { fameToTriggerEndgame: 1 })
    t.act('p0', { kind: 'endTurn' }).act('p1', { kind: 'endTurn' }).flip()
    const [trigger, final] = t.rounds
    expect(trigger.moments[0].kind).toBe('endgame')
    expect(final.final).toBe(true)
    expect(final.players.map((p) => p.note)).toEqual([null, null])
    const winner = final.moments.at(-1)!
    expect(winner).toMatchObject({ kind: 'winner', playerIds: [t.match.shared.winnerId!] })
    const holder = t.match.shared.criticsChoiceHolder
    if (holder) {
      expect(trigger.moments).toContainEqual(expect.objectContaining({ kind: 'criticsChoice', playerId: holder }))
      expect(t.player(2, holder).bonus).toBe(3)
    }
  })

  test('a Final Flip paused on the Big Button shows the scores being decided on', () => {
    const t = atMarket(2, { fameToTriggerEndgame: 1, bigButton: 'grid' })
    t.act('p0', { kind: 'endTurn' }).act('p1', { kind: 'endTurn' }).flip()
    expect(t.match.shared.phase).toBe('gridReset')
    for (const p of t.match.players) expect(t.player(2, p.playerId).fame).toBe(p.fameGeneratedThisRound)
    t.act(t.active, { kind: 'bigButtonDecision', use: true }).act(t.active, { kind: 'bigButtonDecision', use: false })
    expect(t.rounds[1].players.map((p) => p.rows[0])).toMatchObject([{ use: 'grid' }, { use: 'kept' }])
    expect(t.rounds[1].moments.at(-1)!.kind).toBe('winner')
  })

  test('a tiebreak is reported with its result', () => {
    for (let seed = 1; seed < 400; seed++) {
      const t = new Table(buildNewMatch(seed, 2, 2, { fameToTriggerEndgame: 1, firstPlayerIndex: 0 })).flip()
      t.act('p0', { kind: 'endTurn' }).act('p1', { kind: 'endTurn' }).flip()
      const kinds = t.rounds[1].moments.map((m) => m.kind)
      if (!kinds.includes('tiebreak')) continue
      expect(kinds).toEqual(['tiebreak', 'winner'])
      return
    }
    throw new Error('no seed tied')
  })
})

describe('lines without events', () => {
  const strip = (log: LogLine[]): SummaryLine[] => log.map((line) => ({ ...line, events: undefined }))

  test('an old log still yields its rounds, seats and fame, marked partial and never "passed"', () => {
    const t = atMarket()
    t.act('p0', { kind: 'endTurn' }).act('p1', { kind: 'endTurn' }).flip()
    const [first, second] = summarizeLog(strip(t.log))
    expect(first.partial).toBe(true)
    expect(first.players.map((p) => [p.playerId, p.note, typeof p.fame])).toEqual([['p0', null, 'number'], ['p1', null, 'number']])
    expect(second).toMatchObject({ partial: true, players: [] })
  })

  test('a round that was half played when events arrived makes no claim about the half it missed', () => {
    const t = atMarket()
    const old = strip(t.log)
    t.log = []
    t.act('p0', { kind: 'endTurn' })
    expect(summarizeLog([...old, ...t.log])[0]).toMatchObject({ partial: true, players: [{ playerId: 'p0', note: null }] })
  })

  test('an unknown event kind is ignored', () => {
    const lines = [{ round: 1, playerId: 'p0', events: [{ kind: 'fromTheFuture' } as unknown as LogEvent] }]
    expect(() => summarizeLog(lines)).not.toThrow()
  })
})

// The text log is the older, well-tested account of a match. Over many whole
// games the summary has to agree with it.
describe('whole games', () => {
  function playOut(seed: number, seats: number, season: 1 | 2 | 'both', bigButton: 'market' | 'grid' | null): Table {
    const t = new Table(buildNewMatch(seed, seats, season, { fameToTriggerEndgame: 25, bigButton }))
    for (let step = 0; step < 600 && t.match.shared.phase !== 'ended'; step++) {
      const { phase, market } = t.match.shared
      if (phase === 'flip' || phase === 'finalFlip') {
        t.flip()
        continue
      }
      if (phase === 'gridReset') {
        t.act(t.active, { kind: 'bigButtonDecision', use: step % 2 === 0 })
        continue
      }
      const skunk = t.match.players.find((p) => p.pendingPostFameChoice)
      const stacked = t.match.players.find((p) => p.pendingOnHireChoice)
      if (skunk) {
        const o = skunk.pendingPostFameChoice!.options[0]
        t.act(skunk.playerId, { kind: 'resolvePostFameChoice', pos: o.pos, index: o.index })
        continue
      }
      if (stacked) {
        const { choice } = stacked.pendingOnHireChoice!
        const first = choice.options[0]
        t.act(stacked.playerId, { kind: 'resolvePendingOnHireChoice', selection: choice.kind === 'discardMarketAndRefill' ? [first as number] : first })
        continue
      }
      const me = t.active
      const view = viewOf(t.match, playerIndex(t.match, me))
      if (view.pendingPostMarketChoice) {
        const o = view.pendingPostMarketChoice.options[0]
        t.act(me, { kind: 'resolvePostMarketChoice', pos: o.pos, index: o.index })
        continue
      }
      if (view.pendingDeckPlacement) {
        t.act(me, { kind: 'resolveDeckPlacement', target: { kind: 'toonDeck' } })
        continue
      }
      if (view.bigButtonFaceUp && bigButton && step % 5 === 0 && !(bigButton === 'grid' && view.actedThisMarketPhase)) {
        t.act(me, { kind: 'useBigButton' })
        continue
      }
      const slotIndex = market.slots.findLastIndex((c, i) => c !== null && market.prices[i] <= view.fame)
      if (view.actionsRemaining > 0 && slotIndex >= 0) {
        const card = cards[market.slots[slotIndex]!]
        const pending = computePendingChoice(view, card.onHire, cards, slotIndex)
        const affordable = pending && (!('cost' in pending) || pending.cost <= view.fame - market.prices[slotIndex])
        if (!pending || affordable || !pending.mandatory) {
          const first = pending?.options[0]
          const pick = pending?.kind === 'discardMarketAndRefill' ? [first as number] : first
          t.act(me, { kind: 'hire', slotIndex, choices: pending && affordable ? buildEffectChoices(pending, pick!) : undefined })
          continue
        }
      }
      t.act(me, { kind: 'endTurn' })
    }
    return t
  }

  for (const season of [1, 2, 'both'] as const) {
    for (const bigButton of [null, 'market', 'grid'] as const) {
      test(`season ${season}, Big Button ${bigButton ?? 'off'}`, () => {
        for (let seed = 1; seed <= 12; seed++) {
          const t = playOut(seed, 2 + (seed % 3), season, bigButton)
          expect(t.match.shared.phase).toBe('ended')
          const rounds = t.rounds
          expect(rounds.at(-1)!.final).toBe(true)
          expect(rounds.at(-1)!.moments.at(-1)!.kind).toBe('winner')
          for (const r of rounds) {
            expect(r.partial).toBe(false)
            const lines = t.log.filter((l) => l.round === r.round)
            const said = (start: string, playerId: string) => lines.filter((l) => l.playerId === playerId && l.text.startsWith(start)).length
            for (const p of r.players) {
              const actions = p.rows.filter((row) => row.kind === 'action')
              expect(actions.filter((a) => a.verb === 'hire')).toHaveLength(said('hired ', p.playerId))
              expect(actions.filter((a) => a.verb === 'dismiss')).toHaveLength(said('dismissed ', p.playerId))
              expect(p.rows.filter((row) => row.kind === 'ability' && row.cardId === 'skunk')).toHaveLength(said('Skunk: ', p.playerId))
              expect(p.note).not.toBe('waiting')
            }
            const ended = lines.find((l) => l.roundFame)?.roundFame
            if (ended) expect(r.players.map((p) => ({ playerId: p.playerId, fame: p.fame }))).toEqual(ended as never)
          }
        }
      })
    }
  }
})
