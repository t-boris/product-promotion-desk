import { Fragment } from 'react'
import type { PeopleSort, Person } from '../../../../shared/people'
import { Icon } from '../../icons'
import { Badge, Button, EmptyState, Loading } from '../../ui'
import { alsoText, ariaSortOf, lastLine, loadMoreLabel, notePreview, platformsOf, showingLine, sortOfColumn, type Locale, type SortColumn } from './people-view'

function SortHeader({ column, label, sort, onSort, className }: { column: SortColumn; label: string; sort: PeopleSort; onSort: (sort: PeopleSort) => void; className?: string }) {
  const order = ariaSortOf(column, sort)
  return (
    <th scope="col" aria-sort={order} className={className}>
      <button type="button" className={`people-sort${order === 'none' ? '' : ' on'}`} onClick={() => onSort(sortOfColumn(column))} data-testid={`people-sort-${column}`}>
        <span>{label}</span>
        <span className="people-sort-mark" aria-hidden="true">
          {order === 'ascending' ? '↑' : order === 'descending' ? '↓' : ''}
        </span>
      </button>
    </th>
  )
}

type KnownPlatforms = readonly { platform: string; label: string }[]

/** Who the person is: the name that opens their panel, their other names, and that the owner added them. */
function WhoCell({ person, selected, onOpen }: { person: Person; selected: boolean; onOpen: (id: string) => void }) {
  return (
    <td className="people-who">
      <button
        type="button"
        className="people-open"
        aria-current={selected ? 'true' : undefined}
        onClick={(event) => {
          // The row answers a click too: one press opens once.
          event.stopPropagation()
          onOpen(person.id)
        }}
        data-person-row={person.id}
      >
        <span data-no-i18n>{person.handle}</span>
      </button>
      {person.names.length > 0 && <span className="people-also">{alsoText(person)}</span>}
      {person.origin === 'owner' && <span className="people-mine">by you</span>}
    </td>
  )
}

/** The platforms the person is on, by name. */
function PlatformsCell({ names }: { names: readonly string[] }) {
  return (
    <td className="people-platforms">
      {names.length === 0
        ? '—'
        : names.map((name, index) => (
            <Fragment key={name}>
              {index > 0 && ', '}
              <span data-no-i18n>{name}</span>
            </Fragment>
          ))}
    </td>
  )
}

function FollowsCell({ follows }: { follows: boolean }) {
  return (
    <td>
      {follows ? (
        <span className="people-follows">
          <Icon name="check" small />
          <span className="sr-only">Follows</span>
        </span>
      ) : (
        '—'
      )}
    </td>
  )
}

/** The owner's marks on the person and the first words of the note. */
function NoteCell({ person }: { person: Person }) {
  return (
    <td className="people-note">
      {person.owed.trim() !== '' && <Badge tone="warn">Owed</Badge>}
      {person.testimonial.trim() !== '' && <Badge>Testimonial</Badge>}
      {person.note.trim() !== '' && (
        <span className="people-note-text" data-no-i18n>
          {notePreview(person.note)}
        </span>
      )}
    </td>
  )
}

/** One person; a click anywhere on the row opens their panel. */
function PersonRow({ person, selected, knownPlatforms, now, locale, onOpen }: { person: Person; selected: boolean; knownPlatforms: KnownPlatforms; now: Date; locale: Locale; onOpen: (id: string) => void }) {
  return (
    <tr className={selected ? 'selected' : undefined} onClick={() => onOpen(person.id)} data-testid={`person-${person.id}`}>
      <WhoCell person={person} selected={selected} onOpen={onOpen} />
      <PlatformsCell names={platformsOf(person, knownPlatforms)} />
      <td className="people-last">{lastLine(person, now, locale)}</td>
      <td className="num">{person.times}</td>
      <FollowsCell follows={person.follows} />
      <NoteCell person={person} />
    </tr>
  )
}

/**
 * The people as a table: who, where, what they did last, how many times, whether they follow, and the owner's marks and the first words of the note.
 * A row opens the person's panel: the name is a real button (the keyboard's way in) and a click anywhere on the row does the same. Three headers sort.
 */
export function PeopleTable({
  people,
  sort,
  selectedId,
  knownPlatforms,
  busy,
  now,
  locale,
  onSort,
  onOpen
}: {
  people: readonly Person[]
  sort: PeopleSort
  selectedId: string | null
  knownPlatforms: KnownPlatforms
  /** A question is on its way: the rows are those of the last answer. */
  busy: boolean
  now: Date
  locale: Locale
  onSort: (sort: PeopleSort) => void
  onOpen: (id: string) => void
}) {
  return (
    <table className="table people-table" aria-busy={busy} data-testid="people-table">
      <thead>
        <tr>
          <SortHeader column="who" label="Who" sort={sort} onSort={onSort} />
          <th scope="col">Platform</th>
          <SortHeader column="last" label="Last" sort={sort} onSort={onSort} />
          <SortHeader column="times" label="Times" sort={sort} onSort={onSort} className="num" />
          <th scope="col">Follows</th>
          <th scope="col">Note</th>
        </tr>
      </thead>
      <tbody>
        {people.map((person) => (
          <PersonRow key={person.id} person={person} selected={person.id === selectedId} knownPlatforms={knownPlatforms} now={now} locale={locale} onOpen={onOpen} />
        ))}
      </tbody>
    </table>
  )
}

/** The empty list: nobody under the chosen filters, with the way out, or nobody yet at all. */
function NoPeople({ narrowed, onClear }: { narrowed: boolean; onClear: () => void }) {
  return narrowed ? (
    <EmptyState
      art="list"
      title="Nobody matches"
      action={
        <Button onClick={onClear} data-testid="people-clear">
          Clear the filters
        </Button>
      }
    />
  ) : (
    <EmptyState art="list" title="Nobody yet">
      People appear here when they comment, reply, mention you, follow or like — and you can add anyone yourself.
    </EmptyState>
  )
}

/**
 * Where the list stands: waiting for the first answer, nobody at all, nobody under the chosen filters (with the way out), or the table in its own
 * scrolling box with how much of the list is shown and the button that brings the next page.
 */
export function PeopleList({
  first,
  failed,
  total,
  narrowed,
  loadingMore,
  onMore,
  onClear,
  ...table
}: Parameters<typeof PeopleTable>[0] & {
  /** No answer came yet. */
  first: boolean
  /** The first question failed: the reason is written above, nothing is said to be loading. */
  failed: boolean
  /** How many people the filters leave in all. */
  total: number
  /** Something narrows the list, so an empty one is "nobody matches" and not "nobody yet". */
  narrowed: boolean
  loadingMore: boolean
  onMore: () => void
  onClear: () => void
}) {
  const shown = table.people.length
  if (first) return failed ? null : <Loading what="Loading the people" />
  if (shown === 0) return <NoPeople narrowed={narrowed} onClear={onClear} />
  return (
    <div className="people-table-box" data-testid="people-table-box">
      <PeopleTable {...table} />
      <div className="show-more people-more" data-testid="people-more">
        <span className="muted small">{showingLine(shown, total, table.locale)}</span>
        {shown < total && (
          <Button variant="secondary" onClick={onMore} disabled={loadingMore || table.busy} data-testid="people-more-button">
            {loadMoreLabel(shown, total)}
          </Button>
        )}
      </div>
    </div>
  )
}
