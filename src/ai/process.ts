// Runs one CLI process to completion. The contract: this function never throws and never leaves a process behind.
// A timeout, an abort or an output overflow kills the whole process group (the CLI may have spawned helpers),
// first politely and then forcefully, so a hanging engine can neither block nor crash the application (REQ-005).

import { noteProblem } from '../shared/problems'
import { spawn, type ChildProcess } from 'node:child_process'

export interface ProcessOptions {
  command: string
  args: string[]
  /** Written to the child's stdin, which is then closed. */
  stdin?: string
  cwd?: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  signal?: AbortSignal
  maxStdoutBytes?: number
  /** Delay between SIGTERM and SIGKILL. */
  killGraceMs?: number
  /** Called with each complete stderr line (progress hints from the CLI). */
  onStderrLine?: (line: string) => void
}

export type ProcessOutcome = 'exited' | 'timeout' | 'aborted' | 'spawn_error' | 'output_limit'

export interface ProcessResult {
  outcome: ProcessOutcome
  exitCode: number | null
  signal: NodeJS.Signals | null
  stdout: string
  /** Last part of stderr only; enough to explain a failure. */
  stderr: string
  spawnError?: NodeJS.ErrnoException
  durationMs: number
}

const STDERR_TAIL_BYTES = 16 * 1024
const DEFAULT_MAX_STDOUT = 8 * 1024 * 1024

export function runProcess(options: ProcessOptions): Promise<ProcessResult> {
  const startedAt = Date.now()
  return new Promise<ProcessResult>((resolve) => {
    const base = { exitCode: null, signal: null, stdout: '', stderr: '' }
    if (options.signal?.aborted) {
      resolve({ ...base, outcome: 'aborted', durationMs: 0 })
      return
    }
    let child: ChildProcess
    try {
      child = startChild(options)
    } catch (error) {
      resolve({ ...base, outcome: 'spawn_error', spawnError: error as NodeJS.ErrnoException, durationMs: Date.now() - startedAt })
      return
    }
    new SupervisedRun(child, options, startedAt, resolve).start()
  })
}

function startChild(options: ProcessOptions): ChildProcess {
  return spawn(options.command, options.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    // Own process group so that the whole tree can be killed with one signal.
    detached: process.platform !== 'win32',
    windowsHide: true
  })
}

/** Sends the signal to the whole process group of the child, or to the child alone where that is not possible. */
function signalGroup(child: ChildProcess, sig: NodeJS.Signals): void {
  try {
    if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, sig)
    else child.kill(sig)
  } catch {
    try {
      child.kill(sig)
    } catch (error) {
      // Usually already gone.
      noteProblem('ai', `The signal ${sig} did not reach the engine`, error)
    }
  }
}

/** Takes text as it comes and gives `onLine` each complete line that is not empty. */
function lineReader(onLine: (line: string) => void): (text: string) => void {
  let rest = ''
  return (text) => {
    rest += text
    let newline = rest.indexOf('\n')
    while (newline >= 0) {
      const line = rest.slice(0, newline).trim()
      rest = rest.slice(newline + 1)
      if (line) onLine(line)
      newline = rest.indexOf('\n')
    }
    if (rest.length > STDERR_TAIL_BYTES) rest = ''
  }
}

/** One started child: collects what it prints, stops it when it must be stopped, and calls `resolve` once with how it ended. */
class SupervisedRun {
  private outcome: ProcessOutcome = 'exited'
  private settled = false
  private stdoutBytes = 0
  private readonly stdoutChunks: Buffer[] = []
  private stderrTail = ''
  private timeoutTimer: NodeJS.Timeout | undefined
  private killTimer: NodeJS.Timeout | undefined
  private hardTimer: NodeJS.Timeout | undefined
  private readonly maxStdout: number
  private readonly grace: number
  private readonly readStderrLines: ((text: string) => void) | null

  constructor(
    private readonly child: ChildProcess,
    private readonly options: ProcessOptions,
    private readonly startedAt: number,
    private readonly resolve: (result: ProcessResult) => void
  ) {
    this.maxStdout = options.maxStdoutBytes ?? DEFAULT_MAX_STDOUT
    this.grace = options.killGraceMs ?? 1500
    this.readStderrLines = options.onStderrLine ? lineReader(options.onStderrLine) : null
  }

  /** Watches the child and gives it its input. */
  start(): void {
    const { child, options } = this
    this.timeoutTimer = setTimeout(() => this.terminate('timeout'), options.timeoutMs)
    options.signal?.addEventListener('abort', this.onAbort, { once: true })

    child.once('error', (error: NodeJS.ErrnoException) => {
      // Without a pid the process never started (ENOENT, EACCES, ...).
      if (child.pid === undefined) {
        this.outcome = 'spawn_error'
        this.finish(null, null, error)
      }
    })
    child.stdout?.on('data', (chunk: Buffer) => this.takeStdout(chunk))
    child.stderr?.on('data', (chunk: Buffer) => this.takeStderr(chunk))
    child.once('close', (code, sig) => this.finish(code, sig))

    // A child that exits without reading its input raises EPIPE on stdin; that is not our failure.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(options.stdin ?? '')
  }

  private readonly onAbort = (): void => this.terminate('aborted')

  private takeStdout(chunk: Buffer): void {
    this.stdoutBytes += chunk.length
    if (this.stdoutBytes > this.maxStdout) {
      if (this.outcome === 'exited') this.terminate('output_limit')
      return
    }
    this.stdoutChunks.push(chunk)
  }

  private takeStderr(chunk: Buffer): void {
    const text = chunk.toString('utf8')
    this.stderrTail = (this.stderrTail + text).slice(-STDERR_TAIL_BYTES)
    this.readStderrLines?.(text)
  }

  private terminate(reason: ProcessOutcome): void {
    if (this.outcome === 'exited') this.outcome = reason
    signalGroup(this.child, 'SIGTERM')
    this.killTimer ??= setTimeout(() => signalGroup(this.child, 'SIGKILL'), this.grace)
    // If even SIGKILL leaves the pipes open, give up waiting and report what we have.
    this.hardTimer ??= setTimeout(() => {
      this.child.stdout?.destroy()
      this.child.stderr?.destroy()
      this.finish(null, 'SIGKILL')
    }, this.grace + 2000)
  }

  private finish(exitCode: number | null, signal: NodeJS.Signals | null, spawnError?: NodeJS.ErrnoException): void {
    if (this.settled) return
    this.settled = true
    clearTimeout(this.timeoutTimer)
    clearTimeout(this.killTimer)
    clearTimeout(this.hardTimer)
    this.options.signal?.removeEventListener('abort', this.onAbort)
    this.resolve({
      outcome: this.outcome,
      exitCode,
      signal,
      stdout: Buffer.concat(this.stdoutChunks).toString('utf8'),
      stderr: this.stderrTail,
      spawnError,
      durationMs: Date.now() - this.startedAt
    })
  }
}
