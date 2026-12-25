import type { CardId } from './cards/types'
import type { LogEvent, LogOutcome } from './logEvents'
import type { PlayerId } from './state'

// The log's summary view, grouped round -> player -> what they did.

export type SummaryLine = {
  round: number
  playerId?: PlayerId | null
  roundFame?: { playerId: PlayerId; fame: number }[]
  events?: LogEvent[]
}

export type SummaryRow =
  // `number` counts the actions that cost one of the turn's Market actions.
  | { kind: 'action'; number: number; verb: 'hire' | 'dismiss'; cardId: CardId; cost: number; outcomes: LogOutcome[] }
  | { kind: 'ability'; cardId: CardId; outcomes: LogOutcome[] }
  | { kind: 'bigButton'; use: 'market' | 'grid' | 'kept'; fameBefore?: number; fameAfter?: number }

export type PlayerSummary = {
  playerId: PlayerId
  fame: number | null
  bonus: number // the Critic's Choice share of `fame`, Final Flip only
  rows: SummaryRow[]
  // Why there is nothing (more) to list. null when the rows speak for themselves.
  note: 'passed' | 'broke' | 'skipped' | 'waiting' | null
}

export type TableMoment = Extract<LogEvent, { kind: 'criticsChoice' | 'endgame' | 'tiebreak' | 'winner' | 'soloResult' }> & {
  playerId: PlayerId | null
}

export type RoundSummary = {
  round: number
  final: boolean
  // The start of this round has no events: it was played before they existed,
  // or it scrolled off the capped log. What's listed may not be everything.
  partial: boolean
  players: PlayerSummary[]
  moments: TableMoment[]
}

type Turn = PlayerSummary & { actions: number; ended: 'done' | 'broke' | 'skipped' | null }

export function summarizeLog(lines: SummaryLine[]): RoundSummary[] {
  const byRound = new Map<number, SummaryLine[]>()
  for (const line of lines) {
    const group = byRound.get(line.round)
    if (group) group.push(line)
    else byRound.set(line.round, [line])
  }
  return [...byRound.entries()].sort(([a], [b]) => a - b).map(([round, group]) => summarizeRound(round, group))
}

function summarizeRound(round: number, lines: SummaryLine[]): RoundSummary {
  const start = lines.flatMap((l) => l.events ?? []).find((e) => e.kind === 'roundStart')
  const roundFame = lines.find((l) => l.roundFame)?.roundFame
  const turns = new Map<PlayerId, Turn>()
  const turnOf = (playerId: PlayerId): Turn => {
    let turn = turns.get(playerId)
    if (!turn) turns.set(playerId, (turn = { playerId, fame: null, bonus: 0, rows: [], note: null, actions: 0, ended: null }))
    return turn
  }
  for (const id of start?.order ?? roundFame?.map((r) => r.playerId) ?? []) turnOf(id)

  const moments: TableMoment[] = []
  for (const line of lines) {
    for (const event of line.events ?? []) apply(event, line.playerId ?? null, turnOf, moments)
  }
  for (const { playerId, fame } of roundFame ?? []) turnOf(playerId).fame ??= fame

  const final = start?.final ?? false
  const partial = !start
  const over = final || !!roundFame || moments.some((m) => m.kind === 'soloResult')
  return {
    round,
    final,
    partial,
    moments,
    players: [...turns.values()].map(({ actions, ended, ...player }) => {
      const didSomething = actions > 0 || player.rows.some((r) => r.kind === 'bigButton')
      let note: PlayerSummary['note'] = null
      if (ended === 'skipped') note = 'skipped'
      else if (!didSomething && !partial) {
        if (ended) note = ended === 'broke' ? 'broke' : 'passed'
        else if (!over) note = 'waiting'
      }
      return { ...player, note }
    }),
  }
}

function apply(event: LogEvent, playerId: PlayerId | null, turnOf: (id: PlayerId) => Turn, moments: TableMoment[]): void {
  switch (event.kind) {
    case 'endgame':
      moments.unshift({ ...event, playerId }) // reads better before the Critic's Choice it leads to
      return
    case 'criticsChoice':
    case 'tiebreak':
    case 'winner':
    case 'soloResult':
      moments.push({ ...event, playerId })
      return
  }
  if (playerId === null) return
  const turn = turnOf(playerId)
  switch (event.kind) {
    case 'fame':
      turn.fame = event.fame
      return
    case 'finalScore':
      turn.fame = event.fame
      turn.bonus = event.bonus
      return
    case 'hire':
    case 'dismiss':
      turn.actions++
      turn.rows.push({ kind: 'action', number: turn.actions, verb: event.kind, cardId: event.cardId, cost: event.cost, outcomes: event.outcomes ?? [] })
      return
    case 'ability': {
      // The Pig's deck is picked as a second step of the same hire or dismiss.
      const last = turn.rows.at(-1)
      if (last?.kind === 'action' && last.cardId === event.cardId && event.outcomes.every((o) => o.kind === 'placedInDeck')) {
        last.outcomes = [...last.outcomes, ...event.outcomes]
      } else {
        turn.rows.push({ kind: 'ability', cardId: event.cardId, outcomes: event.outcomes })
      }
      return
    }
    case 'bigButton':
      turn.rows.push(event)
      return
    case 'turnEnd':
      if (turn.ended !== 'skipped') turn.ended = event.reason
      return
  }
}
