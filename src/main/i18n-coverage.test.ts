import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'

describe('static renderer JSX localization coverage audit', () => {
  it('covers at least 98% of static English UI JSX strings and UI attributes across src/renderer/src', () => {
    const rendererRoot = join(process.cwd(), 'src/renderer/src')
    const tsxFiles: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) tsxFiles.push(full)
      }
    }
    walk(rendererRoot)

    const seen = new Set<string>()
    let total = 0
    let covered = 0

    const UI_ATTRS = new Set(['title', 'subtitle', 'label', 'placeholder', 'aria-label', 'hint', 'note', 'what'])
    const record = (raw: string): void => {
      const text = raw.replace(/\s+/g, ' ').trim()
      if (text.length < 2 || !/[A-Za-z]/.test(text) || seen.has(text)) return
      if (/^https?:\/\//.test(text) || text.includes('@') || text.startsWith('/')) return
      seen.add(text)
      total++
      if (translateText(text, 'ru') !== text) covered++
    }

    for (const file of tsxFiles) {
      const source = readFileSync(file, 'utf8')
      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (node: ts.Node): void => {
        if (ts.isJsxElement(node)) {
          const tag = node.openingElement.tagName.getText(sf).toLowerCase()
          if (tag === 'code' || tag === 'pre') return
          const hasExprSibling = node.children.some((c) => ts.isJsxExpression(c) && Boolean(c.expression))
          if (!hasExprSibling) {
            for (const c of node.children) {
              if (ts.isJsxText(c)) record(c.getText(sf))
            }
          }
        } else if (ts.isJsxAttribute(node) && UI_ATTRS.has(node.name.getText(sf))) {
          if (node.initializer && ts.isStringLiteral(node.initializer)) record(node.initializer.text)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }

    expect(total).toBeGreaterThan(1000)
    const ratio = covered / total
    expect(ratio, `JSX Russian coverage ${(ratio * 100).toFixed(1)}% (${covered}/${total})`).toBeGreaterThanOrEqual(0.98)
  })
})
