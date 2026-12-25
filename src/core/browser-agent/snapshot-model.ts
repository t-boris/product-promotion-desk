// What a snapshot of a page is (see snapshot.ts) and its limits. The script that runs in the page and the check of what it returned both hold to them.

export const SNAPSHOT_MAX_ELEMENTS = 160
/** A list that is open shows all its options (a year list has a hundred): the first of them are enough. */
export const MAX_OPTION_ELEMENTS = 70
export const MAX_NAME = 80
export const MAX_NEAR = 120
/** The `accept` list of a file input, as the page writes it. */
export const MAX_ACCEPT = 160
export const MAX_VALUE = 60
export const MAX_OPTIONS = 40
export const MAX_TEXT = 2500
export const MAX_ALERTS = 8
export const MAX_HREF = 500
/** The links one look lists; a look at a list of people lists more, because a screen of such a list is 12 to 20 rows with two links each. */
export const MAX_LINKS = 25
export const MAX_LINKS_OF_A_LIST = 120
/** How many elements of a dialog are looked at to find the box that scrolls in it. */
export const MAX_BOX_NODES = 1500
/** The pictures of a page that are listed: only the ones big enough to be a picture of a post (not an avatar or an icon), the ones on the screen first. */
export const MAX_PICTURES = 12
/** The most posts whose numbers one snapshot lists. */
export const MAX_STATS = 40
/** The most characters of the text of one post a snapshot carries: a long post is cut here, and the cut is the end of what the owner can read. */
export const MAX_POST_TEXT = 20_000
export const STAT_MAX = 100_000_000
export const MIN_PICTURE_WIDTH = 120
export const MIN_PICTURE_HEIGHT = 90
export const MAX_PICTURE_URL = 600
export const MAX_PICTURE_ALT = 120

export interface SnapshotElement {
  /** "e12": the label the page carries in data-ppd-ref. */
  ref: string
  /** "input:text", "input:password", "select", "button", "link", "checkbox", "combobox", "option", "textarea", "textbox" (an editable element), ... */
  role: string
  name: string
  /** What a non-password field holds. Never set for a password field. */
  value?: string
  checked?: boolean
  disabled?: boolean
  required?: boolean
  /** The options of a plain list. */
  options?: string[]
  /** Where a link goes (path, or host for another site). */
  to?: string
  /** The whole address of a link, as the page has it (any scheme: the reader decides what it accepts). Absent for a longer one. Only the watch mission reads it (DEC-042). */
  href?: string
  /** Pressing it submits its form natively: a submit button of a form, an input of type submit or image. */
  submits?: boolean
  /** The form the element is in (the nearest form or role=form around it, shadow roots crossed), numbered by this look only: two elements of one look share it when they share the form. Absent when it is in none. */
  form?: number
  /** The thing (a comment or a post, Reddit's `data-fullname` like t1_abc) the element sits under, as the site marks it: the nearest marked ancestor. Absent when the page marks none. */
  parent?: string
  /** The element is not on the screen now (above or below the part of the page that shows): scroll to it, or click it, which scrolls by itself. */
  offscreen?: boolean
  /** For a file input: what the page says around it (the label and the heading of the dialog or form it is in), so a profile photo input is not taken for the one of a post. */
  near?: string
  /** For a file input: the kinds of file it takes, as the page writes them (`accept`: "image/png, .jpg"). Absent when the page names none (it takes any file). */
  accepts?: string
  /** For a file input: whether it takes several files in one step (the `multiple` attribute). Set for every file input the script lists; a page that does not say is unknown. */
  several?: boolean
}

/** The text of the post a page is about, as the site shows it (without the comments under it). The empty text of a page that is plainly a post means the post has none of its own. */
export interface SnapshotPost {
  href: string
  text: string
}

/** What a site says about one post in its own markup: how many comments it has and its score. Either may be missing. */
export interface SnapshotStat {
  href: string
  replies: number | null
  score: number | null
}

/** A picture the page shows: where the site has it (an https address) and what the page says it shows. Only the watch and research missions are shown these. */
export interface SnapshotPicture {
  src: string
  alt: string
  width: number
  height: number
  /** The picture is not on the screen now (above or below the part of the page that shows). */
  offscreen?: boolean
}

export interface PageSnapshot {
  url: string
  title: string
  text: string
  /** Visible messages the site shows for a problem or a state. */
  alerts: string[]
  /** A visible human check (CAPTCHA) on the page, described; empty when there is none. */
  humanCheck: string
  elements: SnapshotElement[]
  /** The pictures the page shows, the ones on the screen first. Absent when there are none (or the page did not say). */
  pictures?: SnapshotPicture[]
  /** The numbers the page shows for the posts on it (comments and score), where the site puts them in its markup. Absent when there are none. */
  stats?: SnapshotStat[]
  /** The text of the post this page is about, when the page is the page of one post and the site's markup says where its text is. Absent otherwise. Never shown to the AI: it is read by the application. */
  post?: SnapshotPost
  /** How far the page is scrolled (the document, not a box inside it): where the screen is on it. Absent when the page did not say. */
  scroll?: { top: number; max: number }
  /**
   * How far the box that scrolls inside the open dialog is scrolled (a list of people opens in one, and the document behind it does not move). Only a
   * look made for a list asks for it (`snapshotScript({ list: true })`); `max` 0 is a dialog whose content fits. Absent when no dialog is open.
   */
  box?: { top: number; max: number }
}
