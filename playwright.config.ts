import { defineConfig, devices } from '@playwright/test'

const port = 4173
const base = process.env.PAGES_BASE || '/'
export default defineConfig({
  testDir: 'tests/browser', timeout: 55000, fullyParallel: false, workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:' + port + base,
    launchOptions: { executablePath: process.env.GEOCOLETA_CHROMIUM || undefined },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --outDir dist-e2e --host 127.0.0.1 --port ' + port + ' --strictPort',
    url: 'http://127.0.0.1:' + port + base, timeout: 20000,
  },
})
