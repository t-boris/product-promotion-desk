import { useState } from 'react'
import { REEL_BRIEF_MAX, REEL_PLAN_MAX } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Icon } from '../../../icons'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { DraftField, ReelNote, Working } from './parts'
import { ShapePicker } from './ShapePicker'
import { VoiceFields } from './VoiceFields'
import { hostOf, isSite } from './reel-view'

/** What the video is about, its shape and voice, and the site the AI may visit first. The same page waits while the script is being written. */
export function AskStage() {
  const { reel, act, save, busy, go, askVisit } = useDesk()
  const writing = reel.scriptWork === 'writing'
  const visit = reel.visit
  /** The visit gave something the script can use. */
  const used = visit !== null && visit.carriedOn !== 'without' && (visit.state === 'done' || visit.carriedOn === 'captured')
  /** The owner chose to write without the site after a stop, and may still tick it again. */
  const [again, setAgain] = useState(false)
  const visiting = reel.site.on && !used && !writing && (visit?.carriedOn !== 'without' || again)
  const badAddress = reel.site.url.trim() !== '' && !isSite(reel.site.url)
  const ready = reel.brief.trim() !== '' && reel.shape !== null
  const site = (patch: Partial<typeof reel.site>) => call('reels.update', { id: reel.id, site: patch })
  const failed = reel.scriptProblem !== null && !writing
  return (
    <>
      {reel.origin.kind === 'post' && <ReelNote title="Opened from a new post.">
        <p>What you wrote there is kept: the finished video can be put into it with one press.</p>
      </ReelNote>}
      {failed && (
        <ReelNote tone="bad" title="The script could not be written.">
          <p>
            <span>{reel.scriptProblem}</span> <span>Your request, the material of the site and the settings are kept.</span>
          </p>
        </ReelNote>
      )}
      <section className="card stack reel-start">
        <h2>What the video is about</h2>
        <DraftField label="Describe the video" value={reel.brief} rows={4} maxLength={REEL_BRIEF_MAX} disabled={writing} onSave={(brief) => save(() => call('reels.update', { id: reel.id, brief }))} testId="reel-brief" />
        {(reel.origin.kind === 'idea' || reel.origin.kind === 'session') && (
          <label className="check reel-check">
            <input type="checkbox" checked={reel.useOrigin} disabled={writing || busy} onChange={(event) => void act(() => call('reels.update', { id: reel.id, useOrigin: event.target.checked }))} data-testid="reel-use-origin" />
            <span>{reel.origin.materials > 0 ? `Use the idea, the chosen angle and the material of the session (${reel.origin.materials})` : 'Use the idea and the chosen angle'}</span>
          </label>
        )}
        <ShapePicker visiting={visiting} disabled={writing} />
        {used ? (
          <div className="reel-site">
            <div className="row reel-between">
              <span className="row">
                <Icon name="globe" />
                <b translate="no">{hostOf(reel.site.url)}</b>
                <span className="muted">screenshots, a screen recording and what happened at each step</span>
              </span>
              <Button variant="quiet" onClick={() => go('visit')} disabled={writing || busy}>
                Look at it
              </Button>
            </div>
          </div>
        ) : (
          <div className={`reel-site${visiting ? ' open' : ''}`}>
            <label className="check reel-check">
              <input
                type="checkbox"
                checked={visiting}
                disabled={writing || busy}
                onChange={(event) => {
                  setAgain(event.target.checked)
                  if (event.target.checked !== reel.site.on) void act(() => site({ on: event.target.checked }))
                }}
                data-testid="reel-site-on"
              />
              <span>
                <b>Visit the site first</b> <span className="muted">· optional</span>
              </span>
            </label>
            {visiting ? (
              <>
                <DraftField label="Address of the site" value={reel.site.url} placeholder="https://example.com" problem={badAddress ? 'This does not look like the address of a site. Example: https://example.com' : null} onSave={(url) => save(() => site({ url }))} testId="reel-site-url" />
                <DraftField label="What to do there" value={reel.site.plan} rows={4} maxLength={REEL_PLAN_MAX} placeholder="For example: open the home page, then Services, and show how a date is chosen" onSave={(plan) => save(() => site({ plan }))} testId="reel-site-plan" />
                <p className="hint">The AI opens the real site, does the steps, takes screenshots and records the screen. The script is based on what it saw.</p>
                <p className="hint">Before buying, publishing, deleting or sending a form the AI stops and asks you. If a sign-in is needed, you sign in yourself.</p>
              </>
            ) : (
              <span className="hint">The AI does your steps there, takes screenshots, records the screen and writes the script from what it saw.</span>
            )}
          </div>
        )}
        <VoiceFields disabled={writing} />
        <p className="hint">The video lasts up to 30 seconds. It has a voice-over and subtitles, and no background music.</p>
        {writing ? (
          <Working stop={{ press: () => void act(() => call('reels.script.stop', { id: reel.id })), disabled: busy }}>The AI is writing the script…</Working>
        ) : (
          <div className="row reel-end">
            {!ready && <span className="hint">{reel.brief.trim() === '' ? 'Describe the video first.' : 'Choose the shape of the video first.'}</span>}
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
        )}
      </section>
    </>
  )
}
