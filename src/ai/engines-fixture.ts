// The stand-in for the engine CLIs that the engines*.test.ts files share. Not part of the application: only tests import this file.

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'

// A tiny stand-in for the real CLIs. It records its argv, stdin and working directory, then behaves according to
// FAKE_MODE. No real claude/codex binary and no network are involved.
const FAKE_CLI = `#!/bin/sh
LOG="$FAKE_LOG_DIR"
if [ -n "$LOG" ]; then
  : > "$LOG/argv"
  for a in "$@"; do printf '[%s]\\n' "$a" >> "$LOG/argv"; done
fi
if [ "$1" = "--version" ]; then
  if [ "$FAKE_MODE" = "badversion" ]; then echo "boom" >&2; exit 3; fi
  echo "\${FAKE_VERSION:-1.2.3 (Fake CLI)}"
  exit 0
fi
input=$(cat)
if [ -n "$LOG" ]; then
  printf '%s' "$input" > "$LOG/stdin"
  pwd > "$LOG/cwd"
  ls -A . > "$LOG/cwdlist"
fi
case "$FAKE_MODE" in
  ok) printf 'ANSWER:%s\\n' "$input" ;;
  print) printf '%s\\n' "$FAKE_OUT" ;;
  fail) echo "something broke" >&2; exit 2 ;;
  auth) echo "Error: not logged in. Please run login." >&2; exit 1 ;;
  empty) ;;
  hang)
    echo $$ > "$LOG/pid"
    sleep 30 &
    echo $! > "$LOG/childpid"
    wait ;;
  codexlog)
    printf 'OpenAI Codex\n--------\nuser\nthe whole prompt\nweb search: \nweb search: swiss ephemeris history\ncodex\n{"x":1}\ntokens used\n12\n' >&2
    printf '%s\n' '{"x":1}' ;;
  codexjson)
    cat >&2 <<'EOT'
OpenAI Codex
--------
user
the whole prompt
codex
I will search for sources first.
web search: swiss ephemeris history
codex
Here is the result.
{
  "text": "A post.",
  "sources": [
    { "title": "Swiss Ephemeris", "url": "https://www.astro.com/swisseph/" }
  ],
  "statesProductFacts": false
}
tokens used
12
EOT
    printf '%s\n' '{"x":1}' ;;
  crash) kill -SEGV $$ ;;
  huge) yes x | head -c 200000 ;;
esac
`

export let dir: string
export let binDir: string
export let logDir: string

function writeCli(name: string): void {
  const path = join(binDir, name)
  writeFileSync(path, FAKE_CLI)
  chmodSync(path, 0o755)
}

export function env(mode: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { PATH: '/usr/bin:/bin', FAKE_MODE: mode, FAKE_LOG_DIR: logDir, ...extra }
}

export const read = (name: string): string => readFileSync(join(logDir, name), 'utf8')

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function until(condition: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (condition()) return
    await new Promise((r) => setTimeout(r, 25))
  }
}

export const LAUNCH = { command: '/Apps/PPD.app/Contents/MacOS/PPD', args: ['/Apps/PPD.app/Contents/Resources/app.asar/out/main/mcp-shim.js'], env: { ELECTRON_RUN_AS_NODE: '1', PPD_MCP_SOCKET: '/tmp/ppd.sock', PPD_MCP_TOKEN: 'tok"1' } }

/** Gives every test of the file that calls it a fresh folder with the two stand-ins, and removes it afterwards. */
export function useFakeClis(): void {
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'ppd-ai-test-')))
    binDir = join(dir, 'bin')
    logDir = join(dir, 'log')
    mkdirSync(binDir)
    mkdirSync(logDir)
    writeCli('claude')
    writeCli('codex')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })
}
