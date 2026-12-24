import { useEffect, useRef, useState } from 'react'
import { activePlayerId } from '../../../packages/engine/match'
import type { Match } from '../../../packages/engine/state'
import type { MatchDifficulty } from '../../../packages/engine/ai'
import type { MatchClient } from './useMatch'
import type { MatchAiWorkerRequest, MatchAiWorkerResponse } from './ai/matchAiWorker'

export type BotSeat = { playerId: string; difficulty: MatchDifficulty }

// One captured bot decision, kept client-side (bot compute never
// leaves the browser — see the worker header comment) so "Copy full detail
// log" can explain WHY a bot took the action it did, not just narrate the
// result. Round is read off `match.match.shared.round` at the moment the
// decision was requested, matching how the rest of the log tags entries.
export type BotDecisionRecord = {
  round: number
  playerId: string
  difficulty: MatchDifficulty
  chosenAction: unknown
  candidates: { action: unknown; score: number }[]
  market: unknown
}

// Mirrors packages/engine/ai/matchAdapter.ts's legalCandidates just enough to
// answer "is it worth spawning a search right now" — the actual decision
// (including the exact same ordering: a seat's own simultaneous prompt
// before any turn-gated phase) is left entirely to chooseBestMatchAction
// inside the worker, which re-derives it from the authoritative Match. This
// is a cheap gate, not a second implementation of the engine's rules.
function isBotDecisionPending(match: Match, botSeatId: string): boolean {
  if (match.shared.phase === 'ended') return false
  const player = match.players.find((p) => p.playerId === botSeatId)
  if (player?.pendingPostFameChoice || player?.pendingOnHireChoice) return true
  if (match.shared.phase === 'gridReset' || match.shared.phase === 'market') {
    return activePlayerId(match) === botSeatId
  }
  return false
}

export type UseBotSeatsResult = {
  thinkingSeatId: string | null
  error: string | null
  decisions: BotDecisionRecord[]
}

// Wraps a useMatch() client with client-side compute for every bot seat in
// the room. Does nothing at all — no worker, no extra renders of consequence
// — when `bots` is empty, which is how plain multiplayer rooms (no bot
// seats) stay completely unaffected by this hook existing.
//
// Only one bot decision is ever driven at a time (same discipline the
// single-bot version had): each render picks the FIRST bot seat (in `bots`
// order) that currently has a pending decision, and re-scans after that
// move lands. Several bots never need to move simultaneously — the engine
// itself is turn-based/one-simultaneous-prompt-at-a-time — so this never
// starves a later bot, it only ever defers it by one render.
// Bounds the client-side decision history the same way useGame.ts/room.ts
// cap their log arrays — this is per-tab memory, not persisted.
const MAX_DECISION_RECORDS = 500

// The network answers in milliseconds, which would land a bot's whole turn as
// one unreadable blur. Hold each move back so a person can follow the table.
const MIN_THINK_MS = 700

export function useBotSeats(match: MatchClient, bots: BotSeat[]): UseBotSeatsResult {
  const [thinkingSeatId, setThinkingSeatId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [decisions, setDecisions] = useState<BotDecisionRecord[]>([])
  const workerRef = useRef<Worker | null>(null)
  const inFlightRef = useRef(false)
  const requestIdRef = useRef(0)

  const botsKey = bots.map((b) => `${b.playerId}:${b.difficulty}`).join(',')

  // One persistent worker per room, torn down on unmount or when the set of
  // bot seats changes (leaving a room, joining another) — never per-decision,
  // so a multi-turn game doesn't pay a worker spin-up cost on every bot move.
  useEffect(() => {
    if (bots.length === 0) return
    return () => {
      workerRef.current?.terminate()
      workerRef.current = null
      inFlightRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botsKey])

  useEffect(() => {
    if (bots.length === 0 || !match.match) return
    if (inFlightRef.current) return
    const pending = bots.find((b) => isBotDecisionPending(match.match!, b.playerId))
    if (!pending) return

    const requestMatch = match.match
    const requestId = ++requestIdRef.current
    let moveTimer: ReturnType<typeof setTimeout> | undefined
    inFlightRef.current = true
    setThinkingSeatId(pending.playerId)
    setError(null)

    if (!workerRef.current) {
      try {
        workerRef.current = new Worker(new URL('./ai/matchAiWorker.ts', import.meta.url), { type: 'module' })
      } catch (e) {
        inFlightRef.current = false
        setThinkingSeatId(null)
        setError(e instanceof Error ? e.message : String(e))
        return
      }
    }
    const worker = workerRef.current

    const startedAt = Date.now()
    const onMessage = (event: MessageEvent<MatchAiWorkerResponse>) => {
      if (event.data.requestId !== requestId) return // answers a position that has since changed
      worker.removeEventListener('message', onMessage)
      moveTimer = setTimeout(() => finish(event.data), Math.max(0, MIN_THINK_MS - (Date.now() - startedAt)))
    }
    const finish = (data: MatchAiWorkerResponse) => {
      inFlightRef.current = false
      setThinkingSeatId(null)
      if ('error' in data) {
        // Simplest acceptable fallback (see the plan this hook was built
        // from): surface it and stop. A stalled bot seat still has a live
        // socket, so the server's own disconnect-based turn timeout does NOT
        // apply here — this is a known gap, not an oversight, and inventing
        // a second recovery path client-side would be speculative.
        setError(data.error)
        return
      }
      const { action, candidates, market } = data
      setDecisions((prev) => {
        const next = [
          ...prev,
          {
            round: requestMatch.shared.round,
            playerId: pending.playerId,
            difficulty: pending.difficulty,
            chosenAction: action,
            candidates,
            market,
          },
        ]
        return next.length > MAX_DECISION_RECORDS ? next.slice(next.length - MAX_DECISION_RECORDS) : next
      })
      match.act(action, pending.playerId)
    }
    worker.addEventListener('message', onMessage)
    const request: MatchAiWorkerRequest = { match: requestMatch, botSeatId: pending.playerId, difficulty: pending.difficulty, requestId }
    worker.postMessage(request)

    // Runs when the match changes, including while this decision is still
    // pending (e.g. another seat answered a simultaneous prompt). Release the
    // in-flight lock so the next run can ask again about the new position —
    // leaving it held would stall the bot for good.
    return () => {
      worker.removeEventListener('message', onMessage)
      clearTimeout(moveTimer)
      if (requestIdRef.current === requestId) inFlightRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botsKey, match.match])

  return { thinkingSeatId, error, decisions }
}
