// The words of the work with companies. Every state of the shared types has one here, so a screen never shows an internal name.
import type {
  AnswerKey, CampaignState, CriterionEvent, CriterionResult, DecisionKind, DnsFact, DomainState, DraftState, Fact, Group, HumanLabel, Job, LetterProblem, LetterVersion, LinkBasis, MailboxState, MailKind, MaterialKind, NextStep, OfferTerms, OptionField, Order, OutreachTab, SiteBrief, SourceType, Stance, StepKind, TimePart
} from '../../../../shared/outreach'
import type { Tone } from '../../tone'

export const TAB_LABEL: Record<OutreachTab, string> = { market: 'Market', offer: 'Offer', companies: 'Companies', letters: 'Letters', replies: 'Answers', result: 'Result' }
export const STATE_LABEL: Record<CampaignState, string> = { active: 'Active', paused: 'Paused', closed: 'Closed', cleaned: 'Data deleted' }
export const STATE_TONE: Record<CampaignState, Tone> = { active: 'good', paused: 'warn', closed: 'neutral', cleaned: 'neutral' }

export const NEXT_LABEL: Record<NextStep, string> = {
  link_sent: 'Link the letters you have sent',
  connect: 'Connect the working mailbox',
  check_mail: 'Check the mail for answers',
  find_companies: 'Find companies to write to',
  write: 'Prepare letters for the chosen companies',
  approve: 'Read the letters and approve them',
  wait: 'Wait for answers',
  ask_rule: 'Ask which rule the client should try at the meeting',
  agree_example: 'Agree on a public example you may show',
  talk: 'Talk to the company first: something about the task is not clear',
  open_trial: 'Write down the task and the date of the meeting',
  confirm_shown: 'After the meeting, confirm that it was shown',
  next_task: 'Ask about the next task, a paid one',
  review_reply: 'Decide whether a message belongs to the campaign',
  check_address: 'Check the address of a letter that came back',
  check_reading: 'Close the gap in the mail check, then judge',
  decide: 'Write down your decision'
}
export const NEXT_TAB: Record<NextStep, OutreachTab | 'import'> = {
  link_sent: 'import', connect: 'letters', check_mail: 'replies', find_companies: 'companies', write: 'companies', approve: 'letters', wait: 'replies', ask_rule: 'replies', agree_example: 'replies', talk: 'result', open_trial: 'result', confirm_shown: 'result', next_task: 'result', review_reply: 'replies',
  check_address: 'replies', check_reading: 'replies', decide: 'result'
}

export const EVENT_LABEL: Record<CriterionEvent, string> = { task_and_meeting: 'Gave a real task and the date of a meeting', task: 'Gave a real task', reply: 'Answered', shown: 'Showed the result to a client', paid: 'Paid an order', repeat: 'Came back with a new paid order' }
export const CRITERION_LABEL: Record<CriterionResult['state'], string> = { not_started: 'No letter was sent yet', open: 'Not yet', met: 'Yes', not_met: 'No', insufficient: 'Not known' }
export const CRITERION_TONE: Record<CriterionResult['state'], Tone> = { not_started: 'neutral', open: 'info', met: 'good', not_met: 'bad', insufficient: 'warn' }

export const ANSWER_LABEL: Record<AnswerKey, string> = { none: 'No data', early: 'Too early to judge', interest: 'Interest, but no task', met: 'The criterion is met', shown: 'Shown to a client', not_met: 'The criterion is not met', insufficient: 'Not enough data' }
export const ANSWER_TONE: Record<AnswerKey, Tone> = { none: 'neutral', early: 'info', interest: 'info', met: 'good', shown: 'good', not_met: 'bad', insufficient: 'warn' }
export const ANSWER_TEXT: Record<AnswerKey, string> = {
  none: 'No letter is linked yet, so there is nothing to judge.',
  early: 'The letters are out and the period is not over. Silence is not a refusal, and nothing is known about demand yet.',
  interest: 'Somebody asked for more. That is interest: there is no real task with a date yet.',
  met: 'A company gave a real task and a date. The showing is not confirmed, so it is too early to write to more companies.',
  shown: 'You confirmed that the result was shown to a client. Payment and a return are judged apart.',
  not_met: 'The period was read to its end and the action did not happen. This is about these companies and this offer, not about the whole market.',
  insufficient: 'A part of the period was not read. The missing action cannot be taken for a failure.'
}

export const GROUP_LABEL: Record<Group, string> = { proposed: 'Proposed', first: 'First group', reserve: 'Reserve', later: 'Put off', excluded: 'Left out' }
export const GROUP_TONE: Record<Group, Tone> = { proposed: 'info', first: 'good', reserve: 'neutral', later: 'neutral', excluded: 'warn' }

export const SOURCE_LABEL: Record<SourceType, string> = { discussion: 'Discussion', job: 'Job opening', client_review: 'Review by a client', portfolio: 'Portfolio', service: 'Service page', pricing: 'Prices', study: 'Study', other: 'Other' }
export const FACT_LABEL: Record<Fact, string> = {
  asks: 'Asks a question', hires: 'Looks for somebody to hire', offers: 'Offers the service', priced: 'Named a price', paid: 'Payment is confirmed', showed: 'Was shown', won: 'Won the client', refused: 'Refused', reduced: 'Asked for less', handed_over: 'Handed the work over', unknown: 'Nothing is confirmed'
}
export const STANCE_LABEL: Record<Stance, string> = { for: 'In favour', against: 'Against', unclear: 'Unclear' }
export const STANCE_TONE: Record<Stance, Tone> = { for: 'good', against: 'bad', unclear: 'neutral' }

export const OPTION_LABEL: Record<OptionField, string> = {
  customer: 'Customer', trigger: 'Reason to buy', frequency: 'How often', alternative: 'What they use now', costs: 'Confirmed spending', handover: 'Who takes the work over', access: 'Access needed', manualTime: 'Your own time', risk: 'Risk', repeat: 'What brings them back'
}
export const OFFER_LABEL: Record<keyof OfferTerms, string> = {
  promise: 'We promise', includes: 'Included', excludes: 'Not included', test: 'What is free', paid: 'What is paid', brand: 'Whose brand', data: 'Which data', aiRole: 'What AI does', inReturn: 'We ask in return', action: 'The one action', confirmed: 'Time and price you confirm', internal: 'For you only'
}
export const OFFER_HINT: Partial<Record<keyof OfferTerms, string>> = {
  action: 'What the reader should do next. One thing.',
  confirmed: 'Only a time or a price written here may stand in a letter.',
  internal: 'Never put into a letter and never shown to the AI that writes one.'
}

export const PROBLEM_LABEL: Record<LetterProblem['code'], string> = {
  no_postal: 'The postal address is not chosen', postal_missing: 'The postal address is missing', opt_out_missing: 'The wording of refusal is missing', outdated: 'A former address or signature', variable: 'A variable was left in the text', term: 'A time that is not confirmed',
  price: 'A price that is not confirmed', link: 'A link that was not checked', demo: 'Material that is a simulation or lies on this computer', company: 'Another company is named', fact: 'A statement without a source', name: 'Another name of the recipient', contact: 'The address is not checked',
  no_contact: 'This person asked not to be written to', subject: 'The subject is empty', secret: 'Something that looks like a password'
}
export const ORIGIN_LABEL: Record<LetterVersion['origin'], string> = { ai: 'Written by the AI', owner: 'Edited by you', tone: 'Other wording', restored: 'Brought back', gmail: 'Taken from Gmail' }
export const DRAFT_LABEL: Record<DraftState, string> = { saved: 'Draft is in Gmail', unknown: 'Draft: not known', failed: 'Draft was not saved', conflict: 'Changed in Gmail', missing: 'Draft is gone', sent: 'Sent by you' }
export const DRAFT_TONE: Record<DraftState, Tone> = { saved: 'good', unknown: 'warn', failed: 'bad', conflict: 'warn', missing: 'warn', sent: 'good' }

export const KIND_LABEL: Record<MailKind, string> = { human: 'Message of a person', auto: 'Automatic reply', away: 'Away', delayed: 'Delivery is delayed', bounced: 'Not delivered', unknown: 'Unclear' }
export const KIND_TONE: Record<MailKind, Tone> = { human: 'good', auto: 'neutral', away: 'neutral', delayed: 'warn', bounced: 'bad', unknown: 'warn' }
export const HUMAN_LABEL: Record<HumanLabel, string> = { interest: 'Interest', example: 'Asks for an example', task: 'Gave a task', question: 'Question', redirect: 'Names another person', refusal: 'Refusal', stop: 'Asks not to be written to', unclear: 'Unclear' }
export const BASIS_LABEL: Record<LinkBasis, string> = {
  reply_to: 'It answers your letter directly.', thread: 'It is in the thread of your letter.', report: 'The mail server names your letter.', colleague: 'It is in the thread of your letter, but another person wrote it.', address: 'It came from the address you wrote to, in a new thread.',
  domain: 'Only the domain is the same: a new thread that does not point to your letter.', conflict: 'It points to letters of two companies.', owner: 'You decided so.'
}

export const MAILBOX_LABEL: Record<MailboxState, string> = { none: 'Not connected', wrong: 'Another account', connected: 'Connected', lost: 'Access is lost', off: 'Disconnected' }
export const MAILBOX_TONE: Record<MailboxState, Tone> = { none: 'neutral', wrong: 'bad', connected: 'good', lost: 'bad', off: 'neutral' }

export const STEP_LABEL: Record<StepKind, string> = {
  asked_example: 'Asked for an example', task: 'Gave a task', agreed: 'Agreed on the scope', handed_over: 'The prototype was handed over', shown: 'It was shown to the client', rule_changed: 'The rule was changed', estimate_asked: 'Asked for an estimate', cancelled: 'Cancelled', moved: 'The meeting moved', refused: 'Refused', unknown: 'Not known'
}
export const ORDER_LABEL: Record<Order['kind'], string> = { paid: 'Paid work', trial: 'Free trial', own_fix: 'A repair of our own', estimate: 'Only an estimate' }
export const TIME_LABEL: Record<TimePart, string> = { acquisition: 'Finding the client', onboarding: 'Getting started', clarification: 'Clearing up the task', review: 'Checking', rework: 'Redoing' }
export const DECISION_LABEL: Record<DecisionKind, string> = { continue: 'Go on', change: 'Change one thing', stop: 'Stop', insufficient: 'Not enough data' }

export const MATERIAL_LABEL: Record<MaterialKind, string> = { working: 'Works', simulation: 'Simulation', local: 'On this computer only' }
export const DOMAIN_LABEL: Record<DomainState, string> = { proposed: 'Proposed', free: 'Free when checked', bought: 'Bought', connected: 'Connected', rejected: 'Not chosen' }
export const BRIEF_LABEL: Record<keyof SiteBrief, string> = { audience: 'Who the page is for', firstScreen: 'First screen', example: 'What a visitor can try', trial: 'How the free trial works', limits: 'Limits', contact: 'How to get in touch' }
export const DNS_LABEL: Record<DnsFact, string> = { found: 'Found', absent: 'Not found', unknown: 'Not known' }
export const CHECK_LABEL: Record<'ok' | 'placeholder' | 'different' | 'unavailable', string> = { ok: 'Opens, the text is there', placeholder: 'Opens, but it is a placeholder', different: 'Opens, but the text is not there', unavailable: 'Does not open' }

export const JOB_LABEL: Record<Job['kind'], string> = {
  market: 'Looking for evidence', companies: 'Looking for companies', options: 'Comparing what could be offered', plan: 'Planning the search', letters: 'Writing letters', tone: 'Rewording the letters', drafts: 'Working with the drafts in Gmail', check: 'Reading the answers', site: 'Checking the site'
}
export const FUNNEL_LABEL = { sent: 'Sent, confirmed by the mailbox', replied: 'Answered', task: 'Gave a task and a date', shown: 'Shown to the client', paid: 'Paid an order', repeat: 'Came back with a new order' } as const
