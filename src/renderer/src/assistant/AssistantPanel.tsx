import { useEffect, useState, type KeyboardEvent } from 'react'
import { ASSISTANT_LIMITS, type AssistantView } from '../../../shared/assistant'
import type { Product } from '../../../shared/types'
import { call, useQuery } from '../hooks'
import { useT } from '../i18n'
import { PAGES } from '../pages'
import { parseResearchHash, type PageId } from '../route'
import { Button, ErrorNote, Hint, IconButton, Loading, SegmentedControl } from '../ui'
import { useHash } from '../use-hash'
import { KnowledgeList, MemoryList } from './MemoryList'
import { Message, type MessageActions } from './Message'
import { setAssistantOpen, useAssistantOpen } from './open-state'
import { useConversation, useMessageInView, type Conversation } from './useConversation'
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

/** The study open on the Research screen, with its question once it is read; other screens have none. */
function useOpenStudy(productId: string, page: PageId, hash: string): { studyId: string | null; question: string | undefined } {
  const studyId = page === 'research' ? parseResearchHash(hash).studyId : null
  const study = useQuery('research.get', { productId, studyId: studyId ?? '' }, ['research'], { skip: studyId === null })
  return { studyId, question: studyId ? study.data?.question : undefined }
}

type RememberedTab = 'product' | 'knowledge'

/** The conversation with the marketing assistant about one product, beside whatever screen is open. */
export function AssistantPanel({ product, page }: { product: Product; page: PageId }) {
  const productId = product.id
  const hash = useHash()
  const query = useQuery('assistant.view', { productId }, ['assistant'])
  const { studyId, question } = useOpenStudy(productId, page, hash)
  const [remembering, setRemembering] = useState(false)
  const [tab, setTab] = useState<RememberedTab>('product')
  const view = query.data
  const talk = useConversation({ productId, page, studyId, view })
  const log = useMessageInView(view, talk.marked, remembering)

  const showSource = (id: string): void => {
    talk.setMarked(id)
    setRemembering(false)
  }

  return (
    <aside className="assist" aria-label="Assistant" data-testid="assistant-panel">
      <PanelHead remembering={remembering} onToggle={() => setRemembering(!remembering)} />
      {!remembering && <SeenPlace page={page} question={question} />}
      <div className="assist-log" ref={log} data-testid="assistant-log">
        <ErrorNote error={query.error} />
        {!view && !query.error && <Loading what="Loading" />}
        {view && remembering && <Remembered productId={productId} view={view} tab={tab} onTab={setTab} onSource={showSource} />}
        {view && !remembering && <Messages product={product} view={view} talk={talk} />}
      </div>
      <Composer talk={talk} />
    </aside>
  )
}

function PanelHead({ remembering, onToggle }: { remembering: boolean; onToggle: () => void }) {
  return (
    <header className="assist-head">
      <h2>{remembering ? 'What I remember' : 'Assistant'}</h2>
      <Button variant="quiet" onClick={onToggle} data-testid="assistant-memory-toggle">{remembering ? 'Back' : 'What I remember'}</Button>
      <IconButton icon="close" label="Close the assistant" onClick={() => setAssistantOpen(false)} data-testid="assistant-close" />
    </header>
  )
}

/** Where the owner is, as the assistant sees it: the screen, and the question of the study open on it. */
function SeenPlace({ page, question }: { page: PageId; question: string | undefined }) {
  return (
    <div className="assist-sees" data-testid="assistant-sees">
      <span>I see</span>: <span>{PAGES.find((item) => item.id === page)?.label}</span>
      {question !== undefined && <> · <span>study</span> <span translate="no">«{question}»</span></>}
    </div>
  )
}

/** What the assistant keeps: the memory of this product, or the terms the owner knows. */
function Remembered({ productId, view, tab, onTab, onSource }: {
  productId: string; view: AssistantView; tab: RememberedTab; onTab: (tab: RememberedTab) => void; onSource: (messageId: string) => void
}) {
  return (
    <>
      <SegmentedControl label="What the assistant remembers" name="assistant-remembers" value={tab} onChange={onTab} testIdPrefix="assistant-remembers"
        options={[{ value: 'product', label: 'This product' }, { value: 'knowledge', label: 'Your knowledge' }]} />
      {tab === 'product' ? <MemoryList productId={productId} memory={view.memory} onSource={onSource} /> : <KnowledgeList productId={productId} terms={view.terms} />}
    </>
  )
}

function Messages({ product, view, talk }: { product: Product; view: AssistantView; talk: Conversation }) {
  return (
    <>
      {view.messages.map((message, index) => (
        <Message key={message.id} product={product} message={message} actions={talk.actions} marked={message.id === talk.marked}
          current={message.id === view.proposal?.id} last={index === view.messages.length - 1} />
      ))}
      <ProposalState view={view} actions={talk.actions} />
    </>
  )
}

/** The field the owner writes in. Enter sends, Shift+Enter starts a new line; while the assistant answers, "Stop" takes the place of "Send". */
function Composer({ talk }: { talk: Conversation }) {
  const { text } = talk
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    talk.sayTyped()
  }
  return (
    <footer className="assist-foot">
      <ErrorNote error={talk.error} />
      <form onSubmit={(event) => { event.preventDefault(); talk.sayTyped() }}>
        <textarea className="input" rows={2} value={text} maxLength={ASSISTANT_LIMITS.message} aria-label="Message to the assistant" placeholder="Answer or ask about promotion"
          onChange={(event) => talk.setText(event.target.value)} data-testid="assistant-text" onKeyDown={onKeyDown} />
        <div className="row assist-foot-row">
          <span className="hint">Only you publish.</span>
          {talk.answering
            ? <Button onClick={talk.stop} data-testid="assistant-stop">Stop</Button>
            : <Button type="submit" variant="primary" disabled={!text.trim() || talk.busy} data-testid="assistant-send">Send</Button>}
        </div>
      </form>
    </footer>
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
