// Speech turned into text on the computer (Studio, DEC-103): what the core and the screens say to each other about the speech model, about the
// transcript of one recording (an audio file, or the sound of a video) and about the languages the model knows. Nothing here leaves the computer:
// the model is the only thing downloaded, and no recording is sent anywhere.

import type { Id, IsoTime } from './types'

/** Where the speech model stands: not on this computer yet, being downloaded (bytes so far, bytes in all), or ready. */
export type SpeechModelState = { at: 'missing' } | { at: 'downloading'; received: number; total: number } | { at: 'ready' }

export interface TranscriptionState {
  /** Whether this computer can transcribe at all: the program exists only for a Mac with Apple silicon. */
  available: boolean
  /** Why it cannot, in words; null when it can. */
  reason: string | null
  model: SpeechModelState
  /** Why the last download stopped, in words; null when none failed. */
  downloadError: string | null
  /** The bytes the download takes in all. */
  modelBytes: number
}

/**
 * `waiting`: in the queue (also while the model is not downloaded yet). `running`: being transcribed now. `done`: the text is there.
 * `no_speech`: nobody speaks in it. `failed`: it could not be read or transcribed (`error` says why). `cancelled`: the owner stopped it.
 */
export const TRANSCRIPT_STATES = ['waiting', 'running', 'done', 'no_speech', 'failed', 'cancelled'] as const
export type TranscriptState = (typeof TRANSCRIPT_STATES)[number]

export interface TranscriptSegment {
  fromMs: number
  toMs: number
  text: string
}

/** The transcript of one file of the library. It belongs to the file, not to a session: the same recording is transcribed once. */
export interface MediaTranscript {
  mediaId: Id
  state: TranscriptState
  /** 0 to 100 while it runs. */
  progress: number
  /** What the owner asked for: `auto` (the model detects it) or a language code. */
  languageRequested: string
  /** The language of the speech (a code), detected or chosen; null until it is done, and when nobody speaks. */
  language: string | null
  /** The whole text. The owner may correct it (names are often misheard): the corrected text is what the AI is given. */
  text: string
  edited: boolean
  /** What was heard, with times, as the model gave it (a correction of the text does not change them). */
  segments: TranscriptSegment[]
  /** For `failed`, and for a recording with no sound: why, in words. */
  error: string | null
  /** How long the recording is, when its sound was read. */
  durationMs: number | null
  createdAt: IsoTime
  finishedAt: IsoTime | null
}

export const MAX_TRANSCRIPT_TEXT = 200_000

/** `auto`: the model detects the language itself. */
export const LANGUAGE_AUTO = 'auto'

/**
 * The languages the speech model knows, by the codes whisper.cpp 1.9.6 takes (its `g_lang` table), named in English. The three the owner works
 * in come first; the others follow by name.
 */
const KNOWN: Record<string, string> = {
  en: 'English', zh: 'Chinese', de: 'German', es: 'Spanish', ru: 'Russian', ko: 'Korean', fr: 'French', ja: 'Japanese', pt: 'Portuguese', tr: 'Turkish', pl: 'Polish',
  ca: 'Catalan', nl: 'Dutch', ar: 'Arabic', sv: 'Swedish', it: 'Italian', id: 'Indonesian', hi: 'Hindi', fi: 'Finnish', vi: 'Vietnamese', he: 'Hebrew', uk: 'Ukrainian',
  el: 'Greek', ms: 'Malay', cs: 'Czech', ro: 'Romanian', da: 'Danish', hu: 'Hungarian', ta: 'Tamil', no: 'Norwegian', th: 'Thai', ur: 'Urdu', hr: 'Croatian',
  bg: 'Bulgarian', lt: 'Lithuanian', la: 'Latin', mi: 'Maori', ml: 'Malayalam', cy: 'Welsh', sk: 'Slovak', te: 'Telugu', fa: 'Persian', lv: 'Latvian', bn: 'Bengali',
  sr: 'Serbian', az: 'Azerbaijani', sl: 'Slovenian', kn: 'Kannada', et: 'Estonian', mk: 'Macedonian', br: 'Breton', eu: 'Basque', is: 'Icelandic', hy: 'Armenian',
  ne: 'Nepali', mn: 'Mongolian', bs: 'Bosnian', kk: 'Kazakh', sq: 'Albanian', sw: 'Swahili', gl: 'Galician', mr: 'Marathi', pa: 'Punjabi', si: 'Sinhala', km: 'Khmer',
  sn: 'Shona', yo: 'Yoruba', so: 'Somali', af: 'Afrikaans', oc: 'Occitan', ka: 'Georgian', be: 'Belarusian', tg: 'Tajik', sd: 'Sindhi', gu: 'Gujarati', am: 'Amharic',
  yi: 'Yiddish', lo: 'Lao', uz: 'Uzbek', fo: 'Faroese', ht: 'Haitian Creole', ps: 'Pashto', tk: 'Turkmen', nn: 'Nynorsk', mt: 'Maltese', sa: 'Sanskrit',
  lb: 'Luxembourgish', my: 'Myanmar', bo: 'Tibetan', tl: 'Tagalog', mg: 'Malagasy', as: 'Assamese', tt: 'Tatar', haw: 'Hawaiian', ln: 'Lingala', ha: 'Hausa',
  ba: 'Bashkir', jw: 'Javanese', su: 'Sundanese', yue: 'Cantonese'
}
const FIRST = ['en', 'ru', 'es']

export interface SpeechLanguage {
  code: string
  name: string
}

export const SPEECH_LANGUAGES: readonly SpeechLanguage[] = [
  ...FIRST.map((code) => ({ code, name: KNOWN[code] })),
  ...Object.entries(KNOWN)
    .filter(([code]) => !FIRST.includes(code))
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
]

export const isSpeechLanguage = (code: unknown): code is string => typeof code === 'string' && Object.hasOwn(KNOWN, code)

/** The English name of a language code of the model; the code itself for one it does not list. */
export const speechLanguageName = (code: string): string => KNOWN[code] ?? code

/** A moment of a recording as it is shown and as the AI is given it: "0:42", "12:05", "1:02:09". */
export function clockOf(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}
