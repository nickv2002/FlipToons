import { expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { hostRoom, joinRoom, openPlayer, playToEnd, seedSettings } from './helpers'
import type { Player } from './helpers'

// Everything that only happens with card animations on. The other specs run
// with them off (helpers.ts's seedSettings).

declare global {
  interface Window {
    seen: { label: string; round: string; turn: string; deck: string; x: number; y: number }[]
  }
}

async function startWithBots(browser: Browser, speed: 'slow' | 'fast', bots: number, opts: Parameters<typeof hostRoom>[1] = {}): Promise<Player> {
  const human = await openPlayer(browser, 'Ana', speed)
  await hostRoom(human, { season: 1, threshold: '30', ...opts })
  for (let i = 0; i < bots; i++) {
    await human.page.getByTestId('add-bot').click()
    await expect(human.page.getByTestId('seat-list').locator('li')).toHaveCount(i + 2)
  }
  await watchFlights(human.page)
  await human.page.getByTestId('start-game').click()
  await expect(human.page.getByTestId('opponent-boards')).toBeVisible()
  return human
}

// Samples every frame a labelled card is in the air: what the page said, how
// many cards the mover's deck showed, and where the card was.
async function watchFlights(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.seen = []
    const text = (selector: string) => document.querySelector(selector)?.textContent ?? ''
    const sample = () => {
      for (const label of document.querySelectorAll('.flights__label')) {
        if (getComputedStyle(label).visibility === 'hidden') continue // waiting for the card before it
        const name = (label.textContent ?? '').split(/ (?:hires|dismisses|takes|puts) /)[0]
        const board = [...document.querySelectorAll('[data-anim-board]')].find((b) => b.querySelector('h2')?.textContent?.startsWith(name))
        const box = label.parentElement!.querySelector('.card')!.getBoundingClientRect()
        window.seen.push({
          label: label.textContent ?? '',
          round: text('[data-testid="round"]'),
          turn: text('[data-testid="turn-indicator"]'),
          deck: board?.querySelector('[data-anim-chip="deck"]')?.textContent ?? '',
          x: box.left + box.width / 2,
          y: box.top + box.height / 2,
        })
      }
      requestAnimationFrame(sample)
    }
    sample()
  })
}

// Ends every human turn until `done`, answering a Skunk if one turns up.
async function passUntil(page: Page, done: () => Promise<boolean>): Promise<void> {
  await expect
    .poll(
      async () => {
        if (await done()) return true
        const next = page.locator('[data-testid="post-fame-prompt"] [data-testid^="effect-choice-option"], [data-testid="end-turn"]:enabled').first()
        if ((await next.count()) > 0) await next.click({ timeout: 1000 }).catch(() => {})
        return false
      },
      { timeout: 60_000, intervals: [100] },
    )
    .toBe(true)
}

test.describe('card animations', () => {
  test("a bot's hire travels from the market to its deck, before the turn moves on", async ({ browser }) => {
    const { page } = await startWithBots(browser, 'slow', 2)
    await passUntil(page, () => page.evaluate(() => window.seen.some((s) => s.label.includes(' hires ')) && document.querySelector('.flights__card') === null))

    const { frames, chips } = await page.evaluate(() => {
      const label = window.seen.find((s) => s.label.includes(' hires '))!.label
      const name = label.split(' hires ')[0]
      const board = [...document.querySelectorAll('[data-anim-board]')].find((b) => b.querySelector('h2')?.textContent?.startsWith(name))!
      const box = board.querySelector('[data-anim-chip="deck"]')!.getBoundingClientRect()
      return { frames: window.seen.filter((s) => s.label === label), chips: { left: box.left, right: box.right } }
    })
    const [first, last] = [frames[0], frames.at(-1)!]
    // It ends up over that bot's own deck, below where it set off from.
    expect(last.y).toBeGreaterThan(first.y + 100)
    expect(last.x).toBeGreaterThan(chips.left - 60)
    expect(last.x).toBeLessThan(chips.right + 60)
    // Until it lands, it is still that bot's turn.
    const bot = first.label.split(' hires ')[0]
    const inTheAir = frames.slice(0, Math.floor(frames.length * 0.9))
    expect(inTheAir.every((s) => s.turn === `Waiting on ${bot}` && s.deck === first.deck)).toBe(true)

    await page.context().close()
  })

  test('the last move of a round is shown before the next deal', async ({ browser }) => {
    const { page } = await startWithBots(browser, 'slow', 3)
    // Ana's place in the turn order rotates, so within a few rounds a bot
    // makes the last move of one.
    const crossing = () =>
      page.evaluate(() => {
        const lastLabels = new Map<string, string>()
        for (const s of window.seen) lastLabels.set(s.round, s.label)
        const round = document.querySelector('[data-testid="round"]')!.textContent!
        return Number(round.replace(/\D/g, '')) >= 4 ? [...lastLabels] : null
      })
    await passUntil(page, async () => (await crossing()) !== null)
    // No flight ever starts on one round's board and is still in mid-air on
    // the next one's, and every round had moves to show.
    const stray = await page.evaluate(() => {
      const starts = new Map<string, { round: string; frames: number; late: number }>()
      let previous = ''
      let flight = 0
      for (const s of window.seen) {
        if (s.label !== previous) flight++
        previous = s.label
        const key = `${flight}`
        const entry = starts.get(key) ?? { round: s.round, frames: 0, late: 0 }
        entry.frames++
        if (s.round !== entry.round) entry.late++
        starts.set(key, entry)
      }
      return [...starts.values()].filter((e) => e.late > e.frames * 0.15).length
    })
    expect(stray).toBe(0)
    expect((await crossing())!.length).toBeGreaterThanOrEqual(3)

    await page.context().close()
  })

  test('your own hire shows its result at once and leaves the board live', async ({ page }) => {
    await seedSettings(page, { animationSpeed: 'slow' })
    await page.goto('/')
    await page.getByTestId('mode-solo').click()
    await page.getByTestId('season-1').click()
    await page.getByLabel('Seed').fill('1')
    await page.getByRole('button', { name: 'Start Game' }).click()
    const card = page.locator('button[data-testid^="market-slot-"]:enabled').first()
    await expect(card).toBeVisible()
    const state = await card.evaluate((el: HTMLElement) => {
      el.click()
      return new Promise<{ left: string; endable: boolean; flying: number }>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve({
              left: [...document.querySelectorAll('.counter-chip')].find((c) => c.textContent?.startsWith('Actions'))!.textContent!,
              endable: !document.querySelector<HTMLButtonElement>('[data-testid="end-turn"]')!.matches(':disabled'),
              flying: document.querySelectorAll('.flights__card').length,
            }),
          ),
        ),
      )
    })
    expect(state).toEqual({ left: 'Actions remaining1', endable: true, flying: 1 })
    await expect(page.getByTestId('flights')).toHaveCount(0)
  })

  for (const speed of ['slow', 'fast'] as const) {
    test(`a full game against three bots finishes at ${speed}`, async ({ browser }) => {
      test.setTimeout(240_000)
      const problems: string[] = []
      const human = await startWithBots(browser, speed, 3, { threshold: '10' })
      human.page.on('pageerror', (e) => problems.push(e.message))
      human.page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))

      const tally = await playToEnd([human], { policy: 'buy', maxSteps: 4000, deadlineMs: 220_000 })

      await expect(human.page.getByTestId('game-over')).toBeVisible()
      await expect(human.page.getByTestId('flights')).toHaveCount(0)
      expect(tally.errors).toEqual([])
      expect(problems).toEqual([])
      await human.page.context().close()
    })
  }

  test('a slow viewer keeps up with a host who has animations off', async ({ browser }) => {
    test.setTimeout(180_000)
    const host = await openPlayer(browser, 'Ana', 'off')
    const guest = await openPlayer(browser, 'Bo', 'slow')
    const code = await hostRoom(host, { season: 1, threshold: '9' })
    await joinRoom(guest, code)
    for (let i = 0; i < 2; i++) {
      await host.page.getByTestId('add-bot').click()
      await expect(host.page.getByTestId('seat-list').locator('li')).toHaveCount(i + 3)
    }
    await watchFlights(guest.page)
    await host.page.getByTestId('start-game').click()

    const tally = await playToEnd([host, guest], { policy: 'buy', maxSteps: 3000, deadlineMs: 160_000 })
    expect(tally.errors).toEqual([])
    const result = await host.page.getByTestId('game-over').getByRole('listitem').allInnerTexts()
    await expect(guest.page.getByTestId('game-over').getByRole('listitem')).toHaveText(result)
    expect(await guest.page.evaluate(() => window.seen.length)).toBeGreaterThan(0)
    await host.page.context().close()
    await guest.page.context().close()
  })

  test('a reload jumps straight to the current table', async ({ browser }) => {
    const { page } = await startWithBots(browser, 'slow', 3)
    await passUntil(page, async () => (await page.getByTestId('round').innerText()) === 'Round 2')
    await page.reload()
    await expect(page.getByTestId('opponent-boards')).toBeVisible()
    await expect(page.getByTestId('round')).toHaveText(/Round [2-9]/)
    // Play carries on from there.
    await passUntil(page, async () => (await page.getByTestId('round').innerText()) === 'Round 3')
    await page.context().close()
  })

  test('turning animations off mid-move catches up at once', async ({ browser }) => {
    const { page } = await startWithBots(browser, 'slow', 3)
    await passUntil(page, async () => (await page.getByTestId('flights').count()) > 0)
    await page.getByTestId('open-settings').click()
    await page.getByTestId('animation-speed-off').click()
    await expect(page.getByTestId('flights')).toHaveCount(0, { timeout: 200 })
    await page.keyboard.press('Escape')
    await passUntil(page, async () => (await page.getByTestId('round').innerText()) === 'Round 3')
    await page.context().close()
  })
})

test.describe('the animation speed setting', () => {
  async function openSettings(page: Page) {
    await page.goto('/')
    await page.getByTestId('mode-solo').click()
    await page.getByRole('button', { name: 'Start Game' }).click()
    await page.getByTestId('open-settings').click()
  }

  test('starts at Slow and is remembered', async ({ page }) => {
    await openSettings(page)
    await expect(page.getByTestId('animation-speed-slow')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('animation-speed-fast').click()
    await page.reload()
    await page.getByTestId('open-settings').click()
    await expect(page.getByTestId('animation-speed-fast')).toHaveAttribute('aria-pressed', 'true')
  })

  test('starts at Off when the system asks for reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSettings(page)
    await expect(page.getByTestId('animation-speed-off')).toHaveAttribute('aria-pressed', 'true')
  })
})

test('phone: cards in flight and the settings panel fit 320px', async ({ browser }) => {
  const human = await openPlayer(browser, 'Ana', 'slow')
  const { page } = human
  await page.setViewportSize({ width: 320, height: 720 })
  await hostRoom(human, { season: 1, threshold: '30' })
  for (let i = 0; i < 3; i++) await page.getByTestId('add-bot').click()
  await page.getByTestId('start-game').click()
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  await passUntil(page, async () => (await page.getByTestId('flights').count()) > 0)
  expect(await overflow()).toBe(0)
  // The turn banner changes height under the header, and the browser then moves
  // scrollY itself to keep the board still. Only the app's own scrolling matters.
  await page.addStyleTag({ content: 'html { overflow-anchor: none }' })
  const scrolled = await page.evaluate(() => window.scrollY)
  await expect(page.getByTestId('flights')).toHaveCount(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)

  await page.getByTestId('open-settings').click()
  await page.getByTestId('touch-mode-hint-button').click()
  expect(await overflow()).toBe(0)
  const panel = (await page.getByTestId('settings-panel').boundingBox())!
  expect(panel.x).toBeGreaterThanOrEqual(0)
  expect(panel.x + panel.width).toBeLessThanOrEqual(320)
  await page.context().close()
})
