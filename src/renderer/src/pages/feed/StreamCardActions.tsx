import type { ReadingLanguage } from '../../../../shared/reading-language'
import type { Finding, FindingComment } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { Icon } from '../../icons'
import { Button, ErrorNote, Hint } from '../../ui'
import { OpenChannelBrowser } from '../channels/OpenChannelBrowser'
import { AssistPanel, BodyPanel, PostToolsRow, type PostPanel } from './PostTools'
import type { Place } from './reply-composer'
import { siteNumbers } from './stream-card'
import { isRead } from './StreamCardBody'
import type { PostTranslation } from './usePostTranslation'
import type { ReadNow } from './useReadNow'

/** The numbers the site showed for the post; a number it did not give is left out. */
function StreamStats({ finding }: { finding: Finding }) {
  const numbers = siteNumbers(finding)
  return (
    <>
      {numbers.score !== null && (
        <span className="stream-stat" title="Score, as the site showed it" data-testid="stream-score">
          <Icon name="arrowUp" small />
          <span className="sr-only">Score </span>
          {numbers.score}
        </span>
      )}
      {numbers.comments !== null && (
        <span className="stream-stat" title="Comments, as the site showed them" data-testid="stream-comments">
          <Icon name="comment" small />
          <span className="sr-only">Comments </span>
          {numbers.comments}
        </span>
      )}
    </>
  )
}

/** The tools for reading a post: the panel open under the bar, the language, and the translation. */
export interface ReadingTools {
  panel: PostPanel
  setPanel: (panel: PostPanel) => void
  language: ReadingLanguage
  setLanguage: (language: ReadingLanguage) => void
  translation: PostTranslation
}

/** The bar of a card: what the site showed, and what the owner can do with the post. */
export function StreamActions({ finding, tools, onReply }: { finding: Finding; tools: ReadingTools; onReply: () => void }) {
  const { translation } = tools
  return (
    <footer className="stream-actions" data-testid="stream-actions">
      <StreamStats finding={finding} />
      <PostToolsRow
        compact
        panel={tools.panel}
        onPanel={tools.setPanel}
        language={tools.language}
        onLanguage={tools.setLanguage}
        translation={translation.translation}
        translated={translation.shown}
        onTranslate={translation.translate}
        onShowOriginal={translation.showOriginal}
        translating={translation.busy}
      />
      {isRead(finding) && (
        <Button variant="quiet" onClick={onReply} data-testid="reply-to-post">
          Reply
        </Button>
      )}
      <OpenChannelBrowser channelId={finding.channelId} url={finding.url} label="Open post" testId="stream-open-post" fallbackUrl={finding.url} />
    </footer>
  )
}

/** Under the bar: the AI at work and how it ended, and the panel the owner opened (the explanation, or the text of the post). */
export function StreamPanels({ finding, comments, tools, reading, onWrite }: { finding: Finding; comments: FindingComment[]; tools: ReadingTools; reading: ReadNow; onWrite: (place: Place, wish: string) => void }) {
  const { panel, language, translation } = tools
  return (
    <>
      {translation.busy && <AiProgressPanel />}
      <ErrorNote error={translation.error} />
      {panel === 'explain' && <AssistPanel finding={finding} comments={comments} language={language} onWrite={onWrite} />}
      {panel === 'read' && <BodyPanel finding={finding} translation={translation.translation} translated={translation.shown} onRead={reading.check} reading={reading.busy} />}
      {reading.busy && <AiProgressPanel />}
      {reading.result && <ReadResult result={reading.result} />}
      <ErrorNote error={reading.error} />
    </>
  )
}

function ReadResult({ result }: { result: NonNullable<ReadNow['result']> }) {
  return (
    <Hint tone={result.state === 'read' || result.state === 'stopped' ? undefined : 'warn'} data-testid="stream-read-result" data-state={result.state}>
      {result.message}
    </Hint>
  )
}
