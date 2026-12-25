import { useEffect, useRef } from 'react'

// Stagger delay between consecutively-dealt cards' flip-in animation.
export const DEAL_STAGGER_MS = 200

// Longer than the slowest deal.
const DEAL_WINDOW_MS = 2600

// True while `round`'s cards are being dealt. Lasts past the first render
// because taking the animation off a card mid-deal drops it into place, and
// boards do redraw meanwhile (a bot starts thinking, a hired card lands).
// `covered` ends it early: a prompt that replaces the board remounts it, which
// would play the whole deal again.
export function useFreshDeal(round: number, covered = false): boolean {
  const dealt = useRef<{ round: number; at: number } | null>(null)
  const fresh = dealt.current?.round !== round || performance.now() - dealt.current.at < DEAL_WINDOW_MS
  useEffect(() => {
    dealt.current = { round, at: performance.now() }
  }, [round])
  useEffect(() => {
    if (covered && dealt.current) dealt.current.at = -Infinity
  }, [covered, round])
  return fresh
}
