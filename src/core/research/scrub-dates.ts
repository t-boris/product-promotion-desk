// Exact dates in a stranger's words (see the rules in `scrub.ts`).

import { AFTER, BEFORE, DATE } from './scrub-marks'

const MONTH_EN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_RU = '(?:январ[яь]|феврал[яь]|март[а]?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь])'
// Spanish months are written in full: their abbreviations ("ago", "set", "mar") are ordinary words in the other languages.
const MONTH_ES = '(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)'
export const DAY_WORD =
  '(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|' +
  'twenty[- ](?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)|thirtieth|thirty[- ]first)'
const NUMERIC_DATE = /(?<![\d./-])(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))(?![\d/-]|\.\d)/g
const DATE_SEP = '(?:\\s+|[-./])'
const DATE_YEAR = '(?:\\s*,?\\s+|[-./])\\d{4}(?!\\d)'
const WORDED_DATE = new RegExp(
  `${BEFORE}(?:${MONTH_EN}\\.?${DATE_SEP}(?:the\\s+)?(?:\\d{1,2}(?!\\d)(?:st|nd|rd|th)?|${DAY_WORD}${AFTER})(?:${DATE_YEAR})?|` +
  `(?:\\d{1,2}(?:st|nd|rd|th)?|${DAY_WORD})${DATE_SEP}(?:of\\s+)?${MONTH_EN}${AFTER}\\.?(?:${DATE_YEAR})?|` +
  `\\d{1,2}${DATE_SEP}(?:de\\s+)?${MONTH_ES}${AFTER}(?:(?:\\s+de\\s+|${DATE_SEP})\\d{4}(?!\\d))?|${MONTH_ES}${DATE_SEP}\\d{1,2}(?!\\d)(?:(?:\\s+de\\s+|${DATE_SEP})\\d{4}(?!\\d))?|` +
  `\\d{1,2}(?:-?го)?\\s+${MONTH_RU}${AFTER}(?:\\s+\\d{4}(?!\\d))?(?:\\s*(?:г\\.|года))?)`,
  'giu'
)
/** Where the text says a birthday follows. */
const BIRTH = '(?:born|birth\\s?days?|b-?days?|d\\.?o\\.?b\\.?|date\\s+of\\s+birth|due\\s+date|naci[oó]|nacid[oa]s?|cumplea[ñn]os|cumple|родил(?:ся|ась|ись)|день\\s+рождения|дн[её]м\\s+рождения)'
// "her 5th birthday party on the 2nd floor" and "3/4 of the kids" are not days of a month.
const NOT_A_DAY = `(?!\\s+(?:of\\s+(?:the|all|them|us|kids|children|guests)|floor|grade|graders?|time|place|year|birthday|bday|party|kid|child|son|daughter|one|row|guest|класс[а-яё]*|раз)${AFTER})`
const DAY_END = `(?=\\s*(?:$|[,.;!?)]|\\s+(?:of|and|but|so|de|y)${AFTER}))`
const BIRTH_DAY = new RegExp(
  `(${BEFORE}${BIRTH}${AFTER}(?:[^.!?\\n\\p{N}]|\\d{4}(?!\\d)|\\[date\\]){0,30}?)${BEFORE}(?<![$€£₽#])` +
  `(?:(?:the\\s+|el\\s+(?:d[ií]a\\s+)?)?\\d{1,2}(?:st|nd|rd|th|-?го)(?:\\s+числа)?${AFTER}${NOT_A_DAY}|(?:the|el(?:\\s+d[ií]a)?)\\s+\\d{1,2}${AFTER}(?![/.-]\\d)${NOT_A_DAY}|` +
  `(?<=(?:on|is|was|es|fue|[:=])\\s+(?:the\\s+)?)(?:the\\s+)?${DAY_WORD}${AFTER}${DAY_END}|\\d{1,2}[/.-]\\d{1,2}${AFTER}(?![/.-]\\d)${NOT_A_DAY}|\\d{1,2}\\s+числа)`, 'giu')

/** The text without exact dates. */
export function withoutDates(text: string): string {
  let out = text.replace(NUMERIC_DATE, DATE).replace(WORDED_DATE, (match) => {
    // "may" in lower case is a verb far more often than a month ("all 12 may come"): it is a month only with an ordinal or a year beside it.
    if (/(?<![\p{L}])may(?![\p{L}])/u.test(match) && !/\d(?:st|nd|rd|th)|\d{4}|\bof\s+may/iu.test(match)) return match
    return DATE
  })
  for (let previous = ''; previous !== out;) {
    previous = out
    out = out.replace(BIRTH_DAY, (_match, lead: string) => `${lead}${DATE}`)
  }
  return out
}
