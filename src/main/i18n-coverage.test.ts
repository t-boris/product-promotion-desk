import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'

const UI_ATTRS = new Set(['title', 'subtitle', 'label', 'placeholder', 'aria-label', 'hint', 'note', 'what'])

/** Every component file under a folder, without the tests. */
function componentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return componentFiles(full)
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [full] : []
  })
}

function isCode(node: ts.JsxElement, sf: ts.SourceFile): boolean {
  const tag = node.openingElement.tagName.getText(sf).toLowerCase()
  return tag === 'code' || tag === 'pre'
}

/** The words written directly in an element; words around an expression are parts of a sentence and are left out. */
function elementWords(node: ts.JsxElement, sf: ts.SourceFile): string[] {
  const hasExprSibling = node.children.some((c) => ts.isJsxExpression(c) && Boolean(c.expression))
  return hasExprSibling ? [] : node.children.filter(ts.isJsxText).map((c) => c.getText(sf))
}

function attributeWords(node: ts.JsxAttribute, sf: ts.SourceFile): string[] {
  if (!UI_ATTRS.has(node.name.getText(sf))) return []
  return node.initializer && ts.isStringLiteral(node.initializer) ? [node.initializer.text] : []
}

/** Gives every static word of the interface in a file to `record`; what stands in code and pre is not looked at. */
function recordWords(file: string, record: (raw: string) => void): void {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node)) {
      if (isCode(node, sf)) return
      elementWords(node, sf).forEach(record)
    } else if (ts.isJsxAttribute(node)) attributeWords(node, sf).forEach(record)
    ts.forEachChild(node, visit)
  }
  visit(sf)
}

describe('static renderer JSX localization coverage audit', () => {
  it('covers at least 98% of static English UI JSX strings and UI attributes across src/renderer/src', () => {
    const rendererRoot = join(process.cwd(), 'src/renderer/src')
    const tsxFiles = componentFiles(rendererRoot)

    const seen = new Set<string>()
    let total = 0
    let covered = 0

    const record = (raw: string): void => {
      const text = raw.replace(/\s+/g, ' ').trim()
      if (text.length < 2 || !/[A-Za-z]/.test(text) || seen.has(text)) return
      if (/^https?:\/\//.test(text) || text.includes('@') || text.startsWith('/')) return
      seen.add(text)
      total++
      if (translateText(text, 'ru') !== text) covered++
    }

    for (const file of tsxFiles) recordWords(file, record)

    expect(total).toBeGreaterThan(1000)
    const ratio = covered / total
    expect(ratio, `JSX Russian coverage ${(ratio * 100).toFixed(1)}% (${covered}/${total})`).toBeGreaterThanOrEqual(0.98)
  })
})
