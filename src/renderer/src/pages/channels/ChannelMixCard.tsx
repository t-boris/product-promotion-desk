import { useEffect, useId, useReducer } from 'react'
import type { Channel, MixCard, MixKind, MixKindCard } from '../../../../shared/types'
import { Button, Card, ErrorNote, Hint, Loading, useOpenForm } from '../../ui'
import { MixKindRow } from './MixKindRow'
import { MixNotes } from './MixNotes'
import { REPLIES_TITLE, canUndoProposal, draftsOnlyLine, proposalNote, proposeBlock, repliesLine, rowChanged, type MixForm, type Proposal } from './mix-card'
import { useMixForm } from './useMixForm'

type MixFormState = ReturnType<typeof useMixForm>

/** Draws the card again every minute, so "Next draft" turns into "at the next check" when its time comes, without a reload of the page. */
function useMinuteTick(): void {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [])
}

function ProposeButton({ mix, blocked }: { mix: MixFormState; blocked: boolean }) {
  return (
    <Button variant="secondary" icon="sparkles" onClick={() => void mix.askForProposal()} disabled={blocked || mix.proposing.busy || mix.saved === null} data-testid="mix-propose">
      {mix.proposing.busy ? 'Thinking…' : 'Let the AI propose a mix'}
    </Button>
  )
}

/** Why the AI cannot propose a mix, and why the mix cannot run on this channel, where there is a reason. */
function MixHints({ proposeReason, mixReason }: { proposeReason: string | null; mixReason: string | null }) {
  return (
    <>
      {proposeReason && (
        <Hint tone="warn" data-testid="mix-propose-blocked">
          {proposeReason}
        </Hint>
      )}
      {mixReason && (
        <Hint tone="warn" data-testid="mix-blocked">
          {mixReason}
        </Hint>
      )}
    </>
  )
}

/** What the core says about a kind, or a kind that is off when it says nothing. */
const kindCardOf = (data: MixCard, kind: MixKind): MixKindCard => data.kinds.find((k) => k.kind === kind) ?? { kind, enabled: false, everyDays: 0, review: null, lastDraftAt: null, nextAt: null, problem: null }

/** The replies as a line, then each kind of own post as a row of the form. */
function MixRows({ channel, data, form, saved, mix, idBase }: { channel: Channel; data: MixCard; form: MixForm; saved: MixForm; mix: MixFormState; idBase: string }) {
  // Read at every draw: the time the core gave is its own clock when it answered, and it is never later than this one.
  const now = Date.now()
  return (
    <div className="mix-rows" data-testid="mix-rows">
      <div className="mix-row mix-replies" data-testid="mix-replies">
        <div className="mix-main">
          <strong className="mix-title">{REPLIES_TITLE}</strong>
          <span className="hint" data-testid="mix-replies-line">
            {repliesLine(channel)}
          </span>
        </div>
      </div>
      {form.map((row) => (
        <MixKindRow
          key={row.kind}
          kind={kindCardOf(data, row.kind)}
          row={row}
          changed={rowChanged(row, saved.find((s) => s.kind === row.kind))}
          now={now}
          blocked={data.blocked !== null}
          busy={mix.saving.busy}
          daysId={`${idBase}-${row.kind}-days`}
          onChange={(patch) => mix.change(row.kind, patch)}
        />
      ))}
    </div>
  )
}

/** What the AI's unsaved proposal is, and "Undo" while the form is still exactly it. */
function ProposedNote({ form, proposal, mix }: { form: MixForm; proposal: Proposal; mix: MixFormState }) {
  return (
    <div className="note mix-proposed" role="status" data-testid="mix-proposed">
      <span>{proposalNote(mix.dirty)}</span>
      {canUndoProposal(form, proposal) && (
        <Button variant="quiet" onClick={() => mix.goBackTo(proposal.before)} data-testid="mix-proposed-undo">
          Undo
        </Button>
      )}
    </div>
  )
}

function MixFoot({ data, mix, saveVariant }: { data: MixCard; mix: MixFormState; saveVariant: 'primary' | 'ghost' }) {
  return (
    <div className="mix-foot">
      <p className="hint mix-foot-note" data-testid="mix-foot-note">
        {draftsOnlyLine(data)}
      </p>
      <div className="row">
        <Button variant={saveVariant} onClick={() => void mix.submit()} disabled={!mix.dirty || !mix.valid || mix.saving.busy} data-testid="mix-save">
          {mix.saving.busy ? 'Saving…' : 'Save mix'}
        </Button>
        {mix.dirty && (
          <Button onClick={() => mix.goBackTo(null)} disabled={mix.saving.busy} data-testid="mix-reset">
            Discard changes
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * The content mix of a channel (DEC-033): which kinds of own post the AI may prepare DRAFTS of here, and how often. It prepares drafts and
 * nothing else; every one waits for the owner's Approve. "Replies to threads" is what the monitor does and is a line, not a setting.
 *
 * The form starts from the saved mix (`mix.get`) and keeps the owner's edits and the AI's proposal as unsaved state; "Save mix" is the
 * screen's filled button only while it differs from the saved one (`useOpenForm`, like "Save settings"). The card re-reads itself when
 * the core says something changed (a draft prepared by the job, a note used), so a reload of the page is never needed.
 */
export function ChannelMixCard({ channel, blockedReason }: { channel: Channel; blockedReason: string | null }) {
  const mix = useMixForm(channel)
  const { data, form, saved, proposal } = mix
  const saveVariant = useOpenForm(mix.dirty)
  useMinuteTick()
  const idBase = useId()
  const proposeReason = proposeBlock(channel.plan, blockedReason)

  return (
    <Card
      title="Content mix"
      className="mix-card"
      actions={
        <ProposeButton mix={mix} blocked={proposeReason !== null} />
      }
    >
      <MixHints proposeReason={proposeReason} mixReason={data?.blocked ?? null} />
      <ErrorNote error={mix.loadError ?? mix.proposing.error} />
      {!data && !mix.loadError && <Loading what="Loading the content mix" />}
      {data && form && saved && (
        <>
          <MixRows channel={channel} data={data} form={form} saved={saved} mix={mix} idBase={idBase} />
          {proposal && <ProposedNote form={form} proposal={proposal} mix={mix} />}
          <MixNotes productId={channel.productId} />
          <ErrorNote error={mix.saving.error} />
          <MixFoot data={data} mix={mix} saveVariant={saveVariant} />
        </>
      )}
    </Card>
  )
}
