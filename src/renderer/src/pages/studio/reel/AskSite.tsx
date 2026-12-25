import { REEL_PLAN_MAX, type Reel } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Icon } from '../../../icons'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { DraftField } from './parts'
import { hostOf, isSite } from './reel-view'

const changeSite = (reel: Reel, patch: Partial<Reel['site']>): Promise<Reel> => call('reels.update', { id: reel.id, site: patch })

/** The site was visited and gave something the script can use: what there is, and the way to look at it. */
export function VisitedSite({ disabled }: { disabled: boolean }) {
  const { reel, go } = useDesk()
  return (
    <div className="reel-site">
      <div className="row reel-between">
        <span className="row">
          <Icon name="globe" />
          <b translate="no">{hostOf(reel.site.url)}</b>
          <span className="muted">screenshots, a screen recording and what happened at each step</span>
        </span>
        <Button variant="quiet" onClick={() => go('visit')} disabled={disabled}>
          Look at it
        </Button>
      </div>
    </div>
  )
}

/** Where the AI goes and what it does there. */
function SitePlan() {
  const { reel, save } = useDesk()
  const badAddress = reel.site.url.trim() !== '' && !isSite(reel.site.url)
  return (
    <>
      <DraftField label="Address of the site" value={reel.site.url} placeholder="https://example.com" problem={badAddress ? 'This does not look like the address of a site. Example: https://example.com' : null} onSave={(url) => save(() => changeSite(reel, { url }))} testId="reel-site-url" />
      <DraftField label="What to do there" value={reel.site.plan} rows={4} maxLength={REEL_PLAN_MAX} placeholder="For example: open the home page, then Services, and show how a date is chosen" onSave={(plan) => save(() => changeSite(reel, { plan }))} testId="reel-site-plan" />
      <p className="hint">The AI opens the real site, does the steps, takes screenshots and records the screen. The script is based on what it saw.</p>
      <p className="hint">Before buying, publishing, deleting or sending a form the AI stops and asks you. If a sign-in is needed, you sign in yourself.</p>
    </>
  )
}

/** "Visit the site first": the choice, and the address and the steps once it is ticked. */
export function SiteChoice({ visiting, disabled, onTick }: { visiting: boolean; disabled: boolean; onTick: (on: boolean) => void }) {
  const { reel, act } = useDesk()
  const tick = (on: boolean): void => {
    onTick(on)
    if (on !== reel.site.on) void act(() => changeSite(reel, { on }))
  }
  return (
    <div className={`reel-site${visiting ? ' open' : ''}`}>
      <label className="check reel-check">
        <input type="checkbox" checked={visiting} disabled={disabled} onChange={(event) => tick(event.target.checked)} data-testid="reel-site-on" />
        <span>
          <b>Visit the site first</b> <span className="muted">· optional</span>
        </span>
      </label>
      {visiting ? <SitePlan /> : <span className="hint">The AI does your steps there, takes screenshots, records the screen and writes the script from what it saw.</span>}
    </div>
  )
}
