// One drawing per card id, all in one style (assets/icons/STYLE.md). A new
// card needs a new `${id}.svg` there; cardIcons.test.ts fails without it.
const urls = import.meta.glob<string>('./assets/icons/*.svg', { eager: true, query: '?url', import: 'default' })

export function cardIconUrl(id: string): string | undefined {
  return urls[`./assets/icons/${id}.svg`]
}
