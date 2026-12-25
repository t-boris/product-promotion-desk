// What the toolbox tells the AI when a step is refused, when a mission is over, and what became of the place of a post. The words are the application's
// own, never those of a page.

import { oneLine } from './toolbox-answers'

export const OWNER_HAS_BROWSER =
  'The owner has the browser open right now (they may be solving something). Do not touch the page. Call ask_owner to wait for them, and continue when they answer.'

export const SUBMITTED =
  'The approved content was submitted: the control was pressed, and nothing more may be clicked, chosen or opened in this mission. Look at the page once (browser_snapshot or browser_wait_for), then call report_result with what it shows (done, or still sending). The application itself keeps the page open until the site has finished sending, however long an upload takes, and checks by itself that the text is on the site.'
/** Why a click after the press is not the one decline of an offer (see `declineOffer`): said after SUBMITTED, which stays the rule for everything else. */
export const DECLINE_LOOK_FIRST =
  'To decline an offer the site laid over the page after the press (its Not now or Skip), look at the page with browser_snapshot first and use a label from that look.'
export const NOT_A_DECLINE = (name: string): string =>
  `"${oneLine(name, 60) || 'That control'}" is not the Not now or Skip of an offer: after the press, browser_click presses only a button whose whole name declines (Not now, Skip, No thanks, Maybe later), once.`
export const BEFORE_THE_PRESS = (name: string): string => `"${oneLine(name, 60) || 'That control'}" was on the page before the press, so it is not part of an offer the site made after it.`
/** The owner used a sign-in or sign-out page of the account's session while the mission worked (DEC-038): who is signed in is not known any more. */
export const SESSION_MOVED =
  "A sign-in or sign-out page was used in the account's browser by the owner while this mission worked, so it is not known who is signed in. Nothing more is done in this mission, and nothing is published. Call report_result with needs_owner and say so."
export const STOPPED = 'The owner stopped this task. Stop now and do not call any tool.'
export const ENDED = 'This mission is over. Stop now and do not call any tool.'
export const WATCH_PAUSED = 'The owner has the browser right now, so this check stops here and is made again later. Do not call any tool: write one short sentence and stop.'
export const FORM_HOLDS_TEXT =
  'A field on this page holds text, and nothing is clicked or chosen while a form holds text: a press of yours could publish it, and only browser_submit publishes. The one press that goes on is the Close, Discard or × button of a form that holds what you did not put there (and Discard when the site asks to confirm it): discarding never publishes. Otherwise open the page again with browser_navigate to start with an empty form. If the text comes back (the site keeps a draft, or the address fills the form in), call report_result with needs_owner and say so.'
export const FIELDS_UNREADABLE = 'The fields of the page could not be read, so nothing is clicked or chosen: it is not known that the form is empty. Look again with browser_snapshot, or call report_result with needs_owner.'
export const FILE_CHOOSER =
  'That control opens the system\'s file chooser, a window nobody answers: it is not clicked. The approved pictures go into the page\'s file input (an element listed as input:file, even when the site hides it behind that button) with browser_attach.'
export const PICTURE_IN_FORM =
  'An approved picture is in the form, and from here only a control named Next or Continue is clicked: anything else could be the control that publishes under a name nobody listed, and only browser_submit presses that one. If the page needs something else to go on (a choice, a crop, a setting), call report_result with needs_owner and say what it asks.'
export const PICTURE_IN_FORM_CHOICE = 'An approved picture is in the form, and nothing is chosen in a list any more: the form is published as the owner approved it. If the page needs a choice to go on, call report_result with needs_owner and say what it asks.'
export const CONTENT_IN_FORM =
  'The approved content is in the form (the application typed it before the form\'s Next step), and from here only a control named Next or Continue is clicked: the control that publishes is pressed by browser_submit with submit_ref only. If the page needs something else to go on (a choice, a setting), call report_result with needs_owner and say what it asks.'
export const CONTENT_IN_FORM_CHOICE = 'The approved content is in the form, and nothing is chosen in a list any more: the form is published as the owner approved it. If the page needs a choice to go on, call report_result with needs_owner and say what it asks.'
export const TYPED_ALREADY =
  'The approved content was typed into this form and read back before its Next step, and it is never typed twice. Call browser_submit with submit_ref only: the label of the control that publishes (Post, Share), and no field and no next_ref.'
export const TYPED_GONE =
  'The page was loaded again since the approved content was typed before the form\'s Next step, so it is not in this form any more, and nothing was pressed. Open the page again with browser_navigate, start with an empty form (with the approved pictures put in again, when there are any) and call browser_submit with the fields and next_ref.'
export const PROFILE_UNTOUCHED =
  'This is about the account\'s own profile (its photo, name, bio, username, phone, password or settings), and in this mission the profile is never touched: only the approved post is published, and its pictures go only into the form of a new post. If the page insists on it, call report_result with needs_owner and say what it asks.'
export const NOT_PUBLISHED_HERE =
  'This control joins, follows, votes, blocks, deletes, reports, signs out or grants access, and nothing of the kind is done in this mission: only the approved content is published, and only by browser_submit. If the page insists on it, call report_result with needs_owner and say what it asks.'
export const POST_SETTING_CONTROL =
  'This control sets the community, the flair, the tags, NSFW, spoiler, a schedule, a crosspost or the profile of a post, and in this mission nothing of the kind is chosen: the form is published as the owner approved it. If the page insists on it (a community that requires a flair), call report_result with needs_owner and say what it asks.'
export const PLACE_BY_SUBMIT =
  'The place of this post is put on it by the application, in browser_submit: you never click, type or choose anything in a location field or "Check in". Nothing was clicked. Call browser_submit with the fields and the control as usual; a place that cannot be added is no reason to stop or to report needs_owner.'
export const PLACE_SET = (place: string): string =>
  `The application put the place "${place}" on the post: it chose the site's own entry of exactly that place, and the form shows it. Nothing of the post was typed and nothing that publishes was pressed. Look at the page again with browser_snapshot (the labels may have changed) and call browser_submit again with the same kind of labels: the fields, and next_ref or submit_ref.`
export const PLACE_NOT_SET = (place: string, reason: string): string =>
  `The application could not put the place "${place}" on the post: ${reason} The post goes on without it, and that is no reason to stop or to report needs_owner. Nothing of the post was typed and nothing that publishes was pressed. Look at the page again with browser_snapshot and call browser_submit again with the same kind of labels: the fields, and next_ref or submit_ref.`
/** Why a post went out without its place, in the words the post's result shows (DEC-001): lower case, one sentence each, never the words of a page. */
export const PLACE_NOT_RUN = 'the location step did not run before the post was published.'
export const NO_LOCATION_CONTROL = 'the form shows no place to add a location.'
export const PLACE_OPENER_FAILED = 'the control that adds a location could not be pressed.'
export const NO_PLACE_SEARCH = 'the control that adds a location showed no field to search for a place.'
export const PLACE_NOT_TYPED = 'the location field did not take the place.'
export const PLACE_NOT_OFFERED = (place: string): string => `the site offered no place named "${place}".`
export const PLACE_NOT_PRESSED = "the site's entry of the place could not be pressed."
export const PLACE_NOT_SHOWN = 'the site did not show the place as chosen.'
