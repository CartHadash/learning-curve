import { describe, expect, it, vi, type Mock } from 'vitest'
import { openLibraryFile } from '../../src/main/library/open-file'

describe('openLibraryFile', () => {
  const shell = (): {
    openPath: Mock<(path: string) => Promise<string>>
    showItemInFolder: Mock<(path: string) => void>
  } => ({
    openPath: vi.fn(async () => ''),
    showItemInFolder: vi.fn(() => undefined)
  })

  it('opens a PDF in its app', async () => {
    const sh = shell()
    await openLibraryFile('/lib/book.pdf', sh)
    expect(sh.openPath).toHaveBeenCalledWith('/lib/book.pdf')
  })

  it('never opens a code file in its app, where Python Launcher would run it: shows it in Finder', async () => {
    const sh = shell()
    await openLibraryFile('/IA/main.py', sh)
    await openLibraryFile('/IA/week3.ipynb', sh)
    expect(sh.openPath).not.toHaveBeenCalled()
    expect(sh.showItemInFolder).toHaveBeenCalledWith('/IA/main.py')
    expect(sh.showItemInFolder).toHaveBeenCalledWith('/IA/week3.ipynb')
  })

  it('says why when a PDF will not open', async () => {
    const sh = shell()
    sh.openPath.mockResolvedValue('No application knows how to open this file.')
    await expect(openLibraryFile('/lib/book.pdf', sh)).rejects.toThrow(/No application/)
  })
})
