# Many Apply

A free, local-first desktop app for artists and solo grant writers to research, track and write grants. Tauri 2 shell (Rust) around a React + TypeScript front end. Its siblings are Many Write (writing) and Many Produce (producing).

The README describes every screen. [docs/vault-format.md](docs/vault-format.md) describes every saved file: update it when a file's format changes.

## Layout

```
src/
  main.tsx, App.tsx   startup, routing between screens, the drawer
  store.ts            app state and actions (zustand); screens change the vault through here
  store/              the actions behind store.ts, grouped by what they change; types.ts has the state
  lib/                logic with no UI: vault files, parsing, stats, CSV import, budgets, CV, Todoist, feeds
  lib/vault.ts        reads and writes the vault; the code is in lib/vault/, and everything imports it from vault.ts
  lib/guard.ts        merges a save with changes made to the same file outside the app (merge.ts)
  lib/fs/             one filesystem interface: tauri.ts (desktop, through vault.rs) and memory.ts (browser preview and tests)
  lib/platform.ts     desktop-only things (dialogs, keychain, links), with browser fallbacks
  components/         drawers, tables, inline editors; shared controls are in ui/, imported from ui.tsx
                      grant/ has the sections of the application drawer
                      useTextFile.ts opens a file for editing without losing changes made elsewhere: use it for any new editor
  screens/            one file per screen; a big screen keeps its parts in a folder of the same name
  styles/app.css      all styles, with themes as CSS variables
src-tauri/            Rust shell
  src/lib.rs          commands: keychain, opening links, fetching feeds
  src/vault.rs        file commands; vault/access.rs decides what can be reached, vault/dialogs.rs has the file dialogs. Only the open vault and files just picked can be reached: keep it that way
  src/relocate.rs     moving the vault's folder; the same file is in Many Produce
  src/linux_graphics.rs   blank-window workaround for Linux with NVIDIA graphics
  src/bridge.rs       local listener for the browser extension (127.0.0.1:47321, needs a pairing code)
  capabilities/       what the web side is allowed to do
extension/            browser extension (Chrome and Firefox, one source)
scripts/              release tooling
tests/                unit tests (vitest)
```

## Commands

```bash
npm ci                 # install
npm run dev            # browser preview at http://localhost:1420, with a demo vault
npm run tauri dev      # desktop app
npm test               # unit tests
npm run typecheck      # TypeScript
npm run lint           # ESLint; warnings fail
npm run build          # web build (typecheck + vite)
npm run tauri build    # installers for this computer's OS

# Rust, from the repo root. Both need a dist/ folder: mkdir -p dist
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

Rust needs the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. `npm run typecheck` and `npm run build` rewrite `tsconfig.tsbuildinfo`; don't commit that change by itself.

TypeScript stays on version 6 until typescript-eslint supports 7. Fix what the linters flag; if one line needs an exception, disable the rule for that line only and say why in the comment.

## Rules

- **Local first.** Everything works offline. No AI features, accounts, cloud services or tracking. Todoist sync is optional.
- **User files are plain markdown, CSV and JSON.** Never lose or silently overwrite one. Back up before any migration. Deleting moves to `.manyapply/trash/`, and frontmatter keys the app doesn't know are kept.
- **Many Write, Many Apply and Many Produce share one design.** Reuse the existing components, fonts, colors and themes. Ask before adding new ones.
- **It must work on Mac, Windows and Linux.**
- **Read the existing code before adding anything,** and extend what's there.
- **One branch and one pull request per task.** Run all tests before saying it's done.
- **Add a line to CHANGELOG.md in every pull request,** under Unreleased, in Added, Changed, Fixed or Security. Write for users, not programmers.
- **If a request conflicts with these rules or is unclear, ask first.**

## Releasing

1. Set the same version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json`.
2. In CHANGELOG.md, rename "Unreleased" to `## [1.2.3] - YYYY-MM-DD` and add a new empty "Unreleased" above it. If it has more than three entries, start it with a one-sentence summary.
3. Pushing the tag `v1.2.3` builds the installers into a draft GitHub Release. Its notes are that changelog section plus `.github/release-install-notes.md`; a tag with no section stops the release. Preview them with `node scripts/release-notes.mjs 1.2.3`.

Only tag or publish when asked.
