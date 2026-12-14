<div align="center">

<img src="build/icon.png" alt="Learning Curve icon" width="112">

# Learning Curve

**Climb your learning curve.**

[Download](../../releases/latest) · [Get started](docs/getting-started.md) · [How it works](#how-a-lesson-works) · [Build it yourself](#build-it-yourself) · [Report a problem](../../issues)

<br>

<img src="docs/images/hero.png" alt="A lesson in Learning Curve: a short explanation in the middle and the lesson's plan drawn as a growing tree on the left" width="880">

</div>

<br>

Learning Curve is an agentic harness that teaches you anything, step by step. It finds out what you already know by testing you and plans a lesson from there. It also checks that you understood each step before moving on, and keeps a map of everything you have learned so it can bring ideas back before you forget them.

It works with the AI models you already have: your Claude or ChatGPT subscription, an API key, or a model running on your own Mac. The difference is the harness around those models which is made with a specific goal to tutor.

## My inspiration

I'm a student myself and similarly to many other students, most of my learning outside of class happens in AI chatbots. Even though they can answer anything, they are not specifically made for learning. A long chat turns into a scroll with no sense of where you are in a topic. Every new chat doesn't take into account how you like to be taught, so you explain it over and over again. If you want to track what you have covered, you build that yourself, and often you stop using it after a week.

I firstly looked for a tool that school and university students could use for any subject and that was built only for learning. I didn't find anything that fitted my ideas so I decided to build my own.

## Why not just a chat?

<p align="center"><img src="docs/images/check.png" width="720" alt="…"></p>

<div align="center">
  
| In a chat                                      | In Learning Curve                                            |
| -------------------------------------------    | ------------------------------------------------------------ |
| You get a wall of text                         | Short steps, each ending with a quick check                  |
| It guesses your level                          | It asks a few questions first to find out what you know      |
| You lose your place in a long thread           | The plan is a tree you can see, and you can jump to any step |
| It forgets your progress when the chat ends    | Everything you learn goes into your own graph of ideas       |
| You forget the things you didn't fully grasp   | Ideas come back for review as they start to fade             |
  
</div>
<br clear="right">

## How a lesson works

```mermaid
flowchart LR
  A["What do you<br>already know?"] --> B["A plan of<br>short steps"]
  B --> C["Teach and check<br>each step"]
  C --> D["Practice"]
  D --> E["Your graph<br>of ideas"]
  E -.-> F["Review when<br>ideas fade"]
```

Type what you want to learn and start. The tutor asks a few questions so clarify your level and then draws a plan. Some steps lead straight into each other, while others run in parallel and join where a later step needs both. The plan grows as a tree on the left of the lesson, so you always see how far you have climbed. Press the tree to open the whole plan and go to any step that is ready.

<p align="center">
  <img src="docs/images/plan-map.png" alt="The full plan of a lesson, with every step named and the current step lit" width="760">
</p>

## What stays with you

Every lesson adds the ideas it taught to your graph, linked to the ones they build on. Similar ideas sit close together, and an idea starts to fade when you haven't used it for a while. Faded ideas come back as short reviews or as flashcards you flip on the start screen.

<p align="center">
  <img src="docs/images/graph.png" alt="A graph of ideas, grouped into areas, with links between related ideas and a few fading ones" width="760">
</p>

There's more when you need it:

- **Dictation.** Speak instead of typing. It runs on your Mac with Apple's speech engine, in English or Russian.
- **Files.** Add notes, slides or PDFs to a lesson. Question banks are split into single questions the tutor can use.
- **Exam papers.** Practice papers written in the style of real past papers, with deadlines and marks, for students who follow a programme such as the IB. They stay hidden until you turn them on.
- **Math and Code editors.** Write mathematical equations and program in available languages so that the tutor can test your understanding directly (Python, SQL and Git are available so far).
- **Visuals.** The tutor can draw diagrams and build small interactive demos inside the lesson.

## Yours, on your Mac

There's no account and no Learning Curve server. Your lessons, graph and settings live in one folder on your Mac. The AI you choose receives only what each lesson needs, and the app has no analytics or tracking. API keys are stored encrypted, with the lock kept in the macOS Keychain, and are never shown again in full.

## Install

You need a Mac with Apple silicon (M1 or later).

1. Download the `.dmg` from [Releases](../../releases/latest) and drag Learning Curve to Applications.
2. The app isn't notarised by Apple, so the first time macOS stops it. Open it once, then go to System Settings › Privacy & Security and press **Open Anyway**.
3. Connect an AI in the app. For Claude you also need Claude Code installed; if it's missing, the app shows the one-line command to install it.

The [full guide](docs/getting-started.md) covers connecting each AI, your first lesson, keyboard shortcuts and how to remove the app.

## Ideas

As I'm developing this app for the general public rather than just myself, I'm open to hearing any ideas on how to improve it, not only bug reports. Leave your ideas [here](../../issues/new).

## Build it yourself

<details>
<summary>Stack, structure and commands</summary>

<br>

Learning Curve is built with Electron, React and TypeScript, with SQLite for storage and Vitest for tests. Lessons run through Anthropic's Claude Agent SDK (using the Claude Code on your Mac), OpenAI's Codex SDK, or a provider's API. Each AI gets only the app's own lesson tools: no shell, no file writing and no web access. So far Claude's models have been mostly tested.

The code is split into four layers: `src/core` (plain TypeScript with the learning logic), `src/main` (the Electron process that owns the database, files and AI calls), `src/preload` (a narrow, typed bridge) and `src/renderer` (the React interface). [`docs/architecture.md`](docs/architecture.md) explains how they fit together.

```sh
npm install
npm run dev         # run the app with hot reload
npm test            # unit tests
npm run typecheck   # TypeScript checks
npm run lint        # ESLint and Prettier
npm run build:mac   # build the macOS app into dist/
```

</details>

## Thanks

The idea of an AI agentic tutor harness that plans and checks a lesson took an inspiration from [LearnHarness](https://github.com/amosblomqvist/learnharness). Learning Curve is written from scratch and shares no code or wording with it.

## License

[GPL-3.0](LICENSE). See [NOTICE](NOTICE) for the details.
