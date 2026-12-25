// Whether browser_submit may type into the fields and press the control the AI named (post missions): each must still be what the AI saw when it named
// it, be the right kind of element, and stand together with the others in one form, for a reply the reply box of the approved comment.

import { changesProfile, looksLikeSubmit, nextControlProblem, replyTarget, usesComposerDialog, type ApprovedContent } from './post-submit'
import type { PageSnapshot, SnapshotElement } from './snapshot'
import { CHANGED, elementIn } from './toolbox-answers'

/** What the approved content can be typed into: a text box (the snapshot calls an editable element a text box). Nothing else is a field. */
export const TEXT_ENTRY_ROLE = /^(?:textarea|textbox|input:(?:text|search|url|email|tel))$/
/** The fields that hold several lines: a line break in any other field is never typed. */
const MULTI_LINE_ROLE = /^(?:textarea|textbox)$/
/**
 * The name of the field a post's topic is typed into (Threads: "Add a topic"). English and Russian, whole words. LIVE ACCEPTANCE: the word is the one
 * Threads is known to use; it must be checked on the real composer.
 */
const TOPIC_FIELD = /(?<![\p{L}\p{N}])(?:topics?|тем[аыуе])(?![\p{L}\p{N}])/iu
/** Auxiliary inputs inside a post composer that are never the post caption/body (e.g. Instagram's "Add location", "Add collaborators", "Write alt text..."). */
const NON_POST_TEXT_FIELD = /^(?:(?:add|enter|write|choose|edit)\s+)?(?:a\s+)?(?:location|collaborators?|alt\s*text|search)(?:\s*\.\.\.|\s*…)?$|\b(?:add\s+location|add\s+collaborators?|alt\s*text|search\s+for|местоположен\p{L}*|соавтор\p{L}*|альт\s*текст)\b/iu
const LINE_BREAK = /[\r\n\u0085\u2028\u2029]/
/** The name of a control that edits something the account wrote: only the author of a post or a comment is offered one. */
const EDIT_CONTROL = /(?<![\p{L}\p{N}])(?:edit|редактировать|изменить)(?![\p{L}\p{N}])/iu
/**
 * What can be the control that publishes: a button, or an input that submits; and its name is looked at too (`looksLikeSubmit`). Not a
 * link: a link opens something and does not submit a form, and a hostile comment can carry one named "Reply".
 */
const SUBMIT_ROLE = /^(?:button|input:(?:submit|button|image))$/
const SHARES_THE_PAGE = /^\s*(?:share|поделиться)\b/i

export interface Part {
  name: 'topic' | 'title' | 'text' | 'link'
  value: string
  ref: string
}

/** A part of the approved content as it was typed before a form's Next step: its label is not kept, since the next step numbers its elements anew. */
export type TypedPart = Pick<Part, 'name' | 'value'>
/** What a part of the approved content is compared by on the page: its value, and the label of the field it is typed into when it has one now. */
export type ExpectedText = { ref?: string; value: string }

/** One browser_submit: what is typed, and the control that is pressed after it. */
export interface Submission {
  parts: Part[]
  /** The label of the control. */
  control: string
  /** The control is the form's Next step, which publishes nothing (`next_ref`). */
  next: boolean
  /** The content was typed before such a step, and nothing is typed now. */
  typed: TypedPart[] | null
}

export interface SubmitTarget {
  /** The page as it is now, a fresh look. */
  snapshot: PageSnapshot
  /** What the AI saw when it named the labels. */
  shown: PageSnapshot | null
  submission: Submission
  /** Whether the content is in the fields already: the look before the press, after the typing. */
  filled: boolean
  content: ApprovedContent
  /** The form the approved pictures were put into, when the page marks forms. */
  pictureForm: number | undefined
  /** Told why the approved topic could not be put into the form. */
  topicProblem: (why: string) => void
}

const same = (was: SnapshotElement | undefined, is: SnapshotElement, name: boolean): boolean => was !== undefined && was.role === is.role && (!name || was.name === is.name)

/**
 * Whether the labels the AI named are, on the page as it is now, what it saw when it named them, and are the right kind of element: the fields text
 * boxes, the control one that publishes, named like one and not disabled, all in one form, and, for a reply, in the reply box of the approved comment.
 * Null when they are. A label is a number the page gave in this document: a page that was loaded again (the owner, another flow on the same browser)
 * numbers its elements again, so "e4" may now be another element than the one the AI chose; a field is therefore compared with what the AI saw by role
 * and, before the typing, by name too.
 */
export function targetProblem(target: SubmitTarget): string | null {
  return (target.filled ? null : namesProblem(target)) ?? fieldsProblem(target) ?? controlProblem(target)
}

// The words of the account's own profile (DEC-035) in a field's name or in the control that publishes: the approved text is never put into a
// bio, a username or a phone number and sent from there. Only at the first look: after the typing an editor built on a div is named by what
// it holds, which is the approved text, and a post that says "Edit profile" must not be refused for it.
const profileNamed = (e: SnapshotElement | undefined): boolean => e !== undefined && changesProfile(e.name)
const profileProblem = (what: string): string => `${what} is about the account's own profile (a bio, a name, a phone number...), and a post is never written there. Nothing was typed or pressed. Report needs_owner and say what the page shows.`

/** What the names of the fields and of the control say against typing into them. */
function namesProblem(target: SubmitTarget): string | null {
  const { snapshot, submission } = target
  for (const part of submission.parts) {
    const field = elementIn(snapshot, part.ref)
    if (profileNamed(field)) return profileProblem(`"${field?.name}"`)
  }
  for (const part of submission.parts) {
    const problem = fieldNameProblem(target, part)
    if (problem) return problem
  }
  return controlNameProblem(snapshot, elementIn(snapshot, submission.control))
}

function controlNameProblem(snapshot: PageSnapshot, control: SnapshotElement | undefined): string | null {
  if (profileNamed(control)) return profileProblem(`"${control?.name}"`)
  // A form that holds such a field next to the one the text goes into is a profile form, whatever the field is called.
  const form = control?.form
  if (form === undefined) return null
  const mate = snapshot.elements.find((e) => e.form === form && TEXT_ENTRY_ROLE.test(e.role) && profileNamed(e))
  return mate ? profileProblem(`The form holds "${mate.name}", which`) : null
}

/**
 * The topic goes into the field the page itself calls a topic, and the other parts into fields it does not: a label given for the wrong part would
 * publish the topic as the text. Judged at the first look only, as the profile's words are.
 */
function fieldNameProblem(target: SubmitTarget, part: Part): string | null {
  const fieldName = elementIn(target.snapshot, part.ref)?.name ?? ''
  const named = TOPIC_FIELD.test(fieldName)
  if (part.name === 'topic') return named ? null : notTopicField(target, fieldName || part.ref)
  if (named && target.submission.parts.some((p) => p.name === 'topic')) return `${part.ref} is the topic field, and you named it for the ${part.name}. Nothing was typed. Name it as topic_ref and the field of the ${part.name} as ${part.name}_ref.`
  return part.name === 'link' ? null : auxiliaryFieldProblem(part.name, fieldName)
}

/** Why the title or the text does not go into a field that is for something else in the composer (a location, collaborators, alt text), or null. */
function auxiliaryFieldProblem(name: 'title' | 'text', fieldName: string): string | null {
  if (!NON_POST_TEXT_FIELD.test(fieldName.trim())) return null
  return `"${fieldName}" is not the ${name === 'title' ? 'title' : 'caption/post text'} field of the form. Nothing was typed. Look at the page again and pass the caption or post text box (e.g. "Add a caption..." or "Write a caption...") as ${name}_ref.`
}

function notTopicField(target: SubmitTarget, field: string): string {
  target.topicProblem('the field the AI named for it is not one the page calls a topic.')
  return `"${field}" is not the topic field of the form (a field named like "Add a topic"). Nothing was typed. Look at the page again and name that field as topic_ref; when the form has none, call report_result with needs_owner and say so.`
}

function fieldsProblem({ snapshot, shown, submission, filled }: SubmitTarget): string | null {
  for (const part of submission.parts) {
    const is = elementIn(snapshot, part.ref)
    if (!is) return `${part.ref} is not on the page any more. Look again with browser_snapshot.`
    if (!same(elementIn(shown, part.ref), is, !filled)) return CHANGED(part.ref)
    if (!TEXT_ENTRY_ROLE.test(is.role)) return `${part.ref} is a ${is.role}, not a field the ${part.name} can be typed into (a text box).`
    // A line break in a single-line field is what Enter is in a form: the site may take it for "send", and the field cannot hold it anyway.
    if (LINE_BREAK.test(part.value) && !MULTI_LINE_ROLE.test(is.role)) {
      return `The ${part.name} has a line break and ${part.ref} is a single-line field (${is.role}): it cannot hold it, and a line break typed into it may be taken for Enter. Nothing was typed.`
    }
  }
  return null
}

function controlProblem(target: SubmitTarget): string | null {
  const { snapshot, shown, submission, filled } = target
  const control = elementIn(snapshot, submission.control)
  if (!control) return `${submission.control} is not on the page any more. Look again with browser_snapshot.`
  const shownControl = elementIn(shown, submission.control)
  if (!same(shownControl, control, true)) return CHANGED(submission.control)
  if (control.disabled && !mayTurnOn(target)) return `"${control.name}" is disabled${filled ? ' although the approved content has been typed into the form' : ''}. Look at the page for what it waits for.`
  const wrongKind = submission.next ? notNext(control, shownControl) : notPublishing(control, target)
  return wrongKind ?? formsProblem(target, control) ?? (target.content.kind === 'reply' ? replyBoxProblem(target) : null)
}

/**
 * A form keeps its control off until the fields it requires hold text (Reddit's Post waits for the title), and the fields are what the application is about
 * to type: before the typing a control that is off is what a form looks like, so it is refused only when there is nothing to type (content typed before a
 * Next still lets it turn on, as after a typing). After the typing, one that is still off waits for something else (a picture still being read, a choice, a
 * check) and nothing is pressed.
 */
const mayTurnOn = ({ submission, filled }: SubmitTarget): boolean => !filled && (submission.parts.length > 0 || submission.typed !== null)

/** A Next pressed with the approved content in the form must not be the control that publishes under another name: judged on what the AI was shown too. */
function notNext(control: SnapshotElement, shownControl: SnapshotElement | undefined): string | null {
  const problem = nextControlProblem(control) ?? (shownControl ? nextControlProblem(shownControl) : null)
  return problem ? `${problem} When the text field and the control that publishes are on one step, call browser_submit with submit_ref.` : null
}

function notPublishing(control: SnapshotElement, { submission, content }: SubmitTarget): string | null {
  if (!SUBMIT_ROLE.test(control.role) || !looksLikeSubmit(control.name)) {
    return `"${control.name || submission.control}" (${control.role}) is not a control that publishes: submit_ref is the button of the form, named like Post, Reply, Comment, Submit, Publish or Save. When the form has none, call report_result with needs_owner and say so.`
  }
  // "Share" publishes a new post on the platforms that have a composer dialog (Instagram, Facebook, Threads); anywhere else, and under a comment, it is the button that shares the page.
  if (SHARES_THE_PAGE.test(control.name) && !(content.kind === 'post' && usesComposerDialog(content.destination))) {
    return `"${control.name}" shares the page: here a post is published by a control named Post, Submit, Reply, Comment or Save. When the form has none, call report_result with needs_owner and say so.`
  }
  return null
}

/**
 * Whether the fields, the control and the approved pictures are in one form. What the page tells (the look numbers the forms) is checked; what it does
 * not tell cannot be: a page that marks no form for the fields and the control is taken at its word (they are one form).
 */
function formsProblem({ snapshot, submission, pictureForm }: SubmitTarget, control: SnapshotElement): string | null {
  const forms = [...submission.parts.map((part) => elementIn(snapshot, part.ref)?.form), control.form]
  if (forms.some((form) => form !== undefined) && new Set(forms).size > 1) {
    return `The fields and "${control.name}" are not in one form: the control belongs to another form of the page than the fields it should publish. Look at the page and name the button of the form the fields are in.`
  }
  // The pictures went into a form the page marks, and the fields and the control are in another one that it marks: not the same post.
  if (pictureForm !== undefined && forms[0] !== undefined && pictureForm !== forms[0]) {
    return 'The approved pictures were put into another form of the page than the one the fields and the control are in. Nothing was typed. Call report_result with needs_owner and say so.'
  }
  return null
}

/**
 * Whether the text field is the reply box of the approved comment, by the name the site marks the nearest comment or post with. On a page that marks no
 * comments, a reply is accepted only while the page has one multi-line box, because then no other box can be the target.
 */
function replyBoxProblem({ snapshot, submission, content }: SubmitTarget): string | null {
  const text = submission.parts.find((part) => part.name === 'text')
  const box = text ? elementIn(snapshot, text.ref) : undefined
  const wanted = replyTarget(content.destination)
  const marked = snapshot.elements.some((e) => e.parent !== undefined)
  if (wanted && marked && box) return markedBoxProblem(snapshot, box, wanted)
  // The page does not say which comment a box answers: the only box that cannot be another one is the only one.
  if (snapshot.elements.filter((e) => e.role === 'textarea' || e.role === 'textbox').length > 1) {
    return 'More than one text box is on the page and the page does not say which comment each of them answers, so the box of the approved reply cannot be told from the others. Open the page again with browser_navigate so that only the form of the approved reply is open, or call report_result with needs_owner.'
  }
  return null
}

function markedBoxProblem(snapshot: PageSnapshot, box: SnapshotElement, wanted: { post: string; comment: string | null }): string | null {
  // The reply to a post goes into the box of the thread, which is outside every post and comment of the page. A box inside the post itself
  // is, on a post of this account, the post's own edit box, and the snapshot does not tell an edit box from a reply box: it is refused.
  const right = wanted.comment ? box.parent === wanted.comment : box.parent === undefined
  if (!right) {
    return `${box.ref} is a text box that answers ${whatItAnswers(box, wanted.post)}, not the approved ${wanted.comment ? 'comment' : 'thread'} (${wanted.comment ?? wanted.post}). Open the reply form of the approved comment only (its "reply" link), or use the comment box of the thread, leave other forms closed, look again and name that form's fields.`
  }
  // The comment shows an edit control, so it is this account's own: the box under it may be its edit box, not a reply box.
  if (wanted.comment && snapshot.elements.some((e) => e.parent === wanted.comment && EDIT_CONTROL.test(e.name))) {
    return `${box.ref} is under the approved comment, which has an "edit" control: the comment is this account's own, and the box may be its edit box, not a reply box. Nothing was typed. Call report_result with needs_owner and say so.`
  }
  return null
}

function whatItAnswers(box: SnapshotElement, post: string): string {
  if (!box.parent) return 'the post, not the approved comment'
  return box.parent === post ? 'inside the post itself (that can be the post\'s own edit box)' : `another thing on the page (${box.parent})`
}
