// What the image tool of an engine is told to make for a profile (DEC-019): the avatar and the wide cover banner, for a person and for a brand.

import type { Profile, ProfileFields, ProfileKind } from '../../shared/types'

/** What the engine is told to make: the owner-approved description and the rules that keep the picture clean. */
export function picturePrompt(profile: ProfileFields, kind: ProfileKind = 'personal'): string {
  if (kind === 'business') {
    return [
      'Use your image generation tool to create ONE square brand avatar / emblem (about 1024 x 1024 pixels).',
      `What it shows: ${profile.pictureIdea}`,
      'Rules: clean, crisp minimalist emblem readable inside a small circle; no text, no letters, no watermarks, no logos of other companies, no likeness of a real or famous person.',
      'Save the finished image as picture.png in the current directory (PNG). Do not do anything else. Then reply with one word: done.'
    ].join('\n')
  }
  return [
    'Use your image generation tool to create ONE square profile picture (about 1024 x 1024 pixels).',
    `What it shows: ${profile.pictureIdea}`,
    'Rules: no text, no logos, no watermarks, no brand marks; it must not be the likeness of a real or famous person; one clear subject, natural and not over-edited.',
    'Save the finished image as picture.png in the current directory (PNG). Do not do anything else. Then reply with one word: done.'
  ].join('\n')
}

/** What a cover may show when nobody described one: made from the name, the purpose and the about-text; empty when there is nothing to go by. */
export function defaultCoverIdea(profile: Profile): string {
  const pieces = [profile.displayName || profile.label, profile.purpose, profile.about, profile.pictureIdea].map((s) => s.trim()).filter(Boolean)
  if (pieces.length === 0) return ''
  return profile.kind === 'business'
    ? `Clean wide brand cover banner reflecting ${pieces.slice(0, 2).join(' — ')}`
    : `Warm, calm editorial wide cover banner reflecting a founder building ${pieces.slice(0, 2).join(' — ')}`
}

/** Prompt for generating a wide Facebook / LinkedIn Page cover banner (16:9 landscape, no text). */
export function coverPrompt(profile: ProfileFields, kind: ProfileKind = 'personal'): string {
  const idea = (profile.coverIdea ?? '').trim() || profile.pictureIdea.trim()
  if (kind === 'business') {
    return [
      'Use your image generation tool to create ONE wide landscape Page cover banner (16:9 aspect ratio, about 1536 x 864 pixels).',
      `What it shows: ${idea}`,
      'Rules: clean, modern editorial brand visual with balanced breathing room around the edges (social cover framing); no text, no letters, no watermarks, no logos of other companies, no likeness of a real or famous person.',
      'Save the finished image as cover.png in the current directory (PNG). Do not do anything else. Then reply with one word: done.'
    ].join('\n')
  }
  return [
    'Use your image generation tool to create ONE wide landscape personal Page cover banner (16:9 aspect ratio, about 1536 x 864 pixels).',
    `What it shows: ${idea}`,
    'Rules: atmospheric, authentic editorial header suitable for a founder or creator public Page; no text, no letters, no logos, no watermarks, no likeness of a real or famous person.',
    'Save the finished image as cover.png in the current directory (PNG). Do not do anything else. Then reply with one word: done.'
  ].join('\n')
}
