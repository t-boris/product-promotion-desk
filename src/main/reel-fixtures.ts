// Videos in the states their owner meets, for the tests of the screens (reel-render.test.ts). Nothing of the application uses it.
import { translateText } from '../shared/i18n'
import type { Reel, ReelEstimate, ReelListItem, ReelMaking, ReelRedo, ReelScene, ReelServicesView, ReelTake, ReelVisit, ReelVisual, VisitStep } from '../shared/reel'

const AT = '2026-12-24T14:20:00.000Z'
const SITE = 'party.example'

const scene = (n: number, kind: ReelScene['kind'], seconds: number, told: Pick<ReelScene, 'title' | 'happens' | 'words'>): ReelScene => ({ id: `s${n}`, kind, seconds, shown: told.title, ...told })
export const SCENES: ReelScene[] = [
  scene(1, 'animated', 4, { title: 'Anna looks at an empty living room', happens: 'She puts the list down and smiles', words: 'The party is tomorrow, and nothing is ready at home.' }),
  scene(2, 'animated', 5, { title: 'A helper brings in the balloons', happens: 'The arch grows by the window', words: 'In the morning the team comes and prepares everything.' }),
  scene(3, 'animated', 5, { title: 'Children play in the yard', happens: 'They run under the arch', words: 'The children play, and you are with your guests.' }),
  scene(4, 'screenshot', 4, { title: 'The services on the site', happens: 'The frame comes closer to the card', words: 'Choose what you need help with.' }),
  scene(5, 'recording', 5, { title: 'Choosing a date on the site', happens: 'The calendar opens and a day is pressed', words: 'Pick a day right on the site.' }),
  scene(6, 'animated', 4, { title: 'A clean living room in the evening', happens: 'The light goes down', words: 'In the evening the house is clean again.' })
]

const step = (n: number, title: string, saw: string, state: VisitStep['state'] = 'done', extra: Partial<VisitStep> = {}): VisitStep => {
  const done = state === 'done'
  return { n, title, state, saw: done ? saw : '', url: done ? `https://${SITE}/${n}` : null, shot: done ? { width: 1080, height: 1920 } : null, shotRemoved: false, from: done ? (n - 1) * 8 : null, to: done ? n * 8 : null, ...extra }
}
const PLAN: [string, string][] = [
  ['Open the home page', 'The home page with a photo of a party'],
  ['Open Services', 'A list of four services with prices'],
  ['Show how a date is chosen', 'A calendar opened, the free days are green'],
  ['Send a trial request', 'The site thanked for the request']
]
const steps = (states: VisitStep['state'][]): VisitStep[] => PLAN.map(([title, saw], i) => step(i + 1, title, saw, states[i]))
const visit = (extra: Partial<ReelVisit>): ReelVisit => ({
  state: 'done', shape: '9:16', engine: 'Codex', startedAt: AT, url: `https://${SITE}/3`, steps: steps(['done', 'done', 'done', 'done']), permission: null, stop: null, recordingNow: false, recordedSeconds: 32,
  recording: { seconds: 32, width: 1080, height: 1920, cuts: [], approvedAt: null, removed: false }, carriedOn: null, ...extra
})
export const VISITED = visit({})
const running = (states: VisitStep['state'][], extra: Partial<ReelVisit>): ReelVisit => visit({ steps: steps(states), recording: null, recordedSeconds: 16, ...extra })
const stopped = (n: number, kind: NonNullable<ReelVisit['stop']>['kind'], state: VisitStep['state'], reason: string): ReelVisit =>
  visit({ state: 'stopped', steps: steps(PLAN.map((_, i) => (i + 1 < n ? 'done' : i + 1 === n ? state : 'skipped'))), stop: { step: n, kind, reason }, recordedSeconds: (n - 1) * 8, recording: n > 1 ? { seconds: (n - 1) * 8, width: 1080, height: 1920, cuts: [], approvedAt: null, removed: false } : null })

const visual = (n: number, name: string, kind: ReelVisual['kind'], sceneIds: string[], extra: Partial<ReelVisual> = {}): ReelVisual => ({
  id: `v${n}`, name, kind, sceneIds, source: 'ai', description: 'A woman of thirty, brown hair, a blue dress', mediaId: null, mediaName: '', change: '', person: 'unknown', consentAt: null, shotStep: null, move: 'in', focus: { x: 0.5, y: 0.5 }, from: null, to: null,
  state: 'ready', problem: null, picture: `p${n}`, width: 1080, height: 1920, approvedAt: AT, ...extra
})
export const VISUALS: ReelVisual[] = [
  visual(1, 'Anna, the mother', 'character', ['s1'], { source: 'own', mediaId: 'm1', mediaName: 'anna.jpg', change: 'A light dress', person: 'yes', consentAt: AT }),
  visual(2, 'The helper', 'character', ['s2']),
  visual(3, 'The living room', 'background', ['s1', 's2', 's6']),
  visual(4, 'The yard with an arch', 'background', ['s3'], { approvedAt: null }),
  visual(5, 'The balloons', 'object', ['s2', 's3']),
  visual(6, 'Services on the site', 'site', ['s4'], { source: 'screenshot', shotStep: 2, approvedAt: null }),
  visual(7, 'Choosing a date', 'site', ['s5'], { source: 'recording', from: 16, to: 21, picture: null, approvedAt: null })
]
const approved = (visuals: ReelVisual[]): ReelVisual[] => visuals.map((v) => ({ ...v, approvedAt: AT }))
const changed = (id: string, extra: Partial<ReelVisual>): ReelVisual[] => approved(VISUALS).map((v) => (v.id === id ? { ...v, ...extra } : v))

export const SERVICES: ReelServicesView = {
  video: [{ id: 'google', role: 'video', label: 'Google Gemini Omni', chosen: true, key: 'works', problem: null, keyUrl: 'https://aistudio.google.com/api-keys', languages: [], voices: [] }],
  voice: [{
    id: 'google', role: 'voice', label: 'Google Gemini Speech', chosen: true, key: 'works', problem: null, keyUrl: 'https://aistudio.google.com/api-keys', languages: ['ru', 'en', 'es'],
    voices: [{ id: 'Sulafat', name: 'Sulafat', gender: 'female', tone: 'Warm' }, { id: 'Kore', name: 'Kore', gender: 'female', tone: 'Firm' }, { id: 'Charon', name: 'Charon', gender: 'male', tone: 'Informative' }]
  }]
}
export const lacking = (role: 'video' | 'voice', how: 'service' | 'key'): ReelServicesView => ({ ...SERVICES, [role]: SERVICES[role].map((s) => ({ ...s, chosen: how === 'key', key: 'none' as const })) })

export const BASE: Reel = {
  id: 'r1', productId: 'p1', title: 'A party at home without the fuss', stage: 'ask', origin: { kind: 'session', id: 'session1', title: 'A party at home without the fuss', materials: 3 },
  brief: 'A birthday at home through the eyes of the mother. A calm tone.', useOrigin: true, shape: '9:16', site: { on: false, url: `https://${SITE}`, plan: 'Open the home page, then Services, and show how a date is chosen.' }, language: 'en', voice: 'Sulafat',
  visit: null, script: null, scriptWork: null, scriptProblem: null, visuals: [], approval: { state: 'none', at: null }, making: null, takes: [], current: {}, redo: null, video: null, createdAt: AT, updatedAt: AT
}
const withSite = { on: true, url: BASE.site.url, plan: BASE.site.plan }
const onSite = (v: ReelVisit): Partial<Reel> => ({ stage: 'visit', site: withSite, visit: v })
const script = (scenes = SCENES, basis: NonNullable<Reel['script']>['basis'] = 'site', acceptedAt: string | null = null): NonNullable<Reel['script']> => ({ scenes, basis, acceptedAt })
const written: Partial<Reel> = { stage: 'script', site: withSite, visit: VISITED, script: script() }
const RECORDED: ReelVisit = { ...VISITED, recording: { ...VISITED.recording!, approvedAt: AT } }
const inVisuals: Partial<Reel> = { ...written, stage: 'visuals', script: script(SCENES, 'site', AT), visuals: VISUALS }
const inApproval: Partial<Reel> = { ...inVisuals, stage: 'approval', visit: RECORDED, visuals: approved(VISUALS) }
const signed: Partial<Reel> = { ...inApproval, approval: { state: 'approved', at: AT } }

const SITE_SCENES = [{ ...SCENES[3], id: 's1' }, { ...SCENES[4], id: 's2' }]
const SITE_VISUALS = [{ ...approved(VISUALS)[5], sceneIds: ['s1'] }, { ...approved(VISUALS)[6], sceneIds: ['s2'] }]
const siteFilm: Partial<Reel> = { ...inApproval, script: script(SITE_SCENES, 'site', AT), visuals: SITE_VISUALS }

type Piece = ReelMaking['scenes'][number]['state']
const making = (state: ReelMaking['state'], pieces: Piece[], voice: ReelMaking['voice'], assembly: ReelMaking['assembly'] = { state: 'waiting', problem: null }): Partial<Reel> => ({
  ...signed, stage: 'video', takes: takesOf(SCENES.filter((_, i) => pieces[i] === 'ready')), current: currentOf(SCENES.filter((_, i) => pieces[i] === 'ready')),
  making: { state, voice, assembly, scenes: SCENES.map((s, i) => ({ sceneId: s.id, paid: s.kind === 'animated', state: pieces[i], problem: pieces[i] === 'failed' ? 'The service did not answer in time.' : pieces[i] === 'refused' ? 'The picture did not pass its rules.' : null })) }
})
const takesOf = (scenes: ReelScene[]): ReelTake[] => scenes.map((s) => ({ id: `t-${s.id}`, sceneId: s.id, kind: s.kind, seconds: s.seconds, createdAt: AT, remark: '' }))
const currentOf = (scenes: ReelScene[]): Record<string, string> => Object.fromEntries(scenes.map((s) => [s.id, `t-${s.id}`]))
const voiceReady: ReelMaking['voice'] = { state: 'ready', sceneId: null, problem: null }
const all = (state: Piece): Piece[] => SCENES.map(() => state)
const made: Partial<Reel> = {
  ...making('done', all('ready'), voiceReady, { state: 'ready', problem: null }),
  video: { mediaId: 'mv', name: 'a-party-at-home.mp4', seconds: 27, width: 1080, height: 1920, createdAt: AT, siteOnly: false }
}
const redone = (sceneId: string, state: ReelRedo['state']): Partial<Reel> => {
  const scene = SCENES.find((s) => s.id === sceneId)!
  return { ...made, takes: [...made.takes!, { ...takesOf([scene])[0], id: 'new' }], redo: { sceneId, state, previousTakeId: `t-${sceneId}`, newTakeId: state === 'compare' ? 'new' : null, problem: state === 'failed' ? 'The service turned the request down.' : null } }
}

/** The states of the page, named as in the approved layout of the feature. */
export const STATES: Record<string, { reel: Partial<Reel>; services?: ReelServicesView }> = {
  ask: { reel: {} },
  'ask-post': { reel: { origin: { kind: 'post', id: 'k1', title: 'A new post', materials: 0 } } },
  'site-ask': { reel: { site: withSite } },
  'site-noshape': { reel: { site: withSite, shape: null } },
  'site-bad': { reel: { site: { ...withSite, url: 'the party site' } } },
  'site-visit': { reel: onSite(running(['done', 'done', 'running', 'waiting'], { state: 'running', recordingNow: true })) },
  'site-login': { reel: onSite(running(['done', 'done', 'owner', 'waiting'], { state: 'sign_in' })) },
  'site-action': { reel: onSite(running(['done', 'done', 'done', 'owner'], { state: 'permission', permission: { step: 4, press: 'Send the request', kind: 'submit' } })) },
  'site-refused': { reel: onSite(stopped(4, 'refused', 'refused', 'The request was not sent.')) },
  'site-partial': { reel: onSite(stopped(4, 'failed', 'failed', 'The form did not open in 30 seconds.')) },
  'site-nologin': { reel: onSite(stopped(3, 'no_sign_in', 'failed', 'The calendar needs an account.')) },
  'site-halted': { reel: onSite(stopped(3, 'owner', 'failed', 'Stopped before the end of the step.')) },
  'site-error': { reel: onSite(stopped(1, 'failed', 'failed', 'The site did not answer in 30 seconds.')) },
  'site-done': { reel: onSite(VISITED) },
  'script-busy': { reel: { ...written, script: null, scriptWork: 'writing' } },
  'script-error': { reel: { ...written, script: null, scriptProblem: 'The engine did not answer in time.' } },
  script: { reel: written },
  'script-reshaped': { reel: { ...written, shape: '16:9' } },
  'script-partial': { reel: { ...written, visit: { ...stopped(3, 'no_sign_in', 'failed', 'The calendar needs an account.'), carriedOn: 'captured' }, script: script(SCENES.filter((s) => s.kind !== 'recording'), 'site_partial') } },
  'script-nosite': { reel: { stage: 'script', script: script(SCENES.filter((s) => s.kind === 'animated'), 'brief') } },
  'script-novoice': { reel: written, services: lacking('voice', 'service') },
  'script-change': { reel: { ...written, scriptWork: 'changing' } },
  'script-long': { reel: { ...written, script: script(SCENES.map((s) => (s.id === 's3' ? { ...s, seconds: 10 } : s))) } },
  'script-site': { reel: { ...written, script: script(SITE_SCENES) } },
  plan: { reel: { ...inVisuals, visuals: VISUALS.map((v) => ({ ...v, approvedAt: null, state: 'empty', picture: null })) } },
  'plan-person': { reel: { ...inVisuals, visuals: VISUALS.map((v) => ({ ...v, approvedAt: null, state: 'empty', picture: null, consentAt: null })) } },
  'plan-famous': { reel: { ...inVisuals, visuals: VISUALS.map((v) => ({ ...v, approvedAt: null, state: 'empty', picture: null, problem: v.id === 'v2' ? 'A known person cannot be drawn.' : null })) } },
  'plan-nosite': { reel: { stage: 'visuals', script: script(SCENES.filter((s) => s.kind === 'animated'), 'brief', AT), visuals: VISUALS.slice(0, 5).map((v) => ({ ...v, approvedAt: null, state: 'empty', picture: null })) } },
  'visuals-busy': { reel: { ...inVisuals, visuals: VISUALS.map((v, i) => ({ ...v, approvedAt: null, state: i === 2 ? 'drawing' : i === 3 || i === 4 ? 'queued' : 'ready' })) } },
  visuals: { reel: inVisuals },
  'visuals-removed': { reel: { ...inVisuals, visuals: changed('v6', { state: 'removed', approvedAt: null, picture: null }), visit: { ...RECORDED, steps: RECORDED.steps.map((s) => (s.n === 2 ? { ...s, shot: null, shotRemoved: true, saw: '' } : s)) } } },
  'rec-cut-done': { reel: { ...inVisuals, visit: { ...VISITED, steps: VISITED.steps.map((s) => (s.n === 4 ? { ...s, to: 27 } : s)), recording: { ...VISITED.recording!, seconds: 27, cuts: [24] } } } },
  'rec-removed': { reel: { ...inVisuals, visuals: changed('v7', { state: 'removed', approvedAt: null }), visit: { ...VISITED, recording: { ...VISITED.recording!, removed: true } } } },
  'visuals-crop': { reel: { ...inVisuals, shape: '1:1' } },
  'visuals-error': { reel: { ...inVisuals, visuals: changed('v3', { state: 'failed', approvedAt: null, picture: null, problem: 'The engine gave no picture.' }) } },
  'visuals-ok': { reel: { ...inVisuals, visit: RECORDED, visuals: approved(VISUALS) } },
  blocked: { reel: { ...inApproval, visuals: VISUALS } },
  approve: { reel: inApproval },
  approved: { reel: signed },
  changed: { reel: { ...inApproval, approval: { state: 'stale', at: AT } } },
  noservice: { reel: signed, services: lacking('video', 'service') },
  nokey: { reel: signed, services: lacking('video', 'key') },
  novoice: { reel: signed, services: lacking('voice', 'service') },
  novoicekey: { reel: signed, services: lacking('voice', 'key') },
  'approve-site': { reel: siteFilm },
  'approved-site': { reel: { ...siteFilm, approval: { state: 'approved', at: AT } } },
  'novoice-site': { reel: { ...siteFilm, approval: { state: 'approved', at: AT } }, services: lacking('voice', 'key') },
  making: { reel: making('running', ['ready', 'ready', 'making', 'waiting', 'waiting', 'waiting'], voiceReady) },
  assembling: { reel: making('running', all('ready'), voiceReady, { state: 'making', problem: null }) },
  failed: { reel: making('failed', ['ready', 'ready', 'failed', 'ready', 'ready', 'waiting'], voiceReady) },
  refused: { reel: making('failed', ['refused', 'ready', 'ready', 'ready', 'ready', 'ready'], voiceReady) },
  'speech-failed': { reel: making('failed', all('waiting'), { state: 'failed', sceneId: null, problem: 'The service did not answer in time.' }) },
  'speech-failed-late': { reel: making('failed', all('ready'), { state: 'failed', sceneId: null, problem: 'The service did not answer in time.' }) },
  'speech-refused': { reel: making('failed', all('waiting'), { state: 'refused', sceneId: 's6', problem: 'The words did not pass its rules.' }) },
  'assembly-failed': { reel: making('failed', all('ready'), voiceReady, { state: 'failed', problem: 'There is not enough space on the disk.' }) },
  done: { reel: made },
  'done-post': { reel: { ...made, origin: { kind: 'post', id: 'k1', title: 'A new post', materials: 0 } } },
  'done-changed': { reel: { ...made, approval: { state: 'stale', at: AT } } },
  'done-site': { reel: { ...made, script: script(SITE_SCENES, 'site', AT), visuals: SITE_VISUALS, takes: takesOf(SITE_SCENES), current: currentOf(SITE_SCENES), video: { ...made.video!, siteOnly: true, seconds: 9 } } },
  'redo-busy': { reel: redone('s3', 'making') },
  'redo-compare': { reel: redone('s3', 'compare') },
  'redo-failed': { reel: redone('s3', 'failed') },
  'redo-shot-busy': { reel: redone('s4', 'making') },
  'redo-shot-compare': { reel: redone('s4', 'compare') },
  'redo-rec-busy': { reel: redone('s5', 'making') },
  'redo-rec-compare': { reel: redone('s5', 'compare') }
}
export const reelOf = (name: string): Reel => ({ ...BASE, ...STATES[name].reel })

const FULL: ReelEstimate = {
  key: 'k', video: { service: 'Google Gemini Omni', usd: 3.6, seconds: 18, sceneNumbers: [1, 2, 3, 6], pictures: 5, people: ['anna.jpg'] }, voice: { service: 'Google Gemini Speech', usd: 0.1, sceneNumbers: [1, 2, 3, 4, 5, 6] }, localSceneNumbers: [4, 5], keptSceneNumbers: [], missing: null
}
export const ESTIMATES: Record<string, ReelEstimate> = {
  confirm: FULL,
  'confirm-unknown': { ...FULL, video: { ...FULL.video!, usd: null } },
  'confirm-unknown-voice': { ...FULL, voice: { ...FULL.voice!, usd: null } },
  'confirm-site': { ...FULL, video: null, localSceneNumbers: [1, 2], voice: { ...FULL.voice!, usd: 0.004, sceneNumbers: [1, 2] } },
  retry: { ...FULL, video: { ...FULL.video!, usd: 1.8, sceneNumbers: [3, 6], people: [] }, voice: null, keptSceneNumbers: [1, 2] },
  'speech-retry': { ...FULL, video: null, keptSceneNumbers: [1, 2, 3, 6] },
  'redo-confirm': { ...FULL, video: { ...FULL.video!, usd: 0.9, sceneNumbers: [3], people: [] }, voice: null, keptSceneNumbers: [1, 2, 6] },
  'all-kept': { ...FULL, video: null, voice: null, keptSceneNumbers: [1, 2, 3, 6] }
}

export const LIST: ReelListItem[] = [
  { id: 'r1', title: 'A party at home without the fuss', stage: 'visuals', busy: false, approved: 4, visuals: 7, siteHost: SITE, video: null, updatedAt: AT },
  { id: 'r2', title: 'A day with the team', stage: 'video', busy: false, approved: 5, visuals: 5, siteHost: null, video: { seconds: 24, mediaId: 'mv' }, updatedAt: AT },
  { id: 'r3', title: 'Balloons in an hour', stage: 'ask', busy: true, approved: 0, visuals: 0, siteHost: null, video: null, updatedAt: AT }
]

/** Names that are the same in both languages: services, engines, voices, and the buttons of Google's own page. */
const NAMES = /Google AI Studio|Google Gemini (?:Omni|Speech)|Google|Codex|Create API key|Billing Tier|Set up billing|macOS|Mac|Sulafat|Kore|Charon|https:\/\/example\.com/g
/** Words that stay English on a Russian screen: not translated at all, or translated in part by a broad rule. */
export const english = (words: readonly string[]): string[] => [...new Set(words)].filter((text) => /[A-Za-z]{2}/.test(translateText(text, 'ru').replace(NAMES, '')))
