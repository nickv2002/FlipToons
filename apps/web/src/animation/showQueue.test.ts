import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { MAX_BACKLOG, ShowQueue } from './showQueue'

function setup(before = 100, after = 50, canInterrupt = false) {
  const shown: number[] = []
  const backlogs: number[] = []
  const queue = new ShowQueue<number>({
    begin: (_prev, _next, backlog) => {
      backlogs.push(backlog)
      return { before, after }
    },
    show: (n) => shown.push(n),
    canInterrupt: () => canInterrupt,
  })
  return { queue, shown, backlogs }
}

describe('ShowQueue', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  test('the first state shows at once, later ones wait for the move before them', () => {
    const { queue, shown, backlogs } = setup()
    queue.push(1)
    expect(shown).toEqual([1])
    queue.push(2)
    queue.push(3)
    expect(shown).toEqual([1])
    expect(queue.latest).toBe(3)
    jest.advanceTimersByTime(100)
    expect(shown).toEqual([1, 2])
    jest.advanceTimersByTime(149)
    expect(shown).toEqual([1, 2])
    jest.advanceTimersByTime(1)
    expect(shown).toEqual([1, 2, 3])
    expect(backlogs).toEqual([0, 0])
  })

  test('says how many states are waiting, so steps can hurry', () => {
    const { queue, backlogs } = setup()
    for (const n of [1, 2, 3, 4]) queue.push(n)
    jest.advanceTimersByTime(1000)
    expect(backlogs).toEqual([0, 1, 0])
  })

  test('a long backlog jumps to the latest state', () => {
    const { queue, shown } = setup()
    for (let n = 1; n <= MAX_BACKLOG + 3; n++) queue.push(n)
    expect(shown).toEqual([1, MAX_BACKLOG + 3])
    jest.advanceTimersByTime(1000)
    expect(shown).toEqual([1, MAX_BACKLOG + 3])
  })

  test('jump drops the move being played', () => {
    const { queue, shown } = setup()
    queue.push(1)
    queue.push(2)
    queue.jump(9)
    jest.advanceTimersByTime(1000)
    expect(shown).toEqual([1, 9])
  })

  test('a jump can rest before the next state, and is not idle meanwhile', () => {
    const { queue, shown } = setup()
    let idle = false
    queue.jump(1, 300)
    queue.whenIdle(() => (idle = true))
    jest.advanceTimersByTime(299)
    expect({ shown, idle }).toEqual({ shown: [1], idle: false })
    jest.advanceTimersByTime(1)
    expect(idle).toBe(true)
  })

  test('whenIdle waits for the move and the rest after it, and can be cancelled', () => {
    const { queue } = setup()
    const calls: string[] = []
    queue.push(1)
    queue.whenIdle(() => calls.push('straight away'))
    queue.push(2)
    queue.whenIdle(() => calls.push('after'))
    queue.whenIdle(() => calls.push('cancelled'))()
    jest.advanceTimersByTime(149)
    expect(calls).toEqual(['straight away'])
    jest.advanceTimersByTime(1)
    expect(calls).toEqual(['straight away', 'after'])
  })

  test('a step that shows at once cuts the rest short', () => {
    const { queue, shown } = setup(0, 500, true)
    queue.push(1)
    queue.push(2)
    queue.push(3)
    expect(shown).toEqual([1, 2, 3])
  })
})
