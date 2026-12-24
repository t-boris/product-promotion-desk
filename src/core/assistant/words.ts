// Comparing texts by their words: whether one repeats another, and which counts it states.
import { termKey } from '../../shared/assistant'

/** The words of a text without case and punctuation, to compare two of them. */
export const plain = termKey

/** The words of an entry that carry its meaning: long enough, cut to a stem so that another ending of the same word still matches. */
const stems = (text: string): Set<string> => new Set(plain(text).split(' ').filter((word) => word.length > 3 || /\d/.test(word)).map((word) => word.slice(0, 5)))

/** Whether `text` repeats the fact `entry`: most of the entry's words stand in it. */
export function repeats(text: string, entry: string): boolean {
  const wanted = stems(entry)
  if (!wanted.size) return plain(text).includes(plain(entry))
  const there = stems(text)
  return [...wanted].filter((word) => there.has(word)).length / wanted.size >= 0.6
}

/** Numbers written as words; NaN where the word names no exact number. "One" is no count here: "one family said so" is an ordinary phrase. */
const NUMBER_FORMS: [number, string][] = [
  [2, 'two|два|две|двух|двум|двое|двоих'], [3, 'three|три|трёх|трех|трём|трем|трое|троих'], [4, 'four|четыре|четырёх|четырех|четверо|четверых'],
  [5, 'five|пять|пяти|пятеро|пятерых'], [6, 'six|шесть|шести|шестеро'], [7, 'seven|семь|семи|семеро'], [8, 'eight|восемь|восьми'], [9, 'nine|девять|девяти'],
  [10, 'ten|десять|десяти|десяток|десятка'], [12, 'twelve|dozen|двенадцать|двенадцати'], [20, 'twenty|двадцать|двадцати'], [100, 'hundred|сто|ста|сотня|сотню'],
  [NaN, 'dozens|hundreds|десятки|десятков|сотни|сотен']
]
const VALUE = new Map(NUMBER_FORMS.flatMap(([value, forms]) => forms.split('|').map((form): [string, number] => [form, value])))
const NUMBER = `\\d+|(?:${[...VALUE.keys()].join('|')})(?!\\p{L})`
const COUNTED_THING = 'stor(?:y|ies)|customers?|famil(?:y|ies)|parents?|buyers?|respondents?|reviews?|истори\\p{L}*|клиент\\p{L}*|сем(?:ья|ьи|ей|ье|ью|ьям|ьями|ьях)|родител\\p{L}*|покупател\\p{L}*|респондент\\p{L}*|отзыв\\p{L}*'
const numberOf = (raw: string): number => VALUE.get(raw.toLowerCase()) ?? Number(raw)

/** The counts of stories or people that a text states, in digits or in words. */
export function countsIn(text: string): number[] {
  return [...text.matchAll(new RegExp(`(?<![\\p{L}\\d])(${NUMBER})\\s*(?:[\\p{L}-]+\\s+){0,2}(?:${COUNTED_THING})(?!\\p{L})`, 'giu'))].map((match) => numberOf(match[1]!))
}
/** Every number a text names, whatever it counts. */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(new RegExp(`(?<![\\p{L}\\d])(${NUMBER})`, 'giu'))].map((match) => numberOf(match[1]!))
}
