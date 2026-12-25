import { Menu, app } from 'electron'
import type { Core } from '../core/core'
import { APP_NAME } from '../shared/app-name'
import type { UiLanguage } from '../shared/language'
import { appMenuTemplate } from './app-menu'

export interface InstalledMenuOptions {
  core: Core
  openSettings: () => void
  /** "Leave this computer…" is offered while `shown` says so. */
  leaveComputer: { shown: () => boolean; leave: () => void }
  onLanguageChanged: () => void
}

/** Installs the application menu written for this app (BUG-048) and installs it again when its language or "Leave this computer…" changes. */
export function installAppMenu({ core, openSettings, leaveComputer, onLanguageChanged }: InstalledMenuOptions): void {
  const install = (language: UiLanguage, holding: boolean): void => {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(appMenuTemplate({ appName: APP_NAME, isPackaged: app.isPackaged, openSettings, language, ...(holding ? { leaveComputer: leaveComputer.leave } : {}) }))
    )
  }
  let activeLanguage = core.settings.app().language
  let activeHolding = leaveComputer.shown()
  install(activeLanguage, activeHolding)
  const unsubscribe = core.events.subscribe((event) => {
    if (event.type !== 'changed' || (event.scope !== 'settings' && event.scope !== 'cloud')) return
    const next = core.settings.app().language
    const holding = leaveComputer.shown()
    if (next === activeLanguage && holding === activeHolding) return
    const languageChanged = next !== activeLanguage
    activeLanguage = next
    activeHolding = holding
    install(next, holding)
    if (languageChanged) onLanguageChanged()
  })
  core.onShutdown(unsubscribe)
}
