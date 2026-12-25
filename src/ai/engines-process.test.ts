import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AiError } from '../core/ports'
import { ClaudeCodeEngine } from './claude-code'
import { CodexEngine } from './codex'
import { alive, binDir, dir, env, logDir, read, until, useFakeClis } from './engines-fixture'

useFakeClis()

describe('Codex isolation', () => {
  it('starts in a fresh empty temp directory, hands the same folder to --cd, and removes it afterwards', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'x' })
    const cwd = read('cwd').trim()
    expect(cwd.startsWith(realpathSync(tmpdir()))).toBe(true)
    expect(cwd).not.toBe(realpathSync(process.cwd()))
    expect(cwd).not.toBe(realpathSync(homedir()))
    expect(read('cwdlist').trim()).toBe('') // nothing in it to read
    const argv = read('argv').split('\n').filter(Boolean)
    // --cd gets the same folder (macOS reports the physical path, so compare the unique folder name).
    const cd = argv[argv.indexOf('[--cd]') + 1].slice(1, -1)
    expect(basename(cd)).toBe(basename(cwd))
    expect(existsSync(cwd)).toBe(false) // removed
  })

  it('removes the temp directory when the run fails', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('fail') })
    await expect(engine.run({ label: 't', prompt: 'x' })).rejects.toMatchObject({ kind: 'failed' })
    expect(existsSync(read('cwd').trim())).toBe(false)
  })

  it('ignores a caller-supplied folder: the engine can read files, so it is never pointed at a real one', async () => {
    const project = join(dir, 'project')
    mkdirSync(project)
    writeFileSync(join(project, 'secret.txt'), 'x')
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'x', cwd: project })
    expect(read('cwd').trim()).not.toBe(realpathSync(project))
    expect(read('cwdlist').trim()).toBe('')
    expect(read('argv')).not.toContain(project)
  })

  it('keeps the read-only sandbox and ignores the user configuration that could enable MCP servers or tools', async () => {
    await new CodexEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 't', prompt: 'x' })
    const argv = read('argv')
    expect(argv).toContain('[--sandbox]\n[read-only]')
    expect(argv).toContain('[--ignore-user-config]')
  })
})

describe('failure mapping (an engine problem never crashes the app)', () => {
  const task = { label: 'job', prompt: 'x' }

  it('maps a non-zero exit to failed and keeps stderr', async () => {
    const error = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('fail') }).run(task).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
    expect(error).toMatchObject({ kind: 'failed' })
    expect((error as AiError).message).toMatch(/something broke/)
  })

  it('maps a sign-in problem to unavailable', async () => {
    await expect(new CodexEngine({ searchPaths: [binDir], env: env('auth') }).run(task)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('maps an empty answer to invalid_output', async () => {
    await expect(new ClaudeCodeEngine({ searchPaths: [binDir], env: env('empty') }).run(task)).rejects.toMatchObject({ kind: 'invalid_output' })
  })

  it('survives a crashing process (segfault) as a failed run', async () => {
    await expect(new ClaudeCodeEngine({ searchPaths: [binDir], env: env('crash') }).run(task)).rejects.toMatchObject({ kind: 'failed' })
  })

  it('rejects with unavailable when the binary is missing', async () => {
    const empty = join(dir, 'empty')
    mkdirSync(empty)
    await expect(new ClaudeCodeEngine({ searchPaths: [empty], env: env('ok') }).run(task)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('maps an unstartable command to unavailable', async () => {
    const notExecutable = join(binDir, 'broken')
    writeFileSync(notExecutable, '#!/nonexistent/interpreter\n')
    chmodSync(notExecutable, 0o755)
    const engine = new ClaudeCodeEngine({ commandOverride: notExecutable, env: env('ok') })
    await expect(engine.run(task)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('stops a run that produces more output than allowed', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('huge'), maxOutputBytes: 1000 })
    await expect(engine.run(task)).rejects.toMatchObject({ kind: 'invalid_output' })
  })
})

describe('timeout and cancellation', () => {
  it('enforces the timeout and kills the whole process group', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('hang'), killGraceMs: 200 })
    await expect(engine.run({ label: 'slow', prompt: 'x', timeoutMs: 400 })).rejects.toMatchObject({ kind: 'timeout' })
    const pid = Number(read('pid').trim())
    const childPid = Number(read('childpid').trim())
    await until(() => !alive(pid) && !alive(childPid))
    expect(alive(pid)).toBe(false)
    expect(alive(childPid)).toBe(false)
  })

  it('cancels through the abort signal and kills the process group', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('hang'), killGraceMs: 200 })
    const controller = new AbortController()
    const running = engine.run({ label: 'slow', prompt: 'x' }, { signal: controller.signal })
    await until(() => existsSync(join(logDir, 'childpid')))
    controller.abort()
    await expect(running).rejects.toMatchObject({ kind: 'cancelled' })
    const childPid = Number(read('childpid').trim())
    await until(() => !alive(childPid))
    expect(alive(childPid)).toBe(false)
  })

  it('does not start a process when the signal is already aborted', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    const controller = new AbortController()
    controller.abort()
    await expect(engine.run({ label: 't', prompt: 'x' }, { signal: controller.signal })).rejects.toMatchObject({ kind: 'cancelled' })
    expect(existsSync(join(logDir, 'argv'))).toBe(false)
  })
})

describe('isolation', () => {
  it('runs in an empty scratch directory that is removed afterwards, not in the project', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'x' })
    const cwd = read('cwd').trim()
    expect(cwd.startsWith(realpathSync(tmpdir()))).toBe(true)
    expect(cwd).not.toBe(realpathSync(process.cwd()))
    expect(existsSync(cwd)).toBe(false)
  })

  it('reports progress from the CLI', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    const messages: string[] = []
    await engine.run({ label: 'job', prompt: 'x' }, { onProgress: (m) => messages.push(m) })
    expect(messages[0]).toMatch(/Starting Claude Code/)
    expect(messages.at(-1)).toMatch(/Finished job/)
  })
})
