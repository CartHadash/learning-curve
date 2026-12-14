/** Prints our own paper HTML to a PDF file with a hidden window (no extra dependency). */
import { BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { markHidden } from '../app/windows'

export async function printHtmlToPdf(html: string, outPath: string): Promise<string> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true }
  })
  markHidden(win)
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, pdf)
    return outPath
  } finally {
    win.destroy()
  }
}
