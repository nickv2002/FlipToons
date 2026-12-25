// Public surface of the AI. Two bots live here:
//   - the value network (valueNet.ts) plays every match: scoreMatchWithNet below.
//   - the Monte Carlo search (core.ts, over matchAdapter.ts) is a benchmark,
//     and production's fallback if the network's weights can't be downloaded.
// Solo has no bot: it's one player against the deck running out.
import type { MatchAction } from '../matchActions'
import { makeRng } from '../rng'
import type { Match, PlayerId } from '../state'
import { chooseBestAction, evaluateAction, evaluateCandidates } from './core'
import type { AiOptions, ScoredAction } from './core'
import { buildMatchAdapter, advanceToBotDecision } from './matchAdapter'
import { loadWeights, playOut, scoreWithNet, seasonOf, supportsValueNet } from './valueNet'
import type { NetOptions } from './valueNet'

export type { AiOptions, ScoredAction }
export { supportsValueNet }
export type MatchDifficulty = 'easy' | 'normal' | 'hard' | 'extreme'

// Every difficulty is the same network. Easier ones misjudge positions by a
// random amount, which is also how Race for the Galaxy does it. Easy and
// normal are set to play about as well as the Monte Carlo bot did at the same
// level; hard sits between normal and full strength. Small steps matter here:
// see VALUE-NET.md before changing these.
export const NET_DIFFICULTY: Record<MatchDifficulty, Omit<NetOptions, 'rng'>> = {
  easy: { noise: 0.55 },
  normal: { noise: 0.35 },
  hard: { noise: 0.15 },
  extreme: { samples: 8, lookahead: 2 },
}

// The time fits inside the pause a bot makes before every move anyway
// (useBotSeats.ts's MIN_THINK_MS).
export const EXTREME_PLAYOUTS = { playouts: 100, budgetMs: 550 }

// `at` must already be at a real decision for the bot (prepareMatchDecision).
export async function scoreMatchWithNet(at: Match, botSeatId: PlayerId, difficulty: MatchDifficulty): Promise<ScoredAction<MatchAction>[]> {
  const weights = await loadWeights(seasonOf(at), at.players.length, at.shared.resetEffect !== null)
  const rng = makeRng(Date.now() >>> 0)
  const ranked = scoreWithNet(weights, at, botSeatId, { rng, ...NET_DIFFICULTY[difficulty] })
  return difficulty === 'extreme' ? playOut(weights, at, botSeatId, ranked, { rng, ...EXTREME_PLAYOUTS }) : ranked
}

// Interactive tuning for the Monte Carlo search, distinct from core.ts's batch-benchmark defaults
// (DEFAULT_SIMULATIONS/DEFAULT_MAX_STEPS_PER_PLAYOUT/DEFAULT_MAX_WALL_CLOCK_MS
// — ~150x150 over up to 5 minutes) — those were tuned against an offline
// win-rate sweep, not a player waiting on a bot's turn at a live table. A
// few seconds is the budget a caller (a future server-side bot seat) should
// actually be spending per DECISION, not per game.
export const INTERACTIVE_MAX_WALL_CLOCK_MS: Record<MatchDifficulty, number> = {
  easy: 800,
  normal: 2000,
  hard: 4000,
  extreme: 7000,
}
export const INTERACTIVE_SIMULATIONS: Record<MatchDifficulty, number> = {
  easy: 12,
  normal: 40,
  hard: 90,
  extreme: 150,
}
const INTERACTIVE_MAX_STEPS_PER_PLAYOUT: Record<MatchDifficulty, number> = {
  easy: 40,
  normal: 60,
  hard: 90,
  extreme: 120,
}

function interactiveOptsFor(difficulty: MatchDifficulty): AiOptions {
  return {
    simulations: INTERACTIVE_SIMULATIONS[difficulty],
    maxStepsPerPlayout: INTERACTIVE_MAX_STEPS_PER_PLAYOUT[difficulty],
  }
}

export type MatchAiOptions = AiOptions & { difficulty?: MatchDifficulty }

function resolveMatchOpts(opts: MatchAiOptions): AiOptions {
  const { difficulty, ...rest } = opts
  return { ...interactiveOptsFor(difficulty ?? 'normal'), ...rest }
}

export function evaluateMatchAction(match: Match, botSeatId: PlayerId, action: MatchAction, opts: MatchAiOptions = {}): number {
  const adapter = buildMatchAdapter(botSeatId)
  return evaluateAction(adapter, advanceToBotDecision(match, botSeatId), action, resolveMatchOpts(opts))
}

export function evaluateMatchCandidates(match: Match, botSeatId: PlayerId, opts: MatchAiOptions = {}): ScoredAction<MatchAction>[] {
  const adapter = buildMatchAdapter(botSeatId)
  const at = advanceToBotDecision(match, botSeatId)
  if (adapter.legalCandidates(at).length === 0) {
    throw new Error(`ai/index.ts: evaluateMatchCandidates — ${botSeatId} has no legal decision right now (phase: ${at.shared.phase})`)
  }
  return evaluateCandidates(adapter, at, resolveMatchOpts(opts))
}

export function chooseBestMatchAction(match: Match, botSeatId: PlayerId, opts: MatchAiOptions = {}): MatchAction {
  const adapter = buildMatchAdapter(botSeatId)
  const at = advanceToBotDecision(match, botSeatId)
  return chooseBestAction(adapter, at, resolveMatchOpts(opts))
}

// Enumerates a bot decision WITHOUT scoring it — the fast-forwarded match
// state (`at`) plus its legal candidates, both cheap (`advanceToBotDecision`/
// `legalCandidates` do no simulation). Exists so a parallel orchestrator
// (apps/web's matchAiWorker.ts) can fast-forward ONCE and hand `at` directly
// to per-candidate sub-workers via evaluateAction, instead of each one
// re-deriving it from `match` through evaluateMatchAction.
export function prepareMatchDecision(match: Match, botSeatId: PlayerId): { at: Match; candidates: MatchAction[] } {
  const adapter = buildMatchAdapter(botSeatId)
  const at = advanceToBotDecision(match, botSeatId)
  return { at, candidates: adapter.legalCandidates(at) }
}

// Scores one candidate against an ALREADY-fast-forwarded match state (from
// prepareMatchDecision's `at`) — unlike evaluateMatchAction, this does not
// call advanceToBotDecision itself. Used by the per-candidate sub-workers so
// the fast-forward happens once per decision, not once per candidate.
export function evaluateMatchActionAt(at: Match, botSeatId: PlayerId, action: MatchAction, opts: MatchAiOptions = {}): number {
  const adapter = buildMatchAdapter(botSeatId)
  return evaluateAction(adapter, at, action, resolveMatchOpts(opts))
}
