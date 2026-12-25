import { useEffect, useState, type FormEvent } from 'react'
import { DEFAULT_POST_LOCATION, MAX_LOCATION_LENGTH, type PlaceStatus } from '../../../shared/post-location'
import { call, useAction, useQuery } from '../hooks'
import { Badge, Button, Card, ErrorNote, Field, Hint, More } from '../ui'

/**
 * The place posts are published with (DEC-002, DEC-005): one for the whole application, which a product or a channel may override. Below it, each place in
 * use with the Facebook place the Instagram and Facebook APIs take for it (DEC-004): found by its name, or given by the owner as the address of its page.
 */
export function LocationCard() {
  const settings = useQuery('app.settings.get', undefined, ['settings'])
  const places = useQuery('places.list', undefined, ['settings', 'products', 'channels'])
  const saved = settings.data?.postLocation ?? DEFAULT_POST_LOCATION
  const [draft, setDraft] = useState(saved)
  // The field follows the saved value when it changes elsewhere (another window, the web page).
  useEffect(() => setDraft(saved), [saved])
  const [save, saving] = useAction((postLocation: string) => call('app.settings.update', { postLocation }))
  const changed = draft.trim() !== saved

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (changed) void save(draft)
  }

  return (
    <Card title="Location of posts">
      <Hint>Posts on Instagram and Facebook are published with this place. A product or a channel can have its own.</Hint>
      <form className="location-form" onSubmit={submit}>
        <Field label="Place">
          <input className="input" value={draft} maxLength={MAX_LOCATION_LENGTH} onChange={(e) => setDraft(e.target.value)} disabled={!settings.data || saving.busy} data-testid="post-location" />
        </Field>
        <Button type="submit" disabled={!changed || draft.trim() === '' || saving.busy} data-testid="post-location-save">
          Save
        </Button>
      </form>
      <ErrorNote error={saving.error} />
      <More label="How the place is put on a post">
        <Hint>
          In the account&apos;s browser the application types the place into the post&apos;s location field and chooses only the site&apos;s entry of exactly that place. Through the Instagram and Facebook APIs a place is its
          Facebook page, found below. When the place cannot be put on, the post is published without it, and its result says so.
        </Hint>
      </More>
      {(places.data ?? []).map((place) => (
        <PlaceRow key={place.name} place={place} />
      ))}
    </Card>
  )
}

/** One place in use and its Facebook place for the API posts: found, or why not, with a field for the address of its page when none is known. */
function PlaceRow({ place }: { place: PlaceStatus }) {
  const [link, setLink] = useState('')
  const [find, finding] = useAction(() => call('places.find', { name: place.name }))
  const [keep, keeping] = useAction((value: string) => call('places.setLink', { name: place.name, link: value }))

  return (
    <div className="place-row" data-testid="place-row">
      <div className="place-head">
        <strong>{place.name}</strong>
        <span className="muted">Used by {place.usedBy.join(', ')}</span>
      </div>
      {place.facebookId !== null ? (
        <div className="place-status">
          <Badge tone="good">Facebook place</Badge>
          <span>{place.facebookName ?? place.facebookId}</span>
          {place.source === 'owner' && (
            <Button variant="ghost" disabled={keeping.busy} onClick={() => void keep('')} data-testid="place-forget">
              Forget
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="place-status">
            <Badge tone="warn">No Facebook place</Badge>
            <span className="muted">{place.problem ? `Posts through the API go without a place: ${place.problem}` : 'Not looked for yet: posts through the API look for it when they are sent.'}</span>
          </div>
          <div>
            <Button variant="ghost" disabled={finding.busy} onClick={() => void find()} data-testid="place-find">
              Look for it
            </Button>
          </div>
          <PlaceLinkForm link={link} onChange={setLink} busy={keeping.busy} onSave={() => void keep(link).then((done) => done && setLink(''))} />
        </>
      )}
      <ErrorNote error={finding.error ?? keeping.error} />
    </div>
  )
}

/** The owner's own answer to which Facebook place it is: the address of its page. */
function PlaceLinkForm({ link, onChange, busy, onSave }: { link: string; onChange: (link: string) => void; busy: boolean; onSave: () => void }) {
  const empty = link.trim() === ''
  return (
    <form
      className="location-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!empty) onSave()
      }}
    >
      <Field label="Address of its Facebook page" hint="Open the place on Facebook and copy its address; it must end in the page's number.">
        <input className="input" value={link} onChange={(e) => onChange(e.target.value)} placeholder="https://www.facebook.com/pages/…/108…" data-testid="place-link" />
      </Field>
      <Button type="submit" disabled={empty || busy} data-testid="place-link-save">
        Save
      </Button>
    </form>
  )
}
