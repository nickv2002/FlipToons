import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

// Set by playwright.config.ts so two checkouts can run at once. Unset, the plugin picks a free port.
const inspectorPort = Number(process.env.WORKER_INSPECTOR_PORT) || undefined

export default defineConfig({
  plugins: [cloudflare({ inspectorPort })],
  // The Worker serves apps/web's build, so build that first.
  publicDir: '../web/dist',
  // `cf deploy` uploads any source map in the build.
  environments: { ssr: { build: { sourcemap: false } } },
  // 8787 is where apps/web looks for the Worker in dev. CORS is off so the Worker's own headers apply, which a phone on the LAN needs.
  server: { port: 8787, strictPort: true, cors: false },
})
