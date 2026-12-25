// Trains one value network (valueNet.ts) by self-play and writes its weights
// file. One network per season choice and player count.
//
//   bun run packages/engine/ai/train-value-net.ts <1|2|both> <2|3|4> [games] [workers] [button]
//
// Ordinary networks start from random weights. With 'button' it trains the Big
// Button one instead (both reset effects, half the games each), starting from
// the finished ordinary network, which must exist already.
//
// Each round, every worker plays games using the current weights; the
// positions come back labelled with TD(lambda) targets (the final result,
// blended with what the network thought of later positions) and are used for
// one shuffled pass of gradient descent. Deterministic for a given worker count.
import type { Season } from '../cards/types'
import { makeRng, shuffle } from '../rng'
import type { Rng } from '../rng'
import type { SelfPlayResult, SelfPlayTask } from './train-value-net-worker'
import { encodeWeights, HIDDEN, inputCount, loadWeights, predict, weightCount } from './valueNet'
import type { Features } from './valueNet'

const [seasonArg, seatsArg, gamesArg, workersArg, buttonArg] = process.argv.slice(2)
const season: Season = seasonArg === 'both' ? 'both' : (Number(seasonArg) as 1 | 2)
const seats = Number(seatsArg)
const totalGames = Number(gamesArg ?? 200_000)
const workerCount = Number(workersArg ?? 8)
const bigButton = buttonArg === 'button'
if (!['1', '2', 'both'].includes(seasonArg ?? '') || ![2, 3, 4].includes(seats)) throw new Error('usage: train-value-net.ts <1|2|both> <2|3|4> [games] [workers] [button]')

const GAMES_PER_WORKER = 25
const LAMBDA = 0.8

const inputs = inputCount(seats, bigButton)

function initialWeights(rng: Rng): Float32Array {
  const weights = new Float32Array(weightCount(seats, bigButton))
  const biases = inputs * HIDDEN
  for (let i = 0; i < biases; i++) weights[i] = (rng() - 0.5) * 0.2
  for (let i = biases + HIDDEN; i < weights.length - 1; i++) weights[i] = (rng() - 0.5) * 0.5
  return weights
}

// The Big Button inputs come last and start at zero, i.e. ignored.
async function fromOrdinaryNetwork(): Promise<Float32Array> {
  const ordinary = await loadWeights(season, seats)
  const split = inputCount(seats) * HIDDEN
  const weights = new Float32Array(weightCount(seats, true))
  weights.set(ordinary.subarray(0, split))
  weights.set(ordinary.subarray(split), inputs * HIDDEN)
  return weights
}

const hidden = new Float32Array(HIDDEN)
function learn(weights: Float32Array, { index, value }: Features, target: number, rate: number): number {
  const error = predict(weights, { index, value }, hidden) - target
  const biases = inputs * HIDDEN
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
const weights = bigButton ? await fromOrdinaryNetwork() : initialWeights(rng)
const everSeen = new Uint8Array(inputs)
const pool = Array.from({ length: workerCount }, () => new Worker(new URL('./train-value-net-worker.ts', import.meta.url).href))
const play = (worker: Worker, task: SelfPlayTask) =>
  new Promise<SelfPlayResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<SelfPlayResult>) => resolve(event.data)
    worker.onerror = reject
    worker.postMessage(task)
  })

let seed = 1_000_000
let nextReport = 0
const startedAt = Date.now()
for (let played = 0; played < totalGames; played += workerCount * GAMES_PER_WORKER) {
  const remaining = 1 - played / totalGames
  const rate = 0.001 + 0.02 * remaining
  const explore = 0.01 + 0.1 * remaining
  const batches = await Promise.all(
    pool.map((worker) => play(worker, { weights, season, seats, explore, lambda: LAMBDA, bigButton, seeds: Array.from({ length: GAMES_PER_WORKER }, () => seed++) })),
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
    console.log(`${seasonArg}-p${seats}${bigButton ? '-button' : ''}: ${played} games, error ${(squaredError / samples.length).toFixed(4)}, unfinished ${unfinished}, ${((Date.now() - startedAt) / 1000).toFixed(0)}s`)
  }
}

// Inputs this season never uses (the other season's cards) still hold their
// random starting values. Zero them so the file compresses.
for (let i = 0; i < inputs; i++) if (!everSeen[i]) weights.fill(0, i * HIDDEN, (i + 1) * HIDDEN)

const file = new URL(`./weights/${season === 'both' ? 'both' : `s${season}`}-p${seats}${bigButton ? '-button' : ''}.bin`, import.meta.url)
await Bun.write(file, encodeWeights(weights))
console.log(`wrote ${file.pathname} after ${((Date.now() - startedAt) / 1000).toFixed(0)}s`)
process.exit(0)
