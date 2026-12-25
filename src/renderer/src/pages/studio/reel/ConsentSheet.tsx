import type { ReelShape } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { Kv, ReelNote } from './parts'
import { ReelSheet } from './ReelSheet'
import { SHAPE_NAME, hasSiteMaterial, hostOf } from './reel-view'

/** What the owner agrees to: the site, the engine that reads it, what it gets and what it never gets. */
function VisitFacts({ shape }: { shape: ReelShape }) {
  const { reel, engine } = useDesk()
  return (
    <Kv
      rows={[
        { name: 'Site', value: <b translate="no">{hostOf(reel.site.url)}</b> },
        {
          name: 'AI engine',
          value: engine ? (
            <>
              <b translate="no">{engine}</b>, <span>chosen in Settings</span>
            </>
          ) : (
            <a href="#/settings">Choose an AI engine in Settings</a>
          )
        },
        {
          name: 'What it gets',
          value: (
            <>
              <span>The content of the pages it opens by your plan,</span> <b>including what is seen after signing in</b>
            </>
          )
        },
        { name: 'What it does not get', value: 'Your password: you type it yourself, and it is in neither the screen recording nor the screenshots' },
        { name: 'Browser window', value: `${SHAPE_NAME[shape]}, ${shape}` }
      ]}
    />
  )
}

/** Before every visit: which AI reads the site, what it gets and what it never gets. Without the owner's yes nothing is opened. */
export function ConsentSheet({ shape, onClose }: { /** The shape to take first, when the site is captured again in another one. */ shape: ReelShape; onClose: () => void }) {
  const { reel, engine, act, busy } = useDesk()
  const start = async (): Promise<void> => {
    const began = await act(async () => {
      if (shape !== reel.shape) await call('reels.shape', { id: reel.id, shape })
      return call('reels.visit.start', { id: reel.id, confirmed: true })
    })
    if (began) onClose()
  }
  return (
    <ReelSheet
      title={`${engine ?? 'The AI engine'} will read the pages of the site`}
      onClose={onClose}
      testId="reel-consent"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !engine} onClick={() => void start()} data-testid="reel-consent-yes">
            Confirm and visit
          </Button>
        </>
      }
    >
      <VisitFacts shape={shape} />
      <ReelNote tone="warn" title="What the engine has read cannot be taken back.">
        <p>{`Later you can delete a screenshot or a part of the recording from this Mac, but not what ${engine ?? 'the AI engine'} has already read.`}</p>
      </ReelNote>
      {hasSiteMaterial(reel) && <p className="hint warn">The screenshots and the recording of the last visit are replaced by the new ones.</p>}
      <p className="hint">The consent is for one visit. After you sign in, the application does not ask again.</p>
    </ReelSheet>
  )
}
