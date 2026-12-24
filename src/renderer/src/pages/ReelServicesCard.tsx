import { useId, useState } from 'react'
import type { ReelServiceRole, ReelServiceView, ReelServicesView } from '../../../shared/reel'
import { call, useAction, useQuery } from '../hooks'
import { Icon } from '../icons'
import { Badge, Button, Card, ErrorNote, Loading } from '../ui'
import { AddressLink } from './AddressLink'
import './reel-services.css'

const WORDS: Record<ReelServiceRole, { title: string; about: string; note: string; loss: string }> = {
  video: {
    title: 'Video generation',
    about: 'Choose the service that animates the approved pictures. It works with your key and charges your account with it. Before every video the application shows the expected price and asks for your consent. A video made only of screenshots and a screen recording of a site does not need it.',
    note: '',
    loss: 'Without it only videos made entirely of the site\'s material can be created. The voice-over key and the finished videos stay.'
  },
  voice: {
    title: 'Video voice-over',
    about: 'Choose the service that reads the script. It does not depend on the video service: it has its own key field. After your consent it gets the text of the script. No video is made without it.',
    note: 'The same Google key may be pasted here and in the video generation block.',
    loss: 'The voice-over is required, so no video can be made without it. The key of the video service and the finished videos stay.'
  }
}

const STEPS = [
  'Open Google AI Studio and sign in to your Google account.',
  'Press Create API key and choose a project.',
  "In the project's Billing Tier column press Set up billing and add a card. Google usually asks for a prepayment of at least $5.",
  'Copy the key and paste it into the field beside.'
]

/** What the owner is doing with the key now. */
export type KeyStep = 'look' | 'replace' | 'remove'

function KeyBadge({ service, busy }: { service: ReelServiceView; busy: boolean }) {
  if (busy) return <Badge tone="info">Checking the key</Badge>
  if (service.key === 'works') return <Badge tone="good">The key works</Badge>
  if (service.key === 'saved') return <Badge tone="info">The key is saved</Badge>
  if (service.key === 'refused') return <Badge tone="bad">The key is not accepted</Badge>
  return <Badge tone={service.chosen ? 'warn' : 'neutral'}>No key</Badge>
}

export interface ServiceActions {
  onChoose: () => void
  /** True when the key was accepted and kept: the field is emptied then. */
  onSave: (key: string) => Promise<boolean>
  onCheck: () => void
  onRemove: () => void
}

/** One service: whether it is used, its key (never shown again once saved), and the steps to get one. */
export function ServiceRow({ service, busy, checking = false, error, startAt = 'look', onChoose, onSave, onCheck, onRemove }: ServiceActions & { service: ReelServiceView; busy: boolean; /** A key is being saved or checked. */ checking?: boolean; error: string | null; startAt?: KeyStep }) {
  const id = useId()
  const [step, setStep] = useState<KeyStep>(startAt)
  const [typed, setTyped] = useState('')
  const kept = service.key !== 'none'
  const words = WORDS[service.role]
  const entering = !kept || step === 'replace'
  const problem = error ?? (service.key === 'refused' ? service.problem : null)
  const save = async (): Promise<void> => {
    if (!(await onSave(typed.trim()))) return
    setTyped('')
    setStep('look')
  }
  return (
    <div className="engine" data-testid={`reel-service-${service.role}`}>
      <div className="engine-body">
        <div className="engine-name">
          <strong translate="no">{service.label}</strong>
          <KeyBadge service={service} busy={checking} />
        </div>
        {words.note && <p className="hint">{words.note}</p>}
        <div className="reel-key-pair">
          <div className="stack">
            {entering ? (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault()
                  void save()
                }}
              >
                <div className="field">
                  <label className="field-label" htmlFor={`${id}-key`}>
                    {step === 'replace' ? 'New Google key' : 'Google key'}
                  </label>
                  <div className="reel-key-entry">
                    <input id={`${id}-key`} className={`input${problem ? ' invalid' : ''}`} type="password" autoComplete="off" spellCheck={false} placeholder="Paste the key" value={typed} disabled={busy} aria-invalid={problem ? true : undefined} aria-describedby={`${id}-says`} onChange={(event) => setTyped(event.target.value)} data-testid={`reel-key-${service.role}`} />
                    <Button type="submit" disabled={busy || typed.trim() === ''} data-testid={`reel-key-save-${service.role}`}>
                      {checking ? 'Checking…' : 'Save'}
                    </Button>
                  </div>
                  {problem && (
                    <span className="hint bad" role="alert">
                      {problem}
                    </span>
                  )}
                  <span className="hint" id={`${id}-says`}>
                    Kept encrypted in the macOS Keychain, only on this Mac. It is never shown in full again.
                  </span>
                </div>
                {step === 'replace' && (
                  <div className="row">
                    <Button
                      onClick={() => {
                        setTyped('')
                        setStep('look')
                      }}
                      disabled={busy}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </form>
            ) : step === 'remove' ? (
              <>
                <p>
                  <strong>Remove the Google key?</strong> <span>{words.loss}</span>
                </p>
                <div className="row">
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      onRemove()
                      setStep('look')
                    }}
                    data-testid={`reel-key-remove-yes-${service.role}`}
                  >
                    Remove the key
                  </Button>
                  <Button onClick={() => setStep('look')} disabled={busy}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <span className="field-label">Google key</span>
                  <span>
                    <span aria-hidden="true">••••••••••••</span> <span className="muted">Saved in the Keychain</span>
                  </span>
                  {problem && (
                    <span className="hint bad" role="alert">
                      {problem}
                    </span>
                  )}
                  {!problem && service.problem && <span className="hint warn">{service.problem}</span>}
                </div>
                <div className="row">
                  <Button onClick={onCheck} disabled={busy} data-testid={`reel-key-check-${service.role}`}>
                    {checking ? 'Checking…' : 'Check again'}
                  </Button>
                  <Button onClick={() => setStep('replace')} disabled={busy}>
                    Replace
                  </Button>
                  <Button variant="danger" onClick={() => setStep('remove')} disabled={busy} data-testid={`reel-key-remove-${service.role}`}>
                    Remove
                  </Button>
                </div>
              </>
            )}
          </div>
          <details className="reel-how" open={entering}>
            <summary>
              <b>How to get a Google key</b>
            </summary>
            <ol>
              {STEPS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <AddressLink url={service.keyUrl} className="btn" testId={`reel-key-open-${service.role}`}>
              Open Google AI Studio
            </AddressLink>
          </details>
        </div>
      </div>
      {service.chosen ? (
        <span className="engine-in-use">
          <Icon name="check" />
          <span>In use</span>
        </span>
      ) : (
        <Button onClick={onChoose} disabled={busy} data-testid={`reel-service-choose-${service.role}`}>
          Choose this service
        </Button>
      )}
    </div>
  )
}

/** "Video generation" or "Video voice-over" in the Settings: two services that do not depend on each other, each with its own key. */
export function ReelServicesCard({ role }: { role: ReelServiceRole }) {
  const services = useQuery('reels.services', undefined, ['reels', 'settings'])
  const [fresh, setFresh] = useState<{ from: ReelServicesView | undefined; view: ReelServicesView } | null>(null)
  const [asking, setAsking] = useState(false)
  const [run, running] = useAction(async (work: () => Promise<ReelServicesView>) => {
    const view = await work()
    setFresh({ from: services.data, view })
    return true
  })
  // What a change answered is shown until the core's next answer.
  const view = fresh && fresh.from === services.data ? fresh.view : services.data
  const list = view?.[role]
  const words = WORDS[role]
  const withKey = async (work: () => Promise<ReelServicesView>): Promise<boolean> => {
    setAsking(true)
    const done = await run(work)
    setAsking(false)
    return done === true
  }
  return (
    <Card title={words.title} actions={list && !list.some((service) => service.chosen) ? <Badge tone="warn">No service chosen</Badge> : undefined}>
      <p className="hint">{words.about}</p>
      <ErrorNote error={services.error} />
      {list ? (
        <div className="rows">
          {list.map((service) => {
            const args = { role, serviceId: service.id }
            return (
              <ServiceRow
                key={service.id}
                service={service}
                busy={running.busy}
                checking={asking}
                error={running.error}
                onChoose={() => void run(() => call('reels.services.choose', args))}
                onSave={(key) => withKey(() => call('reels.services.setKey', { ...args, key }))}
                onCheck={() => void withKey(() => call('reels.services.check', args))}
                onRemove={() => void run(() => call('reels.services.removeKey', args))}
              />
            )
          })}
        </div>
      ) : (
        !services.error && <Loading what="Looking at the services" />
      )}
    </Card>
  )
}
