import { useState } from 'react'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'

type Kind = 'carousel' | 'video'
const HEAD: Record<Kind, { title: string; show: string; say: string; part: string }> = {
  carousel: { title: 'As a carousel', show: 'Headline', say: 'Text', part: 'Slide' },
  video: { title: 'As a short video', show: 'Show', say: 'Say', part: 'Shot' }
}

/** The plan as plain text, for the clipboard. */
export function outlineText(kind: Kind, parts: readonly { show: string; say: string }[]): string {
  return parts.map((p, i) => `${HEAD[kind].part} ${i + 1}: ${p.show}${p.say ? `\n${p.say}` : ''}`).join('\n\n')
}

/** The plan the AI cut from the post, the text it was cut from, and whether it was copied. */
function useOutlinePlan(title: string, text: string) {
  const [plan, setPlan] = useState<{ kind: Kind; parts: { show: string; say: string }[]; of: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [cut, cutting] = useAction(async (kind: Kind) => {
    const result = await call('drafts.outline', { form: { title, text }, kind })
    setPlan({ ...result, of: text })
    setCopied(false)
  })
  return { plan, copied, cut, cutting, onCopied: () => setCopied(true), close: () => setPlan(null) }
}

/** The topic and the keywords the AI named for the post, and whether they were copied. */
function useTopicWords(title: string, text: string) {
  const [words, setWords] = useState<{ topic: string; keywords: string[] } | null>(null)
  const [copied, setCopied] = useState(false)
  const [name, naming] = useAction(async () => {
    setWords(await call('drafts.words', { form: { title, text } }))
    setCopied(false)
  })
  return { words, copied, name, naming, onCopied: () => setCopied(true), close: () => setWords(null) }
}

/** "Copy" (which says when it is done) and "Close" under something the AI made that is kept nowhere. */
function CopyOrClose({ label, content, copied, onCopied, onClose, testId }: { label: string; content: () => string; copied: boolean; onCopied: () => void; onClose: () => void; testId: string }) {
  return (
    <div className="row">
      <Button onClick={() => void navigator.clipboard.writeText(content()).then(onCopied)} data-testid={testId}>
        {copied ? 'Copied' : label}
      </Button>
      <Button variant="quiet" onClick={onClose}>
        Close
      </Button>
    </div>
  )
}

function TopicWords({ topicWords }: { topicWords: ReturnType<typeof useTopicWords> }) {
  const { words, copied, onCopied, close } = topicWords
  if (!words) return null
  return (
    <div className="stack" data-testid="draft-words">
      <span>
        <strong>Topic:</strong> {words.topic}
      </span>
      <span>
        <strong>Keywords:</strong> {words.keywords.join(', ')}
      </span>
      <Hint>Named by the AI from this post’s text; check them. Add the keywords yourself where the platform takes them (a pin’s title and description on Pinterest). The topic of a Threads post is set in its “Topic” line, and the application types it there. Nothing is kept and the post is not changed.</Hint>
      <CopyOrClose label="Copy" content={() => `${words.topic}\n${words.keywords.join(', ')}`} copied={copied} onCopied={onCopied} onClose={close} testId="draft-words-copy" />
    </div>
  )
}

function OutlinePlan({ outline, text }: { outline: ReturnType<typeof useOutlinePlan>; /** The post as it is now: the plan says when it was cut from another text. */ text: string }) {
  const { plan, copied, onCopied, close } = outline
  if (!plan) return null
  return (
    <div className="stack" data-testid="draft-outline-plan">
      <strong>{HEAD[plan.kind].title}</strong>
      {plan.of !== text && <Hint>The post changed since this plan was cut.</Hint>}
      <ol className="draft-outline-parts">
        {plan.parts.map((part, index) => (
          <li key={index}>
            <strong>{part.show}</strong>
            {part.say && <span>{part.say}</span>}
          </li>
        ))}
      </ol>
      <Hint>Cut by the AI from this post’s text; check it. It is a plan for you to make: nothing is kept and the post is not changed.</Hint>
      <CopyOrClose label="Copy the plan" content={() => outlineText(plan.kind, plan.parts)} copied={copied} onCopied={onCopied} onClose={close} testId="draft-outline-copy" />
    </div>
  )
}

/**
 * The draft in the editor as the slides of a carousel or the shots of a process video (DEC-069), cut by the AI from the post's own text. A plan
 * in words: the application makes no slide and no video, keeps nothing, and the draft stays as it is.
 */
export function OutlineDraft({ title, text, disabled }: { title: string; text: string; disabled: boolean }) {
  const outline = useOutlinePlan(title, text)
  const topicWords = useTopicWords(title, text)
  const { cut, cutting } = outline
  const { name, naming } = topicWords
  const off = disabled || cutting.busy || naming.busy || text.trim() === ''
  return (
    <div className="draft-outline" data-testid="draft-outline">
      <div className="draft-translate">
        <span>Plan this post</span>
        <Button variant="secondary" onClick={() => void cut('carousel')} disabled={off} data-testid="draft-outline-carousel">
          {cutting.busy ? 'Working…' : 'As a carousel'}
        </Button>
        <Button variant="secondary" onClick={() => void cut('video')} disabled={off} data-testid="draft-outline-video">
          As a short video
        </Button>
        <Button variant="secondary" onClick={() => void name()} disabled={off} data-testid="draft-words-run">
          {naming.busy ? 'Working…' : 'Topic and keywords'}
        </Button>
      </div>
      <ErrorNote error={cutting.error ?? naming.error} />
      <TopicWords topicWords={topicWords} />
      <OutlinePlan outline={outline} text={text} />
    </div>
  )
}
