// Failures the application lives through (a file that could not be cleaned up, a look at a page that failed): the work goes on without them, and
// they are still said once in the application's log. Code that has a log of its own writes there; this is for the code that has none.

export type ProblemSink = (source: string, text: string) => void

/** The same line again within this time is not written again: a look that is repeated every second would fill the log with one failure. */
const SAME_LINE_MS = 10 * 60_000
const MAX_REMEMBERED = 200

const toConsole: ProblemSink = (source, text) => console.warn(`[${source}] ${text}`)
let sink: ProblemSink = toConsole
const written = new Map<string, number>()
/** Lines said before the log was open (the vault is read before the database): the log gets them when it is given. */
let early: [string, string][] | null = []
const MAX_EARLY = 50

/** Where the lines go: the main process gives the application's log. `null` puts the console back. */
export function setProblemSink(next: ProblemSink | null): void {
  sink = next ?? toConsole
  written.clear()
  const waiting = early ?? []
  early = next ? null : []
  if (next) for (const [source, text] of waiting) write(source, text)
}

/**
 * Says a failure that stops nothing. It never throws. `error` is added in its own words: leave it out where those words may carry what must not be
 * in a log (a parser quotes the text it could not read).
 */
export function noteProblem(source: string, what: string, error?: unknown): void {
  const text = error === undefined ? what : `${what}: ${error instanceof Error ? error.message : String(error)}`
  const key = `${source}\n${text}`
  const now = Date.now()
  const last = written.get(key)
  if (last !== undefined && now - last < SAME_LINE_MS) return
  if (written.size >= MAX_REMEMBERED) written.clear()
  written.set(key, now)
  if (early && early.length < MAX_EARLY) early.push([source, text])
  write(source, text)
}

function write(source: string, text: string): void {
  try {
    sink(source, text)
  } catch {
    // The log is a table of the database, which is closed at quit: the console is what is left.
    toConsole(source, text)
  }
}

/** The value of a JSON text, or undefined when it is not JSON. */
export function jsonOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
