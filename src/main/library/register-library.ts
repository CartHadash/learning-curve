/**
 * The library index and its service. The index reads his PDFs politely: it rests when the battery
 * is nearly flat, in Low Power Mode, or when the Mac runs hot.
 */
import { powerMonitor } from 'electron'
import type { LibraryRepo } from '../db/library-repo'
import type { TurnUpdate } from '../../shared/ipc'
import { LibraryIndexer } from './indexer'
import { PowerWatch } from './power-watch'
import { LibraryService } from './library-service'
import type { SourceText } from './source-text'
import { scanFolder } from './scan-folder'

export function registerLibrary(deps: {
  repo: LibraryRepo
  sourceText: SourceText
  emit: (u: TurnUpdate) => void
}): { indexer: LibraryIndexer; libraryService: LibraryService } {
  const { repo: libraryRepo, sourceText, emit } = deps
  let thermal = 'nominal'
  powerMonitor.on('thermal-state-change', (e) => (thermal = e.state))
  const power = new PowerWatch({
    onBattery: () => powerMonitor.isOnBatteryPower(),
    thermal: () => thermal
  })
  const indexer = new LibraryIndexer({
    repo: libraryRepo,
    pdf: sourceText,
    scan: scanFolder,
    power,
    emit: (s) => emit({ sessionId: '', kind: 'library', data: s })
  })
  powerMonitor.on('on-ac', () => indexer.start())
  const libraryService = new LibraryService(libraryRepo, indexer)
  setTimeout(() => indexer.start(), 15_000) // after launch has settled
  return { indexer, libraryService }
}
