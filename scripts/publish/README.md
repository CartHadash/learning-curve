# Publishing to the public repo

`publish.mjs` copies this repo's history into a local clone of the public repo, one commit at a time. It never pushes: check the result in the clone, then push it yourself.

```sh
node scripts/publish/publish.mjs --public ../learning-curve-public --dry-run   # see what would happen
node scripts/publish/publish.mjs --public ../learning-curve-public             # do it
```

Options: `--from <commit>` publishes the commits after that one instead of after the last published one; `--branch <name>` (default `new-look`); `--state <file>` keeps the progress somewhere else.

## What it does

- **First run** (no state yet): one commit, "Learning Curve v0.1.0 source", with the allow-listed files as they are now. The public history starts there.
- **Later runs:** each commit on the branch since the last published one (first parent, oldest first) is replayed with the same message (co-author lines left off) and author date, under the identity in `public-identity.json` (a GitHub noreply address, so the commits count as that account's and show no real email). Commits that change no public file are skipped. Files that disappear are deleted in the clone too.
- **Checks** before every commit, on the lines it adds and on its message: the private deny-list, absolute `/Users/<name>/` paths, email addresses (other than `noreply@`, GitHub noreply addresses and placeholder domains), and token-like strings (`sk-`, GitHub, Telegram). A hit stops the run before that commit, printing the file, line and rule with the value masked. Fix it and run again.
- `--dry-run` lists the commits and files and runs every check, but writes nothing.

## What it never publishes

Anything not matched by `public-files.txt`: plans, research, history, design notes, `docs/later.md`, the main design spec, `.claude`, `.superpowers`, `CLAUDE.md`, `spike/`, screenshots, and the `private-*` files here.

## Private files (gitignored, never committed)

- `private-denylist.txt`: names, addresses and other words that must never go public, one per line.
- `private-state.json`: the last published commit.
