import { useRef, useState } from 'react'
import { QUICK_SEARCH_WISH_MAX, quickTrendsSubject, type QuickLookMode, type QuickTrendsResult } from '../../../../shared/quick-ai'
import type { Channel } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import type { Blocked } from '../../assist/block'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction } from '../../hooks'
import { Button, Card, ErrorNote, Hint } from '../../ui'
import { LookAroundResult } from './LookAroundResult'
import { LOOK_AROUND_INTRO, LOOK_BUTTONS, lookArgs, lookBlockedReason, lookButtonOf, lookView } from './look-around'
import '../../assist/assist.css'

/**
 * Look around (DEC-045): on any channel, the owner asks the AI to look at the place in the browser of the channel's account and report what it saw:
 * what people talk about, what is happening now, or how the feed works. The AI only reads. The topics and the one angle it proposes are shown here and
 * nothing is saved: they are material for the owner's own post.
 */
export function LookAroundCard({ channel }: { channel: Channel }) {
  const [wish, setWish] = useState('')
  const [asked, setAsked] = useState<QuickLookMode | null>(null)
  const [result, setResult] = useState<QuickTrendsResult | null>(null)
  const { blocked } = useAssistBlock({ productId: channel.productId, needsPassport: true, engineReady: false })
  const paused = lookBlockedReason(channel)
  // The answer belongs to the channel it was asked for: if the page moves to another channel while the AI works, it is not shown there.
  const current = useRef(channel.id)
  current.current = channel.id

  const [look, state] = useAction(async (mode: QuickLookMode) => {
    const forChannel = channel.id
    setAsked(mode)
    setResult(null)
    const answer = await call('quick.trends', lookArgs(channel, mode, wish))
    if (current.current === forChannel) setResult(answer)
  })

  const off = blocked !== null || paused !== null || state.busy

  return (
    <Card title="Look around with the AI">
      <Hint>{LOOK_AROUND_INTRO}</Hint>
      <WishInput value={wish} onChange={setWish} disabled={state.busy} />
      <div className="row">
        {LOOK_BUTTONS.map((b) => (
          <Button key={b.mode} variant="secondary" onClick={() => void look(b.mode)} disabled={off} data-testid={`look-${b.mode}`}>
            {state.busy && asked === b.mode ? 'Looking…' : b.label}
          </Button>
        ))}
      </div>
      <LookBlocked blocked={blocked} paused={paused} />
      {state.busy && <LookProgress channelId={channel.id} asked={asked} />}
      <ErrorNote error={state.error} />
      {result && <LookAroundResult view={lookView(result)} channelId={channel.id} onHide={() => setResult(null)} />}
    </Card>
  )
}

/** The owner's words (optional) that steer the look. */
function WishInput({ value, onChange, disabled }: { value: string; onChange: (wish: string) => void; disabled: boolean }) {
  return (
    <div className="ai-wish">
      <input
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        maxLength={QUICK_SEARCH_WISH_MAX}
        placeholder="What to look for? Optional: the channel's own topics are used"
        aria-label="What to look for"
        data-testid="look-wish"
      />
    </div>
  )
}

/** Why the buttons are off: the AI cannot help here (with the link that fixes it), or else the channel is paused. */
function LookBlocked({ blocked, paused }: { blocked: Blocked | null; paused: string | null }) {
  if (blocked) {
    return (
      <Hint tone="warn" data-testid="look-blocked">
        {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
      </Hint>
    )
  }
  return paused && <Hint data-testid="look-paused">{paused}</Hint>
}

function LookProgress({ channelId, asked }: { channelId: string; asked: QuickLookMode | null }) {
  const button = lookButtonOf(asked)
  return (
    <>
      {button && <Hint>Looking at {button.what}. You can watch it in the account's browser and stop it any time.</Hint>}
      <AiProgressPanel subject={quickTrendsSubject(channelId)} />
    </>
  )
}
