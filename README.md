# FlipToons (digital adaptation)

A free-to-play, unofficial fan-made digital implementation of the FlipToons board game by Thunderworks Games. Not affiliated with or endorsed by Thunderworks Games — see [LICENSE](./LICENSE).

Playable end-to-end: solo (local, in-browser) and real 2-4 player multiplayer with room codes, seats, turn order, and a Final Flip. Live at [fliptoons.win](https://fliptoons.win).

## The physical game

This is a digital adaptation of a real board game — buy it and read the rules for yourself:

- **Season 1** — [Buy the game](https://thunderworksgames.com/products/fliptoons-game) · [How to Play video](https://www.youtube.com/watch?v=BP-DW0KpinA) · [Rules PDF](https://cdn.shopify.com/s/files/1/0525/7753/4134/files/FT_Rulebook_10_reduced.pdf)
- **Season 2** — [Buy the game](https://thunderworksgames.com/products/fliptoons-season-2-game) · [How to Play video](https://www.youtube.com/watch?v=04qv_ghSCAY) · [Rules PDF](https://cdn.shopify.com/s/files/1/0525/7753/4134/files/FlipToons2_Rulebook_18.pdf)

## Developer info

Requires [bun](https://bun.sh) (runtime, package manager, test runner) plus Node 22.19 or newer for [cf](https://developers.cloudflare.com/cf/) (Cloudflare's CLI, for the multiplayer server; `bun install` installs it, and it does not run under Bun).

```sh
bun install # install dependencies
make play   # web client + Worker together (room-code hosted games)
make web    # web client only, local solo play, no server
```

Run `make help` for the full list of targets (tests, typecheck, lint, e2e).

## Layout

- `packages/engine/` — pure TypeScript rules engine, zero runtime deps
- `apps/worker/` — Cloudflare Worker + Durable Object, hosts multiplayer rooms
- `apps/web/` — React + Vite client
- `e2e/` — Playwright browser tests

See [`CLAUDE.md`](./CLAUDE.md) for the full architecture writeup, engine invariants, and testing notes.

## Third-party assets

The turn-arrival sound (`apps/web/public/audio/card-shuffle.ogg`) is cropped from [Kenney's Casino Audio pack](https://kenney.nl/assets/casino-audio), CC0.

The dragonfly, ostrich, capybara, clownfish, vulture, mole, salamander, axolotl, starfish, and coyote icons (`apps/web/src/assets/icons/`, used where no adequate emoji exists) are from [game-icons.net](https://game-icons.net), CC BY 3.0, by Lorc, Delapouite, and Caro Asercion. The platypus, groundhog, opossum, mongoose, firefly, swordfish, and goldfish icons were drawn for this project.

## License

The code in this repository is MIT licensed — see [LICENSE](./LICENSE). The FlipToons name, rules, and card content belong to Thunderworks Games; this project does not claim any rights to them.
