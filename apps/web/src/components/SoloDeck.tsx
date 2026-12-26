import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Card } from '../../../../packages/engine/cards/types'
import { randomToon } from '../randomToon'
import { CardIcon } from './Card'

const DECK = 6
// Each has to outlast its keyframes in landing.css (solo-dismiss, solo-shuffle).
const DISMISS_MS = 1300
const SHUFFLE_MS = 1700

// `gone` counts the cards dismissed so far. The new deck is dealt as the
// shuffle starts, when every card is face down or out of sight.
type Deck = { toons: Card[]; gone: number; shuffling: boolean }

function newDeck(shuffling: boolean): Deck {
  const toons: Card[] = []
  while (toons.length < DECK) toons.push(randomToon(toons))
  return { toons, gone: 0, shuffling }
}

function next(deck: Deck): Deck {
  if (deck.shuffling) return { ...deck, shuffling: false }
  return deck.gone < DECK ? { ...deck, gone: deck.gone + 1 } : newDeck(true)
}

// The Solo button's picture: a face-down deck whose top card keeps flipping
// off, until none are left and it is shuffled back together. With `animated`
// off it is a still, full deck.
export function SoloDeck({ animated }: { animated: boolean }) {
  const [deck, setDeck] = useState(() => newDeck(false))

  useEffect(() => {
    if (!animated) return
    const timer = setTimeout(() => setDeck(next), deck.shuffling ? SHUFFLE_MS : DISMISS_MS)
    return () => clearTimeout(timer)
  }, [animated, deck])

  const left = animated ? DECK - deck.gone : DECK
  const shuffling = animated && deck.shuffling

  return (
    <span className="mode-card__art solo-deck" data-testid="solo-deck" data-left={left} aria-hidden="true">
      {deck.toons.map((toon, i) => (
        <span
          key={i}
          className={`solo-deck__card${i >= left ? ' solo-deck__card--gone' : ''}${shuffling ? ' solo-deck__card--shuffling' : ''}`}
          style={{ '--i': i, '--side': i % 2 === 0 ? -1 : 1 } as CSSProperties}
        >
          <span className="solo-deck__turn">
            <span className="toon-flip__face toon-flip__face--back" />
            <span className="toon-flip__face toon-flip__face--reverse">
              <CardIcon id={toon.id} />
            </span>
          </span>
        </span>
      ))}
    </span>
  )
}
