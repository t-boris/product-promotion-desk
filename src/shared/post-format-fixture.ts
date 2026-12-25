// What the tests of the look of a post share (post-format*.test.ts). Nothing of the application uses it.
import type { PostContent } from './post-format'
import type { Attachment } from './types'

export const picture = (id: string): Attachment => ({ name: `${id}.png`, path: `/data/media/${id}.png`, mime: 'image/png', sha256: id.repeat(8), mediaId: id })
export const post = (over: Partial<PostContent> = {}): PostContent => ({ title: 'A title', text: 'Some words', link: null, attachments: [], markup: 'markdown', ...over })
