// The export of a campaign becomes a file only through the Save dialog (REQ-037): Electron's dialog is a stand-in here, the file is a real one.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

const showSaveDialog = vi.fn()
vi.mock('electron', () => ({ app: { getPath: () => '/downloads' }, BrowserWindow: { getFocusedWindow: () => null }, dialog: { showSaveDialog }, shell: {}, nativeImage: {} }))
const { ElectronMediaTools } = await import('./media-tools')

it('asks for a Markdown file, writes nothing when the choice is called off, and writes just the chosen file', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ppd-export-')), source = { bytes: Buffer.from('# Campaign\n') }, tools = new ElectronMediaTools()
  showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath: join(folder, 'campaign.md') })
  expect(await tools.save(source, 'campaign.md')).toBeNull()
  expect(readdirSync(folder)).toEqual([])
  expect(showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '/downloads/campaign.md', filters: [{ name: 'Markdown', extensions: ['md'] }] }))
  showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: join(folder, 'chosen.md') })
  expect(await tools.save(source, 'campaign.md')).toBe(join(folder, 'chosen.md'))
  expect(readdirSync(folder)).toEqual(['chosen.md'])
  expect(readFileSync(join(folder, 'chosen.md'), 'utf8')).toBe('# Campaign\n')
})
