// What the tests of the rules of the Studio share (studio-view.test.ts, studio-view-workbench.test.ts). Nothing of the application uses it.
import { translateText } from '../shared/i18n'
import type { IdeaScores } from '../shared/studio'

export const ru = (text: string): string => translateText(text, 'ru')
export const SCORES: IdeaScores = {
  appeal: { value: 8, reason: 'People stop for a sunset.' },
  clickbait: { value: 2, reason: 'The title says what the post shows.' },
  honesty: { value: 9, reason: 'Every fact is approved.' },
  effort: { value: 6, reason: 'Needs one evening of filming.' }
}
