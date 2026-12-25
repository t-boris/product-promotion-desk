import { useState } from 'react'
import type { Account, PageReport, PlatformInfo, SignInResult } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { signInControlNote } from '../accounts/account-browser-reason'

type SignInKind = 'signin' | 'signup'

/** The AI at the sign-in step: its run on the account, whether it can start and why not, starting and stopping it. */
function useSignInAgent(accountId: string, kind: SignInKind, onStart: () => void) {
  const state = useQuery('agent.state', { accountId }, ['accounts'])
  const canStart = useQuery('agent.canStart', { accountId, kind }, ['accounts', 'settings'])
  const [start, starting] = useAction(async () => {
    onStart()
    await call('agent.start', { accountId, kind })
  })
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId }))
  const run = state.data ?? null
  const working = run?.status === 'running'
  // What the AI needs (an e-mail, the saved password, an engine that can work the browser) is decided by the core; the screen says it before the click, next to the button.
  const ready = canStart.data?.ready === true
  const why = !working && canStart.data && !canStart.data.ready ? canStart.data.reason : null
  return { run: run?.kind === kind ? run : null, working, ready, why, start, starting, stop, stopping, error: starting.error ?? stopping.error }
}

/** Signing an account in: its browser, the saved password, the check, the registration page, and the AI that does it for the owner. */
export function useSignIn(account: Account, info: PlatformInfo | undefined, kind: SignInKind) {
  const [signedIn, setSignedIn] = useState<SignInResult | null>(null)
  const [pageReport, setPageReport] = useState<{ report: PageReport | null } | null>(null)
  const [open, opening] = useAction(() => call('accounts.openBrowser', { accountId: account.id }))
  const [check, checking] = useAction(() => call('accounts.checkLogin', { accountId: account.id }))
  const [signIn, signingIn] = useAction(async (fresh: boolean) => {
    setSignedIn(null)
    setSignedIn(await call('accounts.signIn', { accountId: account.id, openBrowser: true, fresh }))
  })
  const [reset, resetting] = useAction(async () => {
    setSignedIn(null)
    await call('accounts.resetBrowserSession', { accountId: account.id })
  })
  const [signUp, signingUp] = useAction(() => call('accounts.openBrowser', { accountId: account.id, url: info?.signupUrl }))
  const agent = useSignInAgent(account.id, kind, () => setPageReport(null))
  const [copyPassword, copying] = useAction(() => call('vault.copyPassword', { accountId: account.id }))
  const browser = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const [look, looking] = useAction(async () => setPageReport({ report: await call('accounts.pageReport', { accountId: account.id }) }))

  // A window of the owner's takes nothing from the AI (DEC-038): only an explicit Take control (More) stops the AI's page, and then what goes
  // through that page (the saved password, the check, the AI) waits; opening a window of one's own does not.
  const controlNote = signInControlNote(browser.data)
  const pageHeld = agent.working || controlNote !== null
  const windowOpen = browser.data?.windowOpen === true
  const error = opening.error ?? checking.error ?? signingIn.error ?? signingUp.error ?? copying.error ?? looking.error ?? resetting.error
  return { signedIn, pageReport, open, opening, check, checking, signIn, signingIn, reset, resetting, signUp, signingUp, agent, copyPassword, copying, look, looking, controlNote, pageHeld, windowOpen, error }
}

export type SignInState = ReturnType<typeof useSignIn>
