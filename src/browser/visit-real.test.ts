// The visit to a website for a video on the REAL Electron of this project (REQ-012). Off unless PPD_REAL_ELECTRON=1, like the tests on the real Chrome:
// it starts an Electron of its own with its data in a temporary folder, on a local site at 127.0.0.1; every window stays out of sight.
//
//   PPD_REAL_ELECTRON=1 npx vitest run src/browser/visit-real.test.ts
//
// PPD_PROBE_KEEP=<folder> keeps what was captured there, to look at.

import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { describe, expect, it } from 'vitest'

describe.skipIf(process.env.PPD_REAL_ELECTRON !== '1')('the page of a visit and its camera on the real Electron', () => {
  it('captures every shape at its size and never a password', async () => {
    const keep = process.env.PPD_PROBE_KEEP
    const dir = keep ?? (await mkdtemp(join(tmpdir(), 'ppd-visit-real-')))
    try {
      await build({
        configFile: false,
        logLevel: 'error',
        build: { ssr: resolve('src/browser/visit-probe.ts'), outDir: join(dir, 'program'), target: 'node22', rollupOptions: { external: ['electron'], output: { format: 'cjs', entryFileNames: 'probe.cjs' } } },
        ssr: { noExternal: true, external: ['electron'] }
      })
      const electron = createRequire(import.meta.url)('electron') as unknown as string
      const child = spawn(electron, [join(dir, 'program', 'probe.cjs')], { env: { ...process.env, PPD_PROBE_DIR: dir, PPD_PROBE_FFMPEG: resolve('resources/bin/darwin-arm64/ffmpeg') }, stdio: 'ignore' })
      const ended = await Promise.race([new Promise((done) => child.on('exit', done)), new Promise((done) => setTimeout(() => done('timeout'), 170_000))])
      if (ended === 'timeout') child.kill('SIGKILL')
      const checks = JSON.parse(await readFile(join(dir, 'checks.json'), 'utf8')) as { name: string; ok: boolean; detail: string }[]
      for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.name}${c.detail ? `: ${c.detail}` : ''}`)
      expect(checks.filter((c) => !c.ok)).toEqual([])
      expect(checks.length).toBeGreaterThan(80)
    } finally {
      if (!keep) await rm(dir, { recursive: true, force: true })
    }
  }, 200_000)
})
