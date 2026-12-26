import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { hostRoom, openPlayer } from './helpers'

declare global {
  interface Window {
    soundsPlayed: number
    alertsShown: number
  }
}

// Ends turns until the "Your turn" alert has shown once more.
async function passUntilNextAlert(page: Page): Promise<void> {
  const before = await page.evaluate(() => window.alertsShown)
  await expect
    .poll(
      async () => {
        if ((await page.evaluate(() => window.alertsShown)) > before) return true
        const next = page.locator('[data-testid="post-fame-prompt"] [data-testid^="effect-choice-option"], [data-testid="end-turn"]:enabled').first()
        if ((await next.count()) > 0) await next.click({ timeout: 1000 }).catch(() => {})
        return false
      },
      { timeout: 45_000, intervals: [100] },
    )
    .toBe(true)
}

test('Mute sound silences the your-turn sound, keeps the flash, and is remembered', async ({ browser }) => {
  const player = await openPlayer(browser, 'Ana')
  const { page } = player
  await hostRoom(player, { season: 1, threshold: '30' })
  await page.getByTestId('add-bot').click()
  await expect(page.getByTestId('seat-list').locator('li')).toHaveCount(2)
  await page.evaluate(() => {
    window.soundsPlayed = 0
    window.alertsShown = 0
    HTMLMediaElement.prototype.play = async () => void window.soundsPlayed++
    let showing = false
    new MutationObserver(() => {
      const now = document.querySelector('.turn-alert.show') !== null
      if (now && !showing) window.alertsShown++
      showing = now
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  })
  await page.getByTestId('start-game').click()
  await expect(page.getByTestId('opponent-boards')).toBeVisible()

  await passUntilNextAlert(page)
  await expect.poll(() => page.evaluate(() => window.soundsPlayed)).toBeGreaterThan(0)

  const mute = page.getByTestId('mute-toggle').locator('input')
  await page.getByTestId('open-settings').click()
  await expect(mute).not.toBeChecked()
  await mute.check()
  await page.keyboard.press('Escape')

  const played = await page.evaluate(() => window.soundsPlayed)
  await passUntilNextAlert(page)
  expect(await page.evaluate(() => window.soundsPlayed)).toBe(played)

  await page.reload()
  await page.getByTestId('open-settings').click()
  await expect(mute).toBeChecked()

  await page.context().close()
})
