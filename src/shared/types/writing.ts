// The AI's help with the owner's texts: a field, a draft, a part of it, a post from material, and the check of a text.

import type { MediaSuggestion } from '../studio'
import type { Attachment } from './media'

/** The text fields the AI can write or improve (assist.refine). The core holds the rules of each one. */
export type AssistField =
  | 'goal.targetAction'
  | 'goal.metrics'
  | 'goal.notes'
  | 'product.description'
  | 'channel.style'
  | 'channel.topics'
  | 'channel.queries'
  | 'picture.description'

/** What the AI helps with in a draft: the title, the text, or a whole new post (title and text). */
export type DraftHelpField = 'title' | 'text' | 'post'

/** A page the AI found on the web and built the text on: the title it has, the address (https, a public site) and the fact it took from it. */
export interface DraftSource {
  title: string
  url: string
  fact: string
}

/** What the AI wrote for a draft. Only the asked parts are set. Nothing is stored: the owner reads it and saves the draft. */
export interface DraftHelpResult {
  title?: string
  text?: string
  /** The pages the AI searched and used for the text (only when it searched), never put into the text itself. */
  sources?: DraftSource[]
  /** Asked with `propose` for a whole post: which picture or video would suit it, in the application's language. Kept by the core. */
  suggestion?: MediaSuggestion
}

/** How long the post made from material is: a few lines, an ordinary post, or an article with headings. */
export type PostLength = 'short' | 'medium' | 'long'

export const POST_LENGTHS: readonly PostLength[] = ['short', 'medium', 'long']

/** What a file of the material is, to the post: a document the AI reads, a picture or a video it may place, or something it only lists. */
export type MaterialKind = 'text' | 'picture' | 'video' | 'other'

/** One file found in the material the owner gave. */
export interface MaterialFileInfo {
  /** The absolute path: the screen sends it back to leave the file out. */
  path: string
  name: string
  /** Where it is from the folder the owner chose. */
  relative: string
  kind: MaterialKind
  size: number
}

/** What is in the material the owner gave (files and folders), before anything is written. */
export interface MaterialPreview {
  files: MaterialFileInfo[]
  /** "2 documents, 14 pictures, 1 video". */
  summary: string
  /** Left out, and why, in words the owner can read. */
  skipped: { relative: string; reason: string }[]
  /** The folder held more than was listed. */
  cut: boolean
}

/** The quick words of "Change a part": what the owner may ask of a selected section without typing. */
export type SectionQuick = 'shorter' | 'longer' | 'simpler' | 'warmer' | 'rewrite'
export const SECTION_QUICKS: readonly SectionQuick[] = ['shorter', 'longer', 'simpler', 'warmer', 'rewrite']

/** What "Change a part" hands back: the new section to put in place of the characters `start` to `end` of the text it was asked about. Nothing is stored. */
export interface SectionEditResult {
  start: number
  end: number
  /** The new section, with the blank space of the old one around it. */
  replacement: string
  sources?: DraftSource[]
  notes: string[]
}

/** A post the AI made from the owner's material. Nothing is stored: the owner reads it, changes it and saves the post. */
export interface ComposeResult {
  title: string
  /** Markdown; the pictures the AI placed are already pictures of the library (`![alt](media:ID)`). */
  text: string
  /** The pictures placed in the text, as the post carries them. */
  attachments: Attachment[]
  sources?: DraftSource[]
  /** What the owner should know about what was done, in words (a picture that could not be used, files the AI was not shown). */
  notes: string[]
}

/** One thing the owner's own text breaks: what the panel before an approval lists. */
export interface DraftFinding {
  rule: 'prohibited' | 'price' | 'discount' | 'free' | 'link' | 'unsafe_link' | 'credential'
  /** The rule, in words. */
  title: string
  /** The words of the text it is about, or what the rule is about; null when there are none to show. */
  quote: string | null
  /** Why it is a problem. */
  why: string
}

/** What a check of the owner's text found, the findings that block first. An empty list means nothing was found. */
export interface DraftCheckResult {
  findings: DraftFinding[]
}
