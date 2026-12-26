import type { TableDiff } from './tableDiff'

export type AnimationSpeed = 'slow' | 'fast' | 'off'

export type Timing = {
  // A moving card is first held up in place (lift), then travels.
  lift: number
  travel: number
  // A dismissed card stays put: it keeps its colour (hold), then goes (fade).
  hold: number
  fade: number
  // Between the starts of two cards moving in one step.
  stagger: number
  leave: number
  arrive: number
  // Pause before the next step.
  beat: number
  // Match the deal-in rules in animations.css.
  dealStagger: number
  dealFlip: number
}

export const TIMINGS: Record<Exclude<AnimationSpeed, 'off'>, Timing> = {
  slow: { lift: 500, travel: 800, hold: 400, fade: 900, stagger: 700, leave: 400, arrive: 600, beat: 350, dealStagger: 260, dealFlip: 450 },
  fast: { lift: 110, travel: 300, hold: 130, fade: 420, stagger: 180, leave: 160, arrive: 240, beat: 60, dealStagger: 100, dealFlip: 220 },
}

// For a dismissal, `lift` is its hold and `travel` its fade.
export type FlightTiming = { delay: number; lift: number; travel: number }

export type Plan = {
  flights: FlightTiming[]
  leave: number
  arrive: number
  // How long the previous state stays up, then how long before the next step.
  before: number
  after: number
}

// Steps waiting behind this one make it quicker, so a viewer slower than the
// table still keeps up.
function pace(backlog: number): number {
  return backlog === 0 ? 1 : backlog === 1 ? 0.6 : 0.35
}

// Your own move shows its result at once, with the card flying over it. Only
// a new deal waits, because it would wipe the board the card came from.
export function showsAtOnce(diff: TableDiff, activeId: string, me: string | null): boolean {
  if (diff.boundary) return false
  return diff.moves.length > 0 ? diff.moves.every((m) => m.playerId === me) : activeId === me
}

// Six slots, plus any rows a relocated card added above them.
export function dealTime(timing: Timing, gridRows: number): number {
  return (gridRows * 3 - 1) * timing.dealStagger + timing.dealFlip
}

export function planStep(diff: TableDiff, timing: Timing, opts: { atOnce: boolean; me: string | null; backlog: number; gridRows: number }): Plan {
  const p = pace(opts.backlog)
  let delay = 0
  const flights = diff.moves.map((move) => {
    const own = move.playerId === opts.me
    const [lift, travel] = move.kind === 'dismiss' ? [timing.hold, timing.fade] : [timing.lift, timing.travel]
    const flight = { delay, lift: lift * p * (own ? 0.2 : 1), travel: travel * p * (own ? 0.75 : 1) }
    delay += timing.stagger * p * (own ? 0.4 : 1)
    return flight
  })
  const flown = Math.max(0, ...flights.map((f) => f.delay + f.lift + f.travel))
  const leave = timing.leave * p
  const arrive = timing.arrive * p
  const marketChanged = diff.marketNew.length > 0 || diff.marketShifted.length > 0
  const deal = diff.boundary || diff.regridded.length > 0 ? dealTime(timing, opts.gridRows) * p : 0
  const settle = Math.max(marketChanged ? arrive : 0, deal) + timing.beat * p
  const before = Math.max(flown, diff.marketLeft.length > 0 ? leave : 0)
  return opts.atOnce ? { flights, leave, arrive, before: 0, after: Math.max(flown, settle) } : { flights, leave, arrive, before, after: settle }
}
