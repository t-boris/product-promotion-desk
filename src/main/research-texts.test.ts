// What the Research screen can say and how its page stylesheet is written, read from the source files themselves: every sentence the
// research services can hand to the screen and every line the screen files draw has Russian, no Russian entry outlives its English line,
// and the page stylesheet does not fight the shared one.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'
import { RU_RESEARCH } from '../shared/i18n/ru/research'

// ───────────── Russian for every line the owner can meet, listed from the code ─────────────

const root = join(process.cwd(), 'src')
const russian = (text: string): boolean => translateText(text, 'ru') !== text
const sourceOf = (file: string, kind = ts.ScriptKind.TS): ts.SourceFile => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, kind)
const literal = (node: ts.Node | undefined): string | null => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null)
/** A whole sentence or a title in the application's words: starts with a capital, has a space, no code punctuation. */
const worded = (text: string): boolean => /^[A-Z][a-z]+[ ,:]/.test(text) && !/[{}<>=]|^\w+\.\w+$/.test(text)

/** Where a node stands, for the message of a failed check: the name of the file and the line. */
const placeIn = (name: string, file: ts.SourceFile, node: ts.Node): string => `${name}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`
/** Shows the node and everything under it to `see`; what is under a node that `see` answers with false is left out. */
function walk(node: ts.Node, see: (node: ts.Node) => boolean): void {
  if (see(node)) ts.forEachChild(node, (child) => walk(child, see))
}

/** The name of the function that a call calls, or an empty text for any other node. */
const calledName = (node: ts.Node): string => (ts.isCallExpression(node) && ts.isIdentifier(node.expression) ? node.expression.text : '')
const REFUSALS: Record<string, (what: string) => string> = {
  requireText: (what) => `${what} is missing.`,
  found: (what) => `${what} was not found. It may have been removed.`
}
const composes = (name: string): boolean => Object.hasOwn(REFUSALS, name)
/** The refusal that a call composes from its second argument (composed in src/core/channels/errors.ts), or null. */
function composedRefusal(node: ts.Node): string | null {
  const name = calledName(node)
  if (!composes(name)) return null
  const what = literal((node as ts.CallExpression).arguments[1])
  return what === null ? null : REFUSALS[name]!(what)
}
/** A line of an AI prompt (an element of the array a prompt is joined from) or the correction asked of the AI: not shown to the owner. */
function saidToTheAi(node: ts.Node, file: ts.SourceFile): boolean {
  for (let up: ts.Node | undefined = node.parent; up; up = up.parent) {
    if (ts.isArrayLiteralExpression(up)) return true
    if (ts.isPropertyAssignment(up) && ['error', 'prompt'].includes(up.name.getText(file))) return true
  }
  return false
}
/** The sentence that the node itself writes for the owner, or null. */
function writtenSentence(node: ts.Node, file: ts.SourceFile): string | null {
  const text = literal(node)
  if (text === null || !worded(text)) return null
  return saidToTheAi(node, file) || composes(calledName(node.parent)) ? null : text
}

/** The sentences the research services can hand to the screen: refusals, reasons, AI run titles and stored fallback texts. */
function coreSentences(): Map<string, string> {
  const found = new Map<string, string>()
  const dir = join(root, 'core/research')
  // The tests and the set-up they share (x-fixture.ts) are not services: nothing of theirs reaches the screen.
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.ts') && !/(\.test|-fixture)\.ts$/.test(file))) {
    const file = sourceOf(join(dir, name))
    walk(file, (node) => {
      for (const text of [composedRefusal(node), writtenSentence(node, file)]) if (text !== null) found.set(text, placeIn(name, file, node))
      return true
    })
  }
  return found
}

const SILENT = new Set(['className', 'data-testid', 'testId', 'confirmTestId', 'cancelTestId', 'key', 'id', 'name', 'type', 'role', 'variant', 'icon', 'tone', 'art', 'translate', 'autoCorrect', 'autoCapitalize', 'href'])
/** A part of a screen file that shows no words of the application: an import, a silent attribute, an element that is not translated. */
function wordless(node: ts.Node, file: ts.SourceFile): boolean {
  if (ts.isImportDeclaration(node)) return true
  if (ts.isJsxAttribute(node)) return SILENT.has(node.name.getText(file))
  return ts.isJsxElement(node) && node.openingElement.attributes.properties.some((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(file) === 'translate')
}
/** The words drawn between tags, without the marks around them, or null. */
function drawnText(node: ts.Node, file: ts.SourceFile): string | null {
  if (!ts.isJsxText(node)) return null
  const text = node.getText(file).replace(/\s+/g, ' ').trim().replace(/^[^A-Za-z]+|[^A-Za-z.…?!):]+$/g, '')
  return text.length > 1 && /[A-Za-z]{2}/.test(text) ? text : null
}
/** The words passed as a string: a sentence anywhere, or an attribute that starts with a capital. */
function passedText(node: ts.Node): string | null {
  const text = literal(node)
  if (text === null) return null
  return worded(text) || (ts.isJsxAttribute(node.parent) && /^[A-Z][a-z]/.test(text)) ? text : null
}

/** Every line the Research screen files draw or pass as a label, a hint, a reason or a question. */
function screenLines(): Map<string, string> {
  const found = new Map<string, string>()
  const pages = join(root, 'renderer/src/pages')
  const files = [join(pages, 'Research.tsx'), ...readdirSync(join(pages, 'research')).filter((file) => file.endsWith('.tsx')).map((file) => join(pages, 'research', file))]
  for (const path of files) {
    const file = sourceOf(path, ts.ScriptKind.TSX)
    const name = path.slice(pages.length + 1)
    walk(file, (node) => {
      if (wordless(node, file)) return false
      for (const text of [drawnText(node, file), passedText(node)]) if (text !== null) found.set(text, placeIn(name, file, node))
      return true
    })
  }
  return found
}

/** Names of things, not words of the application. */
const NOT_TRANSLATED = new Set(['Reddit'])

describe('Russian for Research', () => {
  it('has Russian for every sentence the research services can hand to the screen (R57, R137)', () => {
    const sentences = coreSentences()
    // The scan sees the code: the sentences earlier reviews named are in it, the composed refusals included.
    for (const known of ['The title is missing.', 'The question text is missing.', 'The summary is missing.', 'The clarification text is missing.',
      'Labelling research story', 'Summarizing thread replies', 'Translating research story', 'The source holds a password or a key.',
      'The source has no summary.', 'Unknown question version.', 'Sign in to the selected Reddit account to refresh replies.',
      'Research work could not finish. Try again when the source and AI engine are available.']) expect(sentences.has(known), known).toBe(true)
    expect(sentences.size).toBeGreaterThan(120)
    const missing = [...sentences].filter(([text]) => !russian(text)).map(([text, where]) => `${where} ${text}`)
    expect(missing).toEqual([])
  })

  it('has Russian for the lines research composes around a changing part (R57)', () => {
    expect(translateText('Buyer reply in r/test (1 message in thread).', 'ru')).toBe('Ответ покупателя в r/test (одно сообщение в ветке).')
    expect(translateText('Buyer reply in r/Miami (3 messages in one story).', 'ru')).toBe('Ответ покупателя в r/Miami (сообщений в истории: 3).')
    expect(translateText('Story labelling incomplete: Research work was stopped.', 'ru')).toBe('Разметка историй не завершена: Работа над исследованием остановлена.')
    expect(translateText('Research thread refresh failed: Research work could not finish. Try again when the source and AI engine are available.', 'ru'))
      .toBe('Не удалось обновить ветку исследования: Работу над исследованием не удалось завершить. Повторите попытку, когда источник и ИИ будут доступны.')
    expect(translateText('AI working: Labelling research story · 0:23', 'ru')).toBe('ИИ работает: Присваиваю метки истории покупателя · 0:23')
    expect(translateText('AI working: Translating research story · 1:02', 'ru')).toContain('Перевожу историю покупателя')
  })

  it('has Russian for every line the Research screen files draw (R137)', () => {
    const lines = screenLines()
    for (const known of ['End study', 'Translate', 'Search for stories', 'Add the assumptions you want to test, one at a time. Each story can be marked for, against or unclear per assumption.',
      'No changes to save.', 'Whose experience you want to hear. The AI uses it to choose stories and the first search phrases.']) expect(lines.has(known), known).toBe(true)
    expect(lines.size).toBeGreaterThan(350)
    const missing = [...lines].filter(([text]) => !NOT_TRANSLATED.has(text) && !russian(text)).map(([text, where]) => `${where} ${text}`)
    expect(missing).toEqual([])
  })

  it('says the same in Russian as in English about how assumptions are entered (R137)', () => {
    const english = 'Add the assumptions you want to test, one at a time. Each story can be marked for, against or unclear per assumption.'
    expect(english).not.toContain('per line')
    expect(RU_RESEARCH[english]).toContain('по одному')
  })

  it('keeps no Russian entry for a line that no code produces (R66, R138)', () => {
    for (const dead of [
      'Study details', 'Use Edit study to add an audience, place, time period, hypothesis or decision.', 'New replies have arrived since the last summary.',
      'The story search did not finish.', 'excluded by you', 'no longer verifiable', 'That thread already belongs to another study.', 'No linked stories yet',
      'Could not refresh the thread: Research work could not finish. Try again when the source and AI engine are available.',
      'Buyer reply in {community} (1 message in thread).', 'Buyer reply in {community} ({count} messages in one story).',
      'Study paused. No new searches or reply reads will start.', 'Study paused or ended.', 'One assumption per line.',
      'List the assumptions you want to test, one per line. Each story can be marked for, against or unclear per assumption.'
    ]) expect(RU_RESEARCH[dead], dead).toBeUndefined()
  })
})

// ───────────── the page stylesheet ─────────────

describe('the Research stylesheet', () => {
  const css = (file: string): { selectors: string[]; properties: string[] }[] => {
    const text = readFileSync(join(root, 'renderer/src', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    return [...text.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)].map((match) => ({
      selectors: match[1]!.split(',').map((selector) => selector.trim()).filter(Boolean),
      properties: match[2]!.split(';').map((line) => line.split(':')[0]!.trim()).filter(Boolean)
    }))
  }
  const page = css('pages/research.css')
  const pageText = readFileSync(join(root, 'renderer/src/pages/research.css'), 'utf8')

  it('restyles a shared class only with more specificity than the shared rule (R65, R139)', () => {
    // What the shared sheet sets on each shared class alone, and on a cell of a shared table.
    const SHARED = ['row', 'stack', 'table', 'link-btn', 'tab', 'tabs', 'form-row', 'card', 'input', 'btn', 'badge', 'hint', 'muted', 'small', 'segmented']
    const sharedRules = css('styles.css')
    const set = (selector: string): Set<string> => new Set(sharedRules.filter((rule) => rule.selectors.includes(selector)).flatMap((rule) => rule.properties))
    // Which page classes stand on the same element as a shared class, read from the class lists of the screen files.
    const together = new Map<string, Set<string>>()
    const pages = join(root, 'renderer/src/pages')
    for (const path of [join(pages, 'Research.tsx'), ...readdirSync(join(pages, 'research')).filter((file) => file.endsWith('.tsx')).map((file) => join(pages, 'research', file))]) {
      for (const match of readFileSync(path, 'utf8').matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
        const names = (match[1] ?? match[2]!).replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter((name) => /^[a-z][a-z0-9-]*$/.test(name))
        for (const name of names) for (const other of names) if (SHARED.includes(other) && !SHARED.includes(name)) together.set(name, (together.get(name) ?? new Set()).add(other))
      }
    }
    expect(together.get('study-list')).toEqual(new Set(['table']))
    expect(together.get('research-answer-select')).toEqual(new Set(['link-btn']))
    expect(together.get('source-counts')).toEqual(new Set(['row', 'muted', 'small']))
    const clashes: string[] = []
    for (const rule of page) {
      for (const selector of rule.selectors) {
        // One page class alone, optionally with a state: the same weight as the shared rule.
        const alone = /^\.([a-z][a-z0-9-]*)(?::[a-z-]+)?$/.exec(selector)
        if (alone) {
          for (const shared of together.get(alone[1]!) ?? []) {
            const same = rule.properties.filter((property) => set(`.${shared}`).has(property))
            if (same.length) clashes.push(`${selector} sets ${same.join(', ')} that .${shared} sets`)
          }
        }
        // A cell or a row of a table that is also the shared .table.
        const cell = /^\.([a-z][a-z0-9-]*) (td|th|tr)(?::[a-z-]+)?$/.exec(selector)
        if (cell && together.get(cell[1]!)?.has('table')) {
          const same = rule.properties.filter((property) => set(`.table ${cell[2]}`).has(property) || (cell[2] === 'tr' && property === 'background'))
          if (same.length) clashes.push(`${selector} sets ${same.join(', ')} that .table ${cell[2]} sets`)
        }
      }
    }
    expect(clashes).toEqual([])
  })

  it('takes its layer from the tokens and draws no second look on the active tab (R139)', () => {
    expect(pageText.match(/z-index:\s*[^;]+;/g)).toEqual(['z-index: var(--layer-sticky);'])
    expect(pageText).not.toMatch(/\.tab[^{]*(aria-selected|\.active)[^{]*\{/)
    expect(pageText).not.toContain('container-type')
  })

  it('has a rule for every research class the screen files use, and no screen file names a class without one (R138)', () => {
    const pages = join(root, 'renderer/src/pages')
    const used = new Set<string>()
    for (const path of [join(pages, 'Research.tsx'), ...readdirSync(join(pages, 'research')).filter((file) => file.endsWith('.tsx')).map((file) => join(pages, 'research', file))]) {
      for (const match of readFileSync(path, 'utf8').matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
        for (const name of (match[1] ?? match[2]!).replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^(research|study|search|source|reply)-[a-z0-9-]+$/.test(name)) used.add(name)
      }
    }
    expect(used.size).toBeGreaterThan(40)
    const styled = new Set([...(pageText + readFileSync(join(root, 'renderer/src/styles.css'), 'utf8')).matchAll(/\.([a-z][a-z0-9-]*)/g)].map((match) => match[1]!))
    expect([...used].filter((name) => !styled.has(name))).toEqual([])
  })
})
