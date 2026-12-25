import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { allCards } from '../../../../packages/engine/cards'
import type { Card } from '../../../../packages/engine/cards/types'
import { CardIcon } from './Card'

const TITLE = 'FlipToons'
const SLOTS = 6
// The opening deal is quick; after that one card turns over at a time.
const DEAL_MS = 170
const FLIP_MS = 1100

// Two faces and a count of half-turns: the odd face shows after an odd number.
// A null face is the card's back, which only the opening deal shows.
type Slot = { faces: [Card | null, Card | null]; turns: number }
type Stage = { slots: Slot[]; flips: number }

const showing = (slot: Slot) => slot.faces[slot.turns % 2]

function randomToon(exclude: (Card | null)[]): Card {
  const pool = allCards.filter((card) => !exclude.includes(card))
  return pool[Math.floor(Math.random() * pool.length)]
}

function flipNext({ slots, flips }: Stage): Stage {
  const index = flips % SLOTS
  const toon = randomToon(slots.map(showing))
  return {
    flips: flips + 1,
    slots: slots.map((slot, i) => {
      if (i !== index) return slot
      // The new toon goes on the hidden side, then the card turns to show it.
      const faces: Slot['faces'] = slot.turns % 2 === 0 ? [slot.faces[0], toon] : [toon, slot.faces[1]]
      return { faces, turns: slot.turns + 1 }
    }),
  }
}

function openingStage(animated: boolean): Stage {
  let stage: Stage = { flips: 0, slots: Array.from({ length: SLOTS }, () => ({ faces: [null, null], turns: 0 })) }
  if (!animated) for (let i = 0; i < SLOTS; i++) stage = flipNext(stage)
  return stage
}

// The start screen's banner: the title over a board of six toons that keep
// flipping into new ones. Decoration only, so everything but the title is
// hidden from screen readers. With `animated` off it is a still picture.
export function LandingStage({ animated }: { animated: boolean }) {
  const [stage, setStage] = useState(() => openingStage(animated))

  useEffect(() => {
    if (!animated) return
    const timer = setTimeout(() => setStage(flipNext), stage.flips < SLOTS ? DEAL_MS : FLIP_MS)
    return () => clearTimeout(timer)
  }, [animated, stage.flips])

  return (
    <header className={`landing-stage${animated ? ' landing-stage--animated' : ''}`} data-testid="landing-stage">
      <div className="landing-stage__rays" aria-hidden="true" />
      <h1 className="landing-stage__title" aria-label={TITLE}>
        {[...TITLE].map((letter, i) => (
          <span key={i} aria-hidden="true" style={{ '--i': i } as CSSProperties}>
            {letter}
          </span>
        ))}
      </h1>
      <p className="landing-stage__tagline">Flip your toons, hire new ones, race for fame</p>
      <div className="landing-stage__board" aria-hidden="true">
        {stage.slots.map((slot, i) => (
          <div key={i} className="toon-flip" data-toon={showing(slot)?.id} style={{ '--i': i } as CSSProperties}>
            <div className="toon-flip__card" style={{ transform: `rotateY(${slot.turns * 180}deg)` }}>
              {slot.faces.map((card, side) => (
                <div key={side} className={`toon-flip__face${side === 1 ? ' toon-flip__face--reverse' : ''}${card ? '' : ' toon-flip__face--back'}`}>
                  {card && (
                    <>
                      <CardIcon id={card.id} />
                      <span className="toon-flip__name">{card.name}</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </header>
  )
}
