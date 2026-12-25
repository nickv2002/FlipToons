import { expect, test } from '@playwright/test'
import { hostRoom, openPlayer, playToEnd, settleToMarket, SHORT_FAME_THRESHOLD } from './helpers'

// Single-browser: these games have exactly one human seat, so there is no
// second page to drive — a bot's moves come from the client-side worker
// (useBotSeats), relayed to the server as ordinary `action` messages tagged
// `asSeat`. Proves the whole bot path: hosting a table, adding bot seats from
// the waiting room (not the host panel — bots are sized to who actually
// showed up), the ordinary lobby (no more auto-start — the host presses
// Start themselves, same as any multiplayer room), the bot(s) actually
// taking their turns unattended, and the match reaching a real winner.
test.describe('bots', () => {
  test('a human plays a full game against one bot without a second browser', async ({ browser }) => {
    const human = await openPlayer(browser, 'Ana')

    await human.page.getByTestId('mode-host').click()
    await human.page.getByTestId('name-input').fill(human.name)
    await human.page.getByTestId('fame-threshold').fill(SHORT_FAME_THRESHOLD)
    await human.page.getByTestId('host-game').click()

    await expect(human.page.getByTestId('lobby')).toBeVisible()
    await human.page.getByTestId('add-bot').click()
    await human.page.getByTestId('bot-difficulty-easy-p1').click()
    await expect(human.page.getByTestId('bot-difficulty-easy-p1')).toHaveAttribute('aria-pressed', 'true')
    await human.page.getByTestId('start-game').click()

    await expect(human.page.getByTestId('opponent-boards')).toBeVisible({ timeout: 20_000 })

    await settleToMarket([human])
    const tally = await playToEnd([human], { policy: 'buy', deadlineMs: 60_000 })

    await expect(human.page.getByTestId('game-over')).toBeVisible()
    // A winner is always named, or the totals are read as a genuine shared
    // win (MatchView.tsx's finalWinners) — either way the screen names
    // someone, unlike a stall.
    await expect(human.page.locator('.match__end')).not.toBeEmpty()

    // Both decks can still be looked through once the game is over.
    for (const board of ['my-board', 'opponent-p1']) {
      await human.page.getByTestId(board).getByRole('button', { name: /^Deck/ }).click()
      await expect(human.page.getByRole('heading', { name: /remaining deck/ })).toBeVisible()
      await human.page.getByRole('button', { name: 'Close' }).click()
    }
    expect(tally.errors.filter((e) => e.toLowerCase().includes('server error'))).toEqual([])

    await human.page.context().close()
  })

  for (const [what, url] of [
    ['network', '**/*.bin*'],
    ['code', '**/matchAiWorker*'],
  ]) test(`a bot whose ${what} can't be downloaded says so, and plays on after a refresh`, async ({ browser }) => {
    const human = await openPlayer(browser, 'Ana')
    await human.page.context().route(url, (route) => route.abort())

    await hostRoom(human, { seed: '11' })
    await human.page.getByTestId('add-bot').click()
    await human.page.getByTestId('start-game').click()
    await settleToMarket([human])

    // Whoever goes first, the bot is stuck by the time the human has passed.
    const error = human.page.getByTestId('ai-error')
    const endTurn = human.page.locator('[data-testid="end-turn"]:enabled')
    await expect(error.or(endTurn)).toBeVisible()
    if (!(await error.isVisible())) await endTurn.click()
    await expect(error).toContainText('Refresh the page to try again')

    await human.page.context().unroute(url)
    await human.page.reload()
    await expect(human.page.getByTestId('opponent-boards')).toBeVisible()
    await expect(error).toBeHidden()
    await expect(endTurn).toBeVisible({ timeout: 20_000 })

    await human.page.context().close()
  })

  test('two bots at different difficulties get distinct names and both take turns', async ({ browser }) => {
    const human = await openPlayer(browser, 'Ana')

    await human.page.getByTestId('mode-host').click()
    await human.page.getByTestId('name-input').fill(human.name)
    await human.page.getByTestId('fame-threshold').fill(SHORT_FAME_THRESHOLD)
    await human.page.getByTestId('host-game').click()

    await expect(human.page.getByTestId('lobby')).toBeVisible()
    await human.page.getByTestId('add-bot').click()
    await human.page.getByTestId('bot-difficulty-easy-p1').click()
    await human.page.getByTestId('add-bot').click()
    await human.page.getByTestId('bot-difficulty-hard-p2').click()
    await expect(human.page.getByTestId('seat-list').locator('li')).toHaveCount(3)
    await human.page.getByTestId('start-game').click()

    await expect(human.page.getByTestId('opponent-boards')).toBeVisible({ timeout: 20_000 })
    await expect(human.page.getByTestId('opponent-boards')).toContainText('Bot (Easy)')
    await expect(human.page.getByTestId('opponent-boards')).toContainText('Bot (Hard)')

    await settleToMarket([human])
    const tally = await playToEnd([human], { policy: 'buy', deadlineMs: 60_000 })

    await expect(human.page.getByTestId('game-over')).toBeVisible()
    expect(tally.errors.filter((e) => e.toLowerCase().includes('server error'))).toEqual([])

    await human.page.context().close()
  })

  // Under both reset effects, and played by the network: the Monte Carlo
  // fallback would finish these games too, only slower, so it's ruled out by
  // name.
  for (const bigButton of ['grid', 'market'] as const) {
    test(`a bot plays a full Big Button game (reset ${bigButton})`, async ({ browser }) => {
      const human = await openPlayer(browser, 'Ana')
      const warnings: string[] = []
      const weights: string[] = []
      human.page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
      human.page.on('response', (res) => res.url().includes('.bin') && weights.push(res.url()))

      await hostRoom(human, { bigButton, season: 1 })
      await human.page.getByTestId('add-bot').click()
      await human.page.getByTestId('bot-difficulty-extreme-p1').click()
      await human.page.getByTestId('start-game').click()
      await expect(human.page.getByTestId('opponent-boards')).toBeVisible({ timeout: 20_000 })

      await settleToMarket([human])
      const tally = await playToEnd([human], { policy: 'buy', deadlineMs: 60_000 })

      await expect(human.page.getByTestId('game-over')).toBeVisible()
      expect(tally.errors.filter((e) => e.toLowerCase().includes('server error'))).toEqual([])
      expect(warnings.filter((w) => w.includes('Bot network unavailable'))).toEqual([])
      expect(weights.some((url) => url.includes('s1-p2-button'))).toBe(true)

      await human.page.context().close()
    })
  }
})
