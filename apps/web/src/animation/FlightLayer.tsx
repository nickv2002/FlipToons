import { useLayoutEffect, useRef } from 'react'
import { cardsById } from '../../../../packages/engine/setup'
import { Card } from '../components/Card'
import { inView, labelShift } from './geometry'
import { drain, fadeRect, LABEL_SPACE, viewport } from './stage'
import type { Fade, Flight } from './stage'

const cards = cardsById()

// Cards on their way from one place to another, or out of the game, drawn over
// the page.
export function FlightLayer({ flights, onDone }: { flights: (Flight | Fade)[]; onDone: (id: number) => void }) {
  if (flights.length === 0) return null
  return (
    <div className="flights" aria-hidden="true" data-testid="flights">
      {flights.map((flight) =>
        flight.kind === 'fly' ? <FlyingCard key={flight.id} flight={flight} onDone={onDone} /> : <FadingCard key={flight.id} fade={flight} onDone={onDone} />,
      )}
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
      const gap = 18
      const offset = (scale: number) => (flight.labelBelow ? 1 : -1) * ((size.height * scale) / 2 + gap)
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

// A dismissed card drains away where it was. Going nowhere is what tells it
// apart from a hire.
function FadingCard({ fade, onDone }: { fade: Fade; onDone: (id: number) => void }) {
  const ghost = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const rect = fadeRect(fade)
    const view = viewport()
    if (!rect || !inView(rect, view)) {
      onDone(fade.id)
      return
    }
    const { delay, lift, travel } = fade.timing
    const running: (Animation | undefined)[] = []

    if (ghost.current) {
      Object.assign(ghost.current.style, {
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        // Under the header, like the board it is on.
        clipPath: `inset(${Math.max(0, view.topInset - rect.top)}px 0 0)`,
      })
      running.push(drain(ghost.current, delay + lift, travel))
    }
    if (label.current) {
      const above = rect.top - LABEL_SPACE >= view.topInset
      const x = rect.left + rect.width / 2
      Object.assign(label.current.style, {
        left: `${x + labelShift(x, label.current.offsetWidth, view.width)}px`,
        top: `${above ? rect.top - LABEL_SPACE / 2 : rect.top + rect.height + LABEL_SPACE / 2}px`,
      })
      const duration = lift + travel
      running.push(label.current.animate([{ opacity: 0 }, { opacity: 1, offset: Math.min(0.3, 150 / duration) }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { delay, duration, fill: 'both' }))
    }
    running[0]!.onfinish = () => onDone(fade.id)
    return () => running.forEach((a) => a?.cancel())
  }, [fade, onDone])

  return (
    <div className="flights__fade">
      {fade.ghost && (
        <div className="flights__ghost" ref={ghost}>
          <Card card={cards[fade.move.cardId]} readOnly />
        </div>
      )}
      {fade.label && (
        <div className="flights__label" ref={label}>
          {fade.label}
        </div>
      )}
    </div>
  )
}
