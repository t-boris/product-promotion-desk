// Street addresses in a stranger's words (see the rules in `scrub.ts`).

import { AFTER, BEFORE, L, PLACE } from './scrub-marks'
import { NOT_A_NAME } from './scrub-names'

// House numbers and street names are personal data even in informal lower-case messages. A street word that is also an ordinary word ("way",
// "place", "drive") counts only when written with a capital, so "15 guests all the way" is not an address.
const STREET_TYPE = '(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl|Terrace|Ter|Circle|Cir|Highway|Hwy|Parkway|Pkwy)'
const NOT_STREET = '(?:hours?|minutes?|seconds?|times?|days?|weeks?|months?|years?|kids?|children|people|guests?|miles?|km|meters?|stars?)'
const UNIT = `(?:,?\\s*(?:apt|apartment|suite|ste|unit|#)\\.?\\s*[${L}\\p{N}-]+)?`
const CITY_ZIP = `(?:,?\\s+(?:[${L}.]+,?\\s+){0,3}[A-Z]{2},?\\s+\\d{5}(?:-\\d{4})?(?!\\d))?`
const STREET = new RegExp(
  `${BEFORE}\\d{1,6}\\s+(?!${NOT_STREET}\\b)((?:(?:${L}[${L}\\p{N}'’.-]*|\\d+(?:st|nd|rd|th))\\s+){1,4})(${STREET_TYPE})${AFTER}\\.?${UNIT}${CITY_ZIP}`, 'giu')
const ALWAYS_A_WORD = /^(?:way|place|court|drive|lane|circle|terrace)$/
const OFTEN_A_WORD = /^(?:street|road|dr|ct|pl|ter|cir|ln)$/
/** A number, a street's name and the word for a street. "15 guests all the way" and "2 houses down the street" are not addresses. */
function isStreet(between: string, type: string): boolean {
  if (ALWAYS_A_WORD.test(type)) return false
  if (!OFTEN_A_WORD.test(type)) return true
  const names = between.trim().split(/\s+/)
  return names.length <= 2 && !names.some((word) => NOT_A_NAME.has(word.toLocaleLowerCase()) || /^(?:down|up|across|along|houses?|doors?|blocks?|cars?|visits?|trips?)$/i.test(word))
}
const PO_BOX = new RegExp(`${BEFORE}(?:P\\.?\\s?O\\.?\\s+Box|Post\\s+Office\\s+Box|Apartado(?:\\s+(?:postal|de\\s+correos))?|а\\/я|абонентский\\s+ящик)\\s*(?:#|№|n[oº°.]?\\s*)?\\d+`, 'giu')
const STREET_ES = new RegExp(
  `${BEFORE}(?:\\d{1,6}\\s+(?:calle|avenida|avda\\.|av\\.|carrera|paseo|camino)\\s+${L}[${L}\\p{N}.]*(?:\\s+(?:de\\s+|del\\s+|la\\s+)?\\p{Lu}[${L}\\p{N}.]*){0,2}|` +
  `(?:calle|avenida|avda\\.|av\\.|carrera|paseo|camino)\\s+[${L}\\p{N}. -]{2,40}?,?\\s*(?:n[oº°.]?\\s*|#\\s*)?\\d{1,6}(?:,?\\s*(?:piso|depto\\.|apartamento)\\s*[${L}\\p{N}-]+)?)`, 'giu')
const STREET_RU = new RegExp(
  `${BEFORE}(?:ул\\.|улиц[аеыу]|проспект[ае]?|пр-т|пр\\.|пер\\.|переул(?:ок|ке)|бульвар[ае]?|шоссе|набережн(?:ая|ой))\\s*[${L}\\p{N}. -]{2,40}?,?\\s*(?:(?:д\\.|дом)\\s*)?\\d+[${L}]?(?!\\d)(?:,?\\s*(?:кв\\.|квартира)\\s*\\d+)?`, 'giu')

/** The text without street addresses and post boxes. */
export function withoutStreets(text: string): string {
  return text.replace(STREET, (match: string, between: string, type: string) => (isStreet(between, type) ? PLACE : match)).replace(PO_BOX, PLACE).replace(STREET_RU, PLACE).replace(STREET_ES, PLACE)
}
