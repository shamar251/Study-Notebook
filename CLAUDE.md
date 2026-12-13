# Sophia (Study-Notebook)

Desktop note-taking app (Next.js 15 + Electron + Dexie/IndexedDB). Notes are made of typed, linked blocks (WHO / WHAT / HOW / WHEN / WHERE / WHY / NOTE / check / code / image / video). The owner is simplifying it: keep block-based notes, hand spaced repetition to Anki, remove everything else that isn't core.

## Commands
- `npm run dev` then, in a second terminal, `npm run electron:dev` (dev with live reload; Electron main/preload changes need an Electron restart).
- `npm run electron:build` rebuilds `.next-build/` (the static export; it replaces `out/`) and launches in production mode (needed if the window is black with `ERR_FILE_NOT_FOUND app://-/`).
- `npx tsc --noEmit -p tsconfig.json` and `npx tsc --noEmit -p electron/tsconfig.json` (both should be clean), `npm test` (Jest, `tests/*.test.ts`).
- `next build` fetches Google Fonts; offline, set `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` to a module mocking the Inter CSS.
- Windows/PowerShell: delete folders with `Remove-Item -Recurse -Force`.

## State of the `simplify-anki` branch
Done: removed Review page, Tasks tabs, FSRS (`ts-fsrs`) and Supabase; Dexie v8 drops `studyItems`/`reviewSessions`; added the Anki feature (below); deleted the old flashcard viewer. Flashcards tab/mode is now **Anki** (mode id `"anki"`). Not merged to `main` yet.

## Anki feature (`lib/anki/`)
- `cards.ts` `blocksToCards(note)`: WHO + each directly linked WHAT -> basic card; WHO with one HOW -> basic; WHO with a HOW chain (2+) -> one `sequence` card (ordered list). True/false WHATs use `originalContent` when `truthState === "false"` (skipped if missing). Card id is derived from block ids (stable across edits); `hash` changes with content. `block.data.ankiExclude === true` on a WHO skips it.
- `format.ts` HTML escaping, `$..$` -> `\( \)` math, image parsing; `deck.ts` deck names (`Sophia::<folders>::<note>`) and tags; `preview.ts` KaTeX preview.
- `ankiconnect.ts` client over an injectable transport; `sync.ts` `planSync` (pure) + `applyPlan`/`syncCards`. State lives in Anki fields (`SophiaId`, `NoteId`, `Hash`) on the custom note type `Sophia`. Removed blocks are tagged `sophia_removed` by default, never deleted unless the setting says so.
- Electron: `anki-invoke` IPC in `electron/main.ts` + `ankiInvoke` in `electron/preload.ts` forward to `127.0.0.1:8765` (avoids CORS). In plain browsers the client falls back to `fetch`.
- UI: `components/anki-view.tsx` (note tab and folder view), `components/anki-settings.tsx`, `hooks/use-anki-autosync.ts` (4 s debounce after an edit, on by default), settings in `lib/anki/settings.ts` (localStorage `anki-settings`).
- Tests: `tests/anki-*.test.ts` use an in-memory fake AnkiConnect. The sync has **not** been verified against real Anki yet; the first real run (Anki open, AnkiConnect code `2055492159`) may expose API mismatches.

## Layout
- Tabs per note: **Canvas** (`components/block-visualizer/BlockCanvas.tsx`, react-flow-renderer v10), **Editor**, **Anki**. Canvas positions/sizes live in `block.data` (`x`, `y`, `w`, `h`); link labels in `block.data.linkLabels[targetId]` on the source block. Untyped "Idea" blocks are `type:"note"` with `data.untyped=true`.
- Sidebar (`components/sidebar.tsx`): left rail (collapse arrow, Trash, Settings), a `+` menu and search, then the folder tree with loose notes under it. Ctrl+B collapses it.
- Fonts via `next/font`: Nunito for UI and body (`--font-app`), Fraunces with `SOFT` 100 for h1-h3 (`--font-heading`). Dark mode is the `dark` class on `<html>`, so use `.dark` selectors, not `body.dark`.

## Gotchas
- `lib/db.js` is a leftover duplicate of `lib/db.ts`; Electron main no longer loads it. `postbuild` still copies `lib/` into `electron/dist/lib`. Remove both only after testing the Electron build.
- `electron/preload.js` is a stale compiled copy; the build emits `electron/dist/preload.js` from `preload.ts`.
- `Window.electronAPI` is typed once, in `electron/preload.ts`.
- The owner's local `main` had uncommitted edits; they are on a local `my-local-backup` branch.
- Removed: chat/RAG (Ollama, Qdrant, `/api/embed`), semantic-agents page, Quiz and Test modes, the old graph visualizers.

## Leftovers (not decided; ask before removing)
- `testSessions` / `quizSessions` Dexie tables and quiz fields in `Note.studyStats`.
- Root scratch files (`test-dexie.*`, `test-rag.js`), `lib/db.js`, the very large `note-app.tsx` and `sidebar.tsx`.
