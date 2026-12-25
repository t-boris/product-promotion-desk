import type { MenuItemConstructorOptions } from 'electron'
import type { UiLanguage } from '../shared/language'

export interface AppMenuOptions {
  /** The first menu is named after the app (macOS shows the app's name there). */
  appName: string
  /** Reload and developer tools are for a development build only: a reload drops every open form (BUG-048). */
  isPackaged: boolean
  /** "Settings…" (Command+,) opens the Settings page, in a new window when none is open. */
  openSettings: () => void
  /** Active UI language (defaults to English). */
  language?: UiLanguage
  /**
   * "Leave this computer…" (the cloud copy, 2026-12-12): given only while this computer is signed in and holds the work. It saves, lets go of the
   * work so another computer can take it at once, and the window then shows where the work is.
   */
  leaveComputer?: () => void
}

/** The words of "Leave this computer…" in the app menu and the menu-bar menu. */
export function leaveComputerLabel(language: UiLanguage = 'en'): string {
  return language === 'ru' ? 'Уйти с этого компьютера…' : 'Leave this computer…'
}

type Role = MenuItemConstructorOptions['role']
/** An item of the system: Electron names it in English by itself, in Russian it is given its words. */
type SystemItem = (role: Role, russian: string, more?: MenuItemConstructorOptions) => MenuItemConstructorOptions

/** A new object every time: Electron keeps the items it is given. */
const separator = (): MenuItemConstructorOptions => ({ type: 'separator' })

function applicationSubmenu({ appName, openSettings, language, leaveComputer }: AppMenuOptions, item: SystemItem): MenuItemConstructorOptions[] {
  return [
    item('about', `О ${appName}`),
    separator(),
    { label: language === 'ru' ? 'Настройки…' : 'Settings…', accelerator: 'Command+,', click: openSettings },
    ...(leaveComputer ? [{ label: leaveComputerLabel(language), click: () => leaveComputer() }] : []),
    separator(),
    item('services', 'Службы'),
    separator(),
    item('hide', `Скрыть ${appName}`),
    item('hideOthers', 'Скрыть остальные'),
    item('unhide', 'Показать все'),
    separator(),
    item('quit', `Завершить ${appName}`)
  ]
}

function editMenu(language: UiLanguage | undefined, item: SystemItem): MenuItemConstructorOptions {
  // Electron's own Edit menu: without its roles Command+C and Command+V stop working in the fields.
  if (language !== 'ru') return { role: 'editMenu' }
  return {
    label: 'Правка',
    submenu: [
      item('undo', 'Отменить'),
      item('redo', 'Повторить'),
      separator(),
      item('cut', 'Вырезать'),
      item('copy', 'Копировать'),
      item('paste', 'Вставить'),
      item('pasteAndMatchStyle', 'Вставить и согласовать стиль'),
      item('delete', 'Удалить'),
      item('selectAll', 'Выбрать всё')
    ]
  }
}

function viewSubmenu(isPackaged: boolean, item: SystemItem): MenuItemConstructorOptions[] {
  const developerItems = [separator(), item('reload', 'Перезагрузить'), item('forceReload', 'Принудительно перезагрузить'), item('toggleDevTools', 'Инструменты разработчика')]
  return [
    item('togglefullscreen', 'Полноэкранный режим'),
    separator(),
    item('resetZoom', 'Фактический размер'),
    item('zoomIn', 'Увеличить'),
    item('zoomOut', 'Уменьшить'),
    ...(isPackaged ? [] : developerItems)
  ]
}

function windowSubmenu(item: SystemItem): MenuItemConstructorOptions[] {
  return [
    item('minimize', 'Свернуть'),
    item('zoom', 'Изменить размер'),
    separator(),
    item('close', 'Закрыть окно', { accelerator: 'Command+W' }),
    separator(),
    item('front', 'Все окна на передний план')
  ]
}

/**
 * The application menu written for this app (BUG-048), instead of Electron's default one. Pure and free of Electron's runtime so it is
 * tested without it; installed-menu.ts builds and installs it. There is no File menu (Close is under Window, Command+W, because closing the
 * last window keeps the app running) and no Help menu (there is nothing to link to).
 */
export function appMenuTemplate(options: AppMenuOptions): MenuItemConstructorOptions[] {
  const russian = options.language === 'ru'
  const item: SystemItem = (role, label, more) => ({ role, ...(russian ? { label } : {}), ...more })
  return [
    { label: options.appName, submenu: applicationSubmenu(options, item) },
    editMenu(options.language, item),
    { label: russian ? 'Вид' : 'View', submenu: viewSubmenu(options.isPackaged, item) },
    { label: russian ? 'Окно' : 'Window', role: 'window', submenu: windowSubmenu(item) }
  ]
}
