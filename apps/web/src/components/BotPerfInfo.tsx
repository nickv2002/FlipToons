import { useState } from 'react'
import type { SeatInfo } from '../../../worker/protocol'

const EXPLANATION = "Bot moves are calculated on the host's device, not the server. Any phone or computer can handle it."
const BIG_BUTTON_EXPLANATION =
  "Bot moves are calculated on the host's device, not the server. With the Big Button on, bots use a slower method: harder difficulties (Extreme especially) take noticeably more computation and time. If you're using tougher or multiple bots, hosting from a desktop-class computer rather than a phone or tablet is recommended."

export type BotPerfInfoProps = {
  bots: SeatInfo[]
  bigButton: boolean
}

// Mirrors TouchModeToggle's info-button pattern. Only Big Button games still
// use the slow Monte Carlo bots (packages/engine/ai/valueNet.ts plays the
// rest), so only those can turn it red: an Extreme bot, or more than one bot
// sharing the host's compute.
export function BotPerfInfo({ bots, bigButton }: BotPerfInfoProps) {
  const [show, setShow] = useState(false)
  const alert = bigButton && (bots.some((b) => b.botDifficulty === 'extreme') || bots.length > 1)

  return (
    <span className="bot-perf-info-wrap">
      <button
        type="button"
        className={'bot-perf-info__hint' + (alert ? ' bot-perf-info__hint--alert' : '')}
        aria-label="How are bot moves calculated?"
        aria-expanded={show}
        data-testid="bot-perf-hint-button"
        onClick={() => setShow((v) => !v)}
      >
        ⓘ
      </button>
      {show && (
        <span className="bot-perf-info__popover" data-testid="bot-perf-hint" role="tooltip">
          {bigButton ? BIG_BUTTON_EXPLANATION : EXPLANATION}
        </span>
      )}
    </span>
  )
}
