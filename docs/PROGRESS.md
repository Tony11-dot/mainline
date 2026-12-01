# Mainline — progress log

Newest entries at the bottom. Each phase: what was built, how to try it, known issues.

## Local setup (once)

```bash
nvm install 22 && nvm use 22          # Node 22 is required (Capacitor 8, Vitest 5)
corepack enable                        # or: npm i -g pnpm@10
pnpm install
createdb mainline                      # local Postgres (Homebrew postgresql@16 is running on this Mac)
cp .env.example .env                   # a filled-in .env with generated keys already exists locally
pnpm --filter @mainline/api db:migrate
pnpm dev                               # API on :8787, web on http://localhost:5173
```

Native toolchains used by Claude Code on this Mac: Node 22 via nvm, Rust (rustup, for Tauri), JDK 21 from Android Studio (`JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`), Xcode 26.6 (release) for store builds.

---

## Phase 0 — Scaffold (2026-09-24)

**Built**
- pnpm monorepo: `packages/shared`, `apps/api`, `apps/web`, `apps/mobile` (Capacitor 8), `apps/desktop` (Tauri 2). TS strict, ESLint (flat config), Prettier, Vitest, Playwright.
- `packages/shared`: EPD normalization on top of chessops (legal-only en-passant, impossible castling rights dropped), 10 unit tests.
- `apps/api`: Fastify 5 + Drizzle + Postgres. Full §6 schema + `sessions`, `ai_usage`; migration `0000_init`. Runs **without** a database too (degrades to in-memory caches). Serves the SPA with COOP/COEP (+CORP) headers, SPA fallback, immutable caching for hashed assets, `/api/health`. Missing secrets surface as HTTP 503 `not_configured` with the exact env var to set.
- `apps/web`: Vite 8 + React 19 + Tailwind 4; design tokens (single `--brand` token, all blues derived via `color-mix`), light/dark, glass chrome with solid fallback under Reduce Transparency; responsive shell (floating glass tab bar on phones, sidebar on desktop); platform adapter (`web` / `capacitor` / `tauri`). Stockfish 19 lite builds copied to `public/engine/`.
- `apps/mobile`: Capacitor iOS (SPM) + Android projects, id `app.mainline.chess`, icons and splash generated from the brand mark (`node scripts/gen-icons.mjs`).
- `apps/desktop`: Tauri 2, id `app.mainline.desktop`, COOP/COEP via `app.security.headers`.
- Dockerfile + `railway.json` (one service: API + SPA, health check), `.env.example`, GitHub Actions CI (typecheck, lint, unit tests with Postgres service, builds, Playwright).
- `PRODUCT.md`: design context (for the impeccable design skill).

**Try it**: `pnpm dev` → http://localhost:5173. `curl localhost:8787/api/health`. `pnpm test`, `pnpm e2e`.

**Smoke builds**: Android debug APK ✔ (`apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`), Tauri macOS `.app` ✔, iOS simulator build — see below.

**Known issues**: none blocking. Playwright browsers must be installed once (`pnpm --filter @mainline/web exec playwright install chromium webkit`).

iOS simulator smoke build (Xcode 26.6): ✔ `BUILD SUCCEEDED`.

---

## Phase 1 — Board & explorer (2026-09-24)

**Built**
- **Board** (`apps/web/src/board/`): chessground 9 + chessops. Drag *and* click-click, legal-move dots and capture rings, last-move / check / selection highlights, 200 ms glide (configurable: off/fast/normal/slow), promotion picker (Lichess-style column, keyboard Q/N/R/B, Esc cancels and restores the pawn), coordinates coloured against the square underneath, flip, 4 board themes drawn with one CSS gradient (blue default, slate, wood, green). Dragged pieces lift (and on touch rise above the finger). ResizeObserver keeps the board crisp through layout changes.
- **Arrows & circles**: right-click drag on desktop (with chessground's modifier brushes); on touch, **long-press then drag** draws an arrow (release in place → circle), or toggle the pen for draw mode. Shapes are stored per move node.
- **Sounds**: move / capture / check / castle / promote / error / correct / complete synthesized with WebAudio (no assets, no licensing); unlocked on first gesture for iOS; mute + volume. **Haptics** through the platform adapter.
- **Keyboard**: ←/→ moves, ↑/Home start, ↓/End end, Shift+↑/↓ switch variation, F flip.
- **Move tree**: inline Lichess-style notation, collapsible variations, auto-scroll to the current move.
- **Engine**: Stockfish 19 lite in a worker — threaded (up to 4 threads) where cross-origin isolated on Chromium/Firefox, single-threaded on WebKit and native shells (with automatic fallback). MultiPV 3, eval bar (vertical on desktop, horizontal on phones), clickable PV moves, best-move arrow. **Lichess cloud eval first** via our cache; local evals ≥ depth 18 are validated server-side and shared.
- **Explorer**: Masters / Lichess (your rating band + chosen speeds) tabs, % + game count, W/D/L bars, top games; skeletons, offline fallback (IndexedDB), explicit states for "needs Lichess sign-in", "rate-limited — retrying in 60 s", "offline".
- **Opening name + ECO** for the current line (CC0 dataset, works offline).
- **API**: `/api/explorer` (one request at a time per token, 60 s pause after 429, Postgres cache 90 d masters / 14 d lichess + hot LRU), `/api/eval` GET/POST, `/api/openings/at|search`, **Sign in with Lichess** (PKCE; verifier in HttpOnly signed cookie; token AES-256-GCM at rest; sessions stored hashed; native apps get a one-time code), `/api/me` GET/PATCH/DELETE (account deletion revokes the Lichess token).
- **Settings** screen: account, rating & time controls, theme, board theme, coordinates, legal-move dots, reduce transparency, animation speed, sounds/volume, haptics.

**Try it**: `pnpm dev` → http://localhost:5173/explore. Deep links work: `/explore?moves=e2e4,c7c5&color=black` or `/explore?fen=…`.

**Tests**: shared 22, API 7 (explorer caching/429 back-off/castling normalization, cloud eval, openings), web unit 8 (sound waveforms), **Playwright board suite on desktop Chromium, iPhone 15 WebKit and Pixel 7 Chromium**: mouse drag, click-click with animation, castling, sound sequence, illegal-drop snap-back, keyboard nav, flip, variations, promotion, tap-tap on iPhone, real CDP touch drag on Android, long-press arrow drawing, no horizontal scroll at phone width.

**Known issues**
- Explorer shows "needs a Lichess link" until you set `LICHESS_FALLBACK_TOKEN` in `.env` or sign in (by design — Lichess requires a token).
- Sign-in round trip not exercised end-to-end yet (needs a real Lichess login in a browser; the PKCE code is standard and unit-level pieces are in place).
- Sound quality was verified numerically (percussive envelope, no clipping); a human ear should confirm it's pleasant — tweak in `lib/sound.ts`.

---

## Phase 2 — Repertoires & folders (2026-09-24)

**Built**
- **Local-first library** (`apps/web/src/lib/library.ts`): folders, repertoires and moves in IndexedDB with tombstones + a dirty set (ready for Phase 3 sync). Memory is updated first, then persisted, so rapid edits never race. Default **White** and **Black** roots.
- **Shared repertoire logic** (`packages/shared/src/repertoire.ts`): EPD-keyed move graph (transpositions shared), alternates (one trained move per own position), card positions, lines with transposition cut-offs, cross-repertoire **conflict detection**, orphan pruning, **PGN import** (all games + variations + comments → notes, idempotent, respects a repertoire's starting moves) and **export** (one game with variations, SetUp/FEN when needed).
- **Library screen**: nested folder tree (create / rename / move / delete with Undo), drag a repertoire or folder onto a folder (desktop) or "Move to…" (touch), per-repertoire stats, export PGN via share sheet / download, conflict banner → conflict sheet.
- **Builder** (`/rep/:id`): play moves to add them; own-side second moves become **alternates** (toast offers "Make main"); status chip (you play X / not decided / N replies prepared) and conflict chip; delete-from-here with Undo; make main; **Add popular replies** (≥ 5–25% at your rating, 2–8 moves deep, cancellable, one explorer request at a time); **Suggest my move** (engine 45% · club results at your rating 35% · master popularity 20%, all numbers shown); notes per move (autosave); arrows saved per move; transposition ⇄ and note markers in the tree; explorer rows highlight moves already in the repertoire.
- **Opening library** (`/library/openings`): search 3,815 named openings by name or ECO, preview board, "Play as White/Black" creates a repertoire starting there, or explore it.
- New UI primitives: bottom-sheet/dialog (native `<dialog>`), popover menu, toasts with Undo, lightweight MiniBoard.

**Board robustness fixes found while testing the builder** (these were real bugs, not just test issues)
- chessground reports moves asynchronously; a move is now applied to **the position the board showed when it was made**, even if the user navigated in between.
- After a user move the board immediately gets the next position's legal moves (chessops), so a quick follow-up move isn't dropped while React re-renders on a slow phone; unchanged re-renders never call `set()` (which cancels drags).
- Promotion / en passant now render correctly after local advance.

**Try it**: http://localhost:5173/library → New → New repertoire, or Openings → search "najdorf".

**Tests**: shared 35, web unit 9 (incl. library store on fake IndexedDB), e2e 11 × 3 devices, **44/44 over 4 repeats** (create, add line, alternates, delete + undo, reload persistence, PGN import, opening library).

**Known issues**
- "Add popular replies" and "Suggest my move" need explorer access (Lichess token / sign-in).
- Drag-and-drop reordering *within* a folder isn't implemented (move-into-folder is); order is creation order.

---

## Brand, launch animation & appearance (2026-09-24, owner request)

**Built**
- **Brand assets** from the owner's files, kept as originals in `brand/` and derived by `node scripts/brand.mjs`: app icon (`MainLine.png`) for PWA / iOS / Android / desktop; Android adaptive icon = white knight on the brand gradient; native splash; in-app knight (`MainLine_transparent.png`, chosen over the wordmark for small square sizes) and the wordmark lockup for the desktop sidebar. Both are rendered as **CSS masks filled with the theme accent**, so the logo follows the active theme. Display name is now **MainLine** (web title, iOS, Android, desktop).
- **Brand blue `#072EB8`** (sampled from the icon's field) replaces the `#1E5EFF` placeholder.
- **Launch animation** (`apps/web/src/launch/`), ported from ClassMate's splash: the Jitter scene with the **`jitter.video` watermark stripped at build time** (a static null at the bottom-right parenting a precomp of outlined letterforms — same pattern and fix as ClassNotes commit 8d97b61 / ClassMusic 20ab136; `stripJitterWatermark` verifies nothing else references it), **recoloured to the active theme** (wordmark fill → accent, white → surface, embedded knight PNG tinted with alpha preserved), aspect-fit (zoomed into the empty margins on portrait phones), over an ambient background of drifting chess glyphs, rings, dots, blobs and branch curves fading in over 1.1 s. Tap/Esc skips, safety timeout, reduced-motion shows the final frame. Plays on every native / installed-PWA launch and once per browser session.
- **Themes & fonts — the same collection as ClassMate / ClassNotes / ClassMusic**: *System default* (MainLine blue & white, follows OS dark mode) + 9 light (Light, Coffee, Matcha, Rosé, Sand, Sky, Lavender, Peach, Mint) + 10 dark (Dark, Midnight, Nord, Forest, Dracula, Obsidian, Wine, Solarized, Plum, Ocean) with identical tokens and ClassMate's swatch rows; the font pack (Default, Noteworthy, Bradley Hand, Marker Felt, Chalkboard, Snell Roundhand, Savoye, Rounded, New York, Georgia, Menlo) as "Aa" rows. On Apple devices the real system faces are used; elsewhere open-licensed look-alikes load on demand (Patrick Hand, Caveat, Permanent Marker, Short Stack, Great Vibes, Pinyon Script, Nunito, Source Serif 4, Gelasio, JetBrains Mono — OFL/Apache).
- **Board & pieces follow the theme**: board "Match theme" (default) derives both square colours from the theme accent; presets Blue / Slate / Wood / Green remain. **8 piece sets** (Classic/cburnett, Merida, Chessnut, Fantasy, Spatial, Celtic, Rhos, MP Chess) — only GPL/MIT/Apache/CC0 sets from Lichess; licences in `apps/web/public/pieces/LICENSES.md`.
- The theme is painted before React loads (cached vars in `index.html`'s boot script) — no flash.

**Try it**: Settings → Light themes / Dark themes / Font / Board / Pieces. See the launch: http://localhost:5173/?launch=1

**Known issues / pending**
- **Cabinet Grotesk** (ClassMate's default font) is bundled with the owner's approval (ITF Free Font License; credited in Settings → About; licence note in `apps/web/src/assets/fonts/cabinet-grotesk`).
- One rare e2e flake (≈1/30) in the WebKit phone builder test at superhuman tap speed.

---

## Phase 3 — Training (2026-09-24)

**Built**
- **FSRS** via ts-fsrs (retention 0.9, max interval 365 d, fuzz) behind a small JSON-safe wrapper (`packages/shared/src/training.ts`). Cards are per colour + position, so transpositions and positions shared by several repertoires are learned once.
- **Automatic grading** (no self-rating buttons): wrong first try → Again; correct but > 15 s → Hard; correct → Good; instant on a well-known card → Easy. "Show move" counts as Again.
- **Session planner** (pure, tested): **Learn** (new positions in context from the repertoire root, daily new limit, configurable in Settings), **Review** (lines through due positions; opponent moves and not-due own moves auto-played; trimmed after the last due position), **Drill** (random walks, opponent replies weighted by real explorer frequencies when cached), **Position quiz** (single positions, due first then weakest retrievability).
- **Trainer** (`lib/trainer.ts`): opponent replies land after the previous animation (420 ms); a wrong move shakes the board, plays the error sound and haptic, snaps back and shows the correct move as an arrow — you then play it to continue. Playing an *alternate* gets a specific message; another repertoire's main move (conflict) is accepted. Move notes appear when learning / after a mistake.
- **Train screen**: board-first and immersive (no tab bar on phones), progress bar, one clear prompt, Show move (H), Skip line, Esc to leave; **session summary** with count, accuracy, time, streak and the positions to look at again (link to explore each).
- **Today screen**: one big **Train now** button with due count and estimated minutes (falls back to "Learn new moves"), positions learned / retention / reviewed today, streak, and Learn / Drill / Quiz entry points.
- **Sync** (signed-in users; guests stay local): `POST /api/sync` pushes the dirty set with last-write-wins per row (tombstones included, user-isolated, validated) and pulls rows changed since a **server-time** cursor (30 s overlap). The client syncs on sign-in, after edits (debounced 2 s), on reconnect, when the app returns to the foreground and every 5 min; a guest's library uploads on first sign-in. Sync status + "Sync now" in Settings.
- Fixed: stores bumped no version on first load, so screens memoised on it showed empty data after a reload.

**Try it**: import or build a repertoire → Today → Learn new moves → come back later for Review; Drill and Quiz from Today.

**Tests**: shared 43 (FSRS, grading, all four planners, summary, streak), API 10 (incl. sync against Postgres: LWW, tombstones, user isolation, validation), e2e **54/54 over 3 repeats** incl. learn → quiz-with-mistake → summary on desktop + iPhone WebKit, and **two-device sync** through the real API + DB.

**Known issues**
- Drill weights use explorer data already fetched in this session (uniform otherwise); Phase 4's nightly prefetch will make them always available.

---

## Phase 4 — Stats, coverage & AI coach (2026-09-24)

**Built**
- **Move stats** (builder → Stats): eval after the move and the engine's best, **eval swing** (flagged ≥ 0.7), share / games / your score / W-D-L at your rating and among masters, the masters who chose it, and your own training accuracy on that position.
- **Coverage + gaps** (builder → Coverage): walks the repertoire with real-game frequencies at your rating → "Handles 50% of games at 1600 blitz/rapid through move 10", biggest gaps ranked by how often you'll actually meet them, one-tap **Add** / **Open**, and positions where it's your move but nothing is prepared. Pure math in `packages/shared/src/coverage.ts` (tested).
- **Mistake radar**: opponent replies played in ≥ 5% of games at your level that lose ≥ 1.0 pawn (cloud evals before/after — nothing guessed), with the engine's punishment; **Add** puts the mistake + refutation into the repertoire so it comes up in training; **Why?** asks the coach ("Punish this").
- **AI coach** (grounded, per PLAN §8): server builds a **facts packet** (FEN, side to move, move/prep move, opening, engine MultiPV in SAN + evals + depth, eval swing, explorer stats at your rating and masters, top players, pawn structure: islands / isolated / doubled / passed pawns, open & half-open files, castling, material). System prompt forbids anything outside the packet; every `[[move]]` in the answer is **validated with chessops** (legal now or in the packet's lines) → one regeneration → otherwise a deterministic **template explanation** built from the same facts. Kinds: **Why this move**, **Line story**, **Why was I wrong?** (session summary), **Punish this** (radar), **Ask the coach** (chat per position). Answers render as short markdown with **clickable move chips** (hover = arrow, click = play). Always labelled "AI coach" vs "From the engine and game statistics".
- Provider layer: `GeminiProvider` (model names from `AI_MODEL_FAST` / `AI_MODEL_LONG`, default `gemini-flash-lite-latest`) with `GroqProvider` fallback; **concurrency 1**, jittered exponential back-off on 429, **daily budget** counted per Pacific day (when Gemini's free quota resets) → "coach is resting, back tomorrow" + template. Explanations cached forever and shared across users (`ai_explanations`), so the free quota is spent once per position. `/api/coach` is rate-limited (30/min/IP).
- **Mastery heatmap** on every repertoire row (one cell per position you must know, coloured by FSRS retrievability, grey = not learned, plus mean %), **daily goal** ring on Today (configurable), streak (Phase 3).
- **Nightly prefetch** (03:17 UTC): explorer (masters + each user's rating band) and cloud evals for every repertoire position, one request at a time, 2,000/night cap.
- Builder panels are now scrollable pill tabs: Moves · Explorer · Engine · Stats · Coach · Suggest · Notes · Coverage.

**Try it**: open a repertoire → Coach / Stats / Coverage. Without `GEMINI_API_KEY` the coach answers from the engine + stats template (clearly labelled); add the key to get AI prose.

**Tests**: shared 51 (coverage, structure, facts, move validation, template), API 14 (coach: AI accepted + cached, invented moves → regenerate → template, budget → resting, validation), e2e 40/40 over 2 repeats (coach chips play moves, stats, coverage + add gap, why-was-I-wrong).

**Known issues**
- The coach and the explorer-driven features need `GEMINI_API_KEY` / `LICHESS_FALLBACK_TOKEN` (or sign-in) to show real data; without them they degrade gracefully.
- Radar only checks positions that have a Lichess cloud eval (by design — no invented evals); the nightly prefetch fills more of them over time.

---

## Phase 5 — Everywhere: notifications, PWA, native apps (2026-09-24)

**Built**
- **PWA**: installable manifest (MainLine icons incl. maskable, shortcuts, **share target** and **file handler** for PGNs), custom Workbox service worker (`src/sw.ts`): precached app shell, runtime caches for the engine, pieces, fonts and evals. **Verified offline**: the app reloads, stays cross-origin isolated and the board plays moves. Shared/opened PGNs land in the import sheet.
- **Web Push**: VAPID, guest or signed-in subscriptions carrying the device's timezone / reminder time / due count / streak; a 5-minute cron sends the **daily reminder only when something is due**, an **evening streak nudge** (20:30 local, only if the streak is at risk) and a **Sunday summary**; dead subscriptions are pruned. Scheduling logic is pure and tested. **iOS "Add to Home Screen" hint** when needed. Settings → Reminders (toggle + time).
- **Capacitor iOS + Android** (`platform/capacitor.ts`): Haptics, **local notifications scheduled on-device** (today + the next 7 days with accurate due counts, streak nudge; no server), share sheet (PGN files), "Open in MainLine" for `.pgn` files, **deep links** (`app.mainline.chess://…`) incl. the **Lichess OAuth return** (system browser → one-time code → session), status bar following the theme, splash handed to the web launch animation, Android back button, edge-to-edge safe areas.
- **iOS Liquid Glass tab bar**: in-app Capacitor plugin `NativeChrome` (SwiftUI, `.glassEffect()` on iOS 26+, `.ultraThinMaterial` before) over the web view, with SF Symbols and the theme accent; routing stays in React; hidden during training. Verified in the iPhone 17 simulator.
- **Tauri desktop** (Windows / macOS / Linux): notifications, window-state, `mainline://` deep links (desktop OAuth return), `.pgn` file association + open-file events, native save dialog, external links, **auto-updater** (signed with a free minisign key; OS builds remain unsigned).
- **CI** (`.github/workflows/native.yml`): on `v*` tags → Android APK + desktop bundles for all 3 OSes attached to a draft GitHub release, with the updater's `latest.json`.
- Fixed: platform hooks ran at import time (before `initPlatform`), which silently stopped the app from booting in native shells — caught by testing in the simulator.

**Verified on devices/simulators**: iPhone 17 (iOS 26.5) simulator — launch, Today, native glass tab bar; Android emulator (API 36) — launch animation, deep link into Explore, **real touch drag**, local Stockfish; macOS `.app` builds and launches.

**Try it**: `pnpm --filter @mainline/mobile build` then `pnpm --filter @mainline/mobile ios|android`; `pnpm --filter @mainline/desktop dev`.

**Secrets / setup needed**
- `TAURI_SIGNING_PRIVATE_KEY` (+ empty `…_PASSWORD`) GitHub secrets: contents of `secrets/tauri-updater.key` (generated locally, git-ignored). The public key is already in `tauri.conf.json`.
- GitHub **variable** `PUBLIC_API_URL` = your Railway URL, used by native builds to reach the API.
- VAPID keys: already generated in `.env` (see the final summary for where to put them on Railway).

**Known issues**
- The Android emulator (software GPU) showed a faint ghost of the active tab at the screen edges; the DOM has nothing there — likely an emulator compositing artifact. Please check on a real Android phone.
- Desktop reminders fire only while the app is open (desktop notifications can't be pre-scheduled).
- In local dev, native apps can't reach the plain-http API (they run on https/capacitor origins) — production uses https.

---

## Phase 6 — Your games vs your prep (2026-09-24)

**Built**
- **Import** from **Lichess** (NDJSON, standard games only; uses your Lichess token when signed in) and **Chess.com** (public monthly archives, descriptive User-Agent, one request at a time) through `/api/games`, normalised to the first 40 plies. **Incremental** per account (only games newer than the last import); auto-refresh in the background on app start (at most every 6 h). Works for guests (just type usernames); your Lichess username is prefilled when signed in.
- **First deviation per game** (pure, tested, runs on the device against your local repertoire): *you left book* (your move ≠ your trained move → **that position is made due for review now**), *opponent left book*, *end of prep*, *not in your repertoire*. Moves before a repertoire's starting position (e.g. 1.e4 c5 for a Sicilian repertoire) count as book.
- **"Where your prep breaks"** dashboard: Surprises / Forgotten / Prep ended, grouped by position with counts and the moves actually played; **Add \<move\>** puts an opponent surprise into the right repertoire, **Open** jumps to it in the builder.
- **Your results per line** (win/draw/loss and score for each book line you actually reached), **recent games** with their deviation chip and link to the game.
- **Opponent prep**: enter a username (Lichess or Chess.com) → their recent games become an opening tree, walked together with your repertoire: where their common choices meet your prep, how often, and which ones you haven't prepared.

**Try it**: Games tab → enter a Lichess or Chess.com username → Import games. Try Opponent prep with any username.

**Tests**: shared 58 (deviation kinds incl. root-path book, aggregation, results per line, opponent meets), API 22 (Lichess NDJSON + Chess.com archive normalisation, validation), e2e: import → summary → add surprise → forgotten move becomes due on Today → opponent prep.

**Known issues**
- Games stay on the device (they're re-downloadable, so they aren't synced); the nightly server-side import in PLAN §9 wasn't needed because analysis must use the local-first repertoire.
- Chess.com's public API only offers monthly archives; the first import reads the last 3 months.

## Phase 7 — Polish (2026-09-25)

**Built**
- **Onboarding** at `/welcome` (first run with no repertoires): your level (sets the explorer rating band) and time controls → pick starter repertoires (Italian, London, Caro-Kann, QGD; every move verified legal by a unit test) → straight into Learn. Skippable; never shown again once finished or skipped.
- **Accessibility**: screen-reader move announcements (polite live region: "Knight f3", "Bishop takes c6, check"); **type a move** field on every board (`/` focuses it; SAN or UCI; works in the builder, the trainer and Explore); colour-blind-safe mastery strip (shape + position cue, not colour alone); focus rings, labelled controls, tree navigation by arrow keys.
- **Performance budgets**: every screen except Today is lazy-loaded; `scripts/check-budgets.mjs` fails CI if first-load JS > 180 KB gz or CSS > 24 KB gz (now 173 KB / 11 KB).
- **i18n scaffolding**: `useT()` with English complete and Hebrew/Arabic stubs; Settings → Language; RTL flips the whole layout while boards stay LTR (a chessboard never mirrors).
- **Visual regression**: `e2e/visual.spec.ts`, Today / Repertoire / builder / Settings at phone, tablet and desktop in light and dark (24 baselines, opt-in because pixels differ per OS).

**Try it**: clear site data → open the app → onboarding. In the builder press `/` and type `Nf3`. Settings → Language → עברית (preview) to see RTL.
Visual checks: `VISUAL=1 pnpm e2e visual` (add `--update-snapshots` after an intended UI change).

**Tests**: shared 58, web 21 (announcements, templates, …), API 22; e2e 23 across desktop / iPhone (WebKit) / Android (Chromium), including the onboarding flow.

**Known issues**
- Hebrew and Arabic have only the navigation and core strings translated; everything else falls back to English.
- Lighthouse isn't wired into CI (budgets are enforced by the bundle check instead).

## Phase 8 — Store release (2026-09-25, done)

**Built**
- **fastlane** in `apps/mobile/fastlane`:
  - `ios build` / `ios beta` build a signed App Store `.ipa` and upload it to TestFlight.
  - `android build` / `android internal` build a signed `.aab` and upload it to the Play internal track.
  - `ios metadata` / `android metadata` push the store listing and screenshots.
  - `ios certificates` sets up CI signing with match.
  - Version comes from the tag. The build number is the store's latest + 1. "What's new" is the newest entry in this file.
- **First signed builds made on this Mac:** MainLine 1.0.0 (1).
  - iOS: `apps/mobile/build/ios/MainLine.ipa`. The bundle ID `app.mainline.chess` and an App Store profile were created through the existing API key.
  - Android: `app-release.aab`, signed with a new upload key in `secrets/`.
- **`.github/workflows/release.yml`**: tag `v*` → iOS on a macOS 26 runner to TestFlight, and Android to Play internal. The build artifacts are kept.
- **Store listing sources** in `apps/mobile/store`:
  - Texts for both stores.
  - Play icon and feature graphic, generated by `scripts/brand.mjs`.
  - 15 screenshots from the real app: iPhone 6.9″, iPad 13″, Android. Regenerate with `STORE_SHOTS=1 pnpm e2e store --project=desktop`.
- **`store/compliance.md`**: App Privacy label, Data safety form, content rating, target audience, review notes. **`store/RELEASING.md`**: the click-by-click runbook.
- **Privacy policy and terms** at `/privacy` and `/terms`, served by the API and linked from Settings. `#delete` is Play's account-deletion URL.
- **In-app deletion**: Settings → Your data → *Delete my account & data*. This deletes the server account, revokes the Lichess token, and wipes this device including push subscriptions. Guests can erase the device.
- **iOS privacy manifest** (`PrivacyInfo.xcprivacy`) matching the declared data.

**Fixed along the way**
- Portrait tablets (iPad) now stack the board above the panels instead of squeezing it next to them.
- Duplicate *White*/*Black* folders:
  - Cause: two concurrent library loads, or folders synced from another device.
  - Fix: loads are single-flight, and default roots merge into one deterministically, keeping every repertoire.

**Try it**: `cd apps/mobile && VERSION=1.0.0 BUILD_NUMBER=1 fastlane android build` (or `ios build`). Open `/privacy` on the dev server.

**Waiting on you** (store/RELEASING.md):
- Create the App Store Connect app record and the Play Console app, then upload the first `.aab` by hand. Google requires the first upload to be manual.
- Paste the Lichess and Gemini keys into `secrets/paste-here.env`, then run `bash scripts/apply-secrets.sh`.

**Done since (2026-09-25):**
- **Server:** the Railway project `mainline` (`api` + Postgres) is live at https://api-production-8afb.up.railway.app. Production secrets were generated straight into Railway.
- **GitHub:** the private repos `mainline` and `mainline-certificates` exist. Match holds the CI signing certificate, reached through a deploy key. Every Actions secret is set except the Play service account, which `apply-secrets.sh` adds.
- **Android:** the `.aab` was rebuilt against the live API.
- **Font:** Cabinet Grotesk is bundled (licence approved).
- **Docs:** the README states the GPL licence and reserves the name and artwork.
- **Keys:** the Lichess and Gemini keys are live on Railway (explorer and coach checked against production). Backups are in the macOS Keychain.
- **Legal pages:** `/cookies` lists the two sign-in cookies and on-device storage. There's no consent banner because nothing is non-essential. Privacy, Terms and Cookies are linked from Settings, onboarding and each other.
- **Move list:** it now keeps the current move in view inside its own panel and never scrolls the page. This fixes the board sliding under your finger on phones and a CI-only test failure. On phones, the page's scroll padding also keeps content clear of the tab bar.
- **Duolingo-style streaks:** streaks are worked out from the review log, so they sync with your reviews. Every 7 days in a row earns a streak freeze (you can hold 2), and a freeze covers a missed day automatically. Home has a flame that is grey until you practise, a banner when the streak is at risk, and a streak sheet (week strip, next milestone, best streak, freezes). The first session of each day ends on a full-screen celebration with its own synthesized fanfare and a haptic. Reminders now escalate while a streak is alive: your chosen time, a 20:30 nudge, and a 22:30 last call for streaks of 3+ days. The wording rotates daily. Lapsed players get comeback notes on days 2, 3, 5, 7, 14 and 30, then silence. The rules live in `nudgesForDay` in `packages/shared/src/streak.ts`, and both the push server and the on-device schedulers (iOS, Android, desktop) use them. Migration `0003_streaks` adds `freezes` and `last_late_on` to `push_subs`. The privacy policy now lists the streak fields.
- **First store builds:** MainLine 1.0.0 (1) is on TestFlight. Apple processed it and it went out to internal testers; the App Store Connect record is called "MainLine Chess". On Google Play, 1.0.0 (1) was uploaded by hand and 1.0.0 (2) through `fastlane android internal` to internal testing, using the service account shared with ClassMate. Fix: the internal lane now reads each track's version codes on its own. Tracks that have never had a release used to throw everything away and restart at code 1.

---

## Launch polish (2026-09-27)

- Lichess and Chess.com work again in the apps. The store builds had shipped without the server address. It's now built in, and the server accepts the iOS app's origin and every request method.
- No more zoomed-in pages or sideways scrolling. Text fields are 16px on touch screens (iOS zoomed into smaller ones and stayed zoomed), and pinch and double-tap zoom are off in the apps.
- Dragging pieces is reliable. A finger resting on a piece before dragging now moves it instead of drawing an arrow, and the page can't scroll mid-drag.
- New analysis board: set up any position (palette, side to move, castling, FEN), then analyse it with Stockfish.
- Slide your finger along the tab bar to switch tabs, with a highlight and a haptic tick per tab (iOS Liquid Glass bar, Android and web).
- Statistics everywhere:
  - A Statistics screen: training accuracy, reviews per day, memory strength, every repertoire, your record per opening and per colour, performance and form.
  - Each repertoire's Stats tab opens with its own summary.
  - The opening library shows database and personal results.
- The launch animation plays on its own, with no tab bar on top.
- New flat app icon.

## Sign in with Chess.com (2026-09-27)

- **Sign in with Chess.com**, alongside Lichess. Signed-in players can also link Chess.com to their account from Settings, and their games then import automatically.
- Chess.com only gives sign-in to apps it has approved, so the button stays hidden until the server has `CHESSCOM_CLIENT_ID` (and optionally `CHESSCOM_CLIENT_SECRET`). No app update is needed to turn it on. The redirect URI to register is `<PUBLIC_URL>/api/auth/chesscom/callback`.
- Server:
  - Lichess and Chess.com share one OAuth flow (PKCE, signed state cookie).
  - Chess.com identity comes from the ID token returned by the token endpoint.
  - Linking uses the web session, or a one-use ticket from the apps.
  - Migration `0004_chesscom`: `lichess_username` is optional, and `chesscom_id` is unique.
- Fixed: a cancelled or failed sign-in in the iOS/Android app now returns to the app with a clear message, instead of landing on a web page. The web shows these messages too.
- The privacy policy and cookie page now cover Chess.com sign-in.

## Sign-in fixes for iPad, and Sign in with Apple (2026-10-01)

- **Fixed: Sign in with Lichess on iPad.** App Review couldn't complete it on iPad. On iPhone and iPad, Lichess and Chess.com sign-in now open in Apple's sign-in sheet (`ASWebAuthenticationSession`), which hands the result straight back to the app. There's no "Open in MainLine?" prompt and no small floating browser window. Other links open full screen.
- **Sign in with Apple** on iPhone and iPad. No chess account is needed, and MainLine gets only Apple's anonymous ID and, if you share it, your name.
  - Server: `POST /api/auth/apple` checks Apple's identity token (signature against Apple's keys, issuer, audience, expiry and a one-time nonce), then returns a session.
  - Migration `0005_apple` adds `apple_sub` and `display_name`.
- iPad: the sidebar is the only navigation, with no bottom tab bar under it.
- The privacy policy now covers Sign in with Apple.
- Deleting an account made with Sign in with Apple now revokes MainLine's access at Apple too (App Store 5.1.1(v)).
  - The app sends Apple's one-time authorization code at sign-in. The server trades it for a refresh token, stores it encrypted, and revokes it when the account is deleted.
  - This needs `APPLE_SIWA_KEY_ID` and `APPLE_SIWA_PRIVATE_KEY`, the Sign in with Apple key from Certificates, IDs & Profiles → Keys. Both are set on Railway.
  - Migration `0006_apple_revoke`. The app half ships in the next iOS build.

## UI polish pass (2026-10-02)

- **Fixed: mini boards with no pieces.** Repertoire and opening-library thumbnails showed an empty board until a full board had been opened somewhere else. The piece artwork now loads with the mini board.
- **iPad portrait:** the sidebar becomes a compact rail (icon over label) below 1024pt wide, so the builder's board gets full size instead of running into the screen edge.
- **Repertoire list:** each repertoire shows a thumbnail of its main line, in place of a tiny ♔/♚ glyph. An empty White/Black section now has a "New … repertoire" button.
- **Today:** the three stat cards are one quiet progress panel (daily goal ring, learned, retention). Practice and Tools are grouped lists with chevrons.
- **Settings:** signed out, the account block reads "Sign in to sync" with full-size buttons (Sign in with Apple first on iOS). Rating, new moves per day and daily goal use − / + steppers instead of browser number spinners.
- **Train:** when nothing is due, the copy no longer claims you've learned positions you haven't. "Learn new moves" is the primary action, and "Back to Today" is always offered, since training hides the tab bar.
- **Statistics:** before the first review, one "start your first session" step replaces a grid of zeros.
- Move tree: the collapse toggle for variations sits on the variation rail, not on a row of its own.
- Opening search: shorter placeholder, and no auto-focus on touch screens, so the keyboard doesn't cover the list.
- Chess.com declined OAuth access (2026-10-02). Their sign-in button stays hidden (no credentials on the server). Importing Chess.com games by username still works.

---

## Translations — 20 languages (2026-10-02)

**Built**
- Gettext-style i18n: English text is the key. `t()`, `tn()` (Intl.PluralRules), `tx()` (rich text), `msg()` (marks constants). Catalogs in `packages/shared/locales/<lang>.json`, lazy-loaded; Settings → Language (Automatic follows the device).
- Languages: en, ar, de, es, fa, fr, he, hi, id, it, ja, ko, nl, pl, pt (BR), ru, tr, uk, vi, zh (Simplified). 715 strings, 43 with plurals; every catalog is complete.
- RTL for he/ar/fa: logical CSS properties, mirrored chevrons/toggles, chess notation isolated LTR.
- Push nudges are sent in the subscriber's language (`push_subs.lang`, migration 0007); the AI coach answers in the app language.
- iOS: `CFBundleLocalizations` + `<lang>.lproj/InfoPlist.strings`, so the App Store lists the languages and the web view reports the device language. Android: `locales_config.xml` (per-app language setting on Android 13+).

**How to try**: Settings → Language, or set the device language. `pnpm --filter @mainline/web i18n --check` re-extracts strings and fails on missing translations or lost `{placeholders}`.

**Known**: opening names (Lichess database), font and piece-set names stay in English as proper names.

## Guided opening builder + drag fix (2026-10-03)

**Built**
- Repertoire builder "Guided" mode (on by default, toggle in the header). On your move the board shows an arrow for the top pick and the panel below lists up to 8 candidates: piece, SAN, eval after the move, master share, club score at your rating, games, and tags (📖 By the book, 🤖 Engine's pick, 💎 Hidden gem, 🏆 Club crusher, 🍿 Crowd favourite, 🎁 Surprise weapon, 🤨 Dubious, ✅ In your repertoire, 🧩 Goes with your repertoire). Play the arrow, drag another piece, or tap a row.
- After your move the opponent answers at once: your prepared reply if there is one, else what players at your rating play most (else masters). Out of book it waits for you. On their turn the panel lists popular replies to branch with.
- Opening library → Play as White/Black now builds from the starting position (the opening's moves become the first line) and continues guided from there.
- Rename a repertoire by tapping its name in the builder header.
- Board drag: the lifted piece now stays exactly under the finger/cursor (the old `scale` on the dragged piece multiplied chessground's translate).
- Logic in `packages/shared/src/guide.ts` (unit-tested); e2e `guide.spec.ts`.

## Accurate, instant guide tags (2026-10-03)

- Tag rules tightened (all in `guideCandidates`): engine tags (🤖 💎 🤨 and the engine checks inside 🏆 🎁) wait for a search of the position itself at depth ≥ 16; 🤖 = within 0.01 expected score (~0.1 pawn) of best; 🤨 Dubious (was "Living dangerously") = more than 0.08 (~1 pawn) worse; 🏆 and 🎁 need ≥ 100 games, a 95% lower bound on the score (≥ 50% / ≥ 52%) and an engine-sound move; 📖 needs ≥ 50 master games, 💎 and 🎁 ≥ 100. Moves with no eval and few games are left out once the engine has spoken. Master shares under 1% show one significant digit.
- "What the tags mean" (? in the panel header) lists every tag with its exact rule; each tag's tooltip says the same.
- `GET /api/guide`: explorer (rating band + masters), the position's eval and the eval after each popular move the position's eval doesn't cover — one round trip, cached in Postgres/LRU. The device's Stockfish only fills gaps. The client keeps bundles in memory + IndexedDB (instant revisits, offline) and prefetches along the arrow (after the top pick and the guide's reply), so each next step is ready at once (~0 ms measured on real data).
- Nightly warm-up (`warmGuides`, after the repertoire prefetch): every position along the opening library's lines, shallowest first, default rating band, within a Lichess request budget. Cloud-eval misses are remembered for 30 days so the warm-up keeps moving forward.

## Guide on both sides, opening names, reachable sheet buttons, drag that follows the board (2026-10-03)

- The guide now rates the side to move on both turns: on the opponent's turn the panel shows their likely moves with the same tags, evals and stats (rated from their side), so you can see what's coming and branch for it.
- Each suggestion shows the named opening or variation it leads to (bundled lichess-org/chess-openings table).
- The board draws the top three suggestions as arrows (bold for the top pick; green on your turn, red on theirs), each pinned with its leading tag's icon.
- iOS: the native tab bar floats above the web view and covered bottom-sheet footers (the Create buttons). It now hides while any sheet or full-screen moment is open (`ui/overlay.ts`).
- Board drag: chessground caches the board's position and refreshes it only on window scroll/resize, so content loading in above the board left the lifted piece trailing the finger (or grabbing the wrong square). The board now re-measures on every press and move.

## Their move is yours to pick, your own games in the guide, ready-made repertoires, engine freeze, piece sets (2026-10-05)

- **Opponent's reply is no longer played for you.** On their turn the guide lists their likely moves (tags, evals, opening names, red arrows); tap one to prepare your answer to it. "Play their most likely reply for me" (switch in the panel on their turn, off by default) brings back the automatic reply.
- **Your own games in the suggestions.** Every candidate, on both turns, shows "You: 64% in 11 games": how you scored after that move in your imported games from that exact position. Moves from at least two of your games always appear, even if the databases barely know them. Two new tags: 🎯 Works for you (≥ 60% over ≥ 5 games) and 🩹 Trouble for you (≤ 40% over ≥ 3 games). Logic: `myMovesByPosition` (games.ts) and `guideCandidates({ mine })`.
- **Ready-made repertoires** (Library → New → Ready-made repertoires, the ✨ button in an empty colour section, or a root folder's menu): 16 complete repertoires, each answering every main reply a few moves deep.
  - White 1.e4: Italian + Alapin, Ruy Lopez + Open Sicilian, Vienna + Grand Prix, King's Gambit + Smith-Morra (each also covers the Caro-Kann, French, Scandinavian, Alekhine, Pirc/Modern and Nimzowitsch).
  - White 1.d4: London, Queen's Gambit, Catalan, Trompowsky + London (each also covers the Nimzo/KID/Grünfeld/Benoni/Dutch/Budapest/Benko as fits).
  - Black: Caro-Kann, Najdorf, French, 1…e5 Berlin; QGD, Slav, King's Indian, Nimzo + Queen's Indian.
  - The combos are built from shared per-reply fragments (`lib/templates.ts`). A unit test checks every move is legal and that no repertoire gives two different moves in one position, transpositions included. The White 1.e4 sets were also checked move by move against the master and club databases (through `/api/guide`): the only rarely played moves are the ones each opening is built on (2.Nc3, 2.f4, 2.d4 in the Morra).
- **Fixed: the builder froze desktop Chrome** whenever the on-device engine ran (offline, or for positions the server hadn't analysed), from the second visit on. The service worker answered for the threaded Stockfish build's own thread workers, which then failed to start and retried until the page hung. The threaded build now bypasses the service worker; the single-threaded build stays cached (and is pre-cached on install) for offline use.
- **Fixed: changing the piece set did nothing** until a reload. The board's built-in pieces loaded after the chosen set and won on equal CSS specificity; the chosen set now always wins.
- Desktop builder: the guide panel scrolls on its own, so the panels below (Coverage, Coach…) always keep room.

## The library as players think about it: colour › first move › opening › lines (2026-10-06)

- **Hierarchy.** The Repertoire tab drills down: As White / As Black → 1.e4 / 1.d4 / 1.c4 (Black: vs 1.e4 …) → one folder per opening (White: “vs Caro-Kann (1…c6)”, Black: “Sicilian (1…c5)”) → its lines. Folders remember the position they stand for (`folders.root_moves_uci`), so “Build a line myself” starts right there with the guide on.
- **Practise any level.** Everything, one colour, a first move, an opening, or a single line: **Show me** walks every line with your moves shown (doesn't touch the schedule of positions you already know) and **Test me** plays random lines from memory (`/train?folder=…|color=…|reps=…`).
- **Ready-made openings** (`/library/ready`, `lib/packs.ts`): 36 sets with 2–7 named lines each. White sets are one system against one reply, with Black's main tries as the lines (e.g. 4 choices vs 1…e5: Italian, Ruy Lopez, Vienna, King's Gambit). Black sets are one defence, with White's tries as the lines (e.g. Najdorf: English Attack, 6.Bg5, quiet 6th moves, Moscow, Alapin, Closed/Grand Prix, Smith-Morra). The test checks that every line is legal and starts in its opening, and that no set ever disagrees with itself on your move, even through transpositions.
- **Ready-made lines are practised, not rebuilt.** Each one is tagged (`repertoires.source = pack:<set>:<line>`). Its page has no guide, the board only accepts the line's own moves, and Show me / Test me buttons are on it. An explicit **Edit this line** takes it over.
- **Your weakest opening.** Imported games are scored per colour × first move × reply. The opening that costs the most points (at least 5 games, under 50%) shows on Today, at the top of the library and on the ready-made page. It offers the matching set in one tap, or a test once you already have it. Each folder also shows your score there.
- **Sync.** Migration 0008 adds two nullable columns. The server keeps a stored value whenever an older client sends nothing for it.

## A Finder for openings, weak spots by move/opening/line, and study plans (2026-10-06)

- **Deeper tree.** White ready-made sets now get their own folder under the reply they answer: White › 1.e4 › Open Games (1…e5) › Vienna Game / King's Gambit / Ruy Lopez › lines, and White › 1.d4 › Closed Games (1…d5) › Queen's Gambit / Catalan.
  - New sets: Catalan, Refuting the Englund (1.d4 e5), 1.Nf3 (Réti / KIA against 1…d5 and 1…Nf6) and 1.Nc3 (into 2.e4).
  - Folder names drop "vs".
  - Lines added by the previous version are moved into their system's folder once (`tidyPackLines`).
  - Ready-made systems that differ on purpose (Vienna and Spanish side by side) no longer raise the "repertoires disagree" banner. Only your own lines do.
- **Finder-style library.** On wide screens there's a sidebar folder tree, back/forward buttons and a path bar.
  - Click selects, ⌘-click toggles and ⇧-click extends. Double-click or ⌘O opens, ⌘↑ goes to the parent, and Enter renames inline.
  - ⌘⌫ / Delete deletes with undo, ⌘A selects all and ⌘⇧N makes a new folder.
  - Drag any selection onto a folder in the list, the sidebar or the path bar; White and Black stay separate, and Undo is offered.
  - Right-click has Open, Show me, Test me, Make a plan, New folder inside, Rename, Move to (a folder tree sheet), Export and Delete.
  - On phones a tap opens a folder, and a long press (or Select) starts multi-select with a bottom bar.
- **Weak spots (`/focus`, `lib/weakness.ts`).** Training answers (misses in the last 90 days) and imported games are rated with priors (20% misses, 50% score) and weighted by how much evidence there is.
  - Each game is credited to the line it followed longest.
  - The report ranks lines, folders and moves. A move covers everything after it, and when all the answers to a move go wrong it lifts to that move ("After 1.e4 e5 2.Nc3").
  - Practice can now be scoped to a position (`at=`): lines through it, with your earlier moves auto-played, plus drills and quizzes from it.
- **Study plans (`/plan`, `lib/plan.ts`).** Pick a focus (suggested weak spots, everything, a colour, any folder or line), 3–14 days, 10–45 minutes a day, and which session kinds to include.
  - Day 1 shows and teaches the moves. The middle days rotate through the weakest parts with quizzes. The last day is an exam.
  - Finished sessions tick their task off automatically. Tasks can also be ticked or removed by hand.
  - Today shows today's sessions, or the one thing to work on.
  - Plans are kept on this device.
- `Field group` fixes button sets inside a `<label>`, where clicking the label text used to press the first button.

## Repertoires hold lines; lines are edited move by move (2026-10-06)

- **A repertoire is a folder.** "New repertoire…" makes a folder with an optional starting position (and a parent to sit in). Inside it you make lines, sub-repertoires or plain folders: from the New menu, the right-click menu ("New line inside", "New repertoire inside…") or the buttons under the list. New lines start from the repertoire's moves. Folder rows count their lines.
- **The line editor (`builder/LinePanel.tsx`).** The builder now leads with the line itself: its starting moves greyed, then every move as a tappable chip, the way on from where you stand, and fork marks where it splits. For the selected move:
  - *End the line here*: everything after it goes (`cutAfter`).
  - *Change {move}*: it and what follows go, and the board waits for the replacement.
  - *Delete {move}*.
  - *New line from here* (`branchLine`): a sibling line with the moves so far, opened at that point. On a ready-made line this makes a line of your own.
  - Every action can be undone.
- **Branching while playing.** A reply played where the line already has one shows "{move} branches off this line — Make it a new line". The new line takes that move and everything after it (`branchLine` with `take`), and the original line is left as it was.

## Folders only, suggestions ordered by your other lines, their moves are yours, Ask AI (2026-10-08)

- **One container: the folder.** "Repertoire" and "folder" were the same thing under two names. Now there's only "New folder…": pick where it goes, optionally add the moves it stands for (continuing from its parent's, e.g. `e5` inside `1.e4`), and leave the name empty to have it named after the opening. White › 1.e4 › e5 › Spanish › lines is built by nesting folders; lines start from their folder's moves (`library/NewFolderSheet.tsx`).
- **Suggestion order (`guideCandidates`).** New `family` input/tag ("In your other lines"): moves your other lines in the same folder (and folders inside it) play from this position. The list is grouped: your lines (this one and the others in the folder) → the best moves (engine pick, book, club crusher, works for you) → moves into positions your repertoire covers → hidden gems and surprise weapons → the rest → anything the engine calls dubious. So a move your other lines play goes to the bottom when it's genuinely bad.
- **Their moves are yours to choose.** The auto-reply toggle and the `autoReply` pref are gone: the builder never plays the opponent's move; you pick one of their suggested replies or play any move for them.
- **Ask AI.** A sparkle button (floating on phones, in the sidebar on wide screens) opens a chat (`ui/Assistant.tsx`). Each question sends a plain-text context built on the device (`lib/assistant.ts`): folders and lines with their main moves, rating and speeds, the "About me" notes you write for it (`aiNotes` pref), and the line/position on screen. Server: `POST /api/assistant` (12/min, shares the coach's Gemini/Groq queue and daily budget, nothing stored).

## Streak reminders that follow the real streak, Ask AI docked beside the tab bar, folder settings (2026-10-08)
- Streak badge recomputes when the day turns (app left open overnight / brought back next morning), not only when reviews change.
- Web Push: for signed-in players the server derives streak, freezes and last practice day from the synced review log (every device), keeping the device's own report only when it is newer. A lost streak — or practice on the phone — shows up in web reminders.
- Opening the app clears reminders already in the notification centre (native: delivered local notifications by reminder id; web: service-worker notifications tagged due/streak/weekly), so an old "12-day streak" never lingers.
- Ask AI no longer floats over content: a round glass button docked beside the tab bar (web/Android), and on iOS a native Liquid Glass circle beside the SwiftUI bar (`action` in setTabs → `actionTapped`). It hides with the bar (sheets, training).
- Folder settings (gear on the folder page, "Folder settings…" in the context menu): name, where it lives, its moves (editable while nothing is built on them — lines start from them), delete with undo.

## The guide's replies in a second, not minutes (2026-10-09)
- **What happened.** Production logs showed `/api/guide` taking 60–126 s. Lichess cloud evals are fetched anonymously one at a time; after a 429 the client paused 60 s — and every request already queued behind it slept through the pause too, then fired as a burst (another 429, another minute). A guide answer waited on the position's own eval with no time limit, so "Their move" stayed a skeleton until the queue drained.
- **Server.** During a Lichess pause every waiting request fails at once (`LichessRateLimited`, 429 in milliseconds) instead of sleeping; background jobs wait the pause out themselves (`lichessPauseMs`). A guide answer always returns the explorer numbers; all its evals share one 3.5 s time box, and whatever misses it comes back as "not analysed" and lands in the cache for next time. Concurrent lookups of one position (guide + engine panel, prefetch + the visit it predicted) share one Lichess request. Children evals: 8 (matches what the guide shows).
- **Device.** If the server hasn't answered after 1.5 s the device's Stockfish starts at once (candidates come from its lines, the server's numbers join when they land); the guide request gives up after 12 s; the engine is loaded as soon as the guided builder opens; wide searches (8 lines) on phones stop at depth 18. An answer without explorer numbers isn't memoised, so the next look asks again.

## A bolder look, everywhere (2026-10-10)
- **Same app, bolder clothes.** Every screen, panel and sheet moved to one visual system: a tinted page with white cards (no borders, a soft shadow), big tight titles, section headings that read as headings, tonal secondary buttons, 44 pt touch targets. Nothing was added or removed — every feature, piece of information and navigation path is where it was; the tab bar, sidebar and Ask AI button are untouched.
- **Launch screen.** Plain background, no gradient, the lockup dead centre; the iOS and Android splash images were regenerated on the new page colours.
- **Text that used to clip.** Long titles, opponent names, stat labels and filter tabs wrap instead of truncating (French "Nouveau", German "Vorbereitung zu Ende", Italian "Obiettivo giornaliero"); the Explore title fits on two lines; the line editor's moves stay left-to-right in Arabic, Hebrew and Persian; sheets open on their title (or their field) instead of a focus ring on the close button.
- **Words.** The route error and loading pages, the coach's source line, "{wrong} of {total} wrong", the Auto-build explanation and MoveTree's "{n} variations" are now translated in all 19 languages; Italian "Retention" is "Ritenzione".

## Readable at every text size (2026-10-10)
- **Large text, for real.** With the phone's text size turned up (Dynamic Type, Android font size), every screen still fits: titles grow at half the rate of body text so "Today" and "Games" stay on a phone; pills, tabs, buttons and setting rows wrap or drop their control underneath instead of breaking words into letters or running off the screen; the Today stat strip, the Statistics tiles and the repertoire stats stack when there is no room; the guided builder's rows put the piece and the eval on one line and the details below; theme names in Settings take their own line under the swatch.
- **Contrast.** Green result tiles and the daily-goal ring use a deeper green (white text now reads at 5:1), and error text, the folder delete button and the selection toolbar's delete icon use the darker red in dark mode (8.7:1, was 3.4:1). Every text colour in the two MainLine themes passes 4.5:1.
- **Small fixes.** The Explore "Set up position" link, the "Hidden gem" and other move tags, the first-move tabs on Ready-made openings and the rating stepper no longer overflow at large sizes; the tab bar keeps its width so its five labels never overlap; and the board editor, Explore and the line editor keep a usable board instead of shrinking it to make room for bigger text.

## Legal pages in the app's look (2026-10-10)
- **Privacy, terms, cookies, accessibility.** The four pages now look like the app: its light and dark colours, the knight-and-wordmark, the text on a card. They follow your text-size setting, the cookie list reads as a short list on a phone instead of a table that scrolls sideways, and the links at the foot are easy to tap.
- **Settings.** The legal links at the foot of Settings are bigger targets.
- **On the web.** The browser's title-bar colour follows your theme from the first frame, and a plain line explains that MainLine needs JavaScript if it is off.

## The last sweep (2026-10-10)
- **Installed web app.** The accessibility page opens as itself: the offline shell used to answer for it with the app's "Page not found" (the other three legal pages were already excluded). Web notifications show the knight as their status-bar badge instead of the colour icon.
- **Sharing the web address.** A link to MainLine now comes with a preview card: the lockup on the brand blue, a title and a one-line description.
- **One grey for each side.** The result bars, the eval bar, the engine's eval chips and the colour dots use the same white, draw-grey and black everywhere (there were three different blacks); the dimming behind sheets and the promotion picker is one shared tone.

## A tour of the app (2026-10-11)
- **How MainLine works.** A step-by-step tour of everything in the app, in 16 short chapters: getting around, Today, your repertoire and its folders, building a line, the tools under the board, training (with a board to try it on), the four ways to practise, goal and streak, your games, weak spots and study plans, looking things up, Ask AI and Settings. Each chapter has a picture of the screen it explains and a link to open it.
- **First run.** The tour follows the welcome setup, and you can skip it at any point. Afterwards it's under Tools on Today and in Settings, and it reopens where you left it.
- **In every language.** The tour is in all 20 languages, using the app's own words for every button it mentions.

## Opponent prep, rebuilt (2026-10-15)
- **Lines to prepare.** Enter your next opponent and see, as White and as Black, the lines they really play: the moves, how many of their games went that way, how they score and when they last played it.
- **Your repertoire.** Each line shows where your preparation ends or which of their moves you haven't prepared, with a button to add it.
- **Clear numbers.** Real game counts replace the old percentages, with a filter by time control.

## Opponent prep from Today (2026-10-25)
- **One tap away.** Opponent prep is now the first of the Tools on Today, and opens straight at the opponent search.
- **While it reads.** Looking up an opponent says what it is doing: reading up to 500 of their games can take half a minute.

## New App Store screenshots, 1.0.1 (2026-11-12)
- **The store page.** Eight panels for iPhone and iPad, the same story on both: prep for your next opponent, your games checked against your repertoire, choosing moves that score, weak spots, the guide, remembering lines, the coach, a few minutes a day. Each shows the real iOS app inside a drawn device; one brand colour family (royal blue, ink navy, two tints).
- **How they're made.** `tools/store-screenshots/` (run-capture.sh → render.py). The web app built with `VITE_STORE_DEMO=1` carries a demo player (`apps/web/src/demo/storeDemo.ts`): a library, a few weeks of training, their games and an opponent's, every /api/ call answered on the device. Store builds never contain it.
- **The app itself** works exactly as in 1.0.0.

## 1.0.2: your account, safer (2026-11-30)
- **Sign out other devices.** Settings ends your sign-in on every other device; this one stays signed in.
- **Idle sign-ins expire.** After 90 days without opening MainLine, you sign in again.
- **The coach, shared fairly.** Each player, and each guest network, has a daily share of the coach under the overall limit.
- **Behind the scenes.** Rate limits on every open route, generic error messages, dependencies up to date, and one copy of every rule the server and the app share.

## 1.0.3: hints, safer inside (2026-12-01)
- **Why this move.** When you miss a move in a ready-made opening, Learn and Review now explain the idea behind it in one line, in all 20 languages. Every hint was checked against the board and the engine before it shipped.
- **Switching accounts.** Signing in as a different person on the same phone or computer now loads that person's whole library instead of skipping what they had before.
- **Clearer words.** "Sign out other devices" reads better in Polish and Hindi.
- **Behind the scenes.** Every known security warning in the app's building blocks is fixed.

## 1.0.4: a new launch animation (2026-12-01)
- **A new launch animation, drawn by the app itself.** The opening is now drawn in code instead of played from a video-style file: the same knight and MainLine lettering, the same timing, but sharper on every screen, in light and dark, and it follows your theme colour exactly. Tap to skip, as before; with Reduce Motion on, it simply fades in.

## 1.0.5: the knight draws itself at launch (2026-12-01)
- **The launch builds the knight.** Instead of growing the finished knight from a point, the opening now draws it stroke by stroke: the crest of the neck, then the brow and muzzle, the curl of the throat, and the three flourishes at the foot, before MainLine is lettered beside it. Same timing, same hand-off; tap to skip, and Reduce Motion still just fades in.
- **A plain first frame.** The native launch screen on iPhone, iPad and Android is now only the background colour (light and dark), matching the animation's first frame, so no finished logo flashes before it draws.
- **Safer sign-in and reminders.** Reminders are tied to the account that set them and are released when you sign out, and the app's pages now run only our own scripts.
