import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { dealTime, planStep, showsAtOnce, TIMINGS } from './plan'
import type { AnimationSpeed, Plan, Timing } from './plan'
import { ShowQueue } from './showQueue'
import { buildFade, buildFlight, fadeOutMarket, labelOf, measureMarket, playArrival, vacate, worthPlaying } from './stage'
import type { Fade, Flight } from './stage'
import { diffTables, isNewGame } from './tableDiff'
import type { Table, TableDiff } from './tableDiff'

export type PresentationOptions<T> = {
  speed: AnimationSpeed
  toTable: (state: T) => Table
  me: string | null
  nameOf: (playerId: string) => string
  // False while disconnected: the next state then has nothing to do with the
  // one on screen, so it is shown without a replay.
  online: boolean
}

export type Presentation<T> = {
  // What to draw. Lags `live` while a move is playing.
  shown: T | null
  // `shown` is the real state, so it is safe to act on.
  isCurrent: boolean
  flights: (Flight | Fade)[]
  onFlightDone: (id: number) => void
  whenIdle: (callback: () => void) => () => void
}

const timingFor = (speed: AnimationSpeed): Timing => TIMINGS[speed === 'fast' ? 'fast' : 'slow']
const gridRows = (table: Table) => 2 + Math.max(...table.players.map((p) => p.grid.extraRows.length))

export function usePresentation<T>(live: T | null, options: PresentationOptions<T>): Presentation<T> {
  const { speed, online } = options
  const optionsRef = useRef(options)
  optionsRef.current = options

  const [shown, setShown] = useState<T | null>(live)
  const [flights, setFlights] = useState<(Flight | Fade)[]>([])
  const snapRef = useRef(false)
  const heldRef = useRef<(Animation | undefined)[]>([])
  const stepRef = useRef<{ diff: TableDiff; plan: Plan; startedAt: number } | null>(null)
  const arrivalRef = useRef<(() => void) | null>(null)
  const queueRef = useRef<ShowQueue<T> | null>(null)

  const atOnce = (prev: T, next: T) => {
    const { toTable, me } = optionsRef.current
    const table = toTable(prev)
    return showsAtOnce(diffTables(table, toTable(next)), table.activeId, me)
  }

  queueRef.current ??= new ShowQueue<T>({
    canInterrupt: atOnce,
    begin: (prev, next, backlog) => {
      const { toTable, me, nameOf, speed: now } = optionsRef.current
      const [before, after] = [toTable(prev), toTable(next)]
      const diff = diffTables(before, after)
      const immediate = atOnce(prev, next)
      if (!immediate) diff.moves = diff.moves.filter(worthPlaying)
      const plan = planStep(diff, timingFor(now), { atOnce: immediate, me, backlog, gridRows: gridRows(after) })
      const started = diff.moves.flatMap((move, i) => {
        const label = labelOf(move, me, nameOf)
        return (move.kind === 'dismiss' ? buildFade(move, plan.flights[i], label, immediate) : buildFlight(move, plan.flights[i], label)) ?? []
      })
      if (started.length > 0) setFlights((flying) => [...flying, ...started])
      if (!immediate) {
        heldRef.current = [...diff.moves.map((move, i) => vacate(move, plan.flights[i])), ...fadeOutMarket(diff.marketLeft, plan.leave)]
      }
      stepRef.current = { diff, plan, startedAt: performance.now() }
      return plan
    },
    show: (next) => {
      const step = stepRef.current
      stepRef.current = null
      if (step) {
        const market = measureMarket()
        arrivalRef.current = () => playArrival(step.diff, step.plan, market, performance.now() - step.startedAt)
      } else {
        arrivalRef.current = null
        setFlights([])
      }
      setShown(next)
    },
  })
  const queue = queueRef.current

  // After the new state is in the page and before it is painted.
  useLayoutEffect(() => {
    heldRef.current.forEach((a) => a?.cancel())
    heldRef.current = []
    arrivalRef.current?.()
    arrivalRef.current = null
  }, [shown])

  useLayoutEffect(() => {
    if (!online) snapRef.current = true
  }, [online])

  useLayoutEffect(() => {
    if (live === null) {
      stepRef.current = null
      queue.jump(null)
      setShown(null)
      setFlights([])
      return
    }
    const last = queue.latest
    if (last === live && speed !== 'off') return
    const { toTable } = optionsRef.current
    const fresh = last === null || isNewGame(toTable(last), toTable(live))
    if (fresh || speed === 'off' || snapRef.current || document.hidden) {
      snapRef.current = false
      stepRef.current = null
      const deals = fresh && speed !== 'off' && !document.hidden
      queue.jump(live, deals ? dealTime(timingFor(speed), gridRows(toTable(live))) : 0)
    } else {
      queue.push(live)
    }
  }, [live, speed, queue])

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden || queue.latest === null) return
      stepRef.current = null
      queue.jump(queue.latest)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      queue.dispose()
    }
  }, [queue])

  const onFlightDone = useCallback((id: number) => setFlights((flying) => flying.filter((f) => f.id !== id)), [])
  const whenIdle = useCallback((callback: () => void) => queue.whenIdle(callback), [queue])

  const visible = live === null || speed === 'off' ? live : (shown ?? live)
  return { shown: visible, isCurrent: visible === live, flights, onFlightDone, whenIdle }
}
