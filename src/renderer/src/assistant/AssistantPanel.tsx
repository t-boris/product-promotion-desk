import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ASSISTANT_LIMITS, type AssistantView } from '../../../shared/assistant'
import type { Product } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { useT } from '../i18n'
import { PAGES } from '../pages'
import { parseResearchHash, type PageId } from '../route'
import { Button, ErrorNote, Hint, IconButton, Loading, SegmentedControl } from '../ui'
import { useHash } from '../use-hash'
import { KnowledgeList, MemoryList } from './MemoryList'
import { Message, type MessageActions } from './Message'
import { setAssistantOpen, useAssistantOpen } from './open-state'
import './assistant.css'

/** The button of the top bar. It also tells the core that the product was opened, so the first word is there on the Overview with the panel closed. */
export function AssistantToggle({ productId }: { productId: string }) {
  const t = useT()
  const open = useAssistantOpen()
  const view = useQuery('assistant.view', { productId }, ['assistant'])
  useEffect(() => {
    let day = ''
    const opened = (): void => {
      const today = new Date().toDateString()
      if (day === today) return
      day = today
      // A refusal (the engine is missing, another computer holds the work) is told by the view, not here.
      void call('assistant.open', { productId }).catch(() => undefined)
    }
    opened()
    window.addEventListener('focus', opened)
    return () => window.removeEventListener('focus', opened)
  }, [productId])
  const news = !open && view.data?.unseen === true
  return (
    <Button className="btn-toolbar assist-toggle" icon="assistant" aria-expanded={open} aria-label={news ? `${t('Assistant')}: ${t('something new')}` : t('Assistant')} onClick={() => setAssistantOpen(!open)} data-testid="assistant-toggle">
      <span className="assist-toggle-word">Assistant</span>
      {news && <span className="dot assist-dot" title="The assistant has something new" data-testid="assistant-dot" />}
    </Button>
  )
}

/** The conversation with the marketing assistant about one product, beside whatever screen is open. */
export function AssistantPanel({ product, page }: { product: Product; page: PageId }) {
  const productId = product.id
  const hash = useHash()
  const studyId = page === 'research' ? parseResearchHash(hash).studyId : null
  const query = useQuery('assistant.view', { productId }, ['assistant'])
  const study = useQuery('research.get', { productId, studyId: studyId ?? '' }, ['research'], { skip: studyId === null })
  const [remembering, setRemembering] = useState(false)
  const [tab, setTab] = useState<'product' | 'knowledge'>('product')
  const [marked, setMarked] = useState<string | null>(null)
  const [text, setText] = useState('')
  const view = query.data

  const [send, sending] = useAction(async (words: string) => {
    await call('assistant.send', { productId, text: words, place: { screen: page, studyId } })
    return true
  })
  const [act, acting] = useAction((work: () => Promise<unknown>) => work())
  const answering = view?.messages.some((message) => message.kind === 'text' && message.status === 'waiting') ?? false
  const busy = sending.busy || acting.busy

  useEffect(() => {
    if (view?.unseen) void call('assistant.seen', { productId }).catch(() => undefined)
  }, [view?.unseen, productId])

  // The newest message is shown when it comes; a message asked for from the memory is shown instead.
  const log = useRef<HTMLDivElement>(null)
  const last = view?.messages.at(-1)
  const tail = `${last?.id}:${last?.status}:${view?.proposalState}`
  useLayoutEffect(() => {
    const box = log.current
    if (!box || remembering) return
    const source = marked ? box.querySelector(`[data-message="${marked}"]`) : null
    if (source) source.scrollIntoView({ block: 'center' })
    else {
      // A long message is read from its beginning.
      const newest = box.querySelector<HTMLElement>('[data-message]:last-of-type')
      box.scrollTop = newest && newest.offsetHeight > box.clientHeight ? newest.offsetTop - box.offsetTop : box.scrollHeight
    }
  }, [tail, marked, remembering])

  const say = async (words: string, typed = false): Promise<void> => {
    if (!words.trim() || answering || busy) return
    setMarked(null)
    if (await send(words) && typed) setText('')
  }
  const actions: MessageActions = {
    busy: busy || answering,
    say: (words) => void say(words),
    run: (work) => void act(work)
  }

  return (
    <aside className="assist" aria-label="Assistant" data-testid="assistant-panel">
      <header className="assist-head">
        <h2>{remembering ? 'What I remember' : 'Assistant'}</h2>
        <Button variant="quiet" onClick={() => setRemembering(!remembering)} data-testid="assistant-memory-toggle">{remembering ? 'Back' : 'What I remember'}</Button>
        <IconButton icon="close" label="Close the assistant" onClick={() => setAssistantOpen(false)} data-testid="assistant-close" />
      </header>
      {!remembering && (
        <div className="assist-sees" data-testid="assistant-sees">
          <span>I see</span>: <span>{PAGES.find((item) => item.id === page)?.label}</span>
          {studyId && study.data && <> · <span>study</span> <span translate="no">«{study.data.question}»</span></>}
        </div>
      )}
      <div className="assist-log" ref={log} data-testid="assistant-log">
        <ErrorNote error={query.error} />
        {!view ? !query.error && <Loading what="Loading" /> : remembering ? (
          <>
            <SegmentedControl label="What the assistant remembers" name="assistant-remembers" value={tab} onChange={setTab} testIdPrefix="assistant-remembers"
              options={[{ value: 'product', label: 'This product' }, { value: 'knowledge', label: 'Your knowledge' }]} />
            {tab === 'product' ? <MemoryList productId={productId} memory={view.memory} onSource={(id) => { setMarked(id); setRemembering(false) }} /> : <KnowledgeList productId={productId} terms={view.terms} />}
          </>
        ) : (
          <>
            {view.messages.map((message, index) => (
              <Message key={message.id} product={product} message={message} actions={actions} marked={message.id === marked}
                current={message.id === view.proposal?.id} last={index === view.messages.length - 1} />
            ))}
            <ProposalState view={view} actions={actions} />
          </>
        )}
      </div>
      <footer className="assist-foot">
        <ErrorNote error={sending.error ?? acting.error} />
        <form onSubmit={(event) => { event.preventDefault(); void say(text, true) }}>
          <textarea className="input" rows={2} value={text} maxLength={ASSISTANT_LIMITS.message} aria-label="Message to the assistant" placeholder="Answer or ask about promotion"
            onChange={(event) => setText(event.target.value)} data-testid="assistant-text"
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              void say(text, true)
            }} />
          <div className="row assist-foot-row">
            <span className="hint">Only you publish.</span>
            {answering
              ? <Button onClick={() => void act(() => call('assistant.stop', { productId }))} data-testid="assistant-stop">Stop</Button>
              : <Button type="submit" variant="primary" disabled={!text.trim() || busy} data-testid="assistant-send">Send</Button>}
          </div>
        </form>
      </footer>
    </aside>
  )
}

/** What is happening with the leading proposal when it is not simply there. */
function ProposalState({ view, actions }: { view: AssistantView; actions: MessageActions }) {
  const again = (): void => actions.run(() => call('assistant.propose', { productId: view.productId }))
  if (view.proposalState === 'waiting') {
    return <p className="row muted" role="status" data-testid="assistant-preparing"><span className="ai-ring" aria-hidden="true" /><span>Preparing the next step…</span></p>
  }
  if (view.proposalState === 'failed') {
    return (
      <div className="error-note" role="alert" data-testid="assistant-proposal-failed">
        <p><strong>The next step could not be prepared.</strong></p>
        <p>{view.proposalError}</p>
        <p>The request is not repeated by itself.</p>
        <div className="row"><Button disabled={actions.busy} onClick={again} data-testid="assistant-propose">Retry</Button><a href="#/settings">Open the AI settings</a></div>
      </div>
    )
  }
  if (view.proposalState === 'nothing') return <Hint>The assistant has nothing more important to propose now. Write to it when something changes.</Hint>
  if (view.proposalState === 'none') return <div><Button disabled={actions.busy} onClick={again} data-testid="assistant-propose">Suggest the next step</Button></div>
  return null
}
