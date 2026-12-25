// What the tests of the quick-post composer share (quick-composer-*.test.ts): the channels of the picker, two pictures and a saved post.
// Nothing of the application uses it.
import type { Attachment, Draft } from '../shared/types'
import type { KindRow } from '../renderer/src/pages/review/quick/kinds'

export const rows: KindRow[] = [
  { channelId: 'ig', platform: 'instagram' },
  { channelId: 'th', platform: 'threads' },
  { channelId: 'fb', platform: 'facebook' },
  { channelId: 'rd', platform: 'reddit' },
  { channelId: 'li', platform: 'linkedin' }
]

export const upload: Attachment = { name: 'lighthouse.png', path: '/data/media/lighthouse.png', mime: 'image/png', sha256: 'aa', mediaId: 'm1' }

export const drawn: Attachment = { name: 'card-x.png', path: '/data/media/card-x.png', mime: 'image/png', sha256: 'bb', mediaId: 'm-card' }

export function saved(over: Partial<Draft> = {}): Draft {
  return {
    videoCover: null,
    id: 'd1',
    opportunityId: 'o1',
    title: null,
    text: 'First line of the caption\nand more.',
    link: null,
    attachments: [drawn],
    markup: 'legacy',
    flair: null,
    topicTag: null,
    videoAs: null,
    postForm: null,
    altText: null,
    userTags: [],
    postType: 'quick',
    card: { style: 'bold', colour: 'indigo', shape: 'square', headline: 'First line of the caption', headlineEdited: false },
    knowledgeVersionId: null,
    usedClaimLineageIds: [],
    rationale: '',
    author: 'user',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over
  }
}
