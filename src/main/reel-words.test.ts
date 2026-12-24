// The words of the screens of an AI video, read from their source: every phrase has its Russian, and stands in one piece of text, as the translation
// of the window works. The screens as they are drawn are checked in reel-render.test.ts.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { english } from './reel-fixtures'
import { translateText } from '../shared/i18n/translate'

describe('the words in the source', () => {
  const SRC = join(process.cwd(), 'src/renderer/src/pages')
  const files = [...readdirSync(join(SRC, 'studio/reel')).filter((name) => name.endsWith('.tsx')).map((name) => join(SRC, 'studio/reel', name)), join(SRC, 'ReelServicesCard.tsx')]
  const parse = (file: string): ts.SourceFile => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const own = (node: ts.Node): boolean => {
    for (let at: ts.Node | undefined = node; at; at = at.parent) {
      if (ts.isJsxElement(at) && (at.openingElement.tagName.getText() === 'Own' || /translate="no"/.test(at.openingElement.getText()))) return true
    }
    return false
  }
  /** The attributes and names under which a phrase for the owner stands. */
  const SPOKEN = /^(label|title|hint|placeholder|aria-label|question|confirmLabel|says|name|what|value|loss|about|note|text|problem)$/
  const said = (file: string): string[] => {
    const found: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isJsxText(node) && !own(node)) found.push(node.text.replace(/\s+/g, ' ').trim())
      else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const named = ts.isJsxAttribute(node.parent) ? node.parent.name.getText() : ts.isPropertyAssignment(node.parent) ? node.parent.name.getText() : ''
        // A sentence is a phrase wherever it stands; a single word only where a phrase belongs.
        if (!ts.isImportDeclaration(node.parent) && (/^[A-Z][a-z]*[ ,].*[a-z]/.test(node.text) || (SPOKEN.test(named) && /^[A-Z]/.test(node.text)))) found.push(node.text)
      }
      ts.forEachChild(node, visit)
    }
    visit(parse(file))
    return found.filter((text) => /[A-Za-z]{2}/.test(text) && text !== 'A stage of a video is drawn outside of its page.')
  }
  it.each(files.map((file) => [file.slice(SRC.length + 1), file]))('%s has no phrase without its Russian', (_, file) => {
    expect(english(said(file))).toEqual([])
  })
  it('has the Russian words of the phrases this feature added to the screens that were there before', () => {
    const read = (name: string): string => readFileSync(join(SRC, name), 'utf8')
    const phrases = [
      /<Page title="Settings" subtitle="([^"]+)"/.exec(read('Settings.tsx'))?.[1],
      /data-testid="posts-video-put">\s*<div>([^<]+)<\/div>/.exec(read('Posts.tsx'))?.[1]
    ]
    for (const phrase of phrases) {
      expect(phrase).toBeTruthy()
      expect(translateText(phrase ?? '', 'ru')).toMatch(/^[А-ЯЁ]/)
    }
    expect(translateText(phrases[0] ?? '', 'ru')).not.toMatch(/video|voice/)
  })

  it('keeps every phrase in one piece of text: words beside a value in braces would be translated apart', () => {
    const split: string[] = []
    for (const file of files) {
      const visit = (node: ts.Node): void => {
        if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
          node.children.forEach((child, i) => {
            if (!ts.isJsxText(child) || own(child) || !/[A-Za-z]{2}/.test(child.text)) return
            for (const beside of [node.children[i - 1], node.children[i + 1]]) {
              if (!beside || !ts.isJsxExpression(beside) || !beside.expression) continue
              const held = beside.expression
              const alone = ts.isStringLiteral(held) || (ts.isBinaryExpression(held) && /=> ?|<\w/.test(held.getText())) || /<\w/.test(held.getText())
              if (!alone) split.push(`${file.slice(SRC.length + 1)}: ${child.text.trim()} {${held.getText().slice(0, 60)}}`)
            }
          })
        }
        ts.forEachChild(node, visit)
      }
      visit(parse(file))
    }
    expect(split).toEqual([])
  })
})
