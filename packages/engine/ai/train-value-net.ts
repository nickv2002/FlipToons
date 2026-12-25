// Trains the match bot's network (valueNet.ts) by self-play and writes its
// weights file. Games cover every table size, season choice and Big Button
// setting.
//
//   bun run packages/engine/ai/train-value-net.ts <games> [workers] [continue] [first seed]
//
// Starts from random weights, or with 'continue' from the shipped file, at a
// lower learning rate. Give a 'continue' run a first seed no earlier run used.
//
// Each round, every worker plays games using the current weights; the
// positions come back labelled with TD(lambda) targets (the final result,
// blended with what the network thought of later positions) and are used for
// one shuffled pass of gradient descent. Deterministic for a given worker count.
import { makeRng, shuffle } from '../rng'
import type { Rng } from '../rng'
import type { SelfPlayResult, SelfPlayTask } from './train-value-net-worker'
import { encodeWeights, HIDDEN, INPUTS, loadWeights, predict, WEIGHTS } from './valueNet'
import type { Features } from './valueNet'

const [gamesArg, workersArg, modeArg, seedArg] = process.argv.slice(2)
const totalGames = Number(gamesArg)
const workerCount = Number(workersArg ?? 6)
const resume = modeArg === 'continue'
if (!(totalGames > 0) || !(workerCount > 0)) throw new Error('usage: train-value-net.ts <games> [workers] [continue] [first seed]')

const GAMES_PER_WORKER = 25
const LAMBDA = 0.8

function initialWeights(rng: Rng): Float32Array {
  const weights = new Float32Array(WEIGHTS)
  const biases = INPUTS * HIDDEN
  for (let i = 0; i < biases; i++) weights[i] = (rng() - 0.5) * 0.2
  for (let i = biases + HIDDEN; i < weights.length - 1; i++) weights[i] = (rng() - 0.5) * 0.5
  return weights
}

const hidden = new Float32Array(HIDDEN)
function learn(weights: Float32Array, { index, value }: Features, target: number, rate: number): number {
  const error = predict(weights, { index, value }, hidden) - target
  const biases = INPUTS * HIDDEN
  const outputs = biases + HIDDEN
  for (let h = 0; h < HIDDEN; h++) {
    const gradient = error * weights[outputs + h]! * (1 - hidden[h]! * hidden[h]!)
    weights[outputs + h]! -= rate * error * hidden[h]!
    weights[biases + h]! -= rate * gradient
    for (let k = 0; k < index.length; k++) weights[index[k]! * HIDDEN + h]! -= rate * gradient * value[k]!
  }
  weights[weights.length - 1]! -= rate * error
  return error * error
}

const rng = makeRng(7)
const weights = resume ? await loadWeights() : initialWeights(rng)
const everSeen = new Uint8Array(INPUTS)
const pool = Array.from({ length: workerCount }, () => new Worker(new URL('./train-value-net-worker.ts', import.meta.url).href))
const play = (worker: Worker, task: SelfPlayTask) =>
  new Promise<SelfPlayResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<SelfPlayResult>) => resolve(event.data)
    worker.onerror = reject
    worker.postMessage(task)
  })

let seed = Number(seedArg ?? 1_000_000)
let nextReport = 0
const startedAt = Date.now()
for (let played = 0; played < totalGames; played += workerCount * GAMES_PER_WORKER) {
  const remaining = 1 - played / totalGames
  const rate = resume ? 0.0005 + 0.01 * remaining : 0.001 + 0.02 * remaining
  const explore = 0.01 + (resume ? 0.05 : 0.1) * remaining
  const batches = await Promise.all(
    pool.map((worker) => play(worker, { weights, explore, lambda: LAMBDA, seeds: Array.from({ length: GAMES_PER_WORKER }, () => seed++) })),
  )
  const samples = shuffle(batches.flatMap((b) => b.samples), rng)
  let squaredError = 0
  for (const { features, target } of samples) {
    squaredError += learn(weights, features, target, rate)
    for (const i of features.index) everSeen[i] = 1
  }
  if (played >= nextReport) {
    nextReport += totalGames / 20
    const unfinished = workerCount * GAMES_PER_WORKER - batches.reduce((n, b) => n + b.ended, 0)
    console.log(`${played} games, error ${(squaredError / samples.length).toFixed(4)}, unfinished ${unfinished}, ${((Date.now() - startedAt) / 1000).toFixed(0)}s`)
  }
}

// Inputs no game ever used still hold their random starting values. Zero them.
for (let i = 0; i < INPUTS; i++) if (!everSeen[i]) weights.fill(0, i * HIDDEN, (i + 1) * HIDDEN)

const file = new URL('./weights/match-bot.bin', import.meta.url)
await Bun.write(file, encodeWeights(weights))
console.log(`wrote ${file.pathname} after ${((Date.now() - startedAt) / 1000).toFixed(0)}s`)
process.exit(0)
