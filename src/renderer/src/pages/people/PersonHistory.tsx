import type { Person, PersonInteraction } from '../../../../shared/people'
import { Button, Hint } from '../../ui'
import { AddressLink } from '../AddressLink'
import { dayText, interactionSentence, onSeveralPlatforms, platformText, showingLine, type Locale } from './people-view'

type KnownPlatforms = readonly { platform: string; label: string }[]

/** Under the words: the channel it happened on and the way to the page, when either is known. A follow is said with its channel already. */
function InteractionPlace({ interaction }: { interaction: PersonInteraction }) {
  const channel = interaction.channelName !== '' && interaction.kind !== 'follow'
  if (interaction.url === '' && !channel) return null
  return (
    <div className="people-history-foot muted small">
      {channel && <span data-no-i18n>{interaction.channelName}</span>}
      {interaction.url !== '' && (
        <AddressLink url={interaction.url} channelId={interaction.channelId ?? undefined} testId={`interaction-open-${interaction.id}`}>
          Open the page
        </AddressLink>
      )}
    </div>
  )
}

/** One thing the person did. */
function Interaction({ one, wherePlatforms, now, locale }: { one: PersonInteraction; wherePlatforms: KnownPlatforms | null; now: Date; locale: Locale }) {
  return (
    <li data-testid={`interaction-${one.id}`}>
      <div className="people-history-head">
        <span className="muted small people-history-day">{dayText(one.at, now, locale)}</span>
        <span>{interactionSentence(one)}</span>
        {wherePlatforms && one.platform !== '' && (
          <span className="muted small" data-no-i18n data-testid={`interaction-platform-${one.id}`}>
            {platformText(one.platform, wherePlatforms)}
          </span>
        )}
      </div>
      {one.text.trim() !== '' && (
        <blockquote className="people-history-words" data-no-i18n>
          {one.text}
        </blockquote>
      )}
      <InteractionPlace interaction={one} />
    </li>
  )
}

/** What the application read of a person, the newest first: the day, what they did, their words, the channel, and the way to the page. */
export function PersonHistory({ person, interactions, total, busy, knownPlatforms, now, locale, onMore }: { person: Person; interactions: readonly PersonInteraction[]; total: number; busy: boolean; knownPlatforms: KnownPlatforms; now: Date; locale: Locale; onMore: () => void }) {
  // The person is on several platforms: each line says on which it happened. Null when they are on one.
  const wherePlatforms = onSeveralPlatforms(person) ? knownPlatforms : null
  return (
    <section className="people-history" aria-label="What they did" data-testid="person-history">
      <h3>What they did</h3>
      {interactions.length === 0 ? (
        <Hint>Nothing read from them yet.</Hint>
      ) : (
        <ol className="people-history-list">
          {interactions.map((one) => (
            <Interaction key={one.id} one={one} wherePlatforms={wherePlatforms} now={now} locale={locale} />
          ))}
        </ol>
      )}
      {interactions.length < total && (
        <div className="show-more">
          <span className="muted small">{showingLine(interactions.length, total, locale)}</span>
          <Button variant="secondary" onClick={onMore} disabled={busy} data-testid="person-history-more">
            Show more
          </Button>
        </div>
      )}
    </section>
  )
}
