// Dates and numbers as they come from a form: what cannot be read is no value.
export const date = (value: unknown): string => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value.trim() : '')
export const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12 ? value : null)
