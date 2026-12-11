# Sophia (Study-Notebook)

Desktop note-taking app (Next.js 15 + Electron + Dexie/IndexedDB). Notes are made of typed, linked blocks (WHO / WHAT / HOW / WHEN / WHERE / WHY / NOTE / check / code / image / video). The owner is simplifying it: keep block-based notes, hand spaced repetition to Anki, remove everything else that isn't core.

## Commands
- `npm run dev` then, in a second terminal, `npm run electron:dev` (dev with live reload; Electron main/preload changes need an Electron restart).
- `npm run electron:build` rebuilds `out/` and launches in production mode (needed if the window is black with `ERR_FILE_NOT_FOUND app://-/`).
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

## Gotchas
- `lib/db.js` and `lib/ragHandler.js` duplicate the `.ts` files on purpose: `server.js`, `scripts/reindex-qdrant.js` and Electron main (`require("./lib/ragHandler.js")`, `postbuild` copies `lib/` into `electron/dist/lib`) load the JS. Electron main cannot import `lib/*.ts`. Don't delete the `.js` files without testing the Electron build.
- `electron/preload.js` is a stale compiled copy; the build emits `electron/dist/preload.js` from `preload.ts`.
- `Window.electronAPI` is typed once, in `electron/preload.ts`.
- Editor saves embed to `/api/embed` (needs Ollama + `nomic-embed-text`); failures only log a warning.
- The owner's local `main` had uncommitted edits; they are on a local `my-local-backup` branch.

## Further simplification candidates (not decided; ask before removing)
- RAG chat (`lib/ragHandler`, `lib/brain/`, `server.js`, `app/api/embed`, Ollama, `scripts/`), `semantic-agents` page (WIP placeholder), `note-dashboard` chat.
- Three block graph visualizers (`components/block-visualizer/`: D3, React Flow, force graph) and the View Mode tab; unused deps follow (`@antv/*`, d3, reactflow).
- Quiz and Test modes with LLM grading (`quiz-view`, `testview`, `distractor-generator`, `question-generator`) now that Anki handles review.
- Root scratch files (`test-dexie.*`, `test-rag.js`), stale `docs/TODO.md`, the very large `note-app.tsx` and `sidebar.tsx`.
