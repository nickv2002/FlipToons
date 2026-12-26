import type { AnimationSpeed } from './animation/plan'

const SETTINGS_KEY = 'fliptoons.settings.v1'

export type Settings = { touchMode: boolean; lastName: string; logDetails: boolean; muted: boolean; animationSpeed?: AnimationSpeed }

const DEFAULT_SETTINGS: Settings = { touchMode: true, lastName: '', logDetails: false, muted: false }

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<Settings>
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(partial: Partial<Settings>): void {
  try {
    const current = loadSettings()
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...current, ...partial }))
  } catch {
    // Private browsing, or storage disabled. Not being able to remember
    // settings is a degraded experience, not a broken one.
  }
}

// Slow until the player picks, so a newcomer can follow the table.
export function animationSpeedOf({ animationSpeed }: Settings): AnimationSpeed {
  if (animationSpeed === 'slow' || animationSpeed === 'fast' || animationSpeed === 'off') return animationSpeed
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'slow'
}
