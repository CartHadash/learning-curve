# How Learning Curve is built

Learning Curve is an Electron app: a desktop program made of a web page (the window) and a
Node.js program behind it (the main process). The code is split into four layers, and each one
may only do certain things.

## The four layers

| Layer    | Folder          | What it does                                                                                          | What it may not do                                 |
| -------- | --------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| core     | `src/core/`     | The app's rules as plain TypeScript: how a plan is shaped, when a card is due, how a paper is marked. | Touch Electron, React, files or the network.       |
| main     | `src/main/`     | The main process. Owns the database (SQLite), the files on disk and every call to an AI model.        | Draw anything on screen.                           |
| preload  | `src/preload/`  | A small bridge that gives the window one object, `window.lc`.                                         | Anything else.                                     |
| renderer | `src/renderer/` | The window: React screens and their styles.                                                           | Use Node, the database, files or a model directly. |

`src/shared/` holds what both sides need to agree on: the IPC contract, the dictionaries
(`locales/`) and the look settings.

**Why the split.** The window shows text that comes from an AI model and from the learner's own
files. If that page could reach Node, one bad piece of text could read or delete files. So the
window runs sandboxed with no Node at all, and it can only ask the main process for things
through a fixed list of named requests. Keeping the rules in `core` with no Electron also means
they can be unit-tested quickly.

## The typed IPC contract

IPC (inter-process communication) is how the window talks to the main process. Every request
has a name, called a channel, such as `sessions:list` or `graph:idea`.

- `src/shared/ipc.ts` is the public entry. `IpcContract` lists every channel with the type of
  what is sent (`req`) and what comes back (`res`). It is built from one map per feature in
  `src/shared/ipc/` (`lesson.ts`, `graph.ts`, `papers.ts`, …).
- `CHANNELS` is the allow-list. The preload refuses any channel that is not on it.
- In main, each feature registers its handlers in `<feature>/<feature>-ipc.ts` (for example
  `src/main/graph/graph-ipc.ts`). A handler checks what it was sent before using it.
- The window calls `window.lc.invoke('graph:idea', { id })`, and TypeScript knows the answer's
  type. Live updates (a lesson's text as it streams in) travel the other way as `turn:update`
  events.

## Repos: the database layer

Each table group has a repo (repository) class in `src/main/db/`, such as `SessionsRepo`,
`GraphRepo` or `PapersRepo`. A repo is the only code that writes SQL for its tables. The rest of
main asks the repo instead. `migrations.ts` upgrades the database one numbered step at a time.

## Swappable backends

- **ModelBackend** (`src/main/engine/model-backend.ts`) is the one place that knows how a model
  is reached. Every job (a lesson turn, marking a paper, naming an idea) calls `runTurn` on a
  ModelBackend. The app's backend is the `ProviderRouter` (`src/main/ai/`), which sends each run
  to Claude through the Agent SDK, to ChatGPT through Codex, or to another provider with a key.
  It is wrapped so that each run answers in the app's language and is logged as numbers only.
- **The labeller slot** (`src/main/pipeline/labeller.ts`) gives each question its syllabus topic.
  Today one labeller fills it (the paid model through the chosen backend); an on-device model can
  fill the same slot later without changing the pipeline.

## The file pipeline

When the learner adds a file (a question pack or a past paper), `src/main/pipeline/` prepares it
once, in the background: **read** (text from the PDF, through the Swift helper in
`native/pdftext`) → **pictures** (a picture-heavy PDF is read again from its pictures: Mac text
recognition on every page, and a cheap vision model for pages with maths or a graph, each page
once; `main/pipeline/picture-reader.ts`, rules in `core/library/pictures.ts`) → **kind** (what sort of file it is) → **split** (into single questions) →
**label** (each question's topic: Apple's on-device model through `native/label` when Apple
Intelligence is on, the paid model otherwise) → **done**. Each job's stage is saved before it starts, so a
file half-way through when the app quits carries on at the next start. The rules for each stage
live in `src/core/pipeline/`.

## The features

```mermaid
flowchart LR
  subgraph learn["Learning and practice"]
    lesson["main/lesson<br/>main/engine (turn runner, prompts, tools)"]
    practice["core/practice<br/>renderer/practice"]
    code["main/code<br/>core/plot, core/math"]
    dictation["main/dictation<br/>native/dictate"]
  end
  subgraph plan["Planning and papers"]
    papers["main/papers<br/>core/papers, core/marks"]
    pipeline["main/pipeline<br/>core/pipeline"]
    today["main/today<br/>main/inbox, main/telegram, main/brief"]
    subjects["main/subjects<br/>core/subjects"]
  end
  subgraph memory["Learning memory"]
    graph["main/graph<br/>core/graph"]
    review["main/review, main/cards<br/>core/review, core/flashcards"]
    library["main/library<br/>core/library"]
    study["main/study, main/home<br/>core/study, core/home"]
  end
  subgraph services["App services"]
    ai["main/ai<br/>core/ai"]
    db["main/db (repos)"]
    setup["main/setup, main/personas"]
    app["main/app, main/language<br/>main/processes, main/usage"]
  end
  lesson --> graph
  lesson --> library
  papers --> pipeline
  pipeline --> library
  review --> graph
  learn --> ai
  plan --> ai
  memory --> db
  learn --> db
  plan --> db
```

`src/main/index.ts` starts the app: it opens the database, then calls each feature's
`register…` function (in `src/main/<feature>/register-*.ts` or `<feature>-ipc.ts`) in a fixed
order, and opens the window.

## Where to find what

| Feature                                  | Main process                                              | Rules (core)                                              | Window (renderer)                                                     |
| ---------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
| Lessons and turns                        | `main/lesson`, `main/engine`                              | `core/lesson`, `core/engine`                              | `renderer/src/lesson`                                                 |
| Lesson tools (library, graph, questions) | `main/engine/tools`                                       | `core/engine/tool-schemas.ts`                             | —                                                                     |
| Prompts                                  | `main/engine/prompts`                                     | —                                                         | —                                                                     |
| Practice                                 | `main/engine/practice-tools.ts`                           | `core/practice`                                           | `renderer/src/practice`                                               |
| Code runs and plots                      | `main/code`                                               | `core/code`, `core/plot`, `core/math`                     | `renderer/src/plot`, `renderer/src/lesson`                            |
| Visuals                                  | `main/visuals`, `src/visual-kit`                          | `core/engine/visual-*.ts`                                 | `renderer/src/lesson`                                                 |
| Dictation                                | `main/dictation`, `native/dictate`                        | `core/dictation`                                          | `renderer/src/dictation`                                              |
| Knowledge graph                          | `main/graph`                                              | `core/graph`                                              | `renderer/src/graph`                                                  |
| Reviews and flashcards                   | `main/review`, `main/cards`                               | `core/review`, `core/flashcards`                          | `renderer/src/cards`, `renderer/src/practice`                         |
| Library                                  | `main/library`                                            | `core/library`                                            | `renderer/src/library`                                                |
| Papers and marks                         | `main/papers`                                             | `core/papers`, `core/marks`                               | `renderer/src/papers`                                                 |
| File pipeline                            | `main/pipeline`                                           | `core/pipeline`                                           | `renderer/src/papers`, `renderer/src/library`                         |
| Subjects                                 | `main/subjects`                                           | `core/subjects`                                           | `renderer/src/subjects`                                               |
| Deadlines, inbox, brief                  | `main/today`, `main/inbox`, `main/telegram`, `main/brief` | `core/today`, `core/inbox`, `core/brief`, `core/telegram` | `renderer/src/deadlines`, `renderer/src/inbox`, `renderer/src/today`  |
| Start screen and study clock             | `main/home`, `main/study`                                 | `core/home`, `core/study`                                 | `renderer/src/home`, `renderer/src/study`                             |
| Search (⌘K)                              | `main/search`                                             | —                                                         | `renderer/src/components/SearchPalette.tsx`                           |
| AI model choice                          | `main/ai`                                                 | `core/ai`                                                 | `renderer/src/ai`, `renderer/src/settings`                            |
| Setup and personas                       | `main/setup`, `main/personas`                             | `core/profile`, `core/setup`, `core/personas`             | `renderer/src/setup`, `renderer/src/first-run`, `renderer/src/tour`   |
| Language                                 | `main/language`, `shared/locales`                         | `core/language`                                           | `renderer/src/app/language.ts`                                        |
| App shell, data, privacy                 | `main/app`, `main/processes`, `main/usage`                | `core/app`, `core/processes`, `core/usage`                | `renderer/src/App.tsx`, `renderer/src/app`, `renderer/src/components` |
| Database                                 | `main/db`                                                 | `core/types.ts`                                           | —                                                                     |
| IPC contract                             | `shared/ipc.ts`, `shared/ipc/`                            | —                                                         | `preload/index.ts`                                                    |

Tests live in `tests/core`, `tests/main`, `tests/renderer` and `tests/shared`, one file per
source file, named after it.

The packed app has its Electron fuses set by `scripts/after-pack.cjs` (RunAsNode, `NODE_OPTIONS`
and `--inspect` off, app.asar only). `npm run hooks:install` turns on `scripts/hooks/pre-commit`,
which checks staged changes for secrets with gitleaks when it is installed.
