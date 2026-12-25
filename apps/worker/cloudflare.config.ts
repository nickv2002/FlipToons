import { bindings, defineConfig, exports } from 'cf/config'
import * as entrypoint from './worker.ts' with { type: 'cf-worker' }

// `--mode beta` is beta.fliptoons.win. No mode, or one of these that the tools pick by themselves, is production.
const PRODUCTION_MODES = [undefined, 'production', 'development', 'test']

export default defineConfig(({ mode }) => {
  const beta = mode === 'beta'
  // A mistyped mode must not fall through to production.
  if (!beta && !PRODUCTION_MODES.includes(mode)) throw new Error(`Unknown mode "${mode}": use --mode beta, or no mode for production.`)

  // Two separate Workers, each with its own rooms.
  const name = beta ? 'fliptoons-beta' : 'fliptoons'

  return {
    worker: {
      name,
      entrypoint,
      compatibilityDate: '2026-08-01',
      domains: beta ? ['beta.fliptoons.win'] : ['fliptoons.win', 'www.fliptoons.win'],
      workersDev: false,
      previewUrls: false,
      observability: { enabled: true },
      // The files come from `publicDir` in vite.config.ts.
      assets: { runWorkerFirst: true },
      env: {
        ROOMS: bindings.durableObject({ worker: name, exportName: 'RoomDurableObject' }),
        ASSETS: bindings.assets(),
      },
      // These namespaces exist and hold live rooms. Renaming, deleting or changing the storage of this entry affects them.
      exports: {
        RoomDurableObject: exports.durableObject({ storage: 'sqlite' }),
      },
    },
  }
})
