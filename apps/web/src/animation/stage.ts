import { cardsById } from '../../../../packages/engine/setup'
import type { GridPos } from '../../../../packages/engine/types'
import { endPoint, startPoint } from './geometry'
import type { Point, Rect, Viewport } from './geometry'
import type { FlightTiming, Plan } from './plan'
import type { Move, TableDiff } from './tableDiff'

// Finds the things that move, by the data attributes BoardPane, Slot,
// CounterChip and Market put on them, and animates them in place.

const cards = cardsById()

export type Flight = {
  id: number
  cardId: string
  label: string | null
  size: { width: number; height: number }
  from: Point
  to: Point & { offScreen: boolean }
  // No room for it above the card without covering the header.
  labelBelow: boolean
  // Final size, as a fraction of the card's own.
  endScale: number
  timing: FlightTiming
}

const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)'

const find = (selector: string) => document.querySelector<HTMLElement>(selector)
const board = (playerId: string) => `[data-anim-board="${playerId}"]`
const chip = (playerId: string, pile: 'deck' | 'dismissed') => find(`${board(playerId)} [data-anim-chip="${pile}"]`)
const marketCard = (index: number) => find(`[data-anim-market="${index}"] .card`)

export function gridCardKey(pos: GridPos, index: number): string {
  return `${pos.section}-${pos.row}-${pos.col}-${index}`
}

function viewport(): Viewport {
  const header = find('.top-bar')?.getBoundingClientRect()
  return { width: document.documentElement.clientWidth, height: window.innerHeight, topInset: Math.max(0, header?.bottom ?? 0) }
}

export function sourceOf(move: Move): HTMLElement | null {
  switch (move.kind) {
    case 'hire':
      return marketCard(move.slotIndex)
    case 'dismiss':
      return find(`${board(move.playerId)} [data-anim-card="${gridCardKey(move.pos, move.index)}"] .card`)
    case 'recover':
      return chip(move.fromPlayerId, 'dismissed')
    case 'place':
      return chip(move.playerId, move.from)
  }
}

export function targetOf(move: Move): HTMLElement | null {
  switch (move.kind) {
    case 'hire':
    case 'recover':
      return chip(move.playerId, 'deck')
    case 'dismiss':
      return chip(move.playerId, 'dismissed')
    case 'place':
      return move.toPlayerId === null ? find('[data-anim-chip="toon-deck"]') : chip(move.toPlayerId, 'deck')
  }
}

export function labelOf(move: Move, me: string | null, nameOf: (playerId: string) => string): string | null {
  if (move.playerId === me) return null
  const who = nameOf(move.playerId)
  const card = cards[move.cardId]?.name ?? move.cardId
  switch (move.kind) {
    case 'hire':
      return `${who} hires ${card}`
    case 'dismiss':
      return `${who} dismisses ${card}`
    case 'recover':
      return `${who} takes back ${card}`
    case 'place': {
      const deck = move.toPlayerId === null ? 'the toon deck' : move.toPlayerId === me ? 'your deck' : `${nameOf(move.toPlayerId)}'s deck`
      return `${who} puts ${card} in ${deck}`
    }
  }
}

const LABEL_SPACE = 32

let nextFlightId = 1

export function buildFlight(move: Move, timing: FlightTiming, label: string | null): Flight | null {
  const source = sourceOf(move)
  const target = targetOf(move)
  if (!source || !target) return null
  const box = source.getBoundingClientRect()
  // A pile has no card on show to copy the size of, so borrow the market's.
  const like = move.kind === 'recover' || move.kind === 'place' ? marketCard(0)?.getBoundingClientRect() : box
  const size = { width: like?.width || 100, height: Math.min(like?.height || 130, 220) }
  const view = viewport()
  const from: Rect = { left: box.left + (box.width - size.width) / 2, top: box.top, ...size }
  const goal = target.getBoundingClientRect()
  const to = endPoint(goal, view)
  const start = startPoint(from, view)
  return {
    id: nextFlightId++,
    cardId: move.cardId,
    label,
    size,
    from: start,
    to,
    labelBelow: Math.min(start.y, to.y) - size.height / 2 - LABEL_SPACE < view.topInset,
    endScale: to.offScreen ? 0.6 : Math.max(0.16, Math.min(0.5, (goal.height * 1.3) / size.height)),
    timing,
  }
}

// Leaves a gap where a card is being lifted from. Cancel to undo.
export function vacate(move: Move, delay: number): Animation | undefined {
  if (move.kind !== 'hire' && move.kind !== 'dismiss') return undefined
  return sourceOf(move)?.animate([{ opacity: 0 }, { opacity: 0 }], { delay, duration: 1, fill: 'forwards' })
}

export function fadeOutMarket(slots: number[], duration: number): (Animation | undefined)[] {
  return slots.map((i) => marketCard(i)?.animate([{ opacity: 0, offset: 1 }], { duration, fill: 'forwards', easing: 'ease-in' }))
}

// Where each market slot sits within the market, which a new deal can move
// down the page.
export function measureMarket(): Map<number, Point> {
  const slots = new Map<number, Point>()
  const origin = find('.market')?.getBoundingClientRect()
  if (!origin) return slots
  for (const el of document.querySelectorAll<HTMLElement>('[data-anim-market]')) {
    const { left, top } = el.getBoundingClientRect()
    slots.set(Number(el.dataset.animMarket), { x: left - origin.left, y: top - origin.top })
  }
  return slots
}

function pulse(el: HTMLElement | null, delay: number): void {
  el?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { delay, duration: 320, easing: 'ease-out' })
}

// Runs right after the new state is on the page. `before` is where the market
// slots were just before, `landed` how long ago the flights started.
export function playArrival(diff: TableDiff, plan: Plan, marketBefore: Map<number, Point>, landed: number): void {
  diff.moves.forEach((move, i) => {
    const { delay, lift, travel } = plan.flights[i]
    pulse(targetOf(move), Math.max(0, delay + lift + travel - landed))
  })
  if (marketBefore.size === 0) return

  const after = measureMarket()
  for (const { from, to } of diff.marketShifted) {
    const was = marketBefore.get(from)
    const is = after.get(to)
    if (!was || !is) continue
    marketCard(to)?.animate([{ transform: `translate(${was.x - is.x}px, ${was.y - is.y}px)` }, { transform: 'none' }], { duration: plan.arrive, easing: EASE })
  }
  for (const i of diff.marketNew) {
    const card = marketCard(i)
    // No end frame: a card you can't afford settles at its own dimmed look.
    card?.animate([{ transform: 'translateY(-16px)', opacity: 0, offset: 0 }], { duration: plan.arrive, easing: 'ease-out' })
    // Outlasts the arrival, so it can still be spotted after a "Your turn" card.
    const ring = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim()
    card?.animate([{ boxShadow: `0 0 0 2px ${ring}` }, { boxShadow: `0 0 0 2px ${ring}`, offset: 0.6 }, { boxShadow: '0 0 0 2px transparent' }], { duration: plan.arrive * 4 })
  }

  for (const playerId of diff.regridded) {
    const slots = document.querySelectorAll<HTMLElement>(`${board(playerId)} [data-anim-card]`)
    slots.forEach((el, i) =>
      el.animate(
        [{ transform: 'rotateY(90deg)', opacity: 0, offset: 0 }],
        { delay: (i * plan.after) / (slots.length + 2), duration: (plan.after * 2) / (slots.length + 2), easing: 'ease-out', fill: 'backwards' },
      ),
    )
  }
}
