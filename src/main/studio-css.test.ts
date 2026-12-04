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

describe('the material beside the workbench', () => {
  it('in a narrow window is a section above the workbench that opens with a button, with nothing wider than the column', () => {
    expect(rule('.studio-work-area')).toContain('grid-template-columns: minmax(0, 1fr)')
    expect(rule('.studio-material-title')).toContain('display: none')
    expect(rule('.studio-material.collapsed > .studio-material-body')).toContain('display: none')
    expect(rule('.studio-material')).toContain('min-width: 0')
    expect(rule('.studio-material')).toContain('overflow-wrap: anywhere')
    expect(rule('.studio-material-item')).toContain('flex-wrap: wrap')
  })

  it('in a wide window is a third column, always open, with its heading in place of the button', () => {
    const at = css.indexOf('@container (min-width: 1400px)')
    expect(at).toBeGreaterThan(0)
    const wide = css.slice(at, css.indexOf('\n}\n', at))
    expect(rule('.studio-work-area', wide)).toContain('grid-template-columns: minmax(0, 1fr) minmax(280px, 360px)')
    expect(rule('.studio-work-area > .studio-material', wide)).toContain('grid-column: 2')
    expect(rule('.studio-material-toggle', wide)).toContain('display: none')
    expect(rule('.studio-material-title', wide)).toContain('display: block')
    expect(rule('.studio-material.collapsed > .studio-material-body', wide)).toContain('display: flex')
  })

  it('stacks nothing by number: the stylesheet has no z-index of its own', () => {
    expect(css).not.toMatch(/z-index:\s*-?\d/)
  })
})

describe('the header of the workbench', () => {
  it('keeps the title row on its own line, and the idea’s words under it at the full width of the pane, three lines until asked for whole', () => {
    expect(rule('.studio-work-head')).toContain('flex-direction: column')
    expect(rule('.studio-work-row')).toContain('flex-wrap: wrap')
    expect(rule('.studio-work-detail')).toContain('width: 100%')
    expect(rule('.studio-work-detail')).toContain('overflow-wrap: anywhere')
    expect(rule('.studio-work-detail.clamped')).toContain('-webkit-line-clamp: 3')
    expect(rule('.studio-work-detail.clamped')).toContain('overflow: hidden')
  })
})
