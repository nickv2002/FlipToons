import { useEffect, useRef, useState } from 'react'
import type { AnimationSpeed } from '../animation/plan'
import { TouchModeToggle } from './TouchModeToggle'

export type SettingsMenuProps = {
  touchMode: boolean
  onTouchModeChange: (next: boolean) => void
  animationSpeed: AnimationSpeed
  onAnimationSpeedChange: (next: AnimationSpeed) => void
  muted: boolean
  onMutedChange: (next: boolean) => void
}

const SPEEDS: { value: AnimationSpeed; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'fast', label: 'Fast' },
  { value: 'off', label: 'Off' },
]

export function SettingsMenu({ touchMode, onTouchModeChange, animationSpeed, onAnimationSpeedChange, muted, onMutedChange }: SettingsMenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="settings-menu" ref={root}>
      <button type="button" className="settings-menu__button btn-pill" data-testid="open-settings" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Settings
      </button>
      {open && (
        <div className="settings-menu__panel" data-testid="settings-panel" role="group" aria-label="Settings">
          <div className="settings-menu__row" role="group" aria-label="Card animations">
            <span>Card animations</span>
            <div className="settings-menu__speeds">
              {SPEEDS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  className="settings-menu__speed"
                  aria-pressed={animationSpeed === value}
                  data-testid={`animation-speed-${value}`}
                  onClick={() => onAnimationSpeedChange(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="settings-menu__note">Slow makes it easy to see what the other players do. Off shows every move at once.</p>
          <label className="settings-menu__check" data-testid="mute-toggle">
            <input type="checkbox" checked={muted} onChange={(e) => onMutedChange(e.target.checked)} />
            Mute sound
          </label>
          <TouchModeToggle touchMode={touchMode} onChange={onTouchModeChange} />
        </div>
      )}
    </div>
  )
}
