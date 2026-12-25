/** A list of texts as it was stored in a column; what cannot be read is an empty list, and what is not a text is left out. */
export function parseList(json: unknown): string[] {
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}
