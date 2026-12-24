// A proposal to improve Promotion Desk as a Markdown file (REQ-008). The words are the assistant's; the frame around them is the program's.
import { ASSISTANT_SCREENS, type AssistantImprovement } from '../../shared/assistant'
import { translateText } from '../../shared/i18n/translate'

export function improvementFile(item: AssistantImprovement, about: { version: string; day: string; language: 'en' | 'ru' }): { name: string; text: string } {
  const t = (text: string): string => translateText(text, about.language)
  const screen = ASSISTANT_SCREENS.find((entry) => entry.id === item.where)
  const section = (title: string, body: string): string => `## ${t(title)}\n\n${body}`
  const text = [
    `# ${item.title}`,
    [
      `- ${t('Application')}: Promotion Desk ${about.version}`,
      `- ${t('Kind of proposal')}: ${t(item.kind === 'broken' ? 'Something does not work' : 'Something is missing')}`,
      `- ${t('Screen')}: ${screen ? t(screen.label) : t('No screen for this yet')}`,
      `- ${t('Date')}: ${about.day}`,
      `- ${t('Who noticed it')}: ${t(item.basis === 'owner' ? 'The owner, in a conversation with the assistant' : 'The assistant, from what the screens are for. Check that it is really missing.')}`
    ].join('\n'),
    section('What is wrong now', item.problem), section('Why it matters', item.why), section('What to change', item.proposal),
    section('How to check that it is done', item.check.map((line) => `- [ ] ${line}`).join('\n'))
  ].join('\n\n')
  const slug = item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '')
  return { name: `promotion-desk-${slug || 'proposal'}.md`, text: `${text}\n` }
}
