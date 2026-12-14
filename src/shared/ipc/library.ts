/** IPC channels for the Library of his files. Combined into IpcContract in ../ipc.ts. */

import type { LibraryView } from '../ipc'

export interface LibraryChannels {
  /** Opens one of his library files in Preview. */
  'library:open-file': { req: { fileId: number }; res: void }
  'library:get': { req: void; res: LibraryView }
  'library:add-folder': { req: void; res: LibraryView }
  'library:remove-folder': { req: { folder: string }; res: LibraryView }
  'library:read-now': { req: void; res: LibraryView }
  'library:stop-reading': { req: void; res: LibraryView }
}
