/** The Library screen's operations: what to show, and adding or removing a folder. */
import type { LibraryRepo } from '../db/library-repo'
import type { LibraryIndexer } from './indexer'
import type { LibraryView } from '../../shared/ipc'
import { tMain } from '../language/i18n'

export class LibraryService {
  constructor(
    private readonly repo: LibraryRepo,
    private readonly indexer: LibraryIndexer
  ) {}

  view(): LibraryView {
    return {
      folders: this.repo.folderSummary(),
      status: this.indexer.status(),
      errors: this.repo.errorFiles(50)
    }
  }

  addFolder(folder: string): LibraryView {
    const folders = this.repo.getFolders()
    // A folder inside one already in the library (or containing one) would be read twice.
    const overlaps = folders.some(
      (f) => folder.startsWith(`${f}/`) || f.startsWith(`${folder}/`) || f === folder
    )
    if (overlaps) throw new Error(tMain('main.data.library.folder_overlaps'))
    this.repo.setFolders([...folders, folder])
    this.indexer.start()
    return this.view()
  }

  readNow(): LibraryView {
    this.indexer.readNow()
    return this.view()
  }

  stopReading(): LibraryView {
    this.indexer.stopReading()
    return this.view()
  }

  removeFolder(folder: string): LibraryView {
    this.repo.setFolders(this.repo.getFolders().filter((f) => f !== folder))
    this.indexer.start() // the next pass removes its files from the index
    return this.view()
  }
}
