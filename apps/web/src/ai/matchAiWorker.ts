// Browser Web Worker running the bots off the main thread, so a bot's turn
// doesn't freeze the UI. Matches are played by the value network
// (packages/engine/ai/valueNet.ts), which answers in milliseconds. The Monte
// Carlo search described below only steps in on the production site, if the
// network's weights can't be downloaded (SEARCH_FALLBACK). Vite ships this natively via
// `new Worker(new URL('./matchAiWorker.ts', import.meta.url), { type:
// 'module' })` — no bundler config needed (Vite 6). Same idea as
// packages/engine/ai/bench-match-worker.ts (a Bun worker for the offline
// benchmark); this is the browser counterpart, spawned per-tab instead of
// pooled.
//
// Also the orchestrator for a SECOND pool of workers (matchAiCandidateWorker.ts)
// that scores a hard/extreme-difficulty market decision's candidates in
// parallel instead of sequentially — see
// .claude/scratch/parallel-monte-carlo-ai-plan.md. Easy/normal difficulty and
// single-candidate decisions stay on the original, unchanged
// chooseBestMatchAction call: they're already sub-second, so paying
// worker-spawn overhead for them would be a net loss. Nesting a worker pool
// inside a worker is supported by browsers (this file already runs inside
// its own dedicated Worker spawned by useBotSeats.ts).
import type { Market } from '../../../../packages/engine/market'
import type { Match, PlayerId } from '../../../../packages/engine/state'
import type { MatchAction } from '../../../../packages/engine/matchActions'
import { evaluateMatchCandidates, prepareMatchDecision, scoreMatchWithNet, supportsValueNet } from '../../../../packages/engine/ai'
import type { MatchDifficulty } from '../../../../packages/engine/ai'
import type { CandidateWorkerRequest, CandidateWorkerResponse } from './matchAiCandidateWorker'

export type MatchAiWorkerRequest = { match: Match; botSeatId: PlayerId; difficulty: MatchDifficulty; requestId: number }
// `requestId` is echoed back so useBotSeats.ts can drop an answer to a
// position the table has since moved on from.
//
// `candidates` is every legal action this decision considered, with its
// estimated chance of winning — otherwise this scoring is computed once per
// bot turn and thrown away, leaving no way to tell whether a bot's move was
// actually the top-scored one or (per evaluateCandidates' tie-break) a
// near-tie. `market` is the slot/price state the bot was actually choosing
// against (from prepareMatchDecision's fast-forwarded `at`, not the raw
// request — a decision can be fast-forwarded past a simultaneous prompt
// first). Surfaced so useBotSeats.ts can attach both to the detail log.
export type MatchAiWorkerResponse = { action: MatchAction; candidates: { action: MatchAction; score: number }[]; market: Market; requestId: number } | { error: string; requestId: number }

// apps/web's tsconfig carries the "DOM" lib (for the rest of the app), which
// is incompatible with "WebWorker" in the same program — so, same workaround
// as bench-match-worker.ts, the worker globals used here are declared locally
// rather than pulling in webworker lib repo-wide.
declare const self: {
  onmessage: ((event: { data: MatchAiWorkerRequest }) => void) | null
  postMessage: (data: MatchAiWorkerResponse) => void
}

// TUNE ME — measured slow path (see plan doc): hard/extreme decisions with
// >3 legal candidates commonly ran 2-7s sequentially in a live-shaped match.
// Below this, fall back to the existing single-shot call so easy/normal
// difficulty never pays worker-spawn overhead for no benefit.
const PARALLEL_DIFFICULTIES = new Set<MatchDifficulty>(['hard', 'extreme'])
const PARALLEL_CANDIDATE_THRESHOLD = 3

// TUNE ME — conservative cap; this runs on a player's own device, not a
// benchmarking machine. navigator.hardwareConcurrency handles low-core
// devices automatically, this just prevents pathological over-spawning on a
// high-core-count one for a modest candidate count.
const MAX_POOL_SIZE = 8

function scoreOneCandidate(request: CandidateWorkerRequest): Promise<number> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./matchAiCandidateWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<CandidateWorkerResponse>) => {
      worker.terminate()
      if ('error' in event.data) reject(new Error(event.data.error))
      else resolve(event.data.score)
    }
    worker.onerror = (err) => {
      worker.terminate()
      reject(err)
    }
    worker.postMessage(request)
  })
}

// Pool-of-sub-workers dispatch queue, mirroring packages/engine/ai/bench-ab-pool.ts's
// Bun worker pool shape (one worker per pool slot, refilled from a queue as
// each finishes) — reused rather than reinvented. Spawned fresh for this ONE
// decision and every sub-worker terminates once its single candidate is
// scored (scoreOneCandidate above), rather than a persistent pool: simpler
// lifecycle, no cross-decision/cross-render worker state to manage, and the
// gate above ensures this only runs when the decision is already expensive
// enough to be worth the spawn cost.
async function scoreCandidatesInParallel(at: Match, botSeatId: PlayerId, candidates: MatchAction[], opts: { difficulty: MatchDifficulty }): Promise<number[]> {
  const poolSize = Math.min(navigator.hardwareConcurrency || 4, MAX_POOL_SIZE, candidates.length)
  const scores = Array.from<number>({ length: candidates.length })
  let nextIndex = 0

  async function runSlot(): Promise<void> {
    for (;;) {
      const i = nextIndex++
      if (i >= candidates.length) return
      // Distinct per-candidate seed: index folded in via a large odd
      // multiplier so concurrently-dispatched candidates (same Date.now()
      // millisecond) never share an RNG stream, keeping each candidate's
      // Monte Carlo sample independent.
      const seed = (Date.now() ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0
      scores[i] = await scoreOneCandidate({ at, botSeatId, action: candidates[i]!, opts, seed })
    }
  }

  await Promise.all(Array.from({ length: poolSize }, runSlot))
  return scores
}

// Beta and local dev play the network or show an error, so a game there is
// never quietly played by the old bot.
const SEARCH_FALLBACK = location.hostname === 'fliptoons.win'

type Decision = { action: MatchAction; candidates: { action: MatchAction; score: number }[]; market: Market }

async function chooseWithNet(match: Match, botSeatId: PlayerId, difficulty: MatchDifficulty): Promise<Decision> {
  const { at } = prepareMatchDecision(match, botSeatId)
  const candidates = await scoreMatchWithNet(at, botSeatId, difficulty)
  if (candidates.length === 0) throw new Error(`matchAiWorker: ${botSeatId} has no legal decision right now (phase: ${at.shared.phase})`)
  return { action: candidates[0]!.action, candidates, market: at.shared.market }
}

async function chooseBestMatchActionParallel(match: Match, botSeatId: PlayerId, difficulty: MatchDifficulty): Promise<Decision> {
  const { at, candidates } = prepareMatchDecision(match, botSeatId)
  const market = at.shared.market
  if (candidates.length === 0) {
    // Preserve the existing error path: evaluateMatchCandidates throws here too.
    const scored = evaluateMatchCandidates(match, botSeatId, { difficulty })
    return { action: scored[0]!.action, candidates: scored, market }
  }
  // A single legal candidate needs no scoring — nothing to compare it against.
  if (candidates.length === 1) return { action: candidates[0]!, candidates: [{ action: candidates[0]!, score: NaN }], market }

  if (!PARALLEL_DIFFICULTIES.has(difficulty) || candidates.length <= PARALLEL_CANDIDATE_THRESHOLD) {
    const scored = evaluateMatchCandidates(match, botSeatId, { difficulty })
    return { action: scored[0]!.action, candidates: scored, market }
  }

  const scores = await scoreCandidatesInParallel(at, botSeatId, candidates, { difficulty })
  const scoredCandidates = candidates.map((action, i) => ({ action, score: scores[i]! }))

  // Same tie-break as core.ts's evaluateCandidates: first candidate (in
  // legalCandidates order) to reach the max score wins ties, regardless of
  // which sub-worker happened to respond last — strict `>`, not `>=`.
  let bestIndex = 0
  let bestScore = -Infinity
  for (let i = 0; i < scores.length; i++) {
    if (scores[i]! > bestScore) {
      bestScore = scores[i]!
      bestIndex = i
    }
  }
  return { action: candidates[bestIndex]!, candidates: scoredCandidates, market }
}

self.onmessage = (event) => {
  const { match, botSeatId, difficulty, requestId } = event.data
  const search = () => chooseBestMatchActionParallel(match, botSeatId, difficulty)
  // The network's weights are a separate download. In production, a slower bot
  // beats a stalled table if that fails.
  const decision = supportsValueNet(match)
    ? chooseWithNet(match, botSeatId, difficulty).catch((e) => {
        if (!SEARCH_FALLBACK) throw e
        console.warn('Bot network unavailable, using search instead:', e)
        return search()
      })
    : search()
  decision.then((d) => self.postMessage({ ...d, requestId })).catch((e) => self.postMessage({ error: String(e), requestId }))
}
