import { useEffect, useState } from 'react'
import type { Person, PersonDetail, PersonName } from '../../../../shared/people'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'
import { AddressLink } from '../AddressLink'
import { SEARCH_DELAY_MS, joinQuestion, lastLine, platformText, separateQuestion, type Locale } from './people-view'

type KnownPlatforms = readonly { platform: string; label: string }[]

/**
 * The other names of a person (the same human on another platform, joined by the owner): one line for each with its platform, the way to its
 * profile, and a quiet "Separate" that asks once before the name becomes an entry of its own again.
 */
export function PersonNames({ names, knownPlatforms, asking = null, onChanged }: { names: readonly PersonName[]; knownPlatforms: KnownPlatforms; /** The name whose "Separate" was pressed, when the panel opens that way. */ asking?: string | null; onChanged: () => void }) {
  const [confirming, setConfirming] = useState<string | null>(asking)
  const [separate, separating] = useAction(async (id: string) => {
    await call('people.separate', { id })
    setConfirming(null)
    onChanged()
  })
  if (names.length === 0) return null
  return (
    <ul className="people-names" aria-label="Other names" data-testid="person-names">
      {names.map((name) => (
        <li key={name.id} data-testid={`person-name-${name.id}`}>
          <span className="people-name-line">
            <span data-no-i18n>{name.handle}</span>
            {name.platform !== '' && (
              <>
                <span aria-hidden="true"> · </span>
                <span data-no-i18n>{platformText(name.platform, knownPlatforms)}</span>
              </>
            )}
          </span>
          {name.profileUrl !== '' && (
            <AddressLink url={name.profileUrl} testId={`person-name-profile-${name.id}`}>
              Open profile
            </AddressLink>
          )}
          {confirming === name.id ? (
            <span className="people-name-ask" data-testid={`person-name-ask-${name.id}`}>
              <span>{separateQuestion(name)}</span>
              <Button onClick={() => void separate(name.id)} disabled={separating.busy} data-testid={`person-name-separate-yes-${name.id}`}>
                {separating.busy ? 'Separating…' : 'Yes, separate'}
              </Button>
              <Button variant="quiet" onClick={() => setConfirming(null)} disabled={separating.busy}>
                Cancel
              </Button>
            </span>
          ) : (
            <Button variant="quiet" onClick={() => setConfirming(name.id)} disabled={separating.busy} data-testid={`person-name-separate-${name.id}`}>
              Separate
            </Button>
          )}
        </li>
      ))}
      <ErrorNote error={separating.error} />
    </ul>
  )
}

/** What joining the chosen entry does, asked once before it is done. */
function JoinQuestion({ person, chosen, busy, knownPlatforms, onJoin, onBack }: { person: Person; chosen: Person; busy: boolean; knownPlatforms: KnownPlatforms; onJoin: () => void; onBack: () => void }) {
  return (
    <>
      <p data-testid="person-join-question">{joinQuestion(person, chosen, knownPlatforms)}</p>
      <div className="people-actions">
        <Button variant="primary" onClick={onJoin} disabled={busy} data-testid="person-join-yes">
          {busy ? 'Joining…' : 'Join'}
        </Button>
        <Button variant="quiet" onClick={onBack} disabled={busy} data-testid="person-join-back">
          Cancel
        </Button>
      </div>
    </>
  )
}

/** One of the people offered: a press chooses them. */
function JoinCandidate({ person, knownPlatforms, now, locale, onChoose }: { person: Person; knownPlatforms: KnownPlatforms; now: Date; locale: Locale; onChoose: (person: Person) => void }) {
  return (
    <button type="button" className="people-join-row" onClick={() => onChoose(person)} data-testid={`person-join-${person.id}`}>
      <span className="people-join-who" data-no-i18n>
        {person.handle}
      </span>
      {person.platform !== '' && (
        <span className="muted" data-no-i18n>
          {platformText(person.platform, knownPlatforms)}
        </span>
      )}
      <span className="muted">{lastLine(person, now, locale)}</span>
    </button>
  )
}

/** The people the core offers for the words typed, or that there is nobody. */
function JoinCandidates({ candidates, loading, knownPlatforms, now, locale, onChoose }: { candidates: readonly Person[]; loading: boolean; knownPlatforms: KnownPlatforms; now: Date; locale: Locale; onChoose: (person: Person) => void }) {
  if (candidates.length === 0) return <Hint data-testid="person-join-none">Nobody found.</Hint>
  return (
    <ul className="people-join-list" aria-busy={loading} data-testid="person-join-list">
      {candidates.map((one) => (
        <li key={one.id}>
          <JoinCandidate person={one} knownPlatforms={knownPlatforms} now={now} locale={locale} onChoose={onChoose} />
        </li>
      ))}
    </ul>
  )
}

interface JoinPickerProps {
  person: Person
  query: string
  /** The people the core offers; undefined until the first answer. */
  candidates: readonly Person[] | undefined
  loading: boolean
  chosen: Person | null
  /** The join is on its way. */
  busy: boolean
  error: string | null
  knownPlatforms: KnownPlatforms
  now: Date
  locale: Locale
  onQuery: (text: string) => void
  onChoose: (person: Person | null) => void
  onJoin: () => void
  onCancel: () => void
}

/**
 * The picker of the other entry of one person, inside the panel: a search box and up to twenty people to choose from; once one is chosen, the
 * question that says what joining does, with Join and Cancel.
 */
export function JoinPickerView({
  person,
  query,
  candidates,
  loading,
  chosen,
  busy,
  error,
  knownPlatforms,
  now,
  locale,
  onQuery,
  onChoose,
  onJoin,
  onCancel
}: JoinPickerProps) {
  return (
    <section className="people-join" aria-label="Same person as…" data-testid="person-join">
      {chosen ? (
        <JoinQuestion person={person} chosen={chosen} busy={busy} knownPlatforms={knownPlatforms} onJoin={onJoin} onBack={() => onChoose(null)} />
      ) : (
        <>
          <div className="people-join-bar">
            <input className="input" type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Search people" aria-label="Search people" autoFocus data-testid="person-join-search" />
            <Button variant="quiet" onClick={onCancel} data-testid="person-join-cancel">
              Cancel
            </Button>
          </div>
          {candidates === undefined ? (
            !error && <Hint>{loading ? 'Loading…' : ''}</Hint>
          ) : (
            <JoinCandidates candidates={candidates} loading={loading} knownPlatforms={knownPlatforms} now={now} locale={locale} onChoose={onChoose} />
          )}
        </>
      )}
      <ErrorNote error={error} />
    </section>
  )
}

/**
 * "Same person as…": the button that opens the picker, and the picker at work. The person the owner is looking at is the one kept; the chosen entry
 * becomes another name of it. While the notes have unsaved edits the button waits: joining rereads the person and would take the typing away.
 */
export function JoinPerson({ person, blocked, knownPlatforms, locale, onJoined }: { person: Person; /** The form has unsaved edits. */ blocked: boolean; knownPlatforms: KnownPlatforms; locale: Locale; onJoined: (detail: PersonDetail) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [late, setLate] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setLate(query.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [query])
  const [chosen, setChosen] = useState<Person | null>(null)
  const candidates = useQuery('people.joinCandidates', late === '' ? { id: person.id } : { id: person.id, query: late }, ['people'], { skip: !open })
  const [join, joining] = useAction(async () => {
    if (!chosen) return
    const detail = await call('people.join', { id: chosen.id, intoId: person.id })
    setOpen(false)
    setChosen(null)
    setQuery('')
    onJoined(detail)
  })
  if (!open || blocked) {
    return (
      <div className="people-join-start">
        <Button onClick={() => setOpen(true)} disabled={blocked} data-testid="person-join-open">
          Same person as…
        </Button>
        {blocked && <span className="muted small">Save your notes first.</span>}
      </div>
    )
  }
  return (
    <JoinPickerView
      person={person}
      query={query}
      candidates={candidates.data}
      loading={candidates.loading}
      chosen={chosen}
      busy={joining.busy}
      error={joining.error ?? candidates.error}
      knownPlatforms={knownPlatforms}
      now={new Date()}
      locale={locale}
      onQuery={setQuery}
      onChoose={setChosen}
      onJoin={() => void join()}
      onCancel={() => {
        setOpen(false)
        setChosen(null)
      }}
    />
  )
}
