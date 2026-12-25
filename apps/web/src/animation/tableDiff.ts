import type { CardId } from '../../../../packages/engine/cards/types'
import { occupiedSlots } from '../../../../packages/engine/grid'
import type { Market } from '../../../../packages/engine/market'
import { cardsById } from '../../../../packages/engine/setup'
import type { GameState, Match, PlayerId, PlayerState, ResetEffect } from '../../../../packages/engine/state'
import type { GridPos } from '../../../../packages/engine/types'

const cards = cardsById()

export type Seat = Pick<PlayerState, 'playerId' | 'deck' | 'grid' | 'dismissed' | 'pendingDeckPlacement' | 'bigButtonFaceUp'>

// The part of a Match or a solo GameState that cards can visibly move around in.
export type Table = {
  round: number
  ended: boolean
  activeId: PlayerId
  resetEffect: ResetEffect | null
  market: Market
  toonDeck: CardId[]
  nextInsertionSeq: number
  players: Seat[]
}

export function tableOfMatch(match: Match): Table {
  const { round, phase, resetEffect, market, toonDeck, nextInsertionSeq } = match.shared
  const activeId = match.turnOrder[match.activePlayerIndex]
  return { round, ended: phase === 'ended', activeId, resetEffect, market, toonDeck, nextInsertionSeq, players: match.players }
}

export function tableOfGame(state: GameState): Table {
  const { round, phase, resetEffect, market, toonDeck, nextInsertionSeq } = state
  return { round, ended: phase === 'ended', activeId: state.playerId, resetEffect, market, toonDeck, nextInsertionSeq, players: [state] }
}

export type Move =
  | { kind: 'hire'; playerId: PlayerId; cardId: CardId; slotIndex: number }
  | { kind: 'dismiss'; playerId: PlayerId; cardId: CardId; pos: GridPos; index: number }
  // Raccoon: out of someone's dismissed pile, into the hirer's deck.
  | { kind: 'recover'; playerId: PlayerId; cardId: CardId; fromPlayerId: PlayerId }
  // Pig: from the pile it landed in to any deck. A null target is the toon deck.
  | { kind: 'place'; playerId: PlayerId; cardId: CardId; from: 'deck' | 'dismissed'; toPlayerId: PlayerId | null }

export type TableDiff = {
  moves: Move[]
  // The grids were collected and dealt again (or the game ended).
  boundary: boolean
  // Market slots, by index: left the row without being hired (previous
  // table), newly drawn and shifted along (next table).
  marketLeft: number[]
  marketNew: number[]
  marketShifted: { from: number; to: number }[]
  // Seats that used RESET: GRID mid-round.
  regridded: PlayerId[]
}

// A different game, so nothing about the previous table explains this one.
export function isNewGame(prev: Table, next: Table): boolean {
  return next.round < prev.round || (prev.ended && !next.ended) || prev.players.length !== next.players.length
}

type Counts = Map<CardId, number>

function count(ids: CardId[]): Counts {
  const counts: Counts = new Map()
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
}

function take(counts: Counts, id: CardId): boolean {
  const n = counts.get(id) ?? 0
  if (n <= 0) return false
  counts.set(id, n - 1)
  return true
}

// What `after` holds that `before` didn't, as a multiset, in `after`'s order
// with the latest copies counted as the new ones.
function gained(before: CardId[], after: CardId[]): CardId[] {
  const had = count(before)
  return after.filter((id) => !take(had, id))
}

// Wherever a card sits in a round, it comes back to the deck at Cleanup, so
// this set only changes when a player really gains or loses a card.
function owned(seat: Seat): CardId[] {
  const placing = seat.pendingDeckPlacement
  return [...seat.deck, ...occupiedSlots(seat.grid).flatMap(({ slot }) => slot.cards), ...(placing && placing.source !== 'dismiss' ? [placing.cardId] : [])]
}

function dismissedPile(seat: Seat): CardId[] {
  const placing = seat.pendingDeckPlacement
  return placing?.source === 'dismiss' ? [...seat.dismissed, placing.cardId] : seat.dismissed
}

function placed(prev: Seat, next: Seat): Seat['pendingDeckPlacement'] {
  return next.pendingDeckPlacement ? null : prev.pendingDeckPlacement
}

// Cards the Flip drew off the toon deck straight onto a grid (Snake,
// Mongoose). Empty when the toon deck was reshuffled, since its order then
// says nothing.
function drawnByFlip(prev: Table, next: Table): CardId[] {
  const drawn = prev.toonDeck.length - next.toonDeck.length
  if (drawn < 0 || next.toonDeck.some((id, i) => prev.toonDeck[drawn + i] !== id)) return []
  return prev.toonDeck.slice(next.nextInsertionSeq - prev.nextInsertionSeq, drawn)
}

function findOnGrid(prev: Seat, next: Seat, cardId: CardId, used: Set<string>, boundary: boolean): { pos: GridPos; index: number } | null {
  const candidates = occupiedSlots(prev.grid).flatMap(({ pos, slot }) =>
    slot.cards.flatMap((id, index) => (id === cardId && slot.faceUp[index] && !used.has(`${JSON.stringify(pos)}${index}`) ? [{ pos, index }] : [])),
  )
  const stillThere = (pos: GridPos) =>
    occupiedSlots(next.grid).some((s) => s.pos.section === pos.section && s.pos.row === pos.row && s.pos.col === pos.col && s.slot.cards.includes(cardId))
  // After a fresh deal the old positions can't be compared, so any copy will do.
  const found = (boundary ? undefined : candidates.find((c) => !stillThere(c.pos))) ?? candidates[0]
  if (found) used.add(`${JSON.stringify(found.pos)}${found.index}`)
  return found ?? null
}

export function diffTables(prev: Table, next: Table): TableDiff {
  const boundary = next.round !== prev.round || (next.ended && !prev.ended)
  const pairs = prev.players.map((before) => ({ before, after: next.players.find((p) => p.playerId === before.playerId) ?? before }))

  const pressed = pairs.filter(({ before, after }) => before.bigButtonFaceUp && !after.bigButtonFaceUp).map(({ before }) => before.playerId)
  const regridded = next.resetEffect === 'grid' && !boundary ? pressed : []
  const marketReset = next.resetEffect === 'market' && pressed.length > 0

  const placements = pairs.flatMap(({ before, after }) => {
    const card = placed(before, after)
    return card ? [{ playerId: before.playerId, ...card }] : []
  })
  const gains = pairs.map(({ before, after }) => {
    // A Pig on its way to a deck is told by its own move, not as a gain.
    const withoutPlacing = placed(before, after) ? { ...before, pendingDeckPlacement: null } : before
    // Counting what they dismissed keeps a card hired while its twin was
    // dismissed from cancelling out.
    const dismissed = gained(dismissedPile(before), dismissedPile(after))
    return { playerId: before.playerId, cards: gained(owned(withoutPlacing), [...owned(after), ...dismissed]) }
  })

  const moves: Move[] = []

  for (const { playerId, cardId, source } of placements) {
    const receiver = gains.find((g) => g.cards.includes(cardId))
    if (receiver) receiver.cards.splice(receiver.cards.indexOf(cardId), 1)
    const from = source === 'dismiss' ? 'dismissed' : 'deck'
    if (receiver?.playerId === playerId && from === 'deck') continue
    moves.push({ kind: 'place', playerId, cardId, from, toPlayerId: receiver?.playerId ?? null })
  }

  // Seats that weren't taking a turn come first: the only thing they can gain
  // is a card the Flip drew for them.
  const flipDraws = new Map<PlayerId, number>()
  for (const cardId of drawnByFlip(prev, next)) {
    const seat = [...gains].sort((a, b) => Number(a.playerId === prev.activeId) - Number(b.playerId === prev.activeId)).find((g) => g.cards.includes(cardId))
    if (!seat) continue
    seat.cards.splice(seat.cards.lastIndexOf(cardId), 1)
    flipDraws.set(seat.playerId, (flipDraws.get(seat.playerId) ?? 0) + 1)
  }

  const recoverable = pairs.map(({ before, after }) => ({ playerId: before.playerId, cards: count(gained(dismissedPile(after), dismissedPile(before))) }))

  // insertionSeq names one physical card in the market, which its id can't.
  const nextSeqs = next.market.insertionSeq
  const left = prev.market.insertionSeq.flatMap((seq, i) => (seq !== null && !nextSeqs.includes(seq) ? [i] : []))

  for (const { playerId, cards: ids } of gains) {
    for (const cardId of ids) {
      const pile = recoverable.find((r) => take(r.cards, cardId))
      if (pile) {
        moves.push({ kind: 'recover', playerId, cardId, fromPlayerId: pile.playerId })
        continue
      }
      const at = marketReset ? -1 : left.findIndex((i) => prev.market.slots[i] === cardId)
      if (at >= 0) moves.push({ kind: 'hire', playerId, cardId, slotIndex: left.splice(at, 1)[0] })
    }
  }

  for (const { before, after } of pairs) {
    const added = gained(dismissedPile(before), dismissedPile(after))
    // Each flip draw usually comes with a card dismissed off that player's own
    // deck, not the grid, and those are the latest in the pile. Unless the
    // seat taking its turn did nothing else, in which case the oldest is more
    // likely to be its action.
    const acted = before.playerId === prev.activeId && !moves.some((m) => m.kind === 'hire' && m.playerId === before.playerId)
    const fromGrid = added.slice(0, Math.max(boundary && acted ? 1 : 0, added.length - (flipDraws.get(before.playerId) ?? 0)))
    const used = new Set<string>()
    for (const cardId of fromGrid) {
      const spot = findOnGrid(before, after, cardId, used, boundary)
      if (!spot) continue
      const move: Move = { kind: 'dismiss', playerId: before.playerId, cardId, ...spot }
      // Crow's own dismissal is what lets it hire, so it goes first.
      if (cards[cardId]?.onDismiss) moves.unshift(move)
      else moves.push(move)
    }
  }

  return {
    moves,
    boundary,
    marketLeft: left,
    marketNew: nextSeqs.flatMap((seq, i) => (seq !== null && !prev.market.insertionSeq.includes(seq) ? [i] : [])),
    marketShifted: nextSeqs.flatMap((seq, to) => {
      const from = seq === null ? -1 : prev.market.insertionSeq.indexOf(seq)
      return from >= 0 && from !== to ? [{ from, to }] : []
    }),
    regridded,
  }
}
