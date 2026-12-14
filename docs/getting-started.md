# Getting started

[Back to the README](../README.md)

## What you need

- A Mac with Apple silicon (M1 or later). The app is built for arm64 only.
- One way to reach an AI: a Claude subscription, a ChatGPT subscription, or an API key from one of the providers in Settings › AI model. A model running on your own Mac (Ollama or LM Studio) works too.

## Install

1. Download the `.dmg` from the [Releases page](../../../releases/latest), or build it yourself with `npm run build:mac` (it lands in `dist/`).
2. Open the `.dmg` and drag Learning Curve to Applications.
3. The app isn't notarised by Apple yet, so macOS stops it the first time. On macOS 14 and earlier, Control-click the app and choose Open. On macOS 15 and later, open it once, then go to System Settings › Privacy & Security and press Open Anyway.

## Connect an AI

- **Claude.** Lessons on a Claude plan run through Claude Code, which must be installed on your Mac. If it isn't, Settings › AI model shows the command to install it in Terminal; after that, press Check again. The first launch walks you through signing in.
- **ChatGPT.** In Settings › AI model, find ChatGPT under Subscriptions and press Connect. It opens Codex's own ChatGPT sign-in in your browser, so the app never sees your password.
- **An API key.** In Settings › AI model, press Add a provider, pick one and paste its key. The key is stored encrypted, and the app never shows it again in full.
- **A model on your Mac.** Start Ollama or LM Studio, then choose it in Settings › AI model.

## Your first lesson

Type what you want to learn on the start screen and press Return. Your teacher first asks a few questions to find out what you already know, then plans the lesson as a few steps and teaches them one at a time, checking each with a short question. The plan grows as a tree on the left; press it to see every step and go to one that is ready.

To make a topic stick, switch the start screen from Teach to Practice and work through problems.

Each lesson adds the ideas it taught to your graph. They come back for review as they start to fade, and you can flip them as flashcards with Flip cards on the start screen: press Space to turn a card, then 1, 2 or 3 to say how well you knew it.

Settings › Guide explains every part of the app.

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

Everything Learning Curve keeps is in one folder on your Mac: `~/Library/Application Support/Learning Curve`. There is no account and no Learning Curve server. The AI you choose receives only what each job needs, such as your lesson messages, the files you use in a lesson and any file you add to your graph. Claude Code and Codex keep their own copies of those conversations, and as Anthropic's and OpenAI's own programs they may send their own usage and error reports. Telegram and Toddle are contacted only if you link them, and Learning Curve itself has no analytics and no crash reports. Settings › Guide › Your data and privacy explains each of these in full.

## Removing Learning Curve

1. In Settings › Your data, press Start fresh and type the phrase it asks for. This moves your lessons, graph and settings to the Bin and removes the daily brief's schedule.
2. Quit Learning Curve, then move the whole `~/Library/Application Support/Learning Curve` folder to the Bin. It still holds the personas you added, your ChatGPT sign-in and Electron's own files.
3. Drag Learning Curve from Applications to the Bin.
4. If you like, open Keychain Access and delete "Learning Curve Safe Storage", the key the app used to encrypt your saved keys.

Claude Code keeps its own copies of your lessons in `~/.claude/projects`, in the folder whose name ends in `Learning-Curve`. Delete that folder if you want them gone, and leave the rest of `~/.claude`, which is your own Claude Code.
