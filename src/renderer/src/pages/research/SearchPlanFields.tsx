import type { SearchPlan, SearchView } from '../../../../shared/research'
import { Button, Field, Hint } from '../../ui'

import { PlacesFields } from './PlacesFields'

type Channels = SearchView['channels']
type PlanLink = SearchPlan['links'][number]

interface PlanPartProps {
  plan: SearchPlan
  channels: Channels
  onChange: (fields: Partial<SearchPlan>) => void
}

/** Everything of a search plan the owner can change: the phrases, the limits, the sources and the places. */
export function SearchPlanFields({ plan, channels, disabled, onChange }: PlanPartProps & { disabled: boolean }) {
  const editLink = (index: number, fields: Partial<PlanLink>): void =>
    onChange({ links: plan.links.map((item, i) => i === index ? { ...item, ...fields } : item) })
  return (
    <fieldset className="search-fields" disabled={disabled}>
      <Field label="Search phrases" hint="One phrase per line. Use up to 12.">
        <textarea className="input" rows={2} value={plan.phrases.join('\n')} data-testid="research-phrases"
          onChange={(event) => onChange({ phrases: event.target.value.split('\n') })} />
      </Field>
      <div className="form-row search-pair">
        <Field label="Language">
          <input className="input" value={plan.language} maxLength={500} placeholder="Any language" data-testid="research-language"
            onChange={(event) => onChange({ language: event.target.value })} />
        </Field>
        <Field label="Period">
          <input className="input" value={plan.period} maxLength={500} placeholder="Any period" data-testid="research-period"
            onChange={(event) => onChange({ period: event.target.value })} />
        </Field>
      </div>
      <SourceChoices plan={plan} channels={channels} onChange={onChange} />
      <Hint>{channels.length
        ? 'Each selected community contributes up to 25 recent posts. Attached links are read separately.'
        : 'No readable Reddit communities in this product. You can search the web or add a public thread.'}</Hint>
      {plan.links.map((link, index) => (
        <ThreadLinkFields key={index} link={link} channels={channels} onEdit={(fields) => editLink(index, fields)}
          onRemove={() => onChange({ links: plan.links.filter((_, i) => i !== index) })} />
      ))}
      <PlacesFields plan={plan} onChange={onChange} />
    </fieldset>
  )
}

/** Where to search: the web, the communities of the product, and a button for one more thread. */
function SourceChoices({ plan, channels, onChange }: PlanPartProps) {
  const missing = plan.channelIds.filter((id) => !channels.some((channel) => channel.id === id))
  const check = (id: string): void => onChange({ channelIds: [...plan.channelIds, id] })
  const uncheck = (id: string): void => onChange({ channelIds: plan.channelIds.filter((selected) => selected !== id) })
  return (
    <div className="row search-choices">
      <label><input type="checkbox" checked={plan.web} onChange={() => onChange({ web: !plan.web })} data-testid="research-web" /> Web search</label>
      {channels.map((channel) => (
        <label key={channel.id}>
          <input type="checkbox" checked={plan.channelIds.includes(channel.id)} data-testid="research-community"
            onChange={(event) => event.target.checked ? check(channel.id) : uncheck(channel.id)} />
          <span translate="no">{channel.target} · {channel.account}</span>
        </label>
      ))}
      {missing.map((id) => <Button key={id} onClick={() => uncheck(id)}>Remove unavailable community</Button>)}
      <Button variant="quiet" icon="plus" disabled={plan.links.length >= 10} data-testid="research-add-link"
        onClick={() => onChange({ links: [...plan.links, { url: '', channelId: null }] })}>Add thread link</Button>
    </div>
  )
}

function ThreadLinkFields({ link, channels, onEdit, onRemove }: {
  link: PlanLink; channels: Channels; onEdit: (fields: Partial<PlanLink>) => void; onRemove: () => void
}) {
  return (
    <div className="form-row search-link">
      <Field label="Thread link">
        <input className="input" type="url" value={link.url} maxLength={2000} placeholder="https://…" data-testid="research-link"
          onChange={(event) => onEdit({ url: event.target.value })} />
      </Field>
      <Field label="Read through">
        <select className="input" value={link.channelId ?? ''} onChange={(event) => onEdit({ channelId: event.target.value || null })}>
          <option value="">Public web</option>
          {link.channelId && !channels.some((c) => c.id === link.channelId) && <option value={link.channelId}>Community unavailable</option>}
          {channels.map((c) => <option key={c.id} value={c.id} translate="no">{c.target} · {c.account}</option>)}
        </select>
      </Field>
      <Button variant="quiet" onClick={onRemove}>Remove link</Button>
    </div>
  )
}
