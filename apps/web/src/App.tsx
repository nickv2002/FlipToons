import { useEffect, useState } from 'react'
import { useGame } from './useGame'
import { useMatch, roomCodeFromUrl, hasStoredSeat } from './useMatch'
import { useBotSeats } from './useBotSeats'
import { RoundView } from './components/RoundView'
import { FameRace } from './components/FameRace'
import { LogDrawer } from './components/LogDrawer'
import { TopBar } from './components/TopBar'
import { Lobby } from './components/Lobby'
import { MatchView, MatchStatus } from './components/MatchView'
import { LaunchScreen } from './components/LaunchScreen'
import type { LaunchStep } from './components/LaunchScreen'
import { animationSpeedOf, loadSettings, saveSettings } from './settings'
import { FlightLayer } from './animation/FlightLayer'
import type { AnimationSpeed } from './animation/plan'
import { tableOfGame, tableOfMatch } from './animation/tableDiff'
import { usePresentation } from './animation/usePresentation'
import { buildFameLabels, fameSummaryEntries } from './logSummary'

// Two genuinely different games live here:
//
//   'solo'        one player, run entirely in this browser (useGame) with
//                 localStorage save/resume. No server involved.
//   'multiplayer' 2-4 seated players in a server-hosted room (useMatch).
//
// The previous "host online" mode was neither: it hosted a SOLO game that any
// number of browsers jointly drove, sharing one grid and one fame pool.
//
// Both start from the same launch screen: Solo and Table side by
// side, Join a Game under them, each leading into its own config panel.
//
// Both also share ONE TopBar and ONE LogDrawer, rendered here. They used to be
// per-mode: MatchView printed a header and the RoundView nested inside it
// printed another one about eight pixels lower, and the log was a permanent
// sidebar competing with the boards for width at every screen size.
export function App() {
  const local = useGame()
  const match = useMatch()
  const urlRoom = roomCodeFromUrl()
  // A room link OR a remembered seat means the player was in a multiplayer
  // game; open there rather than on the solo screen, or a reload silently
  // abandons a game that is still running.
  const [mode, setMode] = useState<'solo' | 'multiplayer'>(urlRoom || hasStoredSeat() ? 'multiplayer' : 'solo')
  // A shared ?room= link should land on the join panel with the code in it.
  const [launchStep, setLaunchStep] = useState<LaunchStep>(urlRoom ? 'join' : 'pick')
  const [logOpen, setLogOpen] = useState(false)
  // Difficulty is public (SeatInfo.botDifficulty), not tracked locally — a
  // joiner needs to see each bot's difficulty before it's ever their turn.
  // Only the HOST's browser actually computes bot moves (see room.ts's
  // seatIsStranded comment) — everyone else gets an empty `bots` list, which
  // useBotSeats treats as fully inert.
  const isHost = match.lobby?.seats.find((s) => s.playerId === match.myPlayerId)?.isHost ?? false
  const botSeats = isHost ? (match.lobby?.seats.filter((s) => s.isBot).map((s) => ({ playerId: s.playerId, difficulty: s.botDifficulty ?? 'normal' })) ?? []) : []

  const [animationSpeed, setAnimationSpeed] = useState(() => animationSpeedOf(loadSettings()))
  const changeAnimationSpeed = (next: AnimationSpeed) => {
    setAnimationSpeed(next)
    saveSettings({ animationSpeed: next })
  }
  // What the play screens draw: the real state, or one a move or two behind it
  // while those moves play.
  const table = usePresentation(match.match, {
    speed: animationSpeed,
    toTable: tableOfMatch,
    me: match.myPlayerId,
    nameOf: (id) => match.lobby?.seats.find((s) => s.playerId === id)?.name ?? id,
    online: match.connection === 'open',
  })
  const solo = usePresentation(local.state, { speed: animationSpeed, toTable: tableOfGame, me: local.state?.playerId ?? null, nameOf: () => 'You', online: true })

  const { thinkingSeatId, error: botError, decisions: botDecisions } = useBotSeats(match, botSeats, table.whenIdle)

  // Lifted out of RoundView: the toggle that sets it lives in the shared
  // TopBar, which renders above and outside RoundView.
  const [touchMode, setTouchMode] = useState(() => loadSettings().touchMode)

  const changeTouchMode = (next: boolean) => {
    setTouchMode(next)
    saveSettings({ touchMode: next })
  }

  const [muted, setMuted] = useState(() => loadSettings().muted)
  const changeMuted = (next: boolean) => {
    setMuted(next)
    saveSettings({ muted: next })
  }

  // A room code in the URL or a stored seat means "get me back into that
  // game." The old remote hook persisted nothing, so a refresh lost the room
  // with no way back in.
  const storedSeat = match.storedSeat
  useEffect(() => {
    if (match.connection !== 'idle') return
    if (urlRoom && storedSeat?.roomCode === urlRoom) {
      match.joinRoom(urlRoom, storedSeat.name)
    } else if (!urlRoom && storedSeat) {
      match.joinRoom(storedSeat.roomCode, storedSeat.name)
    }
    // Intentionally runs once on mount: this is a resume attempt, not a
    // subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const connectionBanner =
    match.connection === 'reconnecting' ? (
      <p className="app__connection app__connection--warn" data-testid="connection-banner">
        Connection lost — reconnecting…
      </p>
    ) : match.connection === 'failed' ? (
      <p className="app__connection app__connection--error" data-testid="connection-banner">
        Can't reach the game server.
      </p>
    ) : null

  // ONE render site, shared by both branches below. Two would remount the
  // panel the moment a failed join flipped the mode back — losing the typed
  // name along with the error explaining what went wrong.
  const launchScreen = (
    <LaunchScreen
      step={launchStep}
      onPick={(step) => {
        setLaunchStep(step)
        setMode(step === 'host' || step === 'join' ? 'multiplayer' : 'solo')
      }}
      onBack={() => {
        match.clearError()
        setLaunchStep('pick')
        setMode('solo')
      }}
      onStartSolo={local.startNewGame}
      onHost={match.createRoom}
      onJoin={match.joinRoom}
      connection={match.connection}
      initialRoomCode={urlRoom}
      animated={animationSpeed !== 'off'}
    />
  )

  const leaveMatch = () => {
    match.leave()
    setLogOpen(false)
    setLaunchStep('pick')
    setMode('solo')
  }

  if (mode === 'multiplayer') {
    return (
      <div className="app">
        {connectionBanner}
        {/* Errors used to render only while there was no state, so anything
            that went wrong mid-game was invisible. Then they rendered only
            while there WAS state, which hid every lobby-phase error instead —
            a dead room code, "only the host can start", "need at least 2
            players" — behind a lobby that simply never advanced. Neither
            gate: an error is worth showing wherever it happens. */}
        {match.error && (
          <p className="app__error" data-testid="match-error" onClick={match.clearError}>
            {match.error}
          </p>
        )}
        {/* A bot's search runs client-side (useBotSeats); if it throws —
            worker construction blocked, a search bug, anything — the seat
            would otherwise just sit there forever with no signal that
            anything went wrong at all. */}
        {botError && (
          <p className="app__error" data-testid="ai-error">
            The bot hit an error and couldn't move ({botError}). Refresh the page to try again.
          </p>
        )}

        {match.match && table.shown && match.lobby && match.myPlayerId ? (
          <div className="app__game" data-animation-speed={animationSpeed} data-round={table.shown.shared.round}>
            <TopBar
              round={table.shown.shared.round}
              status={<MatchStatus match={table.shown} lobby={match.lobby} myPlayerId={match.myPlayerId} />}
              onOpenLog={() => setLogOpen(true)}
              touchMode={touchMode}
              onTouchModeChange={changeTouchMode}
              animationSpeed={animationSpeed}
              onAnimationSpeedChange={changeAnimationSpeed}
              muted={muted}
              onMutedChange={changeMuted}
              leaveLabel="Leave game"
              onLeave={leaveMatch}
            />
            <MatchView
              muted={muted}
              match={table.shown}
              lobby={match.lobby}
              myPlayerId={match.myPlayerId}
              onAct={(action) => table.isCurrent && match.act(action)}
              onLeave={leaveMatch}
              onRematch={match.rematch}
              touchMode={touchMode}
              botSeatIds={new Set(botSeats.map((b) => b.playerId))}
              thinkingSeatId={table.isCurrent ? thinkingSeatId : null}
              catchingUp={!table.isCurrent}
            />
            <FlightLayer flights={table.flights} onDone={table.onFlightDone} />
            {logOpen &&
              (() => {
                const fameLabels = buildFameLabels(match.lobby!.seats.map((s) => ({ playerId: s.playerId, name: s.name })))
                // Live equivalent of the captured roundFame a completed round's
                // log line carries — the current round has no such line yet
                // (only written at Cleanup), so ResolveLog falls back to this
                // for whichever round is latest.
                const order = [
                  ...match.match!.turnOrder.slice(match.match!.firstPlayerIndex),
                  ...match.match!.turnOrder.slice(0, match.match!.firstPlayerIndex),
                ]
                const currentRoundFame = order.map((playerId) => ({
                  playerId,
                  fame: match.match!.players.find((p) => p.playerId === playerId)!.fameGeneratedThisRound,
                }))
                return (
                  <LogDrawer
                    log={match.log.map((l) => ({
                      ...l,
                      // Now that the protocol carries an actor, say who did it.
                      text: l.playerId ? `${match.lobby!.seats.find((s) => s.playerId === l.playerId)?.name ?? l.playerId}: ${l.text}` : l.text,
                      roundSummary: l.roundFame ? fameSummaryEntries(l.roundFame, fameLabels) : undefined,
                    }))}
                    debugLog={match.debugLog}
                    botDecisions={botDecisions}
                    currentRoundSummary={fameSummaryEntries(currentRoundFame, fameLabels)}
                    players={match.lobby!.seats}
                    touchMode={touchMode}
                    onClose={() => setLogOpen(false)}
                  />
                )
              })()}
          </div>
        ) : match.lobby ? (
          <Lobby
            lobby={match.lobby}
            myPlayerId={match.myPlayerId}
            connection={match.connection}
            onStart={match.startGame}
            onLeave={leaveMatch}
            onAddBot={match.addBot}
            onRemoveBot={match.removeBot}
            onSetBotDifficulty={match.setBotDifficulty}
          />
        ) : (
          launchScreen
        )}
      </div>
    )
  }

  const abandonSolo = () => {
    setLogOpen(false)
    local.abandonGame()
  }

  return (
    <div className="app">
      {local.state === null || solo.shown === null ? (
        launchScreen
      ) : (
        <div className="app__game" data-animation-speed={animationSpeed} data-round={solo.shown.round}>
          <TopBar
            round={solo.shown.round}
            onOpenLog={() => setLogOpen(true)}
            touchMode={touchMode}
            onTouchModeChange={changeTouchMode}
            animationSpeed={animationSpeed}
            onAnimationSpeedChange={changeAnimationSpeed}
            muted={muted}
            onMutedChange={changeMuted}
            leaveLabel="Abandon game"
            onLeave={abandonSolo}
          />
          {/* Solo has one row and no opponents to compare against, so the
              strip spells the comparison out in words instead of naming a
              seat. Not rendered on the end screen: the result is already the
              headline there. */}
          {solo.shown.phase !== 'ended' && (
            <FameRace
              variant="solo"
              threshold={solo.shown.fameToTriggerEndgame}
              rows={[
                {
                  playerId: solo.shown.playerId,
                  name: 'You',
                  value: solo.shown.fameGeneratedThisRound,
                  isMe: true,
                  criticsChoice: false,
                  settled: null,
                },
              ]}
            />
          )}
          <RoundView
            state={solo.shown}
            dispatch={(action) => solo.isCurrent && local.dispatch(action)}
            onAbandon={abandonSolo}
            touchMode={touchMode}
            controlsDisabled={!solo.isCurrent}
          />
          <FlightLayer flights={solo.flights} onDone={solo.onFlightDone} />
          {logOpen && (
            <LogDrawer
              log={local.log.map((l) => ({
                ...l,
                roundSummary: l.roundFame ? fameSummaryEntries(l.roundFame, new Map([[local.state!.playerId, 'You']])) : undefined,
              }))}
              debugLog={local.debugLog}
              currentRoundSummary={fameSummaryEntries(
                [{ playerId: local.state.playerId, fame: local.state.fameGeneratedThisRound }],
                new Map([[local.state.playerId, 'You']]),
              )}
              players={[{ playerId: local.state.playerId, name: 'You' }]}
              touchMode={touchMode}
              onClose={() => setLogOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  )
}
