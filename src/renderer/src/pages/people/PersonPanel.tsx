import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Person, PersonDetail, PersonFields, PersonInteraction } from '../../../../shared/people'
import { call, useAction, useQuery } from '../../hooks'
import { ErrorNote, IconButton, Loading } from '../../ui'
import { AddressLink } from '../AddressLink'
import { PersonForm } from './PersonForm'
import { PersonHistory } from './PersonHistory'
import { PersonNames } from './PersonJoin'
import { HISTORY_STEP, mergeInteractions, platformText, seenLine, type Locale } from './people-view'

type KnownPlatforms = readonly { platform: string; label: string }[]

/** The top of the panel: what is said of the person, and Close. */
function PanelHead({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <header className="people-panel-head">
      <div className="people-panel-title">{children}</div>
      <IconButton icon="xmark" label="Close" onClick={onClose} data-panel-close data-testid="person-close" />
    </header>
  )
}

/** Under the name: the platform, when they were seen, and the way to their profile. */
function PersonMeta({ person, knownPlatforms, now, locale }: { person: Person; knownPlatforms: KnownPlatforms; now: Date; locale: Locale }) {
  return (
    <p className="muted people-panel-meta" data-testid="person-meta">
      {person.platform !== '' && <span data-no-i18n={knownPlatforms.some((p) => p.platform === person.platform) ? undefined : true}>{platformText(person.platform, knownPlatforms)}</span>}
      <span>{seenLine(person, now, locale)}</span>
      {person.profileUrl !== '' && (
        <AddressLink url={person.profileUrl} testId="person-profile">
          Open profile
        </AddressLink>
      )}
    </p>
  )
}

/** What the panel of a kept person begins with: the name, the line under it, and the person's other names. */
function PersonHead({ person, knownPlatforms, now, locale, onNamesChanged }: { person: Person; knownPlatforms: KnownPlatforms; now: Date; locale: Locale; onNamesChanged: () => void }) {
  return (
    <>
      <h2>
        <span data-no-i18n>{person.handle}</span>
      </h2>
      <PersonMeta person={person} knownPlatforms={knownPlatforms} now={now} locale={locale} />
      <PersonNames key={person.id} names={person.names} knownPlatforms={knownPlatforms} onChanged={onNamesChanged} />
    </>
  )
}

/** Whether there is a history to show: a person typed by hand and never met has none. */
const hasHistory = (person: Person, interactions: readonly PersonInteraction[]): boolean => person.origin === 'app' || person.times > 0 || interactions.length > 0

interface PersonPanelProps {
  productId: string
  person: Person | null
  start: Partial<PersonFields> | null
  interactions: readonly PersonInteraction[]
  interactionsTotal: number
  historyBusy: boolean
  /** Why the person or more of the history could not be read. */
  error?: string | null
  knownPlatforms: KnownPlatforms
  now: Date
  locale: Locale
  onMoreHistory: () => void
  onClose: () => void
  onSaved: (id: string) => void
  onGone: () => void
  /** Another entry was joined to this person: the core's answer is the person as they are now. */
  onJoined?: (detail: PersonDetail) => void
  /** A joined name was made an entry of its own again. */
  onNamesChanged?: () => void
}

/**
 * A person, in a panel over the right side of the list: who they are, what the application read of them, and the owner's notes. It is not a dialog:
 * the list behind it stays in use. `person` is null for a new person, whose panel is the empty form.
 */
export function PersonPanel({
  productId,
  person,
  start,
  interactions,
  interactionsTotal,
  historyBusy,
  error = null,
  knownPlatforms,
  now,
  locale,
  onMoreHistory,
  onClose,
  onSaved,
  onGone,
  onJoined = () => {},
  onNamesChanged = () => {}
}: PersonPanelProps) {
  const panel = useRef<HTMLElement>(null)
  const id = person?.id ?? null
  // The focus goes into the panel when a person opens (a new person's first field takes it by itself).
  useEffect(() => {
    if (id !== null) panel.current?.querySelector<HTMLElement>('[data-panel-close]')?.focus()
  }, [id])
  return (
    <aside className="people-panel" aria-label="Person" ref={panel} data-testid="person-panel">
      <PanelHead onClose={onClose}>{person ? <PersonHead person={person} knownPlatforms={knownPlatforms} now={now} locale={locale} onNamesChanged={onNamesChanged} /> : <h2>A new person</h2>}</PanelHead>
      <div className="people-panel-body">
        <ErrorNote error={error} />
        {person && hasHistory(person, interactions) && <PersonHistory person={person} interactions={interactions} total={interactionsTotal} busy={historyBusy} knownPlatforms={knownPlatforms} now={now} locale={locale} onMore={onMoreHistory} />}
        <PersonForm key={id ?? 'new'} productId={productId} person={person} start={start} knownPlatforms={knownPlatforms} locale={locale} onSaved={onSaved} onGone={onGone} onJoined={onJoined} />
      </div>
    </aside>
  )
}

/**
 * What the core says of a kept person and what has been read of their history so far. The newest answer is followed; a join's own answer stands in
 * its place until the next one comes. `onListChanged`: two entries became one, or one became two.
 */
function usePersonHistory(id: string, onListChanged: () => void) {
  const detail = useQuery('people.get', { id }, ['people'])
  const [seen, setSeen] = useState<PersonInteraction[]>([])
  const newest = detail.data?.interactions
  useEffect(() => {
    if (!newest) return
    setSeen((current) => mergeInteractions(current, newest))
    setJoined(null)
  }, [newest])
  const [more, loadingMore] = useAction(async () => {
    const further = await call('people.interactions', {
      id,
      offset: seen.length,
      limit: HISTORY_STEP
    })
    setSeen((current) => mergeInteractions(current, further.interactions))
  })
  // The person as a join just returned them, until the core's next answer replaces it.
  const [joined, setJoined] = useState<PersonDetail | null>(null)
  const answer = joined ?? detail.data
  const takeJoined = (joined: PersonDetail): void => {
    // The core's answer is shown at once; the person and the list are asked for again.
    setSeen((current) => mergeInteractions(current, joined.interactions))
    setJoined(joined)
    detail.reload()
    onListChanged()
  }
  const startAgain = (): void => {
    // What was done under the separated name is no longer this person's: the history starts again from the core's answer.
    setSeen([])
    setJoined(null)
    detail.reload()
    onListChanged()
  }
  return { answer, error: detail.error, seen, more, loadingMore, takeJoined, startAgain }
}

/**
 * The panel of a kept person: asks the core for the person and the newest of what they did, follows the changes, and reads further back on
 * "Show more". `seed` is the row the owner pressed: the panel opens with it at once, before the answer comes.
 */
export function PersonPanelOf({ productId, id, seed, knownPlatforms, locale, onClose, onSaved, onGone, onListChanged }: { /** Two entries were joined or separated: the rows of the list are no longer right. */ onListChanged: () => void; productId: string; id: string; seed: Person | null; knownPlatforms: KnownPlatforms; locale: Locale; onClose: () => void; onSaved: (id: string) => void; onGone: () => void }) {
  const history = usePersonHistory(id, onListChanged)
  const { answer, error } = history
  const person = answer?.person ?? seed
  if (!person) {
    return (
      <aside className="people-panel" aria-label="Person" data-testid="person-panel">
        <PanelHead onClose={onClose}>{error ? <ErrorNote error={error} /> : <Loading what="Loading the person" />}</PanelHead>
      </aside>
    )
  }
  return (
    <PersonPanel
      productId={productId}
      person={person}
      start={null}
      interactions={history.seen}
      interactionsTotal={answer?.interactionsTotal ?? history.seen.length}
      historyBusy={history.loadingMore.busy}
      error={error ?? history.loadingMore.error}
      knownPlatforms={knownPlatforms}
      now={new Date()}
      locale={locale}
      onMoreHistory={() => void history.more()}
      onClose={onClose}
      onSaved={onSaved}
      onGone={onGone}
      onJoined={history.takeJoined}
      onNamesChanged={history.startAgain}
    />
  )
}
