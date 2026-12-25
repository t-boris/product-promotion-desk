// What the core says about an AI video, read from its source: every sentence that can reach the owner has its Russian.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n/translate'

const FOLDER = join(process.cwd(), 'src/core/reel')
/** Written by the AI's prompts, spoken as a sample of the voice, or kept in the log only. */
const NOT_SHOWN = ['prompts.ts', 'criteria-fixture.ts', 'reel-fixture.ts', 'real-media.ts']
const LOGGED = /core\.log\./

/** The sentences of a file: whole, ending with a point, with the values in braces replaced by a number. */
function sentences(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(join(FOLDER, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && LOGGED.test(node.expression.getText())) return
    let text = ''
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((span) => `7${span.literal.text}`).join('')
    if (/^[A-Z][^{}]* [^{}]*\.$/.test(text) && !/^(?:Hello|Hallo|Bonjour|Ciao|Ol|Dzie)/.test(text)) found.push(text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('the sentences of the core of an AI video', () => {
  const files = readdirSync(FOLDER).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !NOT_SHOWN.includes(name))
  it.each(files)('%s says nothing without its Russian', (file) => {
    expect(sentences(file).filter((text) => !/[А-Яа-яЁё]/.test(translateText(text, 'ru')))).toEqual([])
  })
  it('finds the sentences at all', () => {
    expect(files.flatMap(sentences).length).toBeGreaterThan(80)
  })
})
