// The versions of a letter: a new text never replaces an older one, and it is approved anew.
import type { LetterVersion } from '../../shared/outreach'
import type { OutreachStore, StoredLetter } from './store'

export function addVersion(store: OutreachStore, letter: StoredLetter, version: Omit<LetterVersion, 'n' | 'at' | 'approvedAt'>, facts = letter.facts): void {
  const { versions, reasons, replyTo } = letter
  store.setLetter(letter.id, { versions: [...versions, { ...version, n: (versions.at(-1)?.n ?? 0) + 1, at: store.now(), approvedAt: null }], facts, reasons, replyTo })
}
