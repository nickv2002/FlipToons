// Pits one bot (A) against a table of another (B) and reports A's win rate.
// Every deal is played once per seat, with A moving round the table, so
// neither turn order nor lucky deals favour a side.
//
//   bun run packages/engine/ai/bench-value-net.ts <A> <B> <deals> [seasons] [seats] [workers] [firstSeed] [off|grid|market]
//   bun run packages/engine/ai/bench-value-net.ts net-extreme mc-extreme 24 1,2 2
//
// Bots: net-<difficulty>, mc-<difficulty>, fair-<difficulty> (mc without
// seeing the real upcoming cards), or net:<noise>x<samples>[x<lookahead>].
// Pass a different firstSeed to add fresh deals to an earlier run.
// An even match scores 1/seats: 50% at 2, 33% at 3, 25% at 4.
import type { Season } from '../cards/types'
import type { ResetEffect } from '../state'
import type { ValueNetBenchResult, ValueNetBenchTask } from './bench-value-net-worker'

const [a = 'net-extreme', b = 'mc-extreme', dealsArg = '24', seasonsArg = '1,2,both', seatsArg = '2', workersArg = '12', firstSeedArg = '500', buttonArg = 'off'] = process.argv.slice(2)

const seasons = seasonsArg.split(',').map((s): Season => (s === 'both' ? 'both' : (Number(s) as 1 | 2)))
const groups = seasons.flatMap((season) => seatsArg.split(',').map((seats) => ({ season, seats: Number(seats), results: [] as ValueNetBenchResult[] })))
const queue = groups.flatMap((group) =>
  Array.from({ length: Number(dealsArg) * group.seats }, (_, i) => {
    const task: ValueNetBenchTask = { seed: Number(firstSeedArg) + Math.floor(i / group.seats), season: group.season, seats: group.seats, a, b, seatOfA: i % group.seats, bigButton: buttonArg === 'off' ? null : (buttonArg as ResetEffect) }
    return { group, task }
  }),
)

await Promise.all(
  Array.from({ length: Number(workersArg) }, async () => {
    const worker = new Worker(new URL('./bench-value-net-worker.ts', import.meta.url).href)
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { group, task } = next
      group.results.push(
        await new Promise<ValueNetBenchResult>((resolve, reject) => {
          worker.onmessage = (event: MessageEvent<ValueNetBenchResult>) => resolve(event.data)
          worker.onerror = reject
          worker.postMessage(task)
        }),
      )
    }
    worker.terminate()
  }),
)

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)
for (const { season, seats, results } of groups) {
  const scores = results.map((r) => r.score).filter((s) => s !== null)
  const rate = sum(scores) / scores.length
  const margin = 1.96 * Math.sqrt((rate * (1 - rate)) / scores.length)
  const perDecision = (ms: number[], decisions: number[]) => (sum(ms) / Math.max(1, sum(decisions))).toFixed(1)
  console.log(
    `season ${season}, ${seats} seats${buttonArg === 'off' ? '' : `, ${buttonArg} button`}: ${a} wins ${(rate * 100).toFixed(1)}% ±${(margin * 100).toFixed(1)} vs ${b} (even: ${(100 / seats).toFixed(0)}%, ${scores.length} games, ` +
      `${results.length - scores.length} unfinished, ms/decision ${perDecision(results.map((r) => r.msA), results.map((r) => r.decisionsA))} vs ${perDecision(results.map((r) => r.msB), results.map((r) => r.decisionsB))})`,
  )
}
process.exit(0)
