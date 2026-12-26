export type Rect = { left: number; top: number; width: number; height: number }
export type Point = { x: number; y: number }
export type Viewport = { width: number; height: number; topInset: number }

const MARGIN = 8

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

// Where a card sets off from: its own place, or just inside the screen edge
// nearest to it when that place is scrolled away.
export function startPoint(card: Rect, view: Viewport): Point {
  return {
    x: clamp(card.left + card.width / 2, card.width / 2 + MARGIN, view.width - card.width / 2 - MARGIN),
    y: clamp(card.top + card.height / 2, view.topInset + card.height / 2 + MARGIN, view.height - card.height / 2 - MARGIN),
  }
}

// Where it lands: the target, or the screen edge in its direction.
export function endPoint(target: Rect, view: Viewport): Point & { offScreen: boolean } {
  const x = clamp(target.left + target.width / 2, MARGIN, view.width - MARGIN)
  const y = target.top + target.height / 2
  if (y < view.topInset) return { x, y: view.topInset, offScreen: true }
  if (y > view.height) return { x, y: view.height, offScreen: true }
  return { x, y, offScreen: false }
}

// Whether enough of a card shows to be worth animating where it is.
export function inView(card: Rect, view: Viewport): boolean {
  const showing = Math.min(card.top + card.height, view.height) - Math.max(card.top, view.topInset)
  return showing > card.height / 3
}

// How far to nudge a label centred on x so it stays on screen.
export function labelShift(x: number, labelWidth: number, viewWidth: number): number {
  const half = labelWidth / 2 + MARGIN
  return half * 2 > viewWidth ? viewWidth / 2 - x : clamp(x, half, viewWidth - half) - x
}
