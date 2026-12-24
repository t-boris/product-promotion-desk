import { useState } from 'react'
import {
  retryable, searchSources, type ResearchStudy, type SearchPlan, type SearchView
} from '../../../../shared/research'
import { call, useAction, useQuery } from '../../hooks'
import { AiProgressPanel } from '../../AiProgress'
import { Badge, Button, Card, ErrorNote, Field, Hint, Loading, useMainVariant } from '../../ui'

import { PlacesFields, placesProblem } from './PlacesFields'
import { STATUS_LABELS, studyStoppedReason } from './labels'

export function SearchPanel({ study, onContinue }: { study: ResearchStudy; onContinue: () => Promise<void> }) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.search', ref, ['research', 'channels', 'accounts'])
  const [draft, setDraft] = useState<SearchPlan>()
  const [runningSearch, setRunningSearch] = useState(false)
  const variant = useMainVariant()
  const [invoke, action] = useAction(async (operation: 'save' | 'run' | 'continue' | number) => {
    const current = query.data!
    if (operation === 'continue') return onContinue()
    const searches = operation === 'run' || typeof operation === 'number'
    if (searches) setRunningSearch(true)
    try {
      if (typeof operation === 'number') {
        await call('research.search.retry', { ...ref, runId: current.runId!, index: operation })
      } else {
        const args = { ...ref, version: current.version, plan: draft ?? current.plan }
        await call(operation === 'run' ? 'research.search.run' : 'research.search.save', args)
        setDraft(undefined)
      }
      query.reload()
    } finally {
      if (searches) setRunningSearch(false)
    }
  })
  if (query.error) return <ErrorNote error={query.error} />
  const view = query.data
  if (!view || view.version !== study.version) return <Loading what="Loading search plan" />
  const busy = action.busy || view.running
  const stopped = studyStoppedReason(study)
  const plan = draft ?? view.plan
  const change = (fields: Partial<SearchPlan>) => setDraft({ ...plan, ...fields })
  const hasSource = searchSources(plan).length > 0
  // One sentence per disabled button, from the same condition that disables it.
  const incompleteReason = plan.links.some((link) => !link.url.trim()) ? 'Enter each attached thread link.' :
    plan.web && !plan.phrases.some((line) => line.trim()) ? 'Add a phrase or turn off web search.' : placesProblem(plan)
  const blocked = stopped ?? (!hasSource ? 'Choose at least one source to search.' : incompleteReason)
  const saveReason = !draft ? 'No changes to save.' : incompleteReason
  const retryReason = stopped ?? (draft ? 'Save or discard the plan edits before retrying a step.' : null)
  const missing = plan.channelIds.filter((id) => !view.channels.some((channel) => channel.id === id))
  const uncheck = (id: string) => change({ channelIds: plan.channelIds.filter((selected) => selected !== id) })
  return (
    <Card title="Search plan">
      <Hint>Read only. Nothing will be posted or sent.</Hint>
      <fieldset className="search-fields" disabled={busy}>
        <Field label="Search phrases" hint="One phrase per line. Use up to 12.">
          <textarea className="input" rows={2} value={plan.phrases.join('\n')} data-testid="research-phrases"
            onChange={(event) => change({ phrases: event.target.value.split('\n') })} />
        </Field>
        <div className="form-row search-pair">
          <Field label="Language">
            <input className="input" value={plan.language} maxLength={500} placeholder="Any language" data-testid="research-language"
              onChange={(event) => change({ language: event.target.value })} />
          </Field>
          <Field label="Period">
            <input className="input" value={plan.period} maxLength={500} placeholder="Any period" data-testid="research-period"
              onChange={(event) => change({ period: event.target.value })} />
          </Field>
        </div>
        <div className="row search-choices">
          <label><input type="checkbox" checked={plan.web} onChange={() => change({ web: !plan.web })} data-testid="research-web" /> Web search</label>
          {view.channels.map((channel) => (
            <label key={channel.id}>
              <input type="checkbox" checked={plan.channelIds.includes(channel.id)} data-testid="research-community"
                onChange={(event) => event.target.checked ? change({ channelIds: [...plan.channelIds, channel.id] }) : uncheck(channel.id)} />
              <span translate="no">{channel.target} · {channel.account}</span>
            </label>
          ))}
          {missing.map((id) => <Button key={id} onClick={() => uncheck(id)}>Remove unavailable community</Button>)}
          <Button variant="quiet" icon="plus" disabled={plan.links.length >= 10} data-testid="research-add-link"
            onClick={() => change({ links: [...plan.links, { url: '', channelId: null }] })}>Add thread link</Button>
        </div>
        <Hint>{view.channels.length
          ? 'Each selected community contributes up to 25 recent posts. Attached links are read separately.'
          : 'No readable Reddit communities in this product. You can search the web or add a public thread.'}</Hint>
        {plan.links.map((link, index) => {
          const edit = (fields: Partial<typeof link>) => change({ links: plan.links.map((item, i) => i === index ? { ...item, ...fields } : item) })
          return (
            <div className="form-row search-link" key={index}>
              <Field label="Thread link">
                <input className="input" type="url" value={link.url} maxLength={2000} placeholder="https://…" data-testid="research-link"
                  onChange={(event) => edit({ url: event.target.value })} />
              </Field>
              <Field label="Read through">
                <select className="input" value={link.channelId ?? ''} onChange={(event) => edit({ channelId: event.target.value || null })}>
                  <option value="">Public web</option>
                  {link.channelId && !view.channels.some((c) => c.id === link.channelId) && <option value={link.channelId}>Community unavailable</option>}
                  {view.channels.map((c) => <option key={c.id} value={c.id} translate="no">{c.target} · {c.account}</option>)}
                </select>
              </Field>
              <Button variant="quiet" onClick={() => change({ links: plan.links.filter((_, i) => i !== index) })}>Remove link</Button>
            </div>
          )
        })}
        <PlacesFields plan={plan} onChange={change} />
      </fieldset>
      <ErrorNote error={action.error} />
      <div className="row study-form-actions">
        {draft && <Button variant="quiet" disabled={busy} onClick={() => setDraft(undefined)}>Discard edits</Button>}
        <Button disabled={busy || !!saveReason} onClick={() => void invoke('save')} data-testid="research-plan-save">Save plan</Button>
        <Button variant={variant} disabled={busy || !!blocked} onClick={() => void invoke('run')} data-testid="research-run">
          Search for stories
        </Button>
      </div>
      {saveReason && saveReason !== blocked && <Hint>{saveReason}</Hint>}
      {blocked && <Hint data-testid="research-run-reason">{blocked}</Hint>}
      {(runningSearch || view.running) && <><Hint>Searching…</Hint><AiProgressPanel subject={study.id} /></>}
      {!!view.results.length && (
        <SearchResults view={view} disabled={busy || !!retryReason} retryReason={retryReason} onRetry={(index) => void invoke(index)}
          onContinue={() => void invoke('continue')} continueDisabled={busy} />
      )}
    </Card>
  )
}

export function SearchResults({ view, disabled, retryReason = null, onRetry, onContinue, continueDisabled }: {
  view: SearchView; disabled: boolean; /** Why a failed step cannot be retried now, shown beside the retry buttons. */ retryReason?: string | null
  onRetry: (index: number) => void; onContinue: () => void; continueDisabled: boolean
}) {
  const sources = searchSources(view.plan)
  const trouble = view.results.some((step) => retryable(step.status))
  const partial = trouble && view.results.some((step) => step.found > 0 || step.status === 'empty')
  return (
    <div className="search-results" aria-live="polite" data-testid="research-results">
      <strong>{view.running ? 'Search progress' : partial ? 'Partial results' : 'Last search'}</strong>
      {view.results.map(({ status, found, issue, detail, excluded, unplaced }, index) => {
        const source = sources[index]
        const channel = source.kind === 'community' ? view.channels.find((item) => item.id === source.channelId) : null
        return (
          <div key={index} className="row">
            <span className="search-source">{source.kind === 'web' ? 'Web search' : source.kind === 'link'
              ? <span translate="no">{source.url}</span> : channel ? <span translate="no">{channel.target} · {channel.account}</span> : 'Community unavailable'}</span>
            <Badge tone={retryable(status) ? 'warn' : status === 'found' ? 'good' : 'info'}>{STATUS_LABELS[status]}</Badge>
            {issue && <span>{STATUS_LABELS[issue]}</span>}
            {detail && <span>{detail}</span>}
            {!!found && <span>{found}</span>}
            {!!excluded?.length && (
              <span className="muted small" data-testid="research-excluded-found">
                <span>Addresses discarded from excluded places</span>: <span translate="no">{excluded.map(({ place, count }) => `${place} ${count}`).join(', ')}</span>
              </span>
            )}
            {!!unplaced && (
              <span className="muted small" data-testid="research-unplaced-found">
                <span>Left out: a part of the site is excluded, and the page does not tell which part it is from</span>: {unplaced}
              </span>
            )}
            {retryable(status) && <Button variant="quiet" disabled={disabled} onClick={() => onRetry(index)} data-testid="research-retry">Retry this step</Button>}
          </div>
        )
      })}
      {trouble && retryReason && <Hint data-testid="research-retry-reason">{retryReason}</Hint>}
      {!view.running && <>
        {trouble && <Hint>Saved stories are still available. Retry a failed step or continue with the evidence you have.</Hint>}
        <Button variant="secondary" disabled={continueDisabled} onClick={onContinue} data-testid="research-continue">Continue to conclusions</Button>
      </>}
    </div>
  )
}
