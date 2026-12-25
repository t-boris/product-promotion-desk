import type { Account, ChannelSuggestion } from '../../../../shared/types'
import { call } from '../../hooks'
import { Badge, Button, ErrorNote, Hint } from '../../ui'
import { FIND_WITH_AI_NOTE } from './add-channel'
import { browseAddress, browseBlocker, browseHint } from './open-browser'
import { OpenAccountBrowser } from './OpenAccountBrowser'
import type { Blocked } from './suggestion-block'
import type { AddChannelFlow } from './useAddChannel'

/** The two ways to find a place instead of typing its address: the account's own browser, and the AI. */
export function FindPlace({ flow, blocked, engineLabel }: { flow: AddChannelFlow; blocked: Blocked | null; engineLabel: string | undefined }) {
  const { info, account, address, field, ask, finding } = flow
  return (
    <>
      <div className="row">
        {info && account && (
          <OpenAccountBrowser
            key={account.id}
            account={account}
            open={() => call('accounts.browseChannels', { accountId: account.id, address: browseAddress(info, field.target) })}
            onUsePage={field.type}
            blockedReason={browseBlocker(info, address)}
            hint={browseHint(info)}
            testId="connect-browse"
          />
        )}
        <Button variant="secondary" icon="sparkles" onClick={() => void ask()} disabled={!info || blocked !== null || finding.busy} data-testid="find-with-ai">
          {finding.busy ? 'Looking…' : 'Find with AI'}
        </Button>
      </div>
      {info && <FindWithAiNote blocked={blocked} engineLabel={engineLabel} />}
      <ErrorNote error={finding.error} />
    </>
  )
}

function FindWithAiNote({ blocked, engineLabel }: { blocked: Blocked | null; engineLabel: string | undefined }) {
  if (blocked) {
    return (
      <Hint tone="warn" data-testid="find-blocked">
        {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
      </Hint>
    )
  }
  return (
    <Hint>
      {FIND_WITH_AI_NOTE} Uses {engineLabel ?? 'the AI engine'}.
    </Hint>
  )
}

/** The places the AI proposed for the chosen platform, once it was asked. */
export function Ideas({ flow }: { flow: AddChannelFlow }) {
  const { asked, ideasHere, account, field } = flow
  if (ideasHere.length === 0) return asked ? <p className="muted small">The AI had no safe suggestion this time.</p> : null
  return (
    <div className="add-ideas" data-testid="suggestions">
      {ideasHere.map((idea, index) => (
        <Idea key={`${idea.target}:${index}`} idea={idea} account={account} onUse={() => field.takeIdea(idea)} />
      ))}
    </div>
  )
}

/** One place the AI proposes: only an idea, so it can be opened and looked at before it is used. */
function Idea({ idea, account, onUse }: { idea: ChannelSuggestion; account: Account | undefined; onUse: () => void }) {
  return (
    <div className="add-idea" data-testid="suggestion">
      <div className="add-idea-text">
        <span>
          <strong>{idea.target}</strong> <Badge tone="warn">Unverified</Badge>
        </span>
        <span className="muted small">{idea.reason}</span>
      </div>
      <div className="row">
        {account && <OpenAccountBrowser key={account.id} account={account} label="Open to check" open={() => call('accounts.browseChannels', { accountId: account.id, address: idea.target })} testId="suggestion-browse" />}
        <Button onClick={onUse} data-testid="suggestion-use">
          Use this
        </Button>
      </div>
    </div>
  )
}
