import { Fragment, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { CardId } from '../../../../packages/engine/cards/types'
import type { LogOutcome } from '../../../../packages/engine/logEvents'
import { summarizeLog } from '../../../../packages/engine/matchSummary'
import type { PlayerSummary, RoundSummary, SummaryLine, SummaryRow, TableMoment } from '../../../../packages/engine/matchSummary'
import { cardsById } from '../../../../packages/engine/setup'
import type { PlayerId } from '../../../../packages/engine/state'
import { CardChip } from './CardChip'
import type { ZoomRequest } from './CardZoomSheet'
import { FamePill } from './FamePill'

const cards = cardsById()

// The round in progress and the one before it: a bot can finish a round and
// start the next before you've looked up.
const OPEN_ROUNDS = 2

const NOTES = {
  passed: 'Passed',
  broke: "Couldn't afford anything",
  skipped: 'Skipped: nobody is connected to that seat',
  waiting: 'No actions yet',
}

export type MatchSummaryProps = {
  log: SummaryLine[]
  players: { playerId: PlayerId; name: string }[]
  touchMode: boolean
  onZoom: (req: ZoomRequest) => void
}

type Render = { card: (id: CardId) => ReactNode; name: (id: PlayerId) => string }

export function MatchSummary({ log, players, touchMode, onZoom }: MatchSummaryProps) {
  const rounds = useMemo(() => summarizeLog(log), [log])
  const [toggled, setToggled] = useState<Record<number, boolean>>({})

  const render: Render = {
    card: (id) => (cards[id] ? <CardChip card={cards[id]} onOpen={touchMode ? () => onZoom({ card: cards[id] }) : undefined} /> : id),
    name: (id) => players.find((p) => p.playerId === id)?.name ?? id,
  }

  if (rounds.length === 0) return <p className="summary__empty">Nothing has happened yet.</p>

  return (
    <div className="summary" data-testid="match-summary">
      {rounds.map((round, i) => {
        const open = toggled[round.round] ?? i >= rounds.length - OPEN_ROUNDS
        return (
          <section className="summary__round" key={round.round} data-testid={`summary-round-${round.round}`}>
            <button type="button" className="summary__round-header" aria-expanded={open} onClick={() => setToggled({ ...toggled, [round.round]: !open })}>
              <span className={`resolve-log__caret${open ? ' resolve-log__caret--open' : ''}`} aria-hidden="true">
                ▶
              </span>
              <span className="summary__round-title">{round.final ? 'Final Flip' : `Round ${round.round}`}</span>
              {!open && <RoundScores round={round} name={render.name} />}
            </button>
            {open && <RoundBody round={round} render={render} />}
          </section>
        )
      })}
    </div>
  )
}

function RoundScores({ round, name }: { round: RoundSummary; name: Render['name'] }) {
  return (
    <span className="summary__scores">
      {round.players.map((p) =>
        p.fame === null ? null : (
          <span className="summary__score" key={p.playerId}>
            <span className="summary__score-name">{name(p.playerId)}</span> <FamePill value={p.fame} />
          </span>
        ),
      )}
    </span>
  )
}

function RoundBody({ round, render }: { round: RoundSummary; render: Render }) {
  return (
    <div className="summary__round-body">
      {round.partial && (
        <p className="summary__partial" data-testid="summary-partial">
          Part of this round is missing from the summary. Show details for everything on record.
        </p>
      )}
      {round.players.map((p) => (
        <Player key={p.playerId} player={p} final={round.final} render={render} />
      ))}
      {round.moments.map((m, i) => (
        <p className={`summary__moment summary__moment--${m.kind}`} key={i} data-testid={`summary-moment-${m.kind}`}>
          <Moment moment={m} name={render.name} />
        </p>
      ))}
    </div>
  )
}

function Player({ player, final, render }: { player: PlayerSummary; final: boolean; render: Render }) {
  return (
    <section className="summary__player" data-testid={`summary-player-${player.playerId}`}>
      <h3 className="summary__player-header">
        <span className="summary__player-name">{render.name(player.playerId)}</span>
        {player.fame !== null && (
          <span className="summary__fame" data-testid="summary-fame">
            {final ? 'scored' : 'earned'} <FamePill value={player.fame} title={final ? 'Final Flip fame' : 'Fame generated this round'} />
          </span>
        )}
      </h3>
      {(player.rows.length > 0 || player.bonus > 0) && (
        <ul className="summary__rows">
          {player.rows.map((row, i) => (
            <Row key={i} row={row} render={render} />
          ))}
          {player.bonus > 0 && (
            <li className="summary__row">
              <span className="summary__mark" aria-hidden="true">
                ★
              </span>
              <span className="summary__text">
                Includes +<FamePill value={player.bonus} /> from the Critic's Choice
              </span>
            </li>
          )}
        </ul>
      )}
      {player.note && <p className="summary__note">{NOTES[player.note]}</p>}
    </section>
  )
}

function Row({ row, render }: { row: SummaryRow; render: Render }) {
  if (row.kind === 'action') {
    return (
      <li className={`summary__row summary__row--${row.verb}`} data-testid="summary-action">
        <span className="summary__mark">{row.number}</span>
        <div className="summary__text">
          {row.verb === 'hire' ? 'Hired' : 'Dismissed'} {render.card(row.cardId)}
          {row.outcomes.length > 0 && (
            <div className="summary__outcomes">
              <Outcomes outcomes={row.outcomes} owner={row.cardId} render={render} />
            </div>
          )}
        </div>
        <span className="summary__cost">
          <FamePill value={row.cost > 0 ? `−${row.cost}` : 0} title="Fame paid" />
        </span>
      </li>
    )
  }
  if (row.kind === 'ability') {
    return (
      <li className="summary__row" data-testid="summary-ability">
        <span className="summary__mark" aria-hidden="true">
          ✦
        </span>
        <span className="summary__text">
          {render.card(row.cardId)} <Outcomes outcomes={row.outcomes} owner={row.cardId} render={render} />
        </span>
      </li>
    )
  }
  return (
    <li className={`summary__row summary__row--${row.use === 'kept' ? 'kept' : 'used'}`} data-testid="summary-big-button">
      <span className="summary__mark" aria-hidden="true">
        ●
      </span>
      <span className="summary__text">
        {row.use === 'kept' && 'Kept the Big Button'}
        {row.use === 'market' && 'Used the Big Button to replace the market'}
        {row.use === 'grid' && 'Used the Big Button to flip a new grid'}
        {row.fameBefore !== undefined && row.fameAfter !== undefined && (
          <>
            : <FamePill value={row.fameBefore} /> → <FamePill value={row.fameAfter} />
          </>
        )}
      </span>
    </li>
  )
}

function joined(nodes: ReactNode[]): ReactNode {
  return nodes.map((node, i) => (
    <Fragment key={i}>
      {i > 0 && (i === nodes.length - 1 ? ' and ' : ', ')}
      {node}
    </Fragment>
  ))
}

function Outcomes({ outcomes, owner, render }: { outcomes: LogOutcome[]; owner: CardId; render: Render }) {
  return joined(outcomes.map((o) => outcomeText(o, owner, render)))
}

function outcomeText(o: LogOutcome, owner: CardId, { card, name }: Render): ReactNode {
  const paid = (cost: number) =>
    cost > 0 && (
      <>
        {' '}
        for <FamePill value={cost} />
      </>
    )
  switch (o.kind) {
    case 'dismissed':
      return (
        <>
          dismissed {o.cardId === owner ? 'itself' : card(o.cardId)}
          {paid(o.cost)}
        </>
      )
    case 'hired':
      return (
        <>
          hired {card(o.cardId)}
          {o.fromPlayerId && ` from ${name(o.fromPlayerId)}'s dismissed cards`}
          {paid(o.cost)}
        </>
      )
    case 'gainedFame':
      return (
        <>
          gave +<FamePill value={o.amount} />
        </>
      )
    case 'extraAction':
      return o.amount === 1 ? 'an extra action' : `${o.amount} extra actions`
    case 'discardedFromMarket':
      return <>cleared {joined(o.cardIds.map(card))} from the market</>
    case 'bigButtonReady':
      return o.everyone ? "turned everyone's Big Button face up" : 'turned the Big Button face up'
    case 'placedInDeck':
      return o.playerId === null ? 'went into the toon deck' : `went into ${name(o.playerId)}'s deck`
  }
}

function Moment({ moment: m, name }: { moment: TableMoment; name: Render['name'] }) {
  switch (m.kind) {
    case 'criticsChoice':
      return <>{m.playerId && name(m.playerId)} takes the Critic's Choice card</>
    case 'endgame':
      return m.playerIds.length > 0 ? (
        <>
          {joined(m.playerIds.map(name))} reached <FamePill value={m.threshold} />. One Final Flip decides it
        </>
      ) : (
        <>The toon deck ran out. One Final Flip decides it</>
      )
    case 'tiebreak':
      return <>Tied for the lead: {m.flips === 1 ? 'one more flip' : `${m.flips} more flips`} to settle it</>
    case 'winner':
      return m.playerIds.length === 1 ? <>{name(m.playerIds[0])} wins!</> : <>A shared win: {joined(m.playerIds.map(name))}</>
    case 'soloResult':
      return m.won ? (
        <>
          You win with <FamePill value={m.fame} /> of <FamePill value={m.threshold} />
        </>
      ) : (
        <>You lose: the toon deck ran out before you reached {<FamePill value={m.threshold} />}</>
      )
  }
}
