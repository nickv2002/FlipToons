import { allCards } from '../../../packages/engine/cards'
import type { Card } from '../../../packages/engine/cards/types'

// A card for the start screen's decorations: any toon not already in `exclude`.
export function randomToon(exclude: (Card | null)[]): Card {
  const pool = allCards.filter((card) => !exclude.includes(card))
  return pool[Math.floor(Math.random() * pool.length)]
}
