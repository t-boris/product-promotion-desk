import { describe, expect, it } from 'vitest'
import {
  DomTranslationSession,
  ELEMENT_NODE,
  RU_EXACT,
  TEXT_NODE,
  clearTranslationCache,
  distributeAcrossSlots,
  translateText,
  type DomElementLike,
  type DomNodeLike
} from './index'

// Lightweight DOM tree doubles for testing DomTranslationSession under Node/Vitest.
class FakeText implements DomNodeLike {
  readonly nodeType = TEXT_NODE
  readonly childNodes: DomNodeLike[] = []
  parentElement: FakeElement | null = null
  constructor(public nodeValue: string | null) {}
}

class FakeElement implements DomElementLike {
  readonly nodeType = ELEMENT_NODE
  nodeValue: string | null = null
  readonly tagName: string
  readonly childNodes: DomNodeLike[] = []
  readonly attrs = new Map<string, string>()
  parentElement: FakeElement | null = null
  isContentEditable = false

  constructor(tag: string, attrs: Record<string, string> = {}, children: DomNodeLike[] = []) {
    this.tagName = tag.toUpperCase()
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
    for (const child of children) this.append(child)
  }

  append(child: DomNodeLike): this {
    ;(child as FakeText | FakeElement).parentElement = this
    this.childNodes.push(child)
    return this
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name)
  }

  textContent(): string {
    return this.childNodes.map((c) => (c.nodeType === TEXT_NODE ? (c.nodeValue ?? '') : (c as FakeElement).textContent())).join('')
  }
}

describe('the words about a video of a post, in Russian', () => {
  it('names each button that adds a video, the window when none is shown, and a file that is not a video', () => {
    expect(translateText('clip.mov: drop it from the Finder, or press “Choose a video…”; a video cannot be added from here.', 'ru')).toBe('clip.mov: перетащите файл из Finder или нажмите «Выбрать видео…»; видео нельзя добавить отсюда.')
    expect(translateText('clip.mov: drop it from the Finder, or press “Choose files…”; a video cannot be added from here.', 'ru')).toBe('clip.mov: перетащите файл из Finder или нажмите «Выбрать файлы…»; видео нельзя добавить отсюда.')
    expect(translateText('clip.mov: drop it from the Finder, or press “Choose a file…”; a video cannot be added from here.', 'ru')).toBe('clip.mov: перетащите файл из Finder или нажмите «Выбрать файл…»; видео нельзя добавить отсюда.')
    expect(translateText("clip.mov: drop it from the Finder into the application's window; a video cannot be added from here.", 'ru')).toBe('clip.mov: перетащите файл из Finder в окно приложения; видео нельзя добавить отсюда.')
    expect(translateText('photo.png is not a video: only MP4, MOV, M4V and WebM videos can be chosen here.', 'ru')).toBe('photo.png — не видео: здесь можно выбрать только видео MP4, MOV, M4V и WebM.')
    expect(translateText('photo.png: only a video (MP4, MOV, M4V or WebM) can be chosen here.', 'ru')).toBe('photo.png: здесь можно выбрать только видео (MP4, MOV, M4V или WebM).')
    expect(translateText('2 files that are not a video were left out.', 'ru')).not.toBe('2 files that are not a video were left out.')
  })
})

describe('Russian dictionary integrity (RU_EXACT)', () => {
  it('has broad coverage with non-empty Russian values and no leaked HTML entities', () => {
    const entries = Object.entries(RU_EXACT)
    expect(entries.length).toBeGreaterThan(2500)
    for (const [key, value] of entries) {
      expect(key.trim().length, `empty key`).toBeGreaterThan(0)
      expect(value.trim().length, `empty value for "${key}"`).toBeGreaterThan(0)
      expect(value, `missing Cyrillic for "${key}"`).toMatch(/[А-Яа-яЁё]/)
      expect(value, `HTML entity in value for "${key}"`).not.toMatch(/&(?:amp|rsquo|lsquo|ldquo|rdquo|nbsp|mdash|ndash|hellip);/)
    }
  })

  it('translates core navigation, settings, and action chrome accurately', () => {
    expect(translateText('Overview', 'ru')).toBe('Обзор')
    expect(translateText('Inbox', 'ru')).toBe('Входящие')
    expect(translateText('Feed', 'ru')).toBe('Лента')
    expect(translateText('People', 'ru')).toBe('Люди')
    expect(translateText('Posts', 'ru')).toBe('Посты')
    expect(translateText('Channels', 'ru')).toBe('Каналы')
    expect(translateText('Accounts', 'ru')).toBe('Аккаунты')
    expect(translateText('Setup', 'ru')).toBe('Настройка')
    expect(translateText('Log', 'ru')).toBe('Журнал')
    expect(translateText('Settings', 'ru')).toBe('Настройки')
    expect(translateText('Language', 'ru')).toBe('Язык')
    expect(translateText('Approve and send', 'ru')).toBe('Одобрить и отправить')
    expect(translateText('Suggest with AI', 'ru')).toBe('Предложить с ИИ')
    expect(translateText('Write one myself', 'ru')).toBe('Написать самому')
  })
})

describe('translateText engine & dynamic patterns', () => {
  it('returns English input completely untouched when lang is en', () => {
    expect(translateText('Settings', 'en')).toBe('Settings')
    expect(translateText('  Approve and send  ', 'en')).toBe('  Approve and send  ')
  })

  it('preserves surrounding whitespace and handles punctuation/composite metadata lines', () => {
    clearTranslationCache()
    expect(translateText('  Settings  ', 'ru')).toBe('  Настройки  ')
    expect(translateText('Settings:', 'ru')).toBe('Настройки:')
    expect(translateText('(optional)', 'ru')).toMatch(/^\(.*[А-Яа-яЁё].*\)$/)
    expect(translateText('Natal Mystic · Draft · 3 to review', 'ru')).toBe('Natal Mystic · Черновик · 3 на проверку')
    expect(translateText('· read Nov 30, 2026', 'ru')).toBe('· прочитано Nov 30, 2026')
  })

  it('never translates arbitrary user content, URLs, handles, or custom prose', () => {
    const samples = [
      'Natal Mystic',
      'Boris Velnarov - Instagram',
      'https://www.instagram.com/boris_chart_notebook/',
      '@boris_chart_notebook',
      'Every year I forget how early it gets dark in Chicago. I still look at the clock and think, how is it only five?'
    ]
    for (const sample of samples) {
      expect(translateText(sample, 'ru'), sample).toBe(sample)
    }
  })

  it('translates dynamic templates with correct Russian pluralization', () => {
    expect(translateText('1 min ago', 'ru')).toBe('1 минуту назад')
    expect(translateText('2 min ago', 'ru')).toBe('2 минуты назад')
    expect(translateText('5 min ago', 'ru')).toBe('5 минут назад')
    expect(translateText('21 min ago', 'ru')).toBe('21 минуту назад')

    expect(translateText('1 day left', 'ru')).toBe('Остался 1 день')
    expect(translateText('3 days left', 'ru')).toBe('Осталось 3 дня')
    expect(translateText('11 days left', 'ru')).toBe('Осталось 11 дней')

    expect(translateText('Showing 20 of 45', 'ru')).toBe('Показано 20 из 45')
    expect(translateText('November 2026', 'ru')).toBe('Ноябрь 2026')
    expect(translateText('December 1, every year', 'ru')).toBe('1 декабря, каждый год')
    expect(translateText('3 ready', 'ru')).toBe('3 готовы')
    expect(translateText('3 · 1 needs sign-in', 'ru')).toBe('3 · 1 (требуется вход)')

    expect(translateText('Instagram has no title: the title is left out.', 'ru')).toBe(
      'На Instagram нет отдельного заголовка: поле заголовка пропускается.'
    )
    expect(translateText('The text is 2,300 characters; Instagram allows 2,200.', 'ru')).toBe(
      'В тексте 2,300 символов; Instagram допускает до 2,200.'
    )
    expect(translateText("user approval abc-123; published by the AI in the account's browser", 'ru')).toBe(
      'одобрение пользователя abc-123; опубликовано ИИ в браузере аккаунта'
    )
    expect(translateText('The AI could not publish. Nothing was submitted. The AI says: Timeout.', 'ru')).toBe(
      'ИИ не смог опубликовать. Ничего не было отправлено. Ответ ИИ: Timeout.'
    )
    expect(translateText('How this account writes and what it may talk about. Up to 280 characters.', 'ru')).toBe(
      'Как пишет этот аккаунт и о чём может говорить. До 280 символов.'
    )
    expect(translateText('1 account', 'ru')).toBe('1 аккаунт')
    expect(translateText('2 accounts', 'ru')).toBe('2 аккаунта')
    expect(translateText('5 accounts', 'ru')).toBe('5 аккаунтов')
    expect(translateText('You stopped the AI. Its window was closed; open the browser to continue yourself.', 'ru')).toBe(
      'Вы остановили ИИ. Его окно закрыто — откройте браузер, чтобы продолжить самостоятельно.'
    )
    expect(
      translateText(
        'This browser belongs to another product (Natal Mystic). Choose this account’s own browser or connect a personal Facebook login for this product to avoid mixing accounts.',
        'ru'
      )
    ).toContain('другому продукту (Natal Mystic)')
  })
})

describe('DomTranslationSession & slot distribution', () => {
  it('distributes multi-node translated text while preserving verbatim dynamic slots', () => {
    expect(distributeAcrossSlots(['Showing ', '20', ' of ', '45'], 'Показано 20 из 45')).toEqual(['Показано ', '20', ' из ', '45'])
    expect(distributeAcrossSlots(['Delete ', '@alex', ' for good?'], 'Удалить @alex навсегда?')).toEqual(['Удалить ', '@alex', ' навсегда?'])
    expect(distributeAcrossSlots(['Saved as ', '/tmp/a.png'], 'Сохранено в /tmp/a.png')).toEqual(['Сохранено в ', '/tmp/a.png'])
  })

  it('translates UI text and attributes, protects code/user-content, handles React mutations, and restores cleanly to English', () => {
    const session = new DomTranslationSession()
    const btnText = new FakeText('Approve and send')
    const btn = new FakeElement('button', { title: 'Settings', 'aria-label': 'Close' }, [btnText])

    const t0 = new FakeText('Showing ')
    const t1 = new FakeText('10')
    const t2 = new FakeText(' of ')
    const t3 = new FakeText('45')
    const counter = new FakeElement('p', {}, [t0, t1, t2, t3])

    const textareaText = new FakeText('Settings')
    const textarea = new FakeElement('textarea', { placeholder: 'Search' }, [textareaText])

    const codeText = new FakeText('Settings')
    const code = new FakeElement('code', {}, [codeText])

    const userPostText = new FakeText('Settings')
    const userPost = new FakeElement('div', { 'data-no-i18n': '' }, [userPostText])

    const editableText = new FakeText('Approve')
    const editable = new FakeElement('div', { contenteditable: 'true' }, [editableText])

    const root = new FakeElement('div', {}, [btn, counter, textarea, code, userPost, editable])

    // Translate to Russian
    session.translateSubtree(root, 'ru')
    expect(btnText.nodeValue).toBe('Одобрить и отправить')
    expect(btn.getAttribute('title')).toBe('Настройки')
    expect(btn.getAttribute('aria-label')).toBe('Закрыть')

    // Multi-node run preserves dynamic number slots in place
    expect(counter.textContent()).toBe('Показано 10 из 45')
    expect(t1.nodeValue).toBe('10')
    expect(t3.nodeValue).toBe('45')

    // Textarea placeholder translates, but its value text child stays untouched
    expect(textarea.getAttribute('placeholder')).toBe('Поиск')
    expect(textareaText.nodeValue).toBe('Settings')

    // Protected subtrees stay 100% untouched
    expect(codeText.nodeValue).toBe('Settings')
    expect(userPostText.nodeValue).toBe('Settings')
    expect(editableText.nodeValue).toBe('Approve')

    // Simulate React updating the dynamic number slot (10 -> 25) and button label (Approve and send -> Cancel)
    t1.nodeValue = '25'
    btnText.nodeValue = 'Cancel'
    session.applyMutations(
      [
        { type: 'characterData', target: t1 },
        { type: 'characterData', target: btnText }
      ],
      'ru'
    )
    expect(counter.textContent()).toBe('Показано 25 из 45')
    expect(btnText.nodeValue).toBe('Отмена')

    // Switch back to English: lossless restoration of latest React values!
    session.translateSubtree(root, 'en')
    expect(btnText.nodeValue).toBe('Cancel')
    expect(btn.getAttribute('title')).toBe('Settings')
    expect(btn.getAttribute('aria-label')).toBe('Close')
    expect(counter.textContent()).toBe('Showing 25 of 45')
    expect(textarea.getAttribute('placeholder')).toBe('Search')
    expect(textareaText.nodeValue).toBe('Settings')
  })
})
