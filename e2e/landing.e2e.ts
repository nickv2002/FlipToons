import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { seedSettings } from './helpers'

const toons = (page: Page) => page.locator('[data-toon]').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-toon')))

test.describe('start screen', () => {
  test('the toons keep flipping into new ones, never two alike', async ({ page }) => {
    await seedSettings(page, { animationSpeed: 'slow' })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'FlipToons' })).toBeVisible()
    await expect(page.locator('[data-toon]')).toHaveCount(6)

    for (let i = 0; i < 2; i++) {
      const before = await toons(page)
      expect(new Set(before).size).toBe(6)
      await expect.poll(() => toons(page)).not.toEqual(before)
    }
  })

  test("Solo's deck runs out card by card, then is shuffled back together", async ({ page }) => {
    await seedSettings(page, { animationSpeed: 'slow' })
    await page.goto('/')
    const left = () => page.getByTestId('solo-deck').getAttribute('data-left')
    for (const count of ['5', '4', '0', '6', '5']) await expect.poll(left, { intervals: [200], timeout: 12_000 }).toBe(count)
  })

  test('with animations off it is a still picture', async ({ page }) => {
    await seedSettings(page)
    await page.goto('/')
    const before = await toons(page)
    expect(before).toHaveLength(6)
    await page.waitForTimeout(2500)
    expect(await toons(page)).toEqual(before)
    await expect(page.getByTestId('solo-deck')).toHaveAttribute('data-left', '6')
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })

  for (const width of [320, 390, 1280]) {
    test(`Table and Solo are the same size, in view and side by side at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 })
      await seedSettings(page, { animationSpeed: 'slow' })
      await page.goto('/')
      await expect(page.getByTestId('mode-host')).toBeInViewport({ ratio: 1 })

      const solo = (await page.getByTestId('mode-solo').boundingBox())!
      const table = (await page.getByTestId('mode-host').boundingBox())!
      expect(table.y).toBe(solo.y)
      expect(table.x).toBeLessThan(solo.x)
      expect(table.height).toBe(solo.height)
      expect(table.width).toBeCloseTo(solo.width, 0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    })
  }
})
