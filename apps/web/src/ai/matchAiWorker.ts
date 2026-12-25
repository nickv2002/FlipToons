// Browser Web Worker running the bots off the main thread, so a bot's turn
// doesn't freeze the UI. Every match is played by the value network
// (packages/engine/ai/valueNet.ts). If its weights can't be downloaded the
// answer is an error, which useBotSeats.ts retries and then shows. Vite ships
// this natively via `new Worker(new URL('./matchAiWorker.ts', import.meta.url),
// { type: 'module' })`, with no bundler config needed.
import type { Market } from '../../../../packages/engine/market'
import type { Match, PlayerId } from '../../../../packages/engine/state'
import type { MatchAction } from '../../../../packages/engine/matchActions'
import { prepareMatchDecision, scoreMatchWithNet } from '../../../../packages/engine/ai'
import type { MatchDifficulty } from '../../../../packages/engine/ai'

export type MatchAiWorkerRequest = { match: Match; botSeatId: PlayerId; difficulty: MatchDifficulty; requestId: number }
// `requestId` is echoed back so useBotSeats.ts can drop an answer to a
// position the table has since moved on from.
//
// `candidates` is every legal action this decision considered, with its
// estimated chance of winning — otherwise this scoring is computed once per
// bot turn and thrown away, leaving no way to tell whether a bot's move was
// a clear favorite or a near-tie. `market` is the slot/price state the bot was actually choosing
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

type Decision = { action: MatchAction; candidates: { action: MatchAction; score: number }[]; market: Market }

async function decide(match: Match, botSeatId: PlayerId, difficulty: MatchDifficulty): Promise<Decision> {
  const { at } = prepareMatchDecision(match, botSeatId)
  const candidates = await scoreMatchWithNet(at, botSeatId, difficulty)
  if (candidates.length === 0) throw new Error(`matchAiWorker: ${botSeatId} has no legal decision right now (phase: ${at.shared.phase})`)
  return { action: candidates[0]!.action, candidates, market: at.shared.market }
}

self.onmessage = (event) => {
  const { match, botSeatId, difficulty, requestId } = event.data
  decide(match, botSeatId, difficulty)
    .then((d) => self.postMessage({ ...d, requestId }))
    .catch((e) => self.postMessage({ error: String(e), requestId }))
}
