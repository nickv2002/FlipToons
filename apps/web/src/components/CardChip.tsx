import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Card as CardData } from '../../../../packages/engine/cards/types'
import { Card, CardIcon } from './Card'

export type CardChipProps = {
  card: CardData
  // Set in touch mode: a tap opens the full details instead of the popover.
  onOpen?: () => void
}

const GAP = 6
const EDGE = 8

// A card's name in running text, with its details one hover, focus or tap away.
export function CardChip({ card, onOpen }: CardChipProps) {
  const chip = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const id = useId()

  return (
    <>
      <button
        ref={chip}
        type="button"
        className="card-chip"
        data-testid="card-chip"
        aria-describedby={open ? id : undefined}
        // A tap also fires enter and focus; only a real mouse or the keyboard previews.
        onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
        onPointerLeave={() => setOpen(false)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !open) return
          e.stopPropagation() // the drawer closes on Escape too
          setOpen(false)
        }}
        onClick={() => {
          setOpen(!onOpen)
          onOpen?.()
        }}
      >
        <CardIcon id={card.id} />
        {card.name}
      </button>
      {open && chip.current && <CardPopover id={id} card={card} anchor={chip.current} onClose={() => setOpen(false)} />}
    </>
  )
}

function CardPopover({ id, card, anchor, onClose }: { id: string; card: CardData; anchor: HTMLElement; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const chip = anchor.getBoundingClientRect()
    const box = ref.current!.getBoundingClientRect()
    const below = chip.bottom + GAP
    const top = below + box.height + EDGE <= window.innerHeight ? below : Math.max(EDGE, chip.top - GAP - box.height)
    const left = Math.max(EDGE, Math.min(chip.left, window.innerWidth - box.width - EDGE))
    setAt({ left, top })
  }, [anchor, card])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!anchor.contains(e.target as Node)) onClose()
    }
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [anchor, onClose])

  return createPortal(
    <div ref={ref} id={id} role="tooltip" className="card-popover" data-testid="card-popover" style={at ?? { left: 0, top: 0, visibility: 'hidden' }}>
      <Card card={card} readOnly />
    </div>,
    document.body,
  )
}
