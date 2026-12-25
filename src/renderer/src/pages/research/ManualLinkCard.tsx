import { useState } from 'react'
import { EVIDENCE_LIMITS, type Evidence, type ManualReplyChannel, type ResearchRepliesView, type ResearchStudy } from '../../../../shared/research'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction } from '../../hooks'
import { usePaging } from '../../list-paging'
import { Badge, Button, Card, ErrorNote, Field, Hint } from '../../ui'
import { ShowMore } from '../ShowMore'
import { EvidenceSummary, ResearchAddressLink } from './labels'

interface ManualLinkCardProps {
  study: ResearchStudy
  view: ResearchRepliesView
  /** Why the study starts no new work (paused or ended), or null. */
  stopped: string | null
  reload: () => void
}

export function ManualLinkCard({ study, view, stopped, reload }: ManualLinkCardProps) {
  const form = useManualLink(study, reload)
  const { values, busy } = form
  const attachReason = stopped ?? missingPart(values)
  return (
    <Card title="Manual verifiable links">
      <Hint>
        For a channel without comment reading, attach a verifiable link manually. Only the summary, one short quote without personal data and the link are stored.
      </Hint>
      <ManualLinks items={view.manualLinks} />
      <form
        className="stack"
        data-testid="research-manual-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy && !attachReason) void form.attach()
        }}
      >
        <fieldset className="search-fields" disabled={busy || !!stopped}>
          <SourceFields form={form} channels={view.manualChannels} />
          <StoryFields form={form} />
        </fieldset>
        {busy && <><Hint>Attaching link…</Hint><AiProgressPanel subject={study.id} /></>}
        <ErrorNote error={form.error} />
        <div className="row study-form-actions">
          <Button type="submit" disabled={busy || !!attachReason} data-testid="research-manual-attach">
            Attach verifiable link
          </Button>
        </div>
        {attachReason && <Hint>{attachReason}</Hint>}
      </form>
    </Card>
  )
}

/** The link as the owner describes it. The channel stays chosen after a link is attached; the rest starts empty again. */
function useManualLink(study: ResearchStudy, reload: () => void) {
  const [channelId, setChannelId] = useState('')
  const [channelName, setChannelName] = useState('')
  const [url, setUrl] = useState('')
  const [summary, setSummary] = useState('')
  const [quote, setQuote] = useState('')
  const [region, setRegion] = useState('')
  const [attach, action] = useAction(async () => {
    await call('research.replies.attachManualLink', {
      productId: study.productId,
      studyId: study.id,
      input: {
        channelId: channelId || null,
        channel: channelId ? undefined : channelName,
        url,
        summary,
        quote,
        region
      }
    })
    setUrl('')
    setSummary('')
    setQuote('')
    setRegion('')
    reload()
  })
  return {
    values: { channelId, channelName, url, summary, quote, region },
    set: { channelId: setChannelId, channelName: setChannelName, url: setUrl, summary: setSummary, quote: setQuote, region: setRegion },
    attach, busy: action.busy, error: action.error
  }
}

type ManualLinkForm = ReturnType<typeof useManualLink>

/** What the link still lacks, or null. */
function missingPart({ url, summary }: ManualLinkForm['values']): string | null {
  if (!url.trim()) return 'Enter a verifiable URL.'
  return summary.trim() ? null : 'Enter a summary.'
}

function ManualLinkRow({ item }: { item: Evidence }) {
  return (
    <li className="source-row">
      <div className="row source-top">
        <Badge tone="info">Link you added</Badge>
        <strong><EvidenceSummary text={item.summary} /></strong>
        {item.source === 'unverifiable' && <Badge tone="warn">No longer verifiable</Badge>}
        {item.channel && <span className="muted small" translate="no">{item.channel}</span>}
      </div>
      <ResearchAddressLink url={item.url} />
    </li>
  )
}

function ManualLinks({ items }: { items: Evidence[] }) {
  const links = usePaging(items, '')
  return (
    <>
      {items.length > 0 && (
        <ul className="source-list" data-testid="research-manual-links">
          {links.visible.map((item) => <ManualLinkRow key={item.id} item={item} />)}
        </ul>
      )}
      <ShowMore hidden={links.hidden} total={links.total} onMore={links.more} testId="research-manual-links-more" />
    </>
  )
}

/** Where the link comes from: a channel of the product, or another public source with a name of its own. */
function SourceFields({ form: { values, set }, channels }: { form: ManualLinkForm; channels: ManualReplyChannel[] }) {
  const selected = channels.find((ch) => ch.id === values.channelId)
  return (
    <>
      <div className="form-row search-pair">
        <Field label="Channel">
          <select className="input" name="manualChannel" value={values.channelId} data-testid="research-manual-channel"
            onChange={(event) => set.channelId(event.target.value)}>
            <option value="">Other public source</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id} translate="no">
                {ch.target} · {ch.account}
              </option>
            ))}
          </select>
        </Field>
        {!values.channelId && (
          <Field label="Source name (optional)">
            <input className="input" name="manualChannelName" maxLength={EVIDENCE_LIMITS.channel} value={values.channelName}
              onChange={(event) => set.channelName(event.target.value)} />
          </Field>
        )}
      </div>
      {selected && !selected.readsComments && (
        <Hint>This channel does not support automated comment reading; attaching links manually keeps them verifiable.</Hint>
      )}
    </>
  )
}

function StoryFields({ form: { values, set } }: { form: ManualLinkForm }) {
  return (
    <>
      <Field label="Verifiable URL">
        <input className="input" name="manualUrl" type="url" required autoCorrect="off" autoCapitalize="none" spellCheck={false}
          placeholder="https://…" maxLength={2000} value={values.url} data-testid="research-manual-url"
          onChange={(event) => set.url(event.target.value)} />
      </Field>
      <Field label="Summary">
        <textarea className="input" name="manualSummary" rows={3} required maxLength={EVIDENCE_LIMITS.summary} value={values.summary}
          data-testid="research-manual-summary" onChange={(event) => set.summary(event.target.value)} />
      </Field>
      <div className="form-row search-pair">
        <Field label="Key quote (optional)">
          <input className="input" name="manualQuote" maxLength={EVIDENCE_LIMITS.quote} value={values.quote}
            data-testid="research-manual-quote" onChange={(event) => set.quote(event.target.value)} />
        </Field>
        <Field label="Region (optional)">
          <input className="input" name="manualRegion" maxLength={EVIDENCE_LIMITS.region} value={values.region}
            data-testid="research-manual-region" onChange={(event) => set.region(event.target.value)} />
        </Field>
      </div>
    </>
  )
}
