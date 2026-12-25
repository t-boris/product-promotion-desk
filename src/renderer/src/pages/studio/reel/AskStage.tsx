import { useState } from 'react'
import { REEL_BRIEF_MAX, type ReelVisit } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { SiteChoice, VisitedSite } from './AskSite'
import { useDesk } from './desk'
import { DraftField, ReelNote, Working } from './parts'
import { ShapePicker } from './ShapePicker'
import { VoiceFields } from './VoiceFields'
import { isSite } from './reel-view'

/** The visit gave something the script can use. */
const isVisitUsed = (visit: ReelVisit | null): boolean => visit !== null && visit.carriedOn !== 'without' && (visit.state === 'done' || visit.carriedOn === 'captured')

/** Whether the idea the video was opened from, with its angle and material, goes into the script. */
function OriginChoice({ disabled }: { disabled: boolean }) {
  const { reel, act } = useDesk()
  if (reel.origin.kind !== 'idea' && reel.origin.kind !== 'session') return null
  return (
    <label className="check reel-check">
      <input type="checkbox" checked={reel.useOrigin} disabled={disabled} onChange={(event) => void act(() => call('reels.update', { id: reel.id, useOrigin: event.target.checked }))} data-testid="reel-use-origin" />
      <span>{reel.origin.materials > 0 ? `Use the idea, the chosen angle and the material of the session (${reel.origin.materials})` : 'Use the idea and the chosen angle'}</span>
    </label>
  )
}

/** The way on: to the visit of the site when it goes first, to the script otherwise; and what has to be filled in before. */
function AskNext({ visiting, failed }: { visiting: boolean; failed: boolean }) {
  const { reel, act, busy, askVisit } = useDesk()
  const described = reel.brief.trim() !== ''
  const ready = described && reel.shape !== null
  return (
    <div className="row reel-end">
      {!ready && <span className="hint">{described ? 'Choose the shape of the video first.' : 'Describe the video first.'}</span>}
      {visiting ? (
        <Button variant="primary" icon="globe" disabled={!ready || busy || !isSite(reel.site.url) || reel.site.plan.trim() === ''} onClick={() => askVisit()} data-testid="reel-visit">
          Visit the site…
        </Button>
      ) : (
        <Button variant="primary" icon="sparkles" disabled={!ready || busy} onClick={() => void act(() => call('reels.script.write', { id: reel.id }))} data-testid="reel-write">
          {failed ? 'Try again' : 'Write the script'}
        </Button>
      )}
    </div>
  )
}

/** The notes over the request: where the video was opened from, and why the last script could not be written. */
function AskNotes({ failed }: { failed: boolean }) {
  const { reel } = useDesk()
  return (
    <>
      {reel.origin.kind === 'post' && (
        <ReelNote title="Opened from a new post.">
          <p>What you wrote there is kept: the finished video can be put into it with one press.</p>
        </ReelNote>
      )}
      {failed && (
        <ReelNote tone="bad" title="The script could not be written.">
          <p>
            <span>{reel.scriptProblem}</span> <span>Your request, the material of the site and the settings are kept.</span>
          </p>
        </ReelNote>
      )}
    </>
  )
}

/** What the video is about, its shape and voice, and the site the AI may visit first. The same page waits while the script is being written. */
export function AskStage() {
  const { reel, act, save, busy } = useDesk()
  const writing = reel.scriptWork === 'writing'
  const used = isVisitUsed(reel.visit)
  /** The owner chose to write without the site after a stop, and may still tick it again. */
  const [again, setAgain] = useState(false)
  const visiting = reel.site.on && !used && !writing && (reel.visit?.carriedOn !== 'without' || again)
  const failed = reel.scriptProblem !== null && !writing
  const waits = writing || busy
  const stop = (): void => void act(() => call('reels.script.stop', { id: reel.id }))
  return (
    <>
      <AskNotes failed={failed} />
      <section className="card stack reel-start">
        <h2>What the video is about</h2>
        <DraftField label="Describe the video" value={reel.brief} rows={4} maxLength={REEL_BRIEF_MAX} disabled={writing} onSave={(brief) => save(() => call('reels.update', { id: reel.id, brief }))} testId="reel-brief" />
        <OriginChoice disabled={waits} />
        <ShapePicker visiting={visiting} disabled={writing} />
        {used ? <VisitedSite disabled={waits} /> : <SiteChoice visiting={visiting} disabled={waits} onTick={setAgain} />}
        <VoiceFields disabled={writing} />
        <p className="hint">The video lasts up to 30 seconds. It has a voice-over and subtitles, and no background music.</p>
        {writing ? (
          <Working stop={{ press: stop, disabled: busy }}>The AI is writing the script…</Working>
        ) : (
          <AskNext visiting={visiting} failed={failed} />
        )}
      </section>
    </>
  )
}
