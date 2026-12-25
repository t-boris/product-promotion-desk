import { useMemo, useState } from 'react'
import type { Account, BrowserLoginCheck, PageReport, SignInResult } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { signInControlNote } from '../accounts/account-browser-reason'
import { eligibleVia } from './account-link'

const THREADS_WEB_URL = 'https://www.threads.com/'

/** The Instagram account a Threads API account signs in to the web through: the ones that can, the one in use, and choosing another. */
export function useThreadsInstagram(account: Account, accounts: Account[], vaultAccountIds: string[]) {
  // Same profile first, then the ones with a saved password, including Instagram API accounts.
  const candidates = useMemo(() => {
    if (account.platform !== 'threads') return []
    const profileRank = (a: Account): number => (account.profileId !== null && a.profileId === account.profileId ? 0 : 1)
    const passwordRank = (a: Account): number => (vaultAccountIds.includes(a.id) ? 0 : 1)
    return [...eligibleVia(accounts, 'instagram', account.profileId)].sort((a, b) => profileRank(a) - profileRank(b) || passwordRank(a) - passwordRank(b) || a.label.localeCompare(b.label))
  }, [account.platform, account.profileId, accounts, vaultAccountIds])

  const [pickedId, setPickedId] = useState<string | null>(null)
  const linked = (pickedId ? candidates.find((a) => a.id === pickedId) : undefined) ?? candidates[0] ?? null
  return { candidates, linked, linkedHasPassword: linked ? vaultAccountIds.includes(linked.id) : false, pick: setPickedId }
}

export type ThreadsInstagram = ReturnType<typeof useThreadsInstagram>

/** How the last thing done in the browser ended, in one line. */
export interface BrowserStatus {
  tone: 'good' | 'warn'
  text: string
}

function browserStatus(signedIn: SignInResult | null, check: BrowserLoginCheck | null, resetNote: string | null): BrowserStatus | null {
  if (signedIn) return { tone: signedIn.outcome === 'signed_in' ? 'good' : 'warn', text: signedIn.detail }
  if (check) return { tone: check.loggedIn ? 'good' : 'warn', text: check.detail }
  return resetNote ? { tone: 'good', text: resetNote } : null
}

/** What went on in the companion browser: the last sign-in, check or reset, of which one is said at a time. */
function useBrowserResults() {
  const [signedIn, setSignedIn] = useState<SignInResult | null>(null)
  const [check, setCheck] = useState<BrowserLoginCheck | null>(null)
  const [resetNote, setResetNote] = useState<string | null>(null)
  function clear(): void {
    setSignedIn(null)
    setCheck(null)
    setResetNote(null)
  }
  return { status: browserStatus(signedIn, check, resetNote), setSignedIn, setCheck, setResetNote, clear }
}

/** The browser of an account that works through the platform's API: its window, signing in there, checking it and clearing it. */
export function useCompanionBrowser(account: Account, linkedInstagram: Account | null) {
  const { status, setSignedIn, setCheck, setResetNote, clear } = useBrowserResults()
  const [pageReport, setPageReport] = useState<{ report: PageReport | null } | null>(null)
  const browser = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])

  const [open, opening] = useAction(async () => {
    setResetNote(null)
    await call('accounts.openBrowser', { accountId: account.id })
    browser.reload()
  })
  const [show, showing] = useAction(() => call('accounts.showBrowser', { accountId: account.id }))
  const [signIn, signingIn] = useAction(async (fresh: boolean) => {
    clear()
    setSignedIn(await call('accounts.signIn', { accountId: account.id, openBrowser: true, fresh }))
    browser.reload()
  })
  const [check, checking] = useAction(async () => {
    setSignedIn(null)
    setResetNote(null)
    setCheck(await call('accounts.checkBrowserLogin', { accountId: account.id }))
  })
  const [reset, resetting] = useAction(async () => {
    setSignedIn(null)
    setCheck(null)
    await call('accounts.resetBrowserSession', { accountId: account.id })
    setResetNote('Browser session cleared (cookies and storage removed). Your API token and saved password stayed intact.')
    browser.reload()
  })
  const threads = useThreadsWindow(linkedInstagram, { setSignedIn, setResetNote, clear })
  const [look, looking] = useAction(async () => setPageReport({ report: await call('accounts.pageReport', { accountId: account.id }) }))

  const controlNote = signInControlNote(browser.data)
  // The AI's own page is in use, by the AI or by the owner: what goes through that page waits.
  const pageHeld = agent.data?.status === 'running' || controlNote !== null
  const error = opening.error ?? showing.error ?? signingIn.error ?? checking.error ?? resetting.error ?? threads.error ?? looking.error
  const windowOpen = browser.data?.windowOpen === true
  return { status, pageReport, open, opening, show, showing, signIn, signingIn, check, checking, reset, resetting, threads, look, looking, controlNote, pageHeld, windowOpen, error }
}

export type CompanionBrowser = ReturnType<typeof useCompanionBrowser>

/** Threads opened in the browser of the Instagram account it signs in through, with that account's saved password or without it. */
function useThreadsWindow(instagram: Account | null, results: Pick<ReturnType<typeof useBrowserResults>, 'setSignedIn' | 'setResetNote' | 'clear'>) {
  const [open, opening] = useAction(async () => {
    if (!instagram) return
    results.setResetNote(null)
    await call('accounts.openBrowser', { accountId: instagram.id, url: THREADS_WEB_URL })
  })
  const [signIn, signingIn] = useAction(async () => {
    if (!instagram) return
    results.clear()
    results.setSignedIn(await call('accounts.signIn', { accountId: instagram.id, openBrowser: true, url: THREADS_WEB_URL }))
  })
  return { open, opening, signIn, signingIn, error: opening.error ?? signingIn.error }
}
