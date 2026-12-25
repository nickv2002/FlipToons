import { useLayoutEffect, useRef } from 'react'
import { cardsById } from '../../../../packages/engine/setup'
import { Card } from '../components/Card'
import { labelShift } from './geometry'
import type { Flight } from './stage'

const cards = cardsById()

// Cards on their way from one place to another, drawn over the page.
export function FlightLayer({ flights, onDone }: { flights: Flight[]; onDone: (id: number) => void }) {
  if (flights.length === 0) return null
  return (
    <div className="flights" aria-hidden="true" data-testid="flights">
      {flights.map((flight) => (
        <FlyingCard key={flight.id} flight={flight} onDone={onDone} />
      ))}
    </div>
  )
}

function FlyingCard({ flight, onDone }: { flight: Flight; onDone: (id: number) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const face = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const { from, to, size, endScale } = flight
    const { delay, lift, travel } = flight.timing
    const duration = lift + travel
    const lifted = lift / duration
    const options = { delay, duration, fill: 'both' } as const
    const ease = 'cubic-bezier(0.45, 0, 0.3, 1)'

    const move = root.current!.animate(
      [
        { transform: `translate(${from.x}px, ${from.y}px)`, visibility: 'visible' },
        { transform: `translate(${from.x}px, ${from.y}px)`, visibility: 'visible', offset: lifted, easing: ease },
        { transform: `translate(${to.x}px, ${to.y}px)`, visibility: 'visible' },
      ],
      { ...options, fill: 'forwards' },
    )
    const shrink = face.current!.animate(
      [
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(1.05)', opacity: 1, offset: Math.min(lifted, 150 / duration) },
        { transform: 'scale(1.05)', opacity: 1, offset: lifted, easing: ease },
        { transform: `scale(${endScale * 1.15})`, opacity: 1, offset: 0.93 },
        { transform: `scale(${endScale})`, opacity: 0 },
      ],
      options,
    )
    const running = [move, shrink]

    if (label.current) {
      const width = label.current.offsetWidth
      const viewWidth = document.documentElement.clientWidth
      // Above the card, unless the card is up against the header.
      const below = Math.min(from.y, to.y) - size.height / 2 < 90
      const gap = 18
      const offset = (scale: number) => (below ? 1 : -1) * ((size.height * scale) / 2 + gap)
      const at = (x: number, scale: number) => `translate(-50%, -50%) translate(${labelShift(x, width, viewWidth)}px, ${offset(scale)}px)`
      running.push(
        label.current.animate(
          [
            { transform: at(from.x, 1), opacity: 0 },
            { transform: at(from.x, 1), opacity: 1, offset: Math.min(lifted, 150 / duration) },
            { transform: at(from.x, 1), opacity: 1, offset: lifted, easing: ease },
            { opacity: 1, offset: 0.93 },
            { transform: at(to.x, endScale), opacity: 0 },
          ],
          options,
        ),
      )
    }
    move.onfinish = () => onDone(flight.id)
    return () => running.forEach((a) => a.cancel())
  }, [flight, onDone])

  return (
    <div className="flights__card" ref={root}>
      <div className="flights__face" ref={face} style={{ width: flight.size.width, height: flight.size.height }}>
        <Card card={cards[flight.cardId]} compact readOnly />
      </div>
      {flight.label && (
        <div className="flights__label" ref={label}>
          {flight.label}
        </div>
      )}
    </div>
  )
}
