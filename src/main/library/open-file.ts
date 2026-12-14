/**
 * Opens a file from his library when he clicks it. A PDF opens in its app (Preview). A code or text
 * file is only shown in Finder: opening a .py in its app may *run* it (Python Launcher), and a
 * notebook often has no app at all.
 */
import { isTextFile } from '../../core/library/text-files'

export async function openLibraryFile(
  path: string,
  shell: { openPath(path: string): Promise<string>; showItemInFolder(path: string): void }
): Promise<void> {
  if (isTextFile(path)) {
    shell.showItemInFolder(path)
    return
  }
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
}
