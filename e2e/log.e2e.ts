import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { hostRoom, openPlayer, settleToMarket } from './helpers'

// The log drawer: the summary it opens on, the "Show details" checkbox, and
// the card names you can hover, focus or tap.

// Seeded once rather than with an init script, which would undo the setting
// the page itself saves on every reload.
async function startSolo(page: Page, touchMode: boolean): Promise<void> {
  await page.goto('/')
  await page.evaluate((on) => localStorage.setItem('fliptoons.settings.v1', JSON.stringify({ touchMode: on, animationSpeed: 'off' })), touchMode)
  await page.reload()
  await page.getByTestId('mode-solo').click()
  await page.getByTestId('season-1').click()
  await page.getByLabel('Seed').fill('1')
  await page.getByRole('button', { name: 'Start Game' }).click()
  await expect(page.getByTestId('end-turn')).toBeVisible()
}

// Dismisses the first card on the board that can be, and returns its name.
async function dismissOne(page: Page, touchMode: boolean): Promise<string> {
  const card = page.locator('.round-view__grid-pane .card--clickable:not([disabled])').first()
  const name = (await card.locator('.card__name').innerText()).trim()
  await card.click()
  if (touchMode) await page.getByTestId('card-zoom-action').click()
  return name
}

async function openLog(page: Page): Promise<Locator> {
  await page.getByTestId('open-log').click()
  const drawer = page.getByTestId('log-drawer')
  await expect(drawer).toBeVisible()
  return drawer
}

async function expectOnScreen(page: Page, box: Locator): Promise<void> {
  const b = (await box.boundingBox())!
  const size = page.viewportSize()!
  expect(b.x).toBeGreaterThanOrEqual(0)
  expect(b.y).toBeGreaterThanOrEqual(0)
  expect(b.x + b.width).toBeLessThanOrEqual(size.width)
  expect(b.y + b.height).toBeLessThanOrEqual(size.height)
}

for (const [where, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['a phone', { width: 390, height: 844 }],
  ['a small phone', { width: 320, height: 640 }],
] as const) {
  test.describe(`the log on ${where}`, () => {
    test.use({ viewport })

    test('opens on a summary of each round, and survives a reload', async ({ page }) => {
      await startSolo(page, false)
      const dismissed = await dismissOne(page, false)
      let drawer = await openLog(page)

      const you = drawer.getByTestId('summary-round-1').getByTestId('summary-player-p0')
      await expect(you).toContainText('You')
      await expect(you.getByTestId('summary-fame')).toContainText('6')
      await expect(you.getByTestId('summary-action').first()).toHaveText(new RegExp(`Dismissed.*${dismissed}`))
      await expect(drawer.locator('.resolve-log')).toHaveCount(0)
      expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)

      await page.reload()
      drawer = await openLog(page)
      await expect(drawer.getByTestId('summary-action').first()).toHaveText(new RegExp(`Dismissed.*${dismissed}`))
    })

    test('hovering or focusing a card name shows the card, whole and on screen', async ({ page }) => {
      await startSolo(page, false)
      const dismissed = await dismissOne(page, false)
      const drawer = await openLog(page)
      const chip = drawer.getByTestId('card-chip').first()
      const popover = page.getByTestId('card-popover')

      await chip.hover()
      await expect(popover).toContainText(dismissed)
      await expect(popover).toContainText('Base:')
      await expectOnScreen(page, popover)
      await drawer.getByRole('heading', { name: 'Log' }).hover()
      await expect(popover).toHaveCount(0)

      await page.getByTestId('close-log').focus()
      for (let i = 0; i < 4 && !(await popover.isVisible()); i++) await page.keyboard.press('Tab')
      await expect(popover).toContainText(dismissed)
      // Escape closes the popover first, then the drawer.
      await page.keyboard.press('Escape')
      await expect(popover).toHaveCount(0)
      await expect(drawer).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(drawer).toHaveCount(0)
    })
  })
}

test.describe('tapping a card name', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('opens its details in touch mode, and closing them leaves the log open', async ({ page }) => {
    await startSolo(page, true)
    const dismissed = await dismissOne(page, true)
    const drawer = await openLog(page)

    await drawer.getByTestId('card-chip').first().tap()
    const sheet = page.locator('.card-zoom-sheet')
    await expect(sheet).toContainText(dismissed)
    await expect(page.getByTestId('card-popover')).toHaveCount(0)
    await expect(page.getByTestId('card-zoom-action')).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Close' }).tap()
    await expect(sheet).toHaveCount(0)
    await expect(drawer).toBeVisible()
  })

  test('in Single-Tap Mode a tap shows the popover instead', async ({ page }) => {
    await startSolo(page, false)
    const dismissed = await dismissOne(page, false)
    const drawer = await openLog(page)
    await drawer.getByTestId('card-chip').first().tap()
    await expect(page.getByTestId('card-popover')).toContainText(dismissed)
    await expectOnScreen(page, page.getByTestId('card-popover'))
    await drawer.getByRole('heading', { name: 'Log' }).tap()
    await expect(page.getByTestId('card-popover')).toHaveCount(0)
  })
})

test('"Show details" brings back the full text log and is remembered', async ({ page }) => {
  await startSolo(page, false)
  let drawer = await openLog(page)
  await expect(page.getByTestId('log-details')).not.toBeChecked()
  await expect(drawer).not.toContainText('New game')

  await page.getByTestId('log-details').check()
  await expect(drawer).toContainText('New game')
  await expect(drawer.getByRole('button', { name: 'Copy full detail log' })).toBeVisible()
  await expect(page.getByTestId('match-summary')).toHaveCount(0)

  await page.reload()
  drawer = await openLog(page)
  await expect(page.getByTestId('log-details')).toBeChecked()
  await expect(drawer).toContainText('New game')
  await page.getByTestId('log-details').uncheck()
  await expect(page.getByTestId('match-summary')).toBeVisible()
})

test('a save from before the summary existed opens without one, and says where to look', async ({ page }) => {
  await startSolo(page, false)
  await page.getByTestId('end-turn').click()
  await expect(page.getByTestId('round')).toHaveText('Round 2')
  // Rewritten as the next page boots: the app saves again as this one closes.
  await page.addInitScript(() => {
    const key = 'fliptoons-solo-save-v1'
    const save = JSON.parse(localStorage.getItem(key)!)
    for (const line of save.log) delete line.events
    localStorage.setItem(key, JSON.stringify(save))
  })
  await page.reload()
  const drawer = await openLog(page)
  await expect(drawer.getByTestId('summary-partial').first()).toContainText('Show details')
  await expect(drawer).not.toContainText('Passed')
})

test('against bots, the summary names every seat and comes back after a rejoin', async ({ browser }) => {
  const human = await openPlayer(browser, 'Ana')
  const { page } = human
  await hostRoom(human, { seed: '11', threshold: '30' })
  await page.getByTestId('add-bot').click()
  await page.getByTestId('add-bot').click()
  await page.getByTestId('start-game').click()
  await settleToMarket([human])
  await page.locator('[data-testid="end-turn"]:enabled').click({ timeout: 45_000 })
  await expect(page.getByTestId('round')).toHaveText('Round 2', { timeout: 45_000 })

  for (const visit of ['live', 'after a reload']) {
    const drawer = await openLog(page)
    const round = drawer.getByTestId('summary-round-1')
    await expect(round.locator('[data-testid^="summary-player-"]'), visit).toHaveCount(3)
    await expect(round.getByTestId('summary-player-p0'), visit).toContainText('Ana')
    await expect(round.getByTestId('summary-player-p0'), visit).toContainText('Passed')
    await expect(round.getByTestId('summary-fame'), visit).toHaveCount(3)
    // Oldest round first.
    await expect(drawer.locator('.summary__round-header'), visit).toHaveText([/Round 1/, /Round 2/])
    if (visit === 'live') await page.reload()
  }
  await page.context().close()
})

// How far the given scroller is from its bottom, and whether it scrolls at all.
const fromBottom = (box: Locator) => box.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))
const overflow = (box: Locator) => box.evaluate((el) => el.scrollHeight - el.clientHeight)

// Scroll events land with the next frame: wait for it, as a reader's eyes would.
const scrollBox = (box: Locator, to: 'top' | 'bottom') =>
  box.evaluate((el, to) => {
    el.scrollTop = to === 'top' ? 0 : el.scrollHeight
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }, to)

for (const [where, viewport] of [
  ['desktop', { width: 1280, height: 360 }],
  ['a phone', { width: 390, height: 360 }],
] as const) {
  test.describe(`scrolling the log on ${where}`, () => {
    test.use({ viewport })

    for (const [view, scroller] of [
      ['summary', '.log-drawer__body'],
      ['details', '.resolve-log__body'],
    ] as const) {
      test(`the ${view} opens at the newest entry and follows only from there`, async ({ page }) => {
        await startSolo(page, false)
        const endRound = async (next: number) => {
          // The drawer covers the board, so the turn is ended from the keyboard.
          // Not press(): focusing a button off a short screen scrolls the page itself.
          await page.getByTestId('end-turn').evaluate((el) => el.focus({ preventScroll: true }))
          await page.keyboard.press('Enter')
          await expect(page.getByTestId('round')).toHaveText(`Round ${next}`)
        }
        for (let next = 2; next <= 6; next++) await endRound(next)

        // From the very top, so that only the log could move the page: further
        // down, a shorter board does it by itself.
        await page.evaluate(() => window.scrollTo(0, 0))
        const drawer = await openLog(page)
        if (view === 'details') await page.getByTestId('log-details').check()
        const box = drawer.locator(scroller)
        expect(await overflow(box)).toBeGreaterThan(50)
        expect(await fromBottom(box)).toBe(0)

        const newest = async () => (await box.innerText()).length
        const before = await newest()
        await endRound(7)
        await expect(drawer).toContainText('Round 7')
        expect(await newest()).not.toBe(before)
        await expect.poll(() => fromBottom(box)).toBe(0)

        // Scrolled up to read: new entries leave the reader where they are.
        await scrollBox(box, 'top')
        await endRound(8)
        await expect(drawer).toContainText('Round 8')
        expect(await box.evaluate((el) => el.scrollTop)).toBe(0)

        // Back at the bottom, it follows again.
        await scrollBox(box, 'bottom')
        await endRound(9)
        await expect(drawer).toContainText('Round 9')
        await expect.poll(() => fromBottom(box)).toBe(0)
        expect(await page.evaluate(() => window.scrollY)).toBe(0)
      })
    }

    test('opening a round by hand does not scroll', async ({ page }) => {
      await startSolo(page, false)
      for (let next = 2; next <= 6; next++) {
        await page.getByTestId('end-turn').click()
        await expect(page.getByTestId('round')).toHaveText(`Round ${next}`)
      }
      const drawer = await openLog(page)
      const box = drawer.locator('.log-drawer__body')
      // Round 4 starts closed, with the two newest open below it.
      const header = drawer.getByTestId('summary-round-4').getByRole('button').first()
      await header.scrollIntoViewIfNeeded()
      const at = await box.evaluate((el) => el.scrollTop)
      await header.click()
      await expect(header).toHaveAttribute('aria-expanded', 'true')
      expect(await box.evaluate((el) => el.scrollTop)).toBe(at)
    })
  })
}

test('a log shorter than the drawer opens from the top', async ({ page }) => {
  await startSolo(page, false)
  const box = (await openLog(page)).locator('.log-drawer__body')
  expect(await overflow(box)).toBe(0)
  expect(await box.evaluate((el) => el.scrollTop)).toBe(0)
})
