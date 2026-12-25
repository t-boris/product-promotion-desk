import type {
  Account, AccountAccess, AccountHealthView, AccountRole, BrowserChoice, BrowserLoginCheck, BrowserState, FilePlaceState, Id, MailBodyView,
  MailMessage, MailSyncResult, Mailbox, MailboxSignInResult, PageReport, PlatformInfo, Profile, ProfileFields, ProfileKind, RoleSuggestion,
  SignInResult, VaultStatus, VerificationLookup
} from '../types'

/** Who speaks: accounts and profiles, their mailboxes, and where their passwords, keys and files are kept. */
export interface AccountMethods {
  // accounts (REQ-002)
  /** Every account: they are one library, not tied to a product (DEC-015). */
  'accounts.list': [void, Account[]]
  'accounts.health': [{ accountId: Id }, AccountHealthView]
  'accounts.warmUp': [{ accountId: Id; on: boolean }, AccountHealthView]
  /** Creates an account with its own login and browser session. `productId` only records what it was created for. */
  'accounts.create': [{ productId?: Id; platform: string; label: string; role?: AccountRole | null; email?: string | null; mailboxId?: Id | null; profileId?: Id | null; signsInVia?: Id | null; access?: AccountAccess; kind?: string | null }, Account]
  /** Sets or clears (null) the e-mail address of an account. */
  'accounts.setEmail': [{ accountId: Id; email: string | null; mailboxId?: Id | null }, Account]
  /** An address of its own for a new account on `platform`, made from a base mailbox (an alias), different from every address in use. */
  'accounts.proposeEmail': [{ mailboxId: Id; platform: string }, { address: string }]
  'mailboxes.list': [void, Mailbox[]]
  'mailboxes.add': [{ address: string }, Mailbox]
  /** Removes a base mailbox; the addresses already given to accounts stay. */
  'mailboxes.remove': [{ id: Id }, void]
  /** Saves IMAP connection settings for a base mailbox (REQ-013, DEC-100); password is kept in the encrypted vault only. */
  'mailboxes.configureImap': [{ id: Id; host: string | null; port?: number; secure?: boolean; user?: string | null; webmailUrl?: string | null }, Mailbox]
  /** Saves an IMAP app password into the encrypted vault only (never stored in SQLite or logged). */
  'mailboxes.savePassword': [{ id: Id; password: string }, Mailbox]
  'mailboxes.removePassword': [{ id: Id }, Mailbox]
  /** Saves an optional webmail login password in the encrypted vault only (separate from the IMAP app password). */
  'mailboxes.saveWebPassword': [{ id: Id; password: string }, Mailbox]
  'mailboxes.removeWebPassword': [{ id: Id }, Mailbox]
  /** Copies the saved mailbox web login password to the clipboard for 30 seconds (local desktop only). */
  'mailboxes.copyWebPassword': [{ id: Id }, void]
  /** Opens a page in this mailbox's own isolated persistent browser session (never mixed with other mailboxes or accounts). */
  'mailboxes.openBrowser': [{ id: Id; url?: string }, { tabId: string }]
  /** Signs into the mailbox provider's HTTPS login page with the saved web login password and opens the mailbox's browser window. */
  'mailboxes.signIn': [{ id: Id; url?: string }, MailboxSignInResult]
  /** Tests read-only IMAP connection with the saved host and vault password, updating status and last error. */
  'mailboxes.testImap': [{ id: Id }, Mailbox]
  /** Syncs recent message headers (and redacted previews only) from one or all configured IMAP mailboxes. */
  'mailboxes.sync': [{ id?: Id } | undefined, MailSyncResult]
  /** Lists synced mail headers across mailboxes, optionally filtered by account, platform, mailbox, or unread state. */
  'mail.list': [{ mailboxId?: Id; accountId?: Id; platform?: string; unreadOnly?: boolean; limit?: number } | undefined, MailMessage[]]
  /** Fetches a single message's plain-text body on demand over IMAP (never stored on disk) and extracts verification codes/links. */
  'mail.readBody': [{ messageId: Id }, MailBodyView]
  /** Marks a synced message read or unread in the local header index. */
  'mail.markRead': [{ messageId: Id; unread: boolean }, MailMessage]
  /** Checks recent mail addressed to an account's e-mail for verification codes and confirmation links (owner-only, never sent to AI). */
  'mail.codes': [{ accountId: Id; sinceMinutes?: number }, VerificationLookup]
  /** Sets, changes or removes (null) the role of a login (DEC-010). Name and voice are trimmed and length-limited. */
  'accounts.setRole': [{ accountId: Id; role: AccountRole | null }, Account]
  /** AI ideas for roles and login names for this product, from its approved passport. Nothing is created. */
  'accounts.suggestRoles': [{ productId: Id }, RoleSuggestion[]]
  'accounts.remove': [{ id: Id }, void]
  /** Platforms the application can connect, from the registered connectors (DEC-009). */
  'platforms.list': [void, PlatformInfo[]]
  /** Opens the account's persistent browser at `url` and hands control to the user (login handoff). */
  'accounts.openBrowser': [{ accountId: Id; url?: string }, { tabId: string }]
  /**
   * Any address a screen links to, opened in the app's own browser, never in the system's. The account: the one named, else the channel's, else one whose
   * platform owns the address, else any; refused only when there is no account at all.
   */
  'accounts.openAddress': [{ url: string; accountId?: Id; channelId?: Id }, { tabId: string }]
  /** Opens the account's own browser where channels of its platform are found: on `address` when a connector reads it as a channel, else on the platform's browse page (DEC-028). */
  'accounts.browseChannels': [{ accountId: Id; address?: string }, { tabId: string }]
  /** The address (no query, no fragment, no credentials) and title of the page open in the owner's window of the account; `trimmed` says that something was cut from the address. Null when no window is open. Refused with a sentence when several tabs are open or the page is not a web page. Nothing else is read. */
  'accounts.currentPage': [{ accountId: Id }, { url: string; title: string; trimmed: boolean } | null]
  /** Who holds the account's browser and whether the person's window is open: the screen shows it instead of failing later. */
  'accounts.browser': [{ accountId: Id }, BrowserState]
  /** Brings the person's open window for the account to the front, without changing the page. `shown` is false when no window is open. */
  'accounts.showBrowser': [{ accountId: Id }, { shown: boolean }]
  /**
   * What the account's page shows and did (DEC-016): its alerts, readable text, a screenshot, the requests it made and the errors
   * of its console. Only when asked. `null` when the account has no page open. A form field's value is never read.
   */
  'accounts.pageReport': [{ accountId: Id }, PageReport | null]
  /** The profiles (DEC-019): people made once for a purpose; their accounts are the logins on platforms. */
  'profiles.list': [void, Profile[]]
  'profiles.get': [{ id: Id }, Profile]
  /** A new empty profile: the owner names it, picks personal or business, says what it is for and may name accounts it already has (they are taken into the profile); the AI proposes the identity afterwards, fitting those accounts. */
  'profiles.create': [{ label: string; kind?: ProfileKind; productId?: Id | null; platforms?: string[]; purpose?: string; accountIds?: Id[] }, Profile]
  /** The AI proposes the whole person or brand identity as a strategy for a purpose (a proposal only; the owner approves). */
  'profiles.propose': [{ id: Id; purpose?: string }, Profile]
  'profiles.save': [{ id: Id; profile: ProfileFields; kind?: ProfileKind; label?: string; purpose?: string; role?: AccountRole | null; platforms?: string[]; productId?: Id | null }, Profile]
  'profiles.approve': [{ id: Id }, Profile]
  'profiles.remove': [{ id: Id }, void]
  'profiles.makePicture': [{ id: Id }, Profile]
  'profiles.setPicture': [{ id: Id; path: string }, Profile]
  'profiles.picture': [{ id: Id }, { dataUrl: string } | null]
  /** Saves the profile's picture through the system's Save dialog; null when the dialog was closed. */
  'profiles.savePicture': [{ id: Id }, { path: string } | null]
  /** Generates a wide cover banner image (for Facebook/LinkedIn Pages) from the profile's cover idea or bio. */
  'profiles.makeCover': [{ id: Id; idea?: string }, Profile]
  'profiles.setCover': [{ id: Id; path: string }, Profile]
  'profiles.cover': [{ id: Id }, { dataUrl: string } | null]
  /** Saves the profile's cover banner through the system's Save dialog; null when the dialog was closed. */
  'profiles.saveCover': [{ id: Id }, { path: string } | null]
  'accounts.setProfile': [{ accountId: Id; profileId: Id | null }, Account]
  /** Renames an account: the name the owner sees in lists and headers. Same rules as at creation. */
  'accounts.rename': [{ accountId: Id; label: string }, Account]
  /** The kind of the account on its platform, as the owner says it (DEC-074); null takes the answer back. */
  'accounts.setKind': [{ accountId: Id; kind: string | null }, Account]
  /** Chooses the browser the account works in (DEC-026). Refused while the AI works on it or the owner holds its browser, and for Chrome when Chrome is not installed. */
  'accounts.setBrowser': [{ accountId: Id; browser: BrowserChoice }, Account]
  /** Switches an account between its own browser session and the platform's official API (re-binding compatible channels; saved credentials stay intact). */
  'accounts.setAccess': [{ accountId: Id; access: AccountAccess; viaAccountId?: Id | null }, Account]
  /** Changes the account this one signs in through (DEC-027): a Threads account through an Instagram account. */
  'accounts.setSignInVia': [{ accountId: Id; viaAccountId: Id }, Account]
  'accounts.takeControl': [{ accountId: Id }, void]
  /** Gives the browser back to the app. The person's window, when open, is closed: it would still say that the person is in control. */
  'accounts.releaseControl': [{ accountId: Id }, void]
  'accounts.checkLogin': [{ accountId: Id }, Account]
  // credential vault and assisted sign-in (REQ-012, DEC-014). No result ever carries a password except revealPassword, which the web mode refuses.
  'vault.status': [void, VaultStatus]
  'filePlace.get': [void, FilePlaceState]
  'filePlace.save': [
    | { kind?: 's3'; endpoint: string; region: string; bucket: string; accessKeyId: string; secret?: string }
    | { kind: 'vercel_blob'; label?: string; secret?: string },
    FilePlaceState
  ]
  'filePlace.check': [void, { ok: boolean; detail: string }]
  'filePlace.remove': [void, FilePlaceState]
  /** Opens a curated storage-provider setup URL (Vercel, Cloudflare R2, AWS S3, Backblaze) in a dedicated Chrome profile. */
  'filePlace.openGuide': [{ url: string }, { tabId: string }]
  /** Publishes permanent plain-text Privacy Policy & User Data Deletion pages to Vercel Blob for Meta / LinkedIn app setup. */
  'filePlace.publishLegal': [{ appName: string; contactEmail: string; websiteUrl?: string }, FilePlaceState]
  /** Deletes the published Privacy Policy & Data Deletion pages from Vercel Blob and clears their URLs. */
  'filePlace.removeLegal': [void, FilePlaceState]
  /** Saves the login name and the password of an account. The password goes only to the vault, encrypted by the system keychain. */
  'vault.savePassword': [{ accountId: Id; loginName: string; password: string }, Account]
  /** Saves the key of an account that works through its platform's API (DEC-055) and checks it; the key is never returned. */
  'vault.saveApiKey': [{ accountId: Id; key: string; secret?: string; keyId?: string }, Account]
  /**
   * Connects an API account whose platform is signed in to through its own window (X): opens the platform's page in the account's browser,
   * waits for the owner to allow the application there (ten minutes at most), and keeps what the platform gives in the vault.
   */
  'vault.signIn': [{ accountId: Id; keyId: string }, Account]
  /** Ends the wait of a sign-in that is going on for the account; the waiting call then fails with "The sign-in was stopped." */
  'vault.stopSignIn': [{ accountId: Id }, void]
  'vault.removePassword': [{ accountId: Id }, Account]
  /** Local only: the saved password, for the owner to read. */
  'vault.revealPassword': [{ accountId: Id }, { password: string }]
  /** Local only: puts the saved password on the clipboard and clears it after 30 seconds. */
  'vault.copyPassword': [{ accountId: Id }, void]
  /** Fills the sign-in form of the account's own browser with the saved password, once. Optional `openBrowser` opens the window afterwards; `fresh` clears cookies first. */
  'accounts.signIn': [{ accountId: Id; openBrowser?: boolean; url?: string; fresh?: boolean }, SignInResult]
  /** Clears only the stored browser cookies/storage of this account (keeps the account, API keys, and saved password intact). */
  'accounts.resetBrowserSession': [{ accountId: Id }, Account]
  /** Read-only check of an account's web browser session (used by API accounts with companion browser access without altering API status). */
  'accounts.checkBrowserLogin': [{ accountId: Id }, BrowserLoginCheck]
}
