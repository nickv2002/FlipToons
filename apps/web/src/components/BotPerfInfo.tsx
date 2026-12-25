import { useState } from 'react'

const EXPLANATION = "Bot moves are calculated on the host's device, not the server. Any phone or computer can handle it."

// Mirrors TouchModeToggle's info-button pattern.
export function BotPerfInfo() {
  const [show, setShow] = useState(false)

  return (
    <span className="bot-perf-info-wrap">
      <button
        type="button"
        className="bot-perf-info__hint"
        aria-label="How are bot moves calculated?"
        aria-expanded={show}
        data-testid="bot-perf-hint-button"
        onClick={() => setShow((v) => !v)}
      >
        ⓘ
      </button>
      {show && (
        <span className="bot-perf-info__popover" data-testid="bot-perf-hint" role="tooltip">
          {EXPLANATION}
        </span>
      )}
    </span>
  )
}
