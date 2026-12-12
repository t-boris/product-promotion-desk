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

/**
 * The application menu written for this app (BUG-048), instead of Electron's default one. Pure and free of Electron's runtime so it is
 * tested without it; src/main/index.ts builds and installs it. There is no File menu (Close is under Window, Command+W, because closing the
 * last window keeps the app running) and no Help menu (there is nothing to link to).
 */
export function appMenuTemplate({ appName, isPackaged, openSettings, language = 'en', leaveComputer }: AppMenuOptions): MenuItemConstructorOptions[] {
  const leaveItems: MenuItemConstructorOptions[] = leaveComputer ? [{ label: leaveComputerLabel(language), click: () => leaveComputer() }] : []
  if (language === 'ru') {
    const developerItems: MenuItemConstructorOptions[] = isPackaged
      ? []
      : [
          { type: 'separator' },
          { role: 'reload', label: 'Перезагрузить' },
          { role: 'forceReload', label: 'Принудительно перезагрузить' },
          { role: 'toggleDevTools', label: 'Инструменты разработчика' }
        ]
    return [
      {
        label: appName,
        submenu: [
          { role: 'about', label: `О ${appName}` },
          { type: 'separator' },
          { label: 'Настройки…', accelerator: 'Command+,', click: openSettings },
          ...leaveItems,
          { type: 'separator' },
          { role: 'services', label: 'Службы' },
          { type: 'separator' },
          { role: 'hide', label: `Скрыть ${appName}` },
          { role: 'hideOthers', label: 'Скрыть остальные' },
          { role: 'unhide', label: 'Показать все' },
          { type: 'separator' },
          { role: 'quit', label: `Завершить ${appName}` }
        ]
      },
      {
        label: 'Правка',
        submenu: [
          { role: 'undo', label: 'Отменить' },
          { role: 'redo', label: 'Повторить' },
          { type: 'separator' },
          { role: 'cut', label: 'Вырезать' },
          { role: 'copy', label: 'Копировать' },
          { role: 'paste', label: 'Вставить' },
          { role: 'pasteAndMatchStyle', label: 'Вставить и согласовать стиль' },
          { role: 'delete', label: 'Удалить' },
          { role: 'selectAll', label: 'Выбрать всё' }
        ]
      },
      {
        label: 'Вид',
        submenu: [
          { role: 'togglefullscreen', label: 'Полноэкранный режим' },
          { type: 'separator' },
          { role: 'resetZoom', label: 'Фактический размер' },
          { role: 'zoomIn', label: 'Увеличить' },
          { role: 'zoomOut', label: 'Уменьшить' },
          ...developerItems
        ]
      },
      {
        label: 'Окно',
        role: 'window',
        submenu: [
          { role: 'minimize', label: 'Свернуть' },
          { role: 'zoom', label: 'Изменить размер' },
          { type: 'separator' },
          { role: 'close', label: 'Закрыть окно', accelerator: 'Command+W' },
          { type: 'separator' },
          { role: 'front', label: 'Все окна на передний план' }
        ]
      }
    ]
  }

  const developerItems: MenuItemConstructorOptions[] = isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }]
  return [
    {
      label: appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Command+,', click: openSettings },
        ...leaveItems,
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    // Electron's own Edit menu: without its roles Command+C and Command+V stop working in the fields.
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        ...developerItems
      ]
    },
    {
      label: 'Window',
      role: 'window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'close', accelerator: 'Command+W' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ]
}
