import type { Season } from '../../../../packages/engine/cards/types'
import season1 from '../assets/ui/season-1.svg'
import season2 from '../assets/ui/season-2.svg'
import { OptionCards } from './OptionCards'

// Which season's cards to play with, shared by the solo and host panels.
export function SeasonOption({ value, onChange }: { value: Season; onChange: (value: Season) => void }) {
  return (
    <OptionCards
      label="Season"
      value={value}
      onChange={(next) => onChange(next as Season)}
      options={[
        { value: 1, label: 'Season 1', icons: [season1], testId: 'season-1' },
        { value: 2, label: 'Season 2', icons: [season2], testId: 'season-2' },
        { value: 'both', label: 'Season 1+2', icons: [season1, season2], testId: 'season-both' },
      ]}
    />
  )
}
