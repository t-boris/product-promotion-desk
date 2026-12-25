import type { SearchPlan } from '../../../../shared/research'
import { excludedPlace, PLACE_LIMITS } from '../../../../shared/search-places'
import { useT } from '../../i18n'
import { Button, Hint } from '../../ui'

/** Why the places of a plan cannot be saved yet, or null. */
export function placesProblem(plan: SearchPlan): string | null {
  return (plan.excluded ?? []).some((place) => place.trim() && !excludedPlace(place)) ? 'Correct the address of the excluded site.' : null
}

interface PlacesProps {
  plan: SearchPlan
  onChange: (fields: Partial<SearchPlan>) => void
}

/** Where to look first (guidance for the AI) and where never to look (enforced by the program, so only the address of a site will do). */
export function PlacesFields({ plan, onChange }: PlacesProps) {
  return (
    <>
      <PreferredPlaces plan={plan} onChange={onChange} />
      <ExcludedSites plan={plan} onChange={onChange} />
    </>
  )
}

function PreferredPlaces({ plan, onChange }: PlacesProps) {
  const t = useT()
  const preferred = plan.preferred ?? []
  const edit = (index: number, fields: Partial<(typeof preferred)[number]>): void =>
    onChange({ preferred: preferred.map((item, i) => (i === index ? { ...item, ...fields } : item)) })
  return (
    <div className="stack search-places" data-testid="research-preferred">
      <strong>Where to look first</strong>
      <Hint>Guidance for the AI. It may read other sites too.</Hint>
      {preferred.map((item, index) => (
        <div className="search-place" key={index}>
          <input className="input" value={item.place} maxLength={PLACE_LIMITS.place} aria-label={`${t('Place')} ${index + 1}`} placeholder="Reviews of local venues"
            onChange={(event) => edit(index, { place: event.target.value })} data-testid="research-preferred-place" />
          <input className="input" value={item.why} maxLength={PLACE_LIMITS.why} aria-label={`${t('Why this place')} ${index + 1}`} placeholder="People who paid write there"
            onChange={(event) => edit(index, { why: event.target.value })} />
          <Button variant="quiet" onClick={() => onChange({ preferred: preferred.filter((_, i) => i !== index) })}>Remove place</Button>
        </div>
      ))}
      <div>
        <Button variant="quiet" icon="plus" disabled={preferred.length >= PLACE_LIMITS.places} data-testid="research-add-preferred"
          onClick={() => onChange({ preferred: [...preferred, { place: '', why: '' }] })}>Add place</Button>
      </div>
    </div>
  )
}

function ExcludedSites({ plan, onChange }: PlacesProps) {
  const t = useT()
  const excluded = plan.excluded ?? []
  const edit = (index: number, address: string): void => onChange({ excluded: excluded.map((item, i) => (i === index ? address : item)) })
  const remove = (index: number): void => onChange({ excluded: excluded.filter((_, i) => i !== index) })
  return (
    <div className="stack search-places" data-testid="research-excluded">
      <strong>Where not to look</strong>
      <Hint>A ban. The program itself discards every address of these sites, even when the AI returns it.</Hint>
      {excluded.map((place, index) => {
        const wrong = place.trim() !== '' && !excludedPlace(place)
        return (
          <div className="stack" key={index}>
            <div className="search-place search-place-one">
              <input className="input" value={place} maxLength={PLACE_LIMITS.address} aria-label={`${t('Excluded site')} ${index + 1}`} aria-invalid={wrong} placeholder="reddit.com" translate="no"
                onChange={(event) => edit(index, event.target.value)} data-testid="research-excluded-place" />
              <Button variant="quiet" onClick={() => remove(index)}>Remove site</Button>
            </div>
            {wrong && <Hint tone="warn">Enter the address of a site, for example reddit.com. From words alone the program cannot tell which pages are forbidden.</Hint>}
          </div>
        )
      })}
      <div>
        <Button variant="quiet" icon="plus" disabled={excluded.length >= PLACE_LIMITS.places} data-testid="research-add-excluded"
          onClick={() => onChange({ excluded: [...excluded, ''] })}>Exclude a site</Button>
      </div>
    </div>
  )
}
