// What stands in a scrubbed text where personal data was, and the pieces of a pattern that every rule of `scrub.ts` is written with.

export const NAME = '[name]'
export const CONTACT = '[contact]'
export const LINK = '[link]'
export const DATE = '[date]'
export const PLACE = '[address]'

/** A letter of any alphabet. */
export const L = '\\p{L}'
const WORD = `[${L}\\p{N}_]`
/** The edges of a word: "\b" knows only Latin letters. */
export const BEFORE = `(?<!${WORD})`
export const AFTER = `(?!${WORD})`
