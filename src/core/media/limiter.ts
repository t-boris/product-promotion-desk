// A few tasks at a time: the rest wait their turn, and beyond a few waiting they are refused at once.

/** Runs `task` when fewer than `running` tasks run; at most `waiting` more wait, and one beyond that is refused with `refusal()`. */
export function createLimiter(running: number, waiting: number, refusal: () => Error): <T>(task: () => Promise<T>) => Promise<T> {
  let now = 0
  const queue: (() => void)[] = []
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (now < running) now += 1
    else if (queue.length >= waiting) throw refusal()
    // Resumed with the place of the task that finished: it is still counted, so no newcomer takes it first.
    else await new Promise<void>((resume) => queue.push(resume))
    try {
      return await task()
    } finally {
      // A task that failed gives its place on as one that succeeded does.
      const next = queue.shift()
      if (next) next()
      else now -= 1
    }
  }
}
