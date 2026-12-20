import type { Db } from '../../src/main/db/connection'

/** Undoes version 49 (projects: the flag, scope, done card and offer, and the two tables). */
export function undo49(db: Db): void {
  db.exec(`
    DROP TABLE project_tests;
    DROP TABLE project_files;
    ALTER TABLE sessions DROP COLUMN project_offer;
    ALTER TABLE sessions DROP COLUMN done_card;
    ALTER TABLE sessions DROP COLUMN scope;
    ALTER TABLE sessions DROP COLUMN is_project;
  `)
}
