// What a log line describes, as data. The web client's summary view is built
// from these, so it never has to parse the English text beside them. Rooms and
// saves from before this existed have lines without events.
import type { Card, CardId, EffectChoices } from './cards/types'
import { getSlot, occupiedSlots } from './grid'
import { cardsById } from './setup'
import type { EngineLogLine, PlayerId, PlayerState, PlayerView } from './state'

export type LogOutcome =
  | { kind: 'dismissed'; cardId: CardId; cost: number }
  | { kind: 'hired'; cardId: CardId; cost: number; fromPlayerId?: PlayerId } // set when it came from another seat's dismissed pile
  | { kind: 'gainedFame'; amount: number }
  | { kind: 'extraAction'; amount: number }
  | { kind: 'discardedFromMarket'; cardIds: CardId[] }
  | { kind: 'bigButtonReady'; everyone: boolean }
  | { kind: 'placedInDeck'; playerId: PlayerId | null } // null is the toon deck

// The line's own playerId says who. Table-wide events sit on lines without one.
export type LogEvent =
  | { kind: 'roundStart'; order: PlayerId[]; final?: true }
  | { kind: 'fame'; fame: number }
  | { kind: 'hire' | 'dismiss'; cardId: CardId; cost: number; outcomes?: LogOutcome[] }
  | { kind: 'ability'; cardId: CardId; outcomes: LogOutcome[] } // an ability that fired outside the player's own hire or dismiss
  | { kind: 'bigButton'; use: 'market' | 'grid' | 'kept'; fameBefore?: number; fameAfter?: number }
  | { kind: 'turnEnd'; reason: 'done' | 'broke' | 'skipped' }
  | { kind: 'criticsChoice' }
  | { kind: 'endgame'; playerIds: PlayerId[]; threshold: number } // no playerIds: the toon deck ran out
  | { kind: 'finalScore'; fame: number; bonus: number }
  | { kind: 'tiebreak'; flips: number }
  | { kind: 'winner'; playerIds: PlayerId[] }
  | { kind: 'soloResult'; won: boolean; fame: number; threshold: number }

const cards = cardsById()

export function addEvents(line: EngineLogLine | undefined, events: LogEvent[]): void {
  if (line && events.length > 0) line.events = [...(line.events ?? []), ...events]
}

// For events that happened before whatever the line already carries.
export function addEventsFirst(line: EngineLogLine | undefined, events: LogEvent[]): void {
  if (line && events.length > 0) line.events = [...events, ...(line.events ?? [])]
}

// What a card's When-Hired / When-Dismissed ability does with these choices.
// `before` is the state the choices were made against.
export function describeAbility(before: PlayerView, card: Card, trigger: 'onHire' | 'onDismiss', choices?: EffectChoices): LogOutcome[] {
  const out: LogOutcome[] = []
  for (const effect of card[trigger] ?? []) {
    switch (effect.kind) {
      case 'gainFame':
        out.push({ kind: 'gainedFame', amount: effect.amount })
        break
      case 'bonusMarketAction':
        out.push({ kind: 'extraAction', amount: effect.amount })
        break
      case 'dismissByName':
      case 'dismissChosenGridCard': {
        const target = effect.kind === 'dismissByName' ? choices?.dismissByName : choices?.dismissGridPos
        const cardId = target && getSlot(before.grid, target.pos)?.cards[target.index]
        if (cardId) out.push({ kind: 'dismissed', cardId, cost: effect.cost })
        break
      }
      case 'hireFromDismissed': {
        const choice = choices?.hireFromDismissed
        if (!choice || choice === 'decline') break
        const other = choice.ownerPlayerId && choice.ownerPlayerId !== before.playerId ? { fromPlayerId: choice.ownerPlayerId } : {}
        out.push({ kind: 'hired', cardId: choice.cardId, cost: effect.cost, ...other })
        break
      }
      case 'hireFromMarketAndRefill': {
        const choice = choices?.hireFromMarketSlot
        const cardId = choice && choice !== 'decline' ? before.market.slots[choice.slotIndex] : null
        if (cardId) out.push({ kind: 'hired', cardId, cost: effect.cost })
        break
      }
      case 'discardMarketAndRefill': {
        const cardIds = (choices?.discardMarketSlots ?? []).map((i) => before.market.slots[i]).filter((id): id is CardId => !!id)
        if (cardIds.length > 0) out.push({ kind: 'discardedFromMarket', cardIds })
        break
      }
      case 'flipOwnBigButtonFaceUp':
      case 'flipAllBigButtonsFaceUp':
        out.push({ kind: 'bigButtonReady', everyone: effect.kind === 'flipAllBigButtonsFaceUp' })
        break
      default:
        break // the Pig's deck is chosen later, and logged then
    }
  }
  return out
}

export function actionEvent(kind: 'hire' | 'dismiss', before: PlayerView, cardId: CardId, cost: number, choices?: EffectChoices): LogEvent {
  const outcomes = describeAbility(before, cards[cardId], kind === 'hire' ? 'onHire' : 'onDismiss', choices)
  return { kind, cardId, cost, ...(outcomes.length > 0 ? { outcomes } : {}) }
}

export function abilityEvents(cardId: CardId, outcomes: LogOutcome[]): LogEvent[] {
  return outcomes.length > 0 ? [{ kind: 'ability', cardId, outcomes }] : []
}

type Queue = Pick<PlayerState, 'pendingOnHireCardIds' | 'pendingOnHireChoice'>

// The cards a Snake stacked whose When-Hired ability resolved with no choice
// to make somewhere between these two states.
export function drainedAbilityEvents(before: Queue, after: PlayerView): LogEvent[] {
  const paused = after.pendingOnHireChoice ? 1 : 0
  const drained = before.pendingOnHireCardIds.slice(0, before.pendingOnHireCardIds.length - after.pendingOnHireCardIds.length - paused)
  return drained.flatMap((id) => abilityEvents(id, describeAbility(after, cards[id], 'onHire')))
}

// Firefly's bonus, which has no log line of its own.
export function leastFameEvents(player: Pick<PlayerState, 'grid'>): LogEvent[] {
  const events: LogEvent[] = []
  for (const { slot } of occupiedSlots(player.grid)) {
    slot.cards.forEach((cardId, i) => {
      const effect = slot.faceUp[i] ? cards[cardId].postFameHook?.effect : undefined
      if (effect?.kind === 'gainFame') events.push(...abilityEvents(cardId, [{ kind: 'gainedFame', amount: effect.amount }]))
    })
  }
  return events
}
