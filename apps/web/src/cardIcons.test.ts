import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { allCards } from '../../../packages/engine/cards'

const ICONS = join(import.meta.dir, 'assets/icons')
const files = readdirSync(ICONS).filter((name) => name.endsWith('.svg'))
// The start and setup screens' pictures: same template and palette, no card.
const uiFiles = readdirSync(join(ICONS, '../ui')).map((name) => `../ui/${name}`)
const guide = readFileSync(join(ICONS, 'STYLE.md'), 'utf8')
const template = guide.match(/<svg xmlns.*<g id="a">/)![0]
const palette = new Set(['none', '#fff', ...guide.match(/#[0-9a-f]{6}\b/g)!])

describe('card icons', () => {
  test('every card has exactly one icon', () => {
    expect(files.map((name) => name.replace('.svg', '')).sort()).toEqual(allCards.map((card) => card.id).sort())
  })

  test.each([...files, ...uiFiles])('%s follows the style guide', (name) => {
    const svg = readFileSync(join(ICONS, name), 'utf8').trim()
    expect(svg.startsWith(template)).toBe(true)
    expect([...svg.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((m) => m[1]).filter((colour) => !palette.has(colour))).toEqual([])
  })
})
