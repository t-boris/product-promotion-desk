// Every English line of the cloud copy that the owner can see: the log, the problems shown with the cloud, and the refusals. One place, so
// the Russian rules (src/shared/i18n/ru/cloud.ts) can be checked against all of them. No line names a token, a cookie, a password, the
// owner's email or an address of the bucket.

/** "4.2 MB", "380 KB", "12 B". */
export function sizeWords(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/** "35 s", "2 min 5 s". */
export function durationWords(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

export const CLOUD_WORDS = {
  offline: 'The cloud did not answer: there is no connection, or it took too long.',
  sessionEnded: 'The session with the cloud ended. Sign in again so the work keeps being saved.',
  sessionUnreadable: 'The cloud session kept on this Mac cannot be opened. Sign in again.',
  vaultUnavailable: 'The password vault of this Mac is not available, so the cloud session cannot be kept here.',
  wrongLogin: 'The email or the password is wrong.',
  accountExists: 'An account with this email already exists. Sign in instead.',
  passwordShort: 'The password must have at least 8 characters.',
  badEmail: 'This is not an email address.',
  signUpClosed: 'New accounts cannot be made any more. Sign in with the account you have.',
  noSession: 'The cloud let you in but gave no session. Try again.',
  notHolder: 'Another computer holds the work now.',
  brokenCopy: 'The copy in the cloud is damaged: a file did not arrive whole.',
  noCopy: 'The cloud has no saved copy of the work.',
  alreadySignedIn: 'This computer is already signed in to the cloud copy.',
  notSignedIn: 'Sign in to the cloud copy first.',
  notAvailable: 'The cloud copy is not available in this window.',
  notTheHolder: 'This computer does not hold the work.',
  holdsTheWork: 'This computer already holds the work.',
  notWaiting: 'This computer can take the work only when another one holds it or nobody does.',
  busy: 'The cloud copy is busy with another step. Try again in a moment.',
  notActive: 'The work is on another computer, so nothing is sent from this one.',
  handingOver: 'This computer is handing the work over to another one, so nothing new is started on it.',
  switchedOn: 'Signed in to the cloud copy: this computer holds the work.',
  nobodyHolds: 'Signed in to the cloud copy: no computer holds the work now.',
  noCopyYet: 'There is no cloud copy yet: switch it on on the computer where your work is.',
  signedOut: 'Signed out of the cloud copy: this computer works on its own.',
  leaving: 'Leaving this computer: finishing what is running, then saving and letting go.',
  stillBusy: 'Something was still running after 10 minutes of waiting; the work was saved and handed over without waiting longer.',
  letGo: 'This computer let go of the work.',
  takingHere: 'This computer holds the work now; downloading it.',
  holdsNoCopy: 'This computer holds the work now; the cloud had no saved copy, so the work on this computer is the one.',
  downloaded: 'The work was downloaded; the application starts again to open it.',
  secretsNotOpened: 'The passwords and keys saved in the cloud could not be opened with this password; enter them again on this computer.',
  secretsNotCopied: 'The passwords and keys were not copied to the cloud: sign in again with the password.',
  quitUnsaved: 'The last changes could not be saved before quitting; they are saved at the next start.',
  sessionEndedLog: 'The session with the cloud ended; the work is not saved until you sign in again.',
  /** The holder's name when the cloud does not say it; it stands inside the other lines. */
  anotherComputer: 'another computer'
} as const

/** What an account that works in a browser says after the work moved to this computer (its sign-in stays on the other one). */
export const SIGN_IN_HERE_SIGNAL = 'The work moved from another computer: sign in again on this one'

export const ownDatabaseKept = (folder: string): string => `This computer's own database was kept in ${folder}.`
export const deskStartFailed = (reason: string): string => `The cloud copy could not start: ${reason}`
export const configInvalid = (path: string): string => `The cloud addresses in ${path} are not valid; the built-in ones are used.`
export const configUnreadable = (path: string): string => `The cloud addresses could not be read from ${path}; the built-in ones are used.`
export const cloudRefused = (status: number): string => `The cloud refused the request (HTTP ${status}).`
export const authRefused = (status: number): string => `The cloud did not let you in (HTTP ${status}).`
export const transferFailed = (status: number): string => `A file could not be moved to or from the cloud (HTTP ${status}).`
export const newerCopy = (version: string): string => `The copy in the cloud was saved by a newer version of the application (${version}). Update the application on this computer first.`

export function savedLine(databaseBytes: number, newFiles: number, newBytes: number, ms: number): string {
  const files = newFiles === 0 ? 'no new files' : `${plural(newFiles, 'new file', 'new files')} (${sizeWords(newBytes)})`
  return `Saved to the cloud: database ${sizeWords(databaseBytes)}, ${files}, in ${durationWords(ms)}.`
}
export const signedInElsewhere = (name: string): string => `Signed in to the cloud copy: the work is on ${name}.`
export const requestSeen = (name: string): string => `${name} asked for the work: finishing what is running, then saving and letting go.`
export const handedOver = (name: string): string => `The work was handed over to ${name}.`
export const askedFor = (name: string): string => `Asked ${name} for the work; it hands it over at its next look at the cloud, within 15 minutes.`
export const tookOver = (name: string): string => `Took the work over from ${name}; what it changed after its last save is not merged.`
export const lostLine = (name: string, folder: string): string =>
  `This computer no longer holds the work: ${name} took it over. What this computer changed since its last save is kept in ${folder}; it is not merged.`
export const restoredLine = (name: string, databaseBytes: number, files: number, downloaded: number): string =>
  `Restored the work saved by ${name}: database ${sizeWords(databaseBytes)}, ${plural(files, 'file', 'files')}, ${downloaded} downloaded.`
export const pathsRewritten = (places: number): string => `Addresses of files were changed to this computer's data folder in ${plural(places, 'place', 'places')}.`
export const signInAgain = (accounts: number): string => `${plural(accounts, 'account that works', 'accounts that work')} in the browser must be signed in again on this computer.`
export const secretsCopied = (count: number): string => `${plural(count, 'password or key was', 'passwords and keys were')} copied to this Mac.`
export const saveFailed = (reason: string): string => `The work could not be saved to the cloud: ${reason}`
export const checkFailed = (reason: string): string => `The cloud could not be checked: ${reason}`
export const downloadFailed = (reason: string): string => `The work could not be downloaded: ${reason}`
export const restoreFailed = (reason: string): string => `The downloaded work could not be opened: ${reason}`

/** Every fixed line, and a sample of every line with values, for the test that each has its Russian. */
export function cloudWordSamples(): string[] {
  return [
    ...Object.values(CLOUD_WORDS),
    SIGN_IN_HERE_SIGNAL,
    ownDatabaseKept('/Users/x/Library/Application Support/Product Promotion Desk/left-behind/2026-12-12T15-30-00-before-cloud'),
    deskStartFailed(CLOUD_WORDS.offline),
    configInvalid('/Users/x/cloud.json'),
    configUnreadable('/Users/x/cloud.json'),
    cloudRefused(500),
    authRefused(403),
    transferFailed(404),
    newerCopy('1.9.0'),
    savedLine(4_400_000, 12, 398_000_000, 35_000),
    savedLine(4_400_000, 1, 2_000, 125_000),
    savedLine(4_400_000, 0, 0, 2_000),
    signedInElsewhere('MacBook Air'),
    requestSeen('MacBook Air'),
    handedOver('MacBook Air'),
    askedFor('Mac Studio'),
    tookOver('Mac Studio'),
    lostLine('MacBook Air', '/Users/x/Library/Application Support/Product Promotion Desk/left-behind/2026-12-12T15-30-00'),
    lostLine(CLOUD_WORDS.anotherComputer, '/Users/x/Library/Application Support/Product Promotion Desk'),
    signedInElsewhere(CLOUD_WORDS.anotherComputer),
    askedFor(CLOUD_WORDS.anotherComputer),
    restoredLine('Mac Studio', 18_000_000, 250, 12),
    restoredLine('Mac Studio', 18_000_000, 1, 1),
    pathsRewritten(3),
    pathsRewritten(1),
    signInAgain(4),
    signInAgain(1),
    secretsCopied(5),
    secretsCopied(1),
    saveFailed(CLOUD_WORDS.offline),
    checkFailed(CLOUD_WORDS.offline),
    downloadFailed(CLOUD_WORDS.brokenCopy),
    restoreFailed('disk full')
  ]
}
