// Which top-level surface the Accounts screen shows, kept pure so it is unit-tested in Node.

export type AccountsSurface = 'new-account' | 'empty-new-profile' | 'mail' | 'split'

export interface AccountsSurfaceInput {
  loading: boolean
  routeAdding: boolean
  empty: boolean
  makingProfile: boolean
  section: 'accounts' | 'mail'
}

export interface AccountsSurfaceState {
  surface: AccountsSurface
  /** "New profile" header button is disabled only while the New profile form is already shown. */
  newProfileDisabled: boolean
  /** "Add account" header button is disabled only while the New account form is already shown. */
  addAccountDisabled: boolean
  /** The Accounts / Mail switcher is shown while browsing existing items (not inside a full-page creation form). */
  showSectionSwitch: boolean
}

/**
 * Decides what the Accounts screen shows:
 * - An explicit `#/accounts/new` route always opens the "New account" form (and still lets the owner switch to "New profile").
 * - When the open product has neither profiles nor accounts yet, starts on "New profile" by default because a profile is the
 *   natural first step, while keeping "Add account" enabled if the owner prefers a standalone login.
 * - Otherwise shows the normal split list (or Mail view) with both header buttons available.
 */
export function resolveAccountsSurface(input: AccountsSurfaceInput): AccountsSurfaceState {
  if (input.routeAdding) {
    return {
      surface: 'new-account',
      newProfileDisabled: false,
      addAccountDisabled: true,
      showSectionSwitch: false
    }
  }
  if (!input.loading && input.empty) {
    return {
      surface: 'empty-new-profile',
      newProfileDisabled: true,
      addAccountDisabled: false,
      showSectionSwitch: false
    }
  }
  if (!input.loading && input.section === 'mail') {
    return {
      surface: 'mail',
      newProfileDisabled: false,
      addAccountDisabled: false,
      showSectionSwitch: true
    }
  }
  return {
    surface: 'split',
    newProfileDisabled: input.makingProfile,
    addAccountDisabled: false,
    showSectionSwitch: true
  }
}
