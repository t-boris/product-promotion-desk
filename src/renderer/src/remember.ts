import { noteProblem } from '../../shared/problems'

/** Keeps a choice of this window for the next start. A storage that refuses (a private window, a full one) loses the choice and nothing else. */
export function remember(storage: () => { setItem(key: string, value: string): void } | undefined, key: string, value: string): void {
  try {
    storage()?.setItem(key, value)
  } catch (error) {
    noteProblem('window', `"${key}" is not remembered`, error)
  }
}
