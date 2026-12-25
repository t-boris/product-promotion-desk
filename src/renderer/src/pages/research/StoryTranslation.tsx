import { useState } from 'react'
import type { Evidence, ResearchTranslation, StoryLabel, StudyDetail } from '../../../../shared/research'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction } from '../../hooks'
import { useLanguage } from '../../i18n'
import { Button, Card, ErrorNote, Hint } from '../../ui'
import { LABEL_NAMES, studyStoppedReason } from './labels'

export function StoryTranslation({ study, evidence }: { study: StudyDetail; evidence: Evidence }) {
  const language = useLanguage()
  const [translated, setTranslated] = useState<{ language: string; value: ResearchTranslation } | null>(null)
  const [translate, translating] = useAction(async () => {
    const value = await call('research.evidence.translate', { productId: study.productId, studyId: study.id, evidenceId: evidence.id })
    setTranslated({ language, value })
  })
  const translation = translated?.language === language ? translated.value : null
  const stopped = studyStoppedReason(study)
  return (
    <div className="stack">
      <div className="row">
        <Button variant="quiet" disabled={translating.busy || !!stopped}
          onClick={() => void translate()} data-testid="research-translate-story">Translate</Button>
        {translation && <Button variant="quiet" onClick={() => setTranslated(null)}>Show original</Button>}
      </div>
      {stopped && <Hint>{stopped}</Hint>}
      {translating.busy && <AiProgressPanel subject={study.id} />}
      <ErrorNote error={translating.error} />
      {translation && <Card title="Translated story">
        <p translate="no">{translation.summary}</p>
        <dl className="study-context">
          {Object.entries(translation).filter(([field, value]) => field !== 'summary' && value).map(([field, value]) => (
            <div key={field}><dt>{LABEL_NAMES[field as StoryLabel] ?? 'Why included'}</dt><dd translate="no">{value}</dd></div>
          ))}
        </dl>
      </Card>}
    </div>
  )
}
