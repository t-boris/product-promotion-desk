// Where the wheel is turned in a reading of people: over the box that scrolls in the open dialog, so that the list moves and the page behind it
// does not. The real script runs in a page written by hand.
import { describe, expect, it } from 'vitest'
import { El, MiniPage } from '../core/testing/mini-dom'
import { dialogScrollPointScript } from './page-scripts'

const point = (body: El[]) => new MiniPage('https://www.instagram.com/brand/followers/', body).run<{ ok: boolean; x?: number; y?: number }>(dialogScrollPointScript())
/** The page behind: long, and scrolling by itself. */
const feed = (): El => new El('main', { rect: { left: 0, top: 0, width: 1000, height: 700 }, clientHeight: 700, scrollHeight: 9000, overflowY: 'auto' })
const list = (rect: { left: number; top: number; width: number; height: number }, over: { scrollHeight?: number; overflowY?: string } = {}): El =>
  new El('div', { rect, clientHeight: rect.height, scrollHeight: over.scrollHeight ?? 4000, overflowY: over.overflowY ?? 'auto' }, [new El('a', { attrs: { href: '/ann/' }, text: 'ann' })])

describe('the point the wheel is turned over when a dialog is open', () => {
  it('is the middle of the box that scrolls in the dialog, wherever the dialog stands, and never the page behind it', () => {
    const dialog = new El('div', { attrs: { role: 'dialog' }, rect: { left: 560, top: 100, width: 400, height: 500 } }, [new El('h1', { text: 'Followers' }), list({ left: 560, top: 160, width: 400, height: 440 })])
    expect(point([feed(), dialog])).toEqual({ ok: true, x: 760, y: 380 })
  })

  it('is the tallest scrolling box of the dialog (the list, not a row of suggestions), cut to what the window shows of it', () => {
    const dialog = new El('div', { attrs: { 'aria-modal': 'true' }, rect: { left: 300, top: 200, width: 400, height: 700 } }, [
      list({ left: 300, top: 200, width: 400, height: 60 }),
      list({ left: 300, top: 260, width: 400, height: 640 })
    ])
    // The list runs from 260 to 900 and the window ends at 700: the wheel is turned over the part that is on the screen.
    expect(point([feed(), dialog])).toEqual({ ok: true, x: 500, y: 480 })
  })

  it('is none when no dialog is open, when the dialog is not drawn, and when nothing scrolls in it: the page is scrolled as ever', () => {
    expect(point([feed()])).toEqual({ ok: false })
    expect(point([feed(), new El('div', { attrs: { role: 'dialog' }, hidden: true }, [list({ left: 300, top: 200, width: 400, height: 400 })])])).toEqual({ ok: false })
    const short = new El('div', { attrs: { role: 'dialog' }, rect: { left: 300, top: 200, width: 400, height: 400 } }, [list({ left: 300, top: 200, width: 400, height: 400 }, { scrollHeight: 400 }), list({ left: 300, top: 200, width: 400, height: 400 }, { overflowY: 'hidden' })])
    expect(point([feed(), short])).toEqual({ ok: false })
  })

  it('only reads', () => {
    expect(dialogScrollPointScript()).not.toMatch(/scrollTo|scrollBy|scrollTop\s*=|scrollIntoView|\.click\(|dispatchEvent|setAttribute/)
  })
})
