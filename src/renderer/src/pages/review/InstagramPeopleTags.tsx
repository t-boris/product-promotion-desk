import { USER_TAGS_MAX, type InstagramUserTag } from '../../../../shared/instagram-media'
import { Badge, Button, Field } from '../../ui'
import type { PeopleTags } from './use-people-tags'

/** Tagging people on the picture of a feed post: the account and its place on the picture, and the ones tagged so far. */
export function InstagramPeopleTags({ people, disabled }: { people: PeopleTags; disabled: boolean }) {
  const { tags, entry } = people
  const closed = disabled || tags.length >= USER_TAGS_MAX
  return (
    <Field label="Tag people on picture (optional)" hint={people.error ?? `Tag up to ${USER_TAGS_MAX} public Instagram accounts with optional X/Y position (0–100%).`}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
        <input
          className="input"
          style={{ flex: '1 1 180px', minWidth: 140 }}
          value={entry.handle}
          disabled={closed}
          onChange={(e) => people.setHandle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            people.add()
          }}
          placeholder="@username"
          aria-label="Instagram username to tag"
          data-testid="draft-ig-tag-username"
        />
        <TagPercent axis="X%" label="Tag horizontal position percent" value={entry.xPct} onChange={(xPct) => people.setPosition({ xPct })} disabled={closed} testId="draft-ig-tag-x" />
        <TagPercent axis="Y%" label="Tag vertical position percent" value={entry.yPct} onChange={(yPct) => people.setPosition({ yPct })} disabled={closed} testId="draft-ig-tag-y" />
        <Button variant="secondary" onClick={people.add} disabled={closed} data-testid="draft-ig-tag-add">
          Add tag
        </Button>
      </div>
      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }} data-testid="draft-ig-tags-list">
          {tags.map((tag) => (
            <TaggedPerson key={tag.username} tag={tag} onRemove={() => people.remove(tag.username)} disabled={disabled} />
          ))}
        </div>
      )}
    </Field>
  )
}

/** One side of the place of a tag on the picture, in percent. */
function TagPercent({ axis, label, value, onChange, disabled, testId }: { axis: string; label: string; value: string; onChange: (typed: string) => void; disabled: boolean; testId: string }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-sm)' }}>
      <span className="muted">{axis}</span>
      <input className="input" type="number" min={0} max={100} style={{ width: 68 }} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={label} data-testid={testId} />
    </label>
  )
}

/** A person tagged already, with their place, and the button that takes the tag off. */
function TaggedPerson({ tag, onRemove, disabled }: { tag: InstagramUserTag; onRemove: () => void; disabled: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <Badge>
        @{tag.username} ({Math.round(tag.x * 100)}%, {Math.round(tag.y * 100)}%)
      </Badge>
      {!disabled && (
        <Button variant="quiet" onClick={onRemove} aria-label={`Remove tag @${tag.username}`} data-testid={`draft-ig-tag-remove-${tag.username}`}>
          Remove
        </Button>
      )}
    </span>
  )
}
