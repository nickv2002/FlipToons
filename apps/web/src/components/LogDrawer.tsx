import { useEffect, useState } from 'react'
import type { LogEntry } from '../useGame'
import type { FameSummaryEntry } from '../logSummary'
import type { BotDecisionRecord } from '../useBotSeats'
import type { PlayerId } from '../../../../packages/engine/state'
import { loadSettings, saveSettings } from '../settings'
import { CardZoomSheet } from './CardZoomSheet'
import type { ZoomRequest } from './CardZoomSheet'
import { MatchSummary } from './MatchSummary'
import { ResolveLog } from './ResolveLog'

// The log, on demand. It used to be a permanent sidebar taking a third of the
// page above 1100px — which is what forced .app__game's max-width arithmetic
// to be retuned twice, and what squeezed the market pane to a few card widths
// at medium sizes. As a drawer it costs nothing until it's opened, and the
// board it describes stays visible beside it.
//
// Same backdrop-plus-panel idiom CardListOverlay uses, rather than a third
// overlay style; it just docks right and runs full height instead of centering.
//
// Opens on the summary (MatchSummary); "Show details" swaps in the full text
// log (ResolveLog) and is remembered.
export type LogDrawerProps = {
  log: LogEntry[]
  debugLog: LogEntry[]
  currentRoundSummary?: FameSummaryEntry[]
  botDecisions?: BotDecisionRecord[]
  players: { playerId: PlayerId; name: string }[]
  touchMode: boolean
  onClose: () => void
}

export function LogDrawer({ log, debugLog, currentRoundSummary, botDecisions, players, touchMode, onClose }: LogDrawerProps) {
  const [details, setDetails] = useState(() => loadSettings().logDetails)
  const [zoom, setZoom] = useState<ZoomRequest | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (zoom) setZoom(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, zoom])

  return (
    <>
      <div className="log-drawer__backdrop" onClick={onClose}>
        <div className="log-drawer" data-testid="log-drawer" onClick={(e) => e.stopPropagation()}>
          <div className="log-drawer__header">
            <h2 className="log-drawer__title">Log</h2>
            <label className="log-drawer__details-toggle">
              <input
                type="checkbox"
                data-testid="log-details"
                checked={details}
                onChange={(e) => {
                  setDetails(e.target.checked)
                  saveSettings({ logDetails: e.target.checked })
                }}
              />
              Show details
            </label>
            <button type="button" className="log-drawer__close btn-pill" data-testid="close-log" onClick={onClose}>
              Close
            </button>
          </div>
          <div className="log-drawer__body">
            {details ? (
              <ResolveLog log={log} debugLog={debugLog} currentRoundSummary={currentRoundSummary} botDecisions={botDecisions} />
            ) : (
              <MatchSummary log={log} players={players} touchMode={touchMode} onZoom={setZoom} />
            )}
          </div>
        </div>
      </div>
      {zoom && <CardZoomSheet {...zoom} onClose={() => setZoom(null)} />}
    </>
  )
}
