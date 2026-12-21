# Getting started

[Back to the README](../README.md)

## What you need

- A Mac with Apple silicon (M1 or later). The app is built for arm64 only.
- One way to reach an AI: a Claude subscription, a ChatGPT subscription, or an API key from one of the providers in Settings › AI model. A model running on your own Mac (Ollama or LM Studio) works too.

## Install

1. Download the `.dmg` from the [Releases page](../../../releases/latest), or build it yourself with `npm run build:mac` (it lands in `dist/`).
2. Open the `.dmg` and drag Learning Curve to Applications.
3. The app isn't notarised by Apple yet, so macOS stops it the first time. On macOS 14 and earlier, Control-click the app and choose Open. On macOS 15 and later, open it once, then go to System Settings › Privacy & Security and press Open Anyway.

## Updating

From version 0.2.1 on, the app tells you when a new version is out and installs it when you press **Update and restart**. It installs only builds signed by the developer, and you keep all your lessons and settings. To update by hand instead, quit the app and drag the new version into Applications, choosing Replace. Settings › General turns the check off.

## Connect an AI

- **Claude.** Lessons on a Claude plan run through Claude Code, which must be installed on your Mac. If it isn't, Settings › AI model shows the command to install it in Terminal; after that, press Check again. The first launch walks you through signing in.
- **ChatGPT.** In Settings › AI model, find ChatGPT under Main choices and press Connect. It opens Codex's own ChatGPT sign-in in your browser, so the app never sees your password.
- **Gemini.** In Settings › AI model, press Set up Gemini under Main choices and paste a free key from Google AI Studio. A Gemini or school subscription doesn't include a key. The free key covers a few lessons a day; Gemini Helium is the one to choose.
- **An API key.** In Settings › AI model, press Add a provider, pick one and paste its key. The key is stored encrypted, and the app never shows it again in full.
- **A model on your Mac.** Start Ollama or LM Studio, then choose it in Settings › AI model.

## Your first lesson

Type what you want to learn on the start screen and press Return. Your teacher first asks a few questions to find out what you already know. Then you say how long you have for this sitting, and it plans the lesson as a few steps to fit and teaches them one at a time, checking each with a short question. The plan grows as a tree on the left; press it to see every step and go to one that is ready. If you'd rather not plan around time, turn study time off in Settings › General.

To make a topic stick, switch the start screen from Teach to Practice and work through problems.

Each lesson adds the ideas it taught to your graph. They come back for review as they start to fade, and you can flip them as flashcards with Flip cards on the start screen: press Space to turn a card, then 1, 2 or 3 to say how well you knew it.

Settings › Guide explains every part of the app.

## Files

Add notes, slides, photos or PDFs to a lesson, or put them in a library folder (Settings › Library folders). Each file is prepared once when it arrives, so lessons can use it straight away.

Slides that are mostly pictures are read too. Your Mac reads the text on every page, and pages with maths or a graph go once to a small AI model, which writes the formulas out and describes the graph. This uses a little of your AI allowance; turn it off with "Read formulas and graphs on slides" in Settings › Library folders.

## Code

The code editor runs Python, SQL, Git, C, C++, C#, Java, JavaScript, TypeScript and Rust. When a lesson teaches a language, its code boxes open in that language.

- **JavaScript and TypeScript** run inside the app. TypeScript is type-checked first.
- **C and C++** use Apple's Command Line Tools. If they're missing, Install opens Apple's own installer.
- **Rust, Java and C#** use your Mac's own copy if it has one. Otherwise the app downloads one from the official site the first time it's needed, checks it and keeps it in its own folder. The first C# run also fetches a few files from NuGet.

Settings › General › Programming languages shows which are ready, and installs or removes the app's own copies.

## Visual skills

The tutor draws each visual with the skill for its field. To add your own, open Settings › Personas › Visual skills and press Add a skill: it opens your visual skills folder, whose README explains how to write one Markdown file per skill.

## Keyboard shortcuts

| Keys      | What they do                                   |
| --------- | ---------------------------------------------- |
| ⌘ N       | Start a new lesson                             |
| ⌘ K       | Search lessons, ideas and files                |
| ⌘ \       | Show or hide the sidebar                       |
| /         | Write to your teacher                          |
| ⌘ Return  | Submit your answer, even from a thinking field |
| ⌘ 1       | Open Learn                                     |
| ⌘ 2       | Open Deadlines                                 |
| ⌘ 3       | Open Graph                                     |
| ⌘ 4       | Open Papers                                    |
| ⌘ 5       | Open Settings                                  |
| ?         | Show these shortcuts                           |
| 1 – 6     | Pick an option in a question                   |
| Return    | Send a message (Shift Return for a new line)   |
| Esc       | Leave a field, or close this sheet             |
| Space     | Turn a flashcard over                          |
| 1 · 2 · 3 | Grade a flashcard: missed, partly, got it      |

## Where your data lives

Everything Learning Curve keeps is in one folder on your Mac: `~/Library/Application Support/Learning Curve`. There is no account and no Learning Curve server. The AI you choose receives only what each job needs, such as your lesson messages, the files you use in a lesson and any file you add to your graph. Claude Code and Codex keep their own copies of those conversations, and as Anthropic's and OpenAI's own programs they may send their own usage and error reports. Telegram and Toddle are contacted only if you link them, and Learning Curve itself has no analytics and no crash reports. A programming language the Mac lacks is downloaded from its official site the first time it's needed. Settings › Guide › Your data and privacy explains each of these in full.

## Removing Learning Curve

1. In Settings › Your data, press Start fresh and type the phrase it asks for. This moves your lessons, graph and settings to the Bin and removes the daily brief's schedule.
2. Quit Learning Curve, then move the whole `~/Library/Application Support/Learning Curve` folder to the Bin. It still holds the personas and visual skills you added, the programming languages the app downloaded, your ChatGPT sign-in and Electron's own files.
3. Drag Learning Curve from Applications to the Bin.
4. If you like, open Keychain Access and delete "Learning Curve Safe Storage", the key the app used to encrypt your saved keys.

Claude Code keeps its own copies of your lessons in `~/.claude/projects`, in the folder whose name ends in `Learning-Curve`. Delete that folder if you want them gone, and leave the rest of `~/.claude`, which is your own Claude Code.
