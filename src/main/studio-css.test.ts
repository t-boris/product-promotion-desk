// The layout rules of the Studio's workbench that only the stylesheet holds: two panes in a wide window and one in a narrow one, and the kept
// angles in one row whose cards share the rows of a grid.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '..', 'renderer', 'src', 'pages', 'studio.css'), 'utf8')
/** The declarations of the first rule with exactly this selector. */
const rule = (selector: string, text = css): string => {
  const at = text.indexOf(`${selector} {`)
  return at < 0 ? '' : text.slice(at, text.indexOf('}', at))
}

describe('the panes of the Studio', () => {
  it('in a wide window the ideas are a narrow list beside the workbench, and the way back is not shown', () => {
    expect(rule('.studio-split')).toContain('grid-template-columns: minmax(240px, 320px) minmax(0, 1fr)')
    expect(rule('.studio-work-back')).toContain('display: none')
  })

  it('in a narrow window only the workbench is shown, with the way back to the ideas', () => {
    const at = css.indexOf('@container (max-width: 900px)')
    expect(at).toBeGreaterThan(0)
    const narrow = css.slice(at, css.indexOf('\n}\n', at))
    expect(rule('.studio-split', narrow)).toContain('grid-template-columns: minmax(0, 1fr)')
    expect(rule('.studio-split > .studio-board', narrow)).toContain('display: none')
    expect(rule('.studio-work-back', narrow)).toContain('display: inline-flex')
  })
})

describe('the kept angles side by side', () => {
  it('stand in one row that scrolls sideways, and their eight sections share the rows of one grid', () => {
    expect(rule('.studio-kept-row')).toContain('grid-auto-flow: column')
    expect(rule('.studio-kept-row')).toContain('overflow-x: auto')
    expect(rule('.studio-kept-row')).toContain('grid-template-rows: repeat(8, auto)')
    expect(rule('.studio-angle.aligned')).toContain('grid-template-rows: subgrid')
    expect(rule('.studio-angle.aligned')).toContain('grid-row: span 8')
  })
})
