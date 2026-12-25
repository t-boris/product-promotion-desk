// What a file input takes, by the `accept` list the page writes on it: for the choice of the input a file goes into, and in words for the AI.

/** The type of file an extension stands for, for the extensions a post carries; a name with any other extension is of no known type. */
const MIME_OF: Record<string, string[]> = {
  png: ['image/png'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  gif: ['image/gif'],
  webp: ['image/webp'],
  heic: ['image/heic'],
  heif: ['image/heif'],
  avif: ['image/avif'],
  mp4: ['video/mp4'],
  m4v: ['video/mp4', 'video/x-m4v'],
  mov: ['video/quicktime'],
  webm: ['video/webm']
}

/** The tokens of an `accept` list, lower case: "image/png, .JPG" is `["image/png", ".jpg"]`. */
function acceptTokens(accepts: string | undefined): string[] {
  return (accepts ?? '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t !== '')
}

/**
 * Whether a file input that says it takes `accepts` takes the file called `name`: false only when that is certain. No list, a list that takes everything, a name with no
 * extension or one this application does not know all say yes: a page is never refused on a guess.
 */
export function acceptsFile(accepts: string | undefined, name: string): boolean {
  const tokens = acceptTokens(accepts)
  if (tokens.length === 0 || tokens.includes('*/*')) return true
  const extension = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase()
  const mimes = extension ? MIME_OF[extension] : undefined
  if (!extension || !mimes) return true
  return tokens.some((t) => (t.startsWith('.') ? t === `.${extension}` : t.endsWith('/*') ? mimes.some((m) => m.startsWith(t.slice(0, -1))) : mimes.includes(t)))
}

/** What a file input takes, in words for the AI: "pictures and videos, several files at once", "videos, one file at a time", "any file". */
export function takesLine(input: { accepts?: string; several?: boolean }): string {
  const kinds = new Set<string>()
  for (const t of acceptTokens(input.accepts)) {
    if (t === '*/*') return `any file${manyOf(input)}`
    if (t.startsWith('image/') || /^\.(?:jpe?g|png|gif|webp|avif|heic|heif|bmp|svg|tiff?)$/.test(t)) kinds.add('pictures')
    else if (t.startsWith('video/') || /^\.(?:mp4|mov|m4v|webm|mkv|avi)$/.test(t)) kinds.add('videos')
    else kinds.add('other files')
  }
  const what = kinds.size === 0 ? 'any file' : [...kinds].join(' and ')
  return `${what}${manyOf(input)}`
}

function manyOf(input: { several?: boolean }): string {
  return input.several === true ? ', several files at once' : input.several === false ? ', one file at a time' : ''
}
