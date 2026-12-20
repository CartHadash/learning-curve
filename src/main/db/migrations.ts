import type { Db } from './connection'
import { emptyProfile } from '../../core/profile/profile'

/**
 * Numbered schema changes. Each runs once, in order, inside a transaction.
 * Never edit a migration that has shipped: add a new one instead.
 */
const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE sessions (
        id             TEXT PRIMARY KEY,
        title          TEXT NOT NULL,
        goal           TEXT NOT NULL,
        phase          TEXT NOT NULL,
        sdk_session_id TEXT,
        probe          TEXT,
        plan           TEXT,
        current_node   TEXT,
        model          TEXT NOT NULL,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE TABLE messages (
        id         TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        seq        INTEGER NOT NULL,
        role       TEXT NOT NULL,
        markdown   TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (session_id, seq)
      );
      CREATE TABLE checks (
        id             TEXT PRIMARY KEY,
        session_id     TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        message_seq    INTEGER NOT NULL,
        kind           TEXT NOT NULL,
        prompt         TEXT NOT NULL,
        options        TEXT,
        correct_index  INTEGER,
        expected_latex TEXT,
        sig_figs       INTEGER,
        explanation    TEXT,
        answer         TEXT,
        verdict        TEXT,
        created_at     TEXT NOT NULL,
        answered_at    TEXT
      );
      CREATE INDEX checks_by_session ON checks(session_id, created_at);
      CREATE TABLE turn_state (
        session_id       TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
        status           TEXT NOT NULL,
        error            TEXT,
        pending_check_id TEXT
      );
      CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `
  },
  {
    // The input of the most recent turn, so Retry can re-run exactly the same turn.
    version: 2,
    sql: `ALTER TABLE turn_state ADD COLUMN last_input TEXT;`
  },
  {
    // Where the lesson stood before the running turn, so a turn cut off by quitting can be undone.
    version: 3,
    sql: `ALTER TABLE turn_state ADD COLUMN checkpoint TEXT;`
  },
  {
    // Predict-then-check: what a check is for, and which plan node it belongs to.
    version: 4,
    sql: `ALTER TABLE checks ADD COLUMN purpose TEXT;
          ALTER TABLE checks ADD COLUMN node_id TEXT;`
  },
  {
    // Side questions about a selected passage, and whether the teacher has been told about them.
    version: 5,
    sql: `
      CREATE TABLE side_threads (
        id         TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        anchor_seq INTEGER NOT NULL,
        quote      TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE side_exchanges (
        id         TEXT PRIMARY KEY,
        thread_id  TEXT NOT NULL REFERENCES side_threads(id) ON DELETE CASCADE,
        seq        INTEGER NOT NULL,
        question   TEXT NOT NULL,
        answer     TEXT NOT NULL DEFAULT '',
        status     TEXT NOT NULL,
        delivered  INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE (thread_id, seq)
      );
    `
  },
  {
    // Interactive demos built in the background and shown under the teacher's text.
    version: 6,
    sql: `
      CREATE TABLE demos (
        id          TEXT PRIMARY KEY,
        session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        message_seq INTEGER NOT NULL,
        title       TEXT NOT NULL,
        brief       TEXT NOT NULL,
        html        TEXT,
        status      TEXT NOT NULL,
        error       TEXT,
        created_at  TEXT NOT NULL
      );
    `
  },
  {
    // The library index: his PDFs and the text of every page, for full-text search (FTS5).
    version: 7,
    sql: `
      CREATE TABLE library_files (
        id         INTEGER PRIMARY KEY,
        folder     TEXT NOT NULL,
        path       TEXT NOT NULL UNIQUE,
        size       INTEGER NOT NULL,
        mtime_ms   INTEGER NOT NULL,
        pages      INTEGER,
        status     TEXT NOT NULL,
        error      TEXT,
        indexed_at TEXT
      );
      CREATE VIRTUAL TABLE library_pages USING fts5(
        body,
        file_id UNINDEXED,
        page UNINDEXED,
        tokenize = 'porter unicode61 remove_diacritics 2'
      );
    `
  },
  {
    // Scanned pages waiting for (or done with) on-device text recognition, and chapter maps.
    // Files indexed before this are read once more, so they get both.
    version: 8,
    sql: `
      ALTER TABLE library_files ADD COLUMN outline TEXT;
      ALTER TABLE library_files ADD COLUMN outline_source TEXT;
      CREATE TABLE library_scans (
        file_id INTEGER NOT NULL,
        page    INTEGER NOT NULL,
        status  TEXT NOT NULL,
        PRIMARY KEY (file_id, page)
      );
      UPDATE library_files SET status = 'pending' WHERE status = 'indexed';
    `
  },
  {
    // Files attached to a lesson (searched first), and the library pages each teacher message
    // read or looked at (shown to him as page cards). Files attached from outside his library
    // folders are kept in library_files with folder ''.
    version: 9,
    sql: `
      CREATE TABLE session_sources (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        file_id    INTEGER NOT NULL,
        added_at   TEXT NOT NULL,
        PRIMARY KEY (session_id, file_id)
      );
      CREATE TABLE page_refs (
        id          INTEGER PRIMARY KEY,
        session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        message_seq INTEGER NOT NULL,
        file_id     INTEGER NOT NULL,
        page        INTEGER NOT NULL,
        kind        TEXT NOT NULL,
        UNIQUE (session_id, message_seq, file_id, page)
      );
    `
  },
  {
    // How hard Claude thinks per lesson; high matches what lessons did before it was a choice.
    version: 10,
    sql: `ALTER TABLE sessions ADD COLUMN effort TEXT NOT NULL DEFAULT 'high';`
  },
  {
    // The knowledge graph: propositions (with a word index), chains of them, where each came
    // from, ideas he deleted (so they aren't extracted again), and one row per extraction run.
    version: 11,
    sql: `
      CREATE TABLE propositions (
        id         INTEGER PRIMARY KEY,
        text       TEXT NOT NULL,
        norm       TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE propositions_fts USING fts5(
        text,
        content = 'propositions',
        content_rowid = 'id',
        tokenize = 'porter unicode61 remove_diacritics 2'
      );
      CREATE TRIGGER propositions_ai AFTER INSERT ON propositions BEGIN
        INSERT INTO propositions_fts(rowid, text) VALUES (new.id, new.text);
      END;
      CREATE TRIGGER propositions_ad AFTER DELETE ON propositions BEGIN
        INSERT INTO propositions_fts(propositions_fts, rowid, text) VALUES ('delete', old.id, old.text);
      END;
      CREATE TRIGGER propositions_au AFTER UPDATE OF text ON propositions BEGIN
        INSERT INTO propositions_fts(propositions_fts, rowid, text) VALUES ('delete', old.id, old.text);
        INSERT INTO propositions_fts(rowid, text) VALUES (new.id, new.text);
      END;
      CREATE TABLE chains (
        id            INTEGER PRIMARY KEY,
        conclusion_id INTEGER NOT NULL REFERENCES propositions(id) ON DELETE CASCADE,
        note          TEXT,
        created_at    TEXT NOT NULL
      );
      CREATE TABLE chain_premises (
        chain_id       INTEGER NOT NULL REFERENCES chains(id) ON DELETE CASCADE,
        proposition_id INTEGER NOT NULL REFERENCES propositions(id) ON DELETE CASCADE,
        position       INTEGER NOT NULL,
        PRIMARY KEY (chain_id, position)
      );
      CREATE INDEX chain_premises_by_prop ON chain_premises(proposition_id);
      CREATE TABLE provenance (
        proposition_id INTEGER NOT NULL REFERENCES propositions(id) ON DELETE CASCADE,
        kind           TEXT NOT NULL,
        source_id      TEXT NOT NULL,
        added_at       TEXT NOT NULL,
        PRIMARY KEY (proposition_id, kind, source_id)
      );
      CREATE TABLE graph_tombstones (norm TEXT PRIMARY KEY);
      CREATE TABLE graph_runs (
        kind      TEXT NOT NULL,
        source_id TEXT NOT NULL,
        status    TEXT NOT NULL,
        added     INTEGER NOT NULL DEFAULT 0,
        reused    INTEGER NOT NULL DEFAULT 0,
        error     TEXT,
        ran_at    TEXT NOT NULL,
        PRIMARY KEY (kind, source_id)
      );
    `
  },
  {
    // How far into a lesson its last extraction reached (the last message seq), so a lesson
    // extracted while still open is extracted again once it has grown.
    version: 12,
    sql: `ALTER TABLE graph_runs ADD COLUMN upto INTEGER;`
  },
  {
    // Practice sessions: a kind and target ideas on sessions, and the problems posed in them.
    version: 13,
    sql: `
      ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'lesson';
      ALTER TABLE sessions ADD COLUMN targets TEXT;
      CREATE TABLE practice_problems (
        id             TEXT PRIMARY KEY,
        session_id     TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        seq            INTEGER NOT NULL,
        message_seq    INTEGER NOT NULL,
        mode           TEXT NOT NULL,
        kind           TEXT NOT NULL,
        prompt         TEXT NOT NULL,
        options        TEXT,
        correct_index  INTEGER,
        expected_latex TEXT,
        sig_figs       INTEGER,
        model_solution TEXT NOT NULL,
        target_ids     TEXT NOT NULL,
        retest_of      TEXT,
        hints          TEXT NOT NULL DEFAULT '[]',
        answer         TEXT,
        verdict        TEXT,
        first_break    TEXT,
        what_worked    TEXT,
        created_at     TEXT NOT NULL,
        ended_at       TEXT,
        UNIQUE (session_id, seq)
      );
    `
  },
  {
    // Exam papers: his past papers split into questions, papers written for him, his attempts.
    version: 14,
    sql: `
      CREATE TABLE past_papers (
        id                 INTEGER PRIMARY KEY,
        file_id            INTEGER NOT NULL,
        subject            TEXT NOT NULL,
        paper              TEXT NOT NULL,
        session            TEXT NOT NULL,
        markscheme_file_id INTEGER,
        status             TEXT NOT NULL DEFAULT 'pending',
        error              TEXT,
        created_at         TEXT NOT NULL,
        UNIQUE (file_id)
      );
      CREATE TABLE past_questions (
        id            INTEGER PRIMARY KEY,
        past_paper_id INTEGER NOT NULL REFERENCES past_papers(id) ON DELETE CASCADE,
        number        TEXT NOT NULL,
        page_from     INTEGER NOT NULL,
        page_to       INTEGER NOT NULL,
        topic         TEXT NOT NULL,
        command_terms TEXT NOT NULL DEFAULT '[]',
        marks         INTEGER NOT NULL,
        text          TEXT NOT NULL,
        parts         TEXT NOT NULL DEFAULT '[]',
        scheme_source TEXT,
        needs_check   INTEGER NOT NULL DEFAULT 0,
        done_at       TEXT,
        score         INTEGER
      );
      CREATE TABLE papers (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        description TEXT NOT NULL,
        subject     TEXT NOT NULL,
        paper       TEXT NOT NULL,
        topics      TEXT NOT NULL,
        minutes     INTEGER NOT NULL,
        calculator  INTEGER NOT NULL,
        mix         TEXT NOT NULL,
        model       TEXT NOT NULL,
        effort      TEXT NOT NULL,
        status      TEXT NOT NULL,
        error       TEXT,
        created_at  TEXT NOT NULL
      );
      CREATE TABLE paper_questions (
        id               TEXT PRIMARY KEY,
        paper_id         TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
        position         INTEGER NOT NULL,
        topic            TEXT NOT NULL,
        parts            TEXT NOT NULL,
        past_question_id INTEGER,
        source           TEXT
      );
      CREATE TABLE paper_attempts (
        id           TEXT PRIMARY KEY,
        paper_id     TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
        mode         TEXT NOT NULL,
        started_at   TEXT NOT NULL,
        seconds_used INTEGER NOT NULL DEFAULT 0,
        answers      TEXT NOT NULL DEFAULT '{}',
        photos       TEXT NOT NULL DEFAULT '{}',
        draft        TEXT,
        confirmed    TEXT,
        status       TEXT NOT NULL,
        error        TEXT
      );
    `
  },
  {
    // Subjects, topics, grade boundaries, topic tags, confirmed results and his tracker history.
    version: 15,
    sql: `
      CREATE TABLE subjects (
        id       TEXT PRIMARY KEY,
        name     TEXT NOT NULL,
        short    TEXT NOT NULL,
        level    TEXT NOT NULL,
        colour   TEXT NOT NULL,
        pdf_name TEXT,
        grading  TEXT NOT NULL,
        aliases  TEXT NOT NULL DEFAULT '[]',
        position INTEGER NOT NULL,
        draft    INTEGER NOT NULL DEFAULT 0,
        track    INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE topics (
        id         TEXT PRIMARY KEY,
        subject_id TEXT NOT NULL REFERENCES subjects(id),
        area       TEXT NOT NULL,
        area_name  TEXT NOT NULL,
        code       TEXT NOT NULL,
        name       TEXT NOT NULL,
        position   INTEGER NOT NULL,
        draft      INTEGER NOT NULL DEFAULT 0,
        edited     INTEGER NOT NULL DEFAULT 0,
        removed    INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE grade_boundaries (
        subject_id TEXT NOT NULL REFERENCES subjects(id),
        component  TEXT NOT NULL,
        max        REAL NOT NULL,
        bounds     TEXT NOT NULL,
        source     TEXT NOT NULL,
        timezone   INTEGER NOT NULL,
        PRIMARY KEY (subject_id, component)
      );
      CREATE TABLE session_topics (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        subject_id TEXT NOT NULL,
        topic_id   TEXT NOT NULL DEFAULT '',
        confirmed  INTEGER NOT NULL DEFAULT 0,
        by         TEXT NOT NULL,
        PRIMARY KEY (session_id, subject_id, topic_id)
      );
      CREATE TABLE results (
        id         INTEGER PRIMARY KEY,
        subject_id TEXT NOT NULL,
        source     TEXT NOT NULL,
        source_id  TEXT NOT NULL,
        name       TEXT NOT NULL,
        date       TEXT NOT NULL,
        got        REAL NOT NULL,
        max        REAL NOT NULL,
        t_allowed  INTEGER,
        t_used     INTEGER,
        calc       TEXT,
        timed      INTEGER,
        well       TEXT,
        improve    TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (source, source_id)
      );
      CREATE TABLE result_topics (
        result_id INTEGER NOT NULL REFERENCES results(id) ON DELETE CASCADE,
        topic_id  TEXT NOT NULL,
        got       REAL NOT NULL,
        max       REAL NOT NULL,
        PRIMARY KEY (result_id, topic_id)
      );
      CREATE TABLE topic_notes (
        topic_id   TEXT PRIMARY KEY,
        note       TEXT,
        may        TEXT,
        severity   INTEGER,
        suggestion TEXT
      );
      CREATE TABLE assessments (
        id         INTEGER PRIMARY KEY,
        source_id  TEXT NOT NULL UNIQUE,
        subject_id TEXT NOT NULL,
        name       TEXT NOT NULL,
        date       TEXT NOT NULL,
        kind       TEXT NOT NULL,
        papers     TEXT NOT NULL DEFAULT '{}',
        reported   TEXT,
        target     REAL,
        note       TEXT
      );
      ALTER TABLE past_papers ADD COLUMN subject_id TEXT;
      ALTER TABLE papers ADD COLUMN subject_id TEXT;
    `
  },
  {
    // The mistake journal (a pattern per part where marks were lost) and the topics he struggled
    // with on teacher-marked papers.
    version: 16,
    sql: `
      CREATE TABLE mistakes (
        id        INTEGER PRIMARY KEY,
        result_id INTEGER NOT NULL REFERENCES results(id) ON DELETE CASCADE,
        topic_id  TEXT,
        pattern   TEXT NOT NULL,
        lost      REAL NOT NULL,
        date      TEXT NOT NULL
      );
      CREATE INDEX mistakes_by_date ON mistakes(date);
      CREATE TABLE result_struggles (
        result_id INTEGER NOT NULL REFERENCES results(id) ON DELETE CASCADE,
        topic_id  TEXT NOT NULL,
        PRIMARY KEY (result_id, topic_id)
      );
    `
  },
  {
    // The inbox: new photos and PDFs from watched folders, grouped into items he acts on.
    version: 17,
    sql: `
      CREATE TABLE inbox_items (
        id         INTEGER PRIMARY KEY,
        folder     TEXT NOT NULL,
        kind       TEXT NOT NULL,
        subject_id TEXT,
        status     TEXT NOT NULL DEFAULT 'new',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE inbox_files (
        item_id  INTEGER NOT NULL REFERENCES inbox_items(id) ON DELETE CASCADE,
        path     TEXT NOT NULL,
        upload   TEXT,
        added_at INTEGER NOT NULL
      );
      CREATE INDEX inbox_files_by_item ON inbox_files(item_id, added_at);
      CREATE TABLE inbox_seen (path TEXT PRIMARY KEY);
    `
  },
  {
    // A note on an inbox item (a Telegram caption).
    version: 18,
    sql: `ALTER TABLE inbox_items ADD COLUMN note TEXT;`
  },
  {
    // Deadlines he adds himself, listed beside Toddle's (final-version design §5.5).
    version: 19,
    sql: `
      CREATE TABLE deadlines (
        id         INTEGER PRIMARY KEY,
        title      TEXT NOT NULL,
        due        TEXT NOT NULL,
        subject_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `
  },
  {
    // When each idea comes back for review, and which practice sessions are reviews
    // (final-version design §8).
    version: 20,
    sql: `
      CREATE TABLE idea_reviews (
        proposition_id INTEGER PRIMARY KEY REFERENCES propositions(id) ON DELETE CASCADE,
        interval_days  INTEGER NOT NULL,
        due            TEXT NOT NULL,
        last_reviewed  TEXT,
        last_verdict   TEXT
      );
      ALTER TABLE sessions ADD COLUMN review INTEGER NOT NULL DEFAULT 0;
    `
  },
  {
    // Code checks and problems: their language, starter code and practice database (code editor
    // design, 2026-12-02). Only adds columns, so every lesson so far is kept as it is.
    version: 21,
    sql: `
      ALTER TABLE checks ADD COLUMN code_spec TEXT;
      ALTER TABLE practice_problems ADD COLUMN code_spec TEXT;
    `
  },
  {
    // Study tools (design 2026-12-02): short names, teaching style, compacted notes, context fill
    // and summary sheets. Only adds, so every lesson so far is kept as it is.
    version: 22,
    sql: `
      ALTER TABLE sessions ADD COLUMN short_title TEXT;
      ALTER TABLE sessions ADD COLUMN style TEXT;
      ALTER TABLE sessions ADD COLUMN notes TEXT;
      ALTER TABLE sessions ADD COLUMN notes_seq INTEGER;
      ALTER TABLE sessions ADD COLUMN context_tokens INTEGER;
      ALTER TABLE sessions ADD COLUMN context_window INTEGER;
      CREATE TABLE lesson_sheets (
        session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
        markdown TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `
  },
  {
    // The knowledge graph as concepts (design 2026-12-02): areas Claude names (colour and cloud),
    // a tag and one example on each idea, and suggested next ideas. Only adds.
    version: 23,
    sql: `
      CREATE TABLE areas (
        id         INTEGER PRIMARY KEY,
        name       TEXT NOT NULL,
        name_key   TEXT NOT NULL UNIQUE,
        colour     INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      ALTER TABLE propositions ADD COLUMN example TEXT;
      ALTER TABLE propositions ADD COLUMN area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL;
      ALTER TABLE propositions ADD COLUMN tag TEXT;
      CREATE TABLE next_ideas (
        id          INTEGER PRIMARY KEY,
        text        TEXT NOT NULL,
        norm        TEXT NOT NULL UNIQUE,
        area_id     INTEGER REFERENCES areas(id) ON DELETE SET NULL,
        tag         TEXT,
        after       TEXT NOT NULL DEFAULT '[]',
        source_kind TEXT,
        source_id   TEXT,
        created_at  TEXT NOT NULL,
        dismissed   INTEGER NOT NULL DEFAULT 0
      );
    `
  },
  {
    // Archived chats (small fixes 2026-12-03): they leave the sidebar's dated groups but keep
    // their history. Only adds, so every lesson so far is kept as it is.
    version: 24,
    sql: `ALTER TABLE sessions ADD COLUMN archived_at TEXT;`
  },
  {
    // Ideas get short names (graph conciseness 2026-12-03): a heading for the map and the panel.
    // Only adds; existing ideas are named once by a backfill.
    version: 25,
    sql: `
      ALTER TABLE propositions ADD COLUMN name TEXT;
      ALTER TABLE next_ideas ADD COLUMN name TEXT;
    `
  },
  {
    // Leftovers (2026-12-03): naming offers each idea once, so a refused name isn't asked forever.
    version: 26,
    sql: `
      ALTER TABLE propositions ADD COLUMN name_tried_at TEXT;
      ALTER TABLE next_ideas ADD COLUMN name_tried_at TEXT;
    `
  },
  {
    // Tutor personas (design 2026-12-03): each lesson's persona. Every lesson so far keeps
    // teaching as it did (Socratic or Guided), whatever his default later becomes, and his last
    // start-screen choice of Socratic becomes his default. The old style column stays.
    version: 27,
    sql: `
      ALTER TABLE sessions ADD COLUMN persona TEXT;
      UPDATE sessions SET persona = CASE WHEN style = 'socratic' THEN 'socratic' ELSE 'guided' END;
      INSERT INTO settings (key, value)
        SELECT 'persona_default', 'socratic' FROM settings
        WHERE key = 'lesson_defaults' AND json_valid(value)
          AND json_extract(value, '$.style') = 'socratic'
        ON CONFLICT(key) DO NOTHING;
    `
  },
  {
    // First-run setup (design 2026-12-04): a one-row learner profile, and a flag on subjects he
    // later removes. A database that already has lessons, deadlines or edited topics is an
    // existing install, so it is marked as one (IB) and never shown the setup.
    version: 28,
    sql: `
      CREATE TABLE profile (
        id         INTEGER PRIMARY KEY CHECK (id = 1),
        origin     TEXT NOT NULL,
        data       TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      ALTER TABLE subjects ADD COLUMN removed INTEGER NOT NULL DEFAULT 0;
      INSERT INTO profile (id, origin, data, updated_at)
        SELECT 1, 'existing', '${JSON.stringify({ ...emptyProfile(), programme: 'IB Diploma', programmeKind: 'ib' })}', datetime('now')
        WHERE EXISTS (SELECT 1 FROM sessions)
           OR EXISTS (SELECT 1 FROM deadlines)
           OR EXISTS (SELECT 1 FROM topics WHERE edited = 1 OR removed = 1);
    `
  },
  {
    // Subjects he (or the setup) creates are marked, so a catalogue seed never retires them.
    version: 29,
    sql: `ALTER TABLE subjects ADD COLUMN custom INTEGER NOT NULL DEFAULT 0;`
  },
  {
    // Why a turn failed, as a code (setup's conversation names a sign-in or plan problem).
    version: 30,
    sql: `ALTER TABLE turn_state ADD COLUMN error_code TEXT;`
  },
  {
    // Numbers about every Claude run, setup step and feature (first-run setup design §7).
    version: 31,
    sql: `
      CREATE TABLE usage_calls (
        id INTEGER PRIMARY KEY, at TEXT NOT NULL, job TEXT NOT NULL, model TEXT, effort TEXT,
        input INTEGER, cache_read INTEGER, cache_write INTEGER, output INTEGER,
        ms INTEGER NOT NULL, error TEXT, week_before REAL, week_after REAL, lesson TEXT
      );
      CREATE INDEX usage_calls_at ON usage_calls(at);
      CREATE TABLE usage_events (id INTEGER PRIMARY KEY, at TEXT NOT NULL, name TEXT NOT NULL);
      CREATE TABLE usage_counters (name TEXT PRIMARY KEY, count INTEGER NOT NULL);
    `
  },
  {
    // A Technology topic joined the start screen's questions (2026-12-05). A saved list with all
    // twelve earlier topics meant "every topic", so it becomes that, and Technology shows too.
    version: 32,
    sql: `
      DELETE FROM settings
       WHERE key = 'home_notes_topics'
         AND CASE WHEN json_valid(settings.value) THEN
               (SELECT count(DISTINCT j.value) FROM json_each(settings.value) AS j
                 WHERE j.value IN ('maths', 'physics', 'chemistry', 'biology', 'history',
                   'languages', 'computing', 'economics', 'geography', 'art', 'music',
                   'philosophy'))
             ELSE 0 END = 12;
    `
  },
  {
    // Flashcards (feedback round design §7.2): each idea's question, written once by the model
    // and offered once (cue_tried_at). New wording of an idea makes its old question stale, so
    // the trigger clears both; only adds.
    version: 33,
    sql: `
      ALTER TABLE propositions ADD COLUMN cue TEXT;
      ALTER TABLE propositions ADD COLUMN cue_tried_at TEXT;
      CREATE TRIGGER propositions_cue_stale AFTER UPDATE OF text ON propositions
        WHEN old.text IS NOT new.text
      BEGIN
        UPDATE propositions SET cue = NULL, cue_tried_at = NULL WHERE id = new.id;
      END;
    `
  },
  {
    // Visual skills (2026-12-10): how a visual was asked for, the plan step it was made for, the
    // message it was shown under, and his answers inside it (written from Build B).
    version: 34,
    sql: `
      ALTER TABLE demos ADD COLUMN skill TEXT;
      ALTER TABLE demos ADD COLUMN facts TEXT;
      ALTER TABLE demos ADD COLUMN answers TEXT;
      ALTER TABLE demos ADD COLUMN node_id TEXT;
      ALTER TABLE demos ADD COLUMN shown_seq INTEGER;
    `
  },
  {
    // Sittings (before batch 10, run 3): seconds studied on each day of his calendar, counted by
    // the study clock. Days before this have no row; their answers stay where they were.
    version: 35,
    sql: `
      CREATE TABLE IF NOT EXISTS study_time (
        day TEXT PRIMARY KEY,
        seconds INTEGER NOT NULL DEFAULT 0
      );
    `
  },
  {
    // Fix round 2026-12-13: seconds studied in each lesson, so the lesson's clock shows its own
    // time and goes on from there when the lesson is opened again. Lessons before this start at 0.
    version: 36,
    sql: `
      ALTER TABLE sessions ADD COLUMN study_seconds INTEGER NOT NULL DEFAULT 0;
    `
  },
  {
    // File pipeline 2026-12-14: one stored job per library file (its stage, so a quit resumes),
    // and question banks beside past papers: each question keeps its source key, session, level,
    // markscheme pages and how often papers have used it. Old rows read as papers with no uses.
    version: 37,
    sql: `
      CREATE TABLE file_jobs (
        file_id        INTEGER PRIMARY KEY REFERENCES library_files(id) ON DELETE CASCADE,
        subject_id     TEXT,
        kind           TEXT NOT NULL,
        kind_chosen    INTEGER NOT NULL DEFAULT 0,
        stage          TEXT NOT NULL,
        done           INTEGER NOT NULL DEFAULT 0,
        total          INTEGER NOT NULL DEFAULT 0,
        error          TEXT,
        scheme_file_id INTEGER,
        past_paper_id  INTEGER,
        unsplit_pages  TEXT NOT NULL DEFAULT '[]',
        unlabelled     INTEGER NOT NULL DEFAULT 0,
        estimate       TEXT,
        updated_at     TEXT NOT NULL
      );
      ALTER TABLE past_papers ADD COLUMN kind TEXT NOT NULL DEFAULT 'paper';
      ALTER TABLE past_questions ADD COLUMN source_key TEXT;
      ALTER TABLE past_questions ADD COLUMN session TEXT;
      ALTER TABLE past_questions ADD COLUMN level TEXT;
      ALTER TABLE past_questions ADD COLUMN scheme_pages TEXT;
      ALTER TABLE past_questions ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE past_questions ADD COLUMN last_used_at TEXT;
    `
  },
  {
    // Real questions in papers 2026-12-14: a past question's parts retyped once (null until a
    // paper first uses it), how he wants it shown (text, picture, or null for the automatic
    // choice), whether it has a figure, and where its picture is cut from its pages.
    version: 38,
    sql: `
      ALTER TABLE past_questions ADD COLUMN retype TEXT;
      ALTER TABLE past_questions ADD COLUMN show_as TEXT;
      ALTER TABLE past_questions ADD COLUMN has_figure INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE past_questions ADD COLUMN crop TEXT;
    `
  },
  {
    // Mistake log 2026-12-14: slips the tutor reports itself (note_slip) and replies he marks as
    // wrong, kept only on this Mac. A slip outlives its lesson (the lesson's name then reads as gone).
    version: 39,
    sql: `
      CREATE TABLE slips (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        at            TEXT NOT NULL,
        source        TEXT NOT NULL,
        kind          TEXT NOT NULL,
        what          TEXT NOT NULL,
        fix           TEXT,
        session_id    TEXT REFERENCES sessions(id) ON DELETE SET NULL,
        step_id       TEXT,
        model         TEXT,
        provider      TEXT,
        reply_excerpt TEXT,
        message_id    TEXT
      );
      CREATE INDEX slips_message ON slips(message_id);
    `
  },
  {
    // Question history import 2026-12-15: each history row that added a use, by its key, so
    // importing the same file again does not count those uses twice.
    version: 40,
    sql: `
      CREATE TABLE history_imports (
        key         TEXT PRIMARY KEY,
        question_id INTEGER NOT NULL REFERENCES past_questions(id) ON DELETE CASCADE,
        imported_at TEXT NOT NULL
      );
    `
  },
  {
    // Apple's on-device model 2026-12-15: which model gave a file's topics, shown on its row.
    version: 41,
    sql: `
      ALTER TABLE file_jobs ADD COLUMN labelled_by TEXT;
    `
  },
  {
    // File pipeline run 5 (2026-12-15): notes, slides and photos split into sections with topics,
    // for the tutor's find_sections. A section is a page range of a library file.
    version: 42,
    sql: `
      CREATE TABLE file_sections (
        id         INTEGER PRIMARY KEY,
        file_id    INTEGER NOT NULL REFERENCES library_files(id) ON DELETE CASCADE,
        subject_id TEXT,
        ord        INTEGER NOT NULL,
        title      TEXT NOT NULL,
        from_page  INTEGER NOT NULL,
        to_page    INTEGER NOT NULL,
        topic      TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX file_sections_file ON file_sections(file_id, ord);
      CREATE INDEX file_sections_subject ON file_sections(subject_id, topic);
    `
  },
  {
    // Sittings, the rest (2026-12-15): whether he started the lesson from his own words (the box
    // or a floating idea), and the tutor's suggestion of a better style while the plan waits.
    version: 43,
    sql: `
      ALTER TABLE sessions ADD COLUMN own_start INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE sessions ADD COLUMN style_tip TEXT;
    `
  },
  {
    // Generated papers: a paper's scope, marks he types himself, his photographed answers as
    // read (checked by him before marking), and his corrections to readings, kept on his Mac.
    version: 44,
    sql: `
      ALTER TABLE papers ADD COLUMN scope TEXT NOT NULL DEFAULT 'full';
      ALTER TABLE paper_attempts ADD COLUMN self_marks TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE paper_attempts ADD COLUMN reading TEXT;
      CREATE TABLE reading_corrections (
        id         INTEGER PRIMARY KEY,
        subject    TEXT NOT NULL,
        read_as    TEXT NOT NULL,
        corrected  TEXT NOT NULL,
        reported   INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
    `
  },
  {
    // Picture slides (2026-12-15): how each page of a picture-heavy file was read, so a page is
    // recognised (and sent to the vision model) once only. The text itself is in library_pages.
    version: 45,
    sql: `
      CREATE TABLE page_reads (
        file_id INTEGER NOT NULL REFERENCES library_files(id) ON DELETE CASCADE,
        page    INTEGER NOT NULL,
        status  TEXT NOT NULL,
        PRIMARY KEY (file_id, page)
      );
    `
  },
  {
    // Token fix round 2 (2026-12-15): how full the context was at a lesson conversation's first
    // call (instructions, tools, first message), so compaction counts only what the lesson adds.
    version: 46,
    sql: `
      ALTER TABLE sessions ADD COLUMN context_base INTEGER;
    `
  },
  {
    // More code languages (2026-12-15): the programming language a lesson teaches, from its plan,
    // so every code box in it opens in that language.
    version: 47,
    sql: `
      ALTER TABLE sessions ADD COLUMN code_language TEXT;
    `
  },
  {
    // The tutor may overrule a wrong automatic mark (2026-12-18): the mark before and its reason,
    // as JSON ({ from, reason, at }); null on a check nobody re-marked.
    version: 48,
    sql: `
      ALTER TABLE checks ADD COLUMN regrade TEXT;
    `
  },
  {
    // Projects (v0.3.0): a lesson can be a project the learner builds. The flag, the scope of a
    // code project (JSON), the agreed "done" card (JSON) and whether the programming suggestion
    // was made. A project's files and its input/output tests belong to a lesson or to a practice
    // working on a copy; both are sessions, so they go with the session.
    version: 49,
    sql: `
      ALTER TABLE sessions ADD COLUMN is_project INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE sessions ADD COLUMN scope TEXT;
      ALTER TABLE sessions ADD COLUMN done_card TEXT;
      ALTER TABLE sessions ADD COLUMN project_offer TEXT NOT NULL DEFAULT 'none';
      CREATE TABLE project_files (
        owner_kind TEXT NOT NULL CHECK (owner_kind IN ('lesson', 'practice')),
        owner_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        path       TEXT NOT NULL,
        content    TEXT NOT NULL,
        given      INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_kind, owner_id, path)
      );
      CREATE TABLE project_tests (
        id         INTEGER PRIMARY KEY,
        owner_kind TEXT NOT NULL CHECK (owner_kind IN ('lesson', 'practice')),
        owner_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        name       TEXT NOT NULL,
        input      TEXT NOT NULL,
        expected   TEXT NOT NULL,
        match      TEXT NOT NULL CHECK (match IN ('exact', 'contains')),
        source     TEXT NOT NULL CHECK (source IN ('tutor', 'student'))
      );
      CREATE INDEX project_tests_owner ON project_tests (owner_kind, owner_id);
    `
  }
]

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version

export class NewerDatabaseError extends Error {
  constructor(found: number) {
    super(
      `This database was written by a newer version of Learning Curve (schema ${found}, this app knows up to ${SCHEMA_VERSION}). Update the app instead of opening it with this one.`
    )
    this.name = 'NewerDatabaseError'
  }
}

/** Brings the database up to SCHEMA_VERSION. Safe to call on every start. */
export function migrate(db: Db): void {
  db.exec('CREATE TABLE IF NOT EXISTS meta (schema_version INTEGER NOT NULL)')
  let row = db.prepare('SELECT schema_version AS v FROM meta').get() as { v: number } | undefined
  if (!row) {
    db.prepare('INSERT INTO meta (schema_version) VALUES (0)').run()
    row = { v: 0 }
  }
  if (row.v > SCHEMA_VERSION) throw new NewerDatabaseError(row.v)

  for (const m of MIGRATIONS) {
    if (m.version <= row.v) continue
    db.exec('BEGIN')
    try {
      db.exec(m.sql)
      db.prepare('UPDATE meta SET schema_version = ?').run(m.version)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
}
