import { spawnSync } from 'node:child_process'

const env = {
  ...process.env,
  PAGES_BASE: process.env.PAGES_BASE || '/geocoleta-qa/',
  VITE_SUPABASE_URL: 'https://geocoleta-qa.example',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_geocoleta_teste_local',
}
for (const args of [
  ['node_modules/typescript/bin/tsc', '--noEmit'],
  ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-e2e'],
  ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
