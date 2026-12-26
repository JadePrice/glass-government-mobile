# Glass Government Mobile — Technical Architecture

This document covers the architecture, privacy boundaries, native modules, accessibility enforcement, and verification procedures for `glass-government-mobile` (Expo SDK 58, React Native `0.88.1`, Expo Router, strict TypeScript; exact versions in `package.json`).

---

## 1. Navigation & Screen Map (`app/`)

- **Root redirect (`app/index.tsx`):** Redirects `/` to `/(tabs)/library` (with a safe fallback view when rendered outside Expo Router in Jest).
- **Root Stack (`app/_layout.tsx`):** Loads pinned fonts via `expo-font` (`loadBundledFontsAsync`), passes `fontsLoaded` to `ThemeProvider`, renders `StatusBar`, and configures Stack routes with `Reduce Motion` awareness (`animation: reduceMotion ? "none" : "default"`).
- **Bottom Tabs (`app/(tabs)/_layout.tsx`):** Four primary tabs (Library is the start tab; tablets show them in `TabletNavRail`):
  1. **Meetings (`app/(tabs)/meetings/index.tsx`):** Jurisdiction picker (Madison and Dane County first, plus the nationwide Legistar catalog in `LegistarCatalogSheet`), adaptive side-by-side Calendar on iPad/wide screens (`MeetingsCalendar` with Month/Week views), ZIP Finder modal launcher, `All` / `Starred Bodies` / `Open for Registration` filter pills, offline schedule baseline hydrated immediately from SQLite, live registration status overlay (`parseLiveUpcoming` unwrapping `LiveFetchResult`), and quiet freshness notes when cached/ICS meetings are shown while upstream is held.
  2. **Library (`app/(tabs)/library/index.tsx`):** Opens on a hub (search, Recently Added, Power Maps when any are synced, Collections with counts). Choosing a collection, filter or search shows the record list: `All` / `Downloaded` / `Favorites` filters, clickable gold star buttons (`#d49b00`), per-agency chips, `Text-only record` (`file === null`) and `Verified offline` badges. Feeds / Export and Sync catalog sit in a Menu button.
  - **Power Map (`app/power-map/[slug].tsx`):** List-first view of one map's parties and connections, with the quoted records behind each connection (`src/data/powerMaps.ts`, table `power_maps`).
  3. **Search (`app/(tabs)/search/index.tsx`):** Unified FTS5 search (`searchAll`) across synced Reading Room documents, extracted OCR pages, and meeting agendas with automatic civic acronym expansion (`expandCivicQuery`), common/recent suggestions, recently added records, `Watch` toggle for saved-search alerts (`src/data/savedSearches.ts`), `?q=` deep-link support, and source/jurisdiction sub-filters.
  4. **Saved (`app/(tabs)/dossiers/index.tsx`):** The tab is titled Saved; its route keeps the old `dossiers` name. On-device dossier CRUD (`createDossier`, `renameDossier`, `deleteDossier`, `removeDossierItem`), Markdown brief export (`dossierToMarkdownBrief`), **Records Requests** tracker (`src/data/foiaRequests.ts`) with PDF response attachment, **Watched Searches** with `"N new"` badges, Favorites (`src/data/favorites.ts`, table `favorite_records`), portable JSON export/import (`exportDossiersJson`, `importDossiersJson` via `expo-sharing` and `expo-document-picker`), retraction tombstones, starred bodies, and offline PDF storage accounting and cleanup.
- **Settings (`app/settings.tsx`) & Privacy (`app/privacy.tsx`):** Text size (with `1.12x` wide-screen boost), Light/Dark/System theme, Default/Colorblind (Okabe-Ito) palette, the website link, in-app Privacy policy (`/privacy`), Feeds and exports, the self-test (`app/self-test.tsx`), opt-in localhost-only **Developer bridge** in development and test builds only (`src/dev/index.ts`, `src/dev/DevBridgeProvider.tsx`, `tools/dev-bridge.mjs`), and **Wipe all local data** (`WipeLocalDataSection`, `wipeAllLocalData`) at the bottom.
- **Detail & Action Routes:**
  - **Record Reader (`app/record/[slug].tsx` & `app/read/[slug].tsx`):** Viewer-first layout with `80%` wide / `72%` compact PDF frame, dual-page spread (`Two-page` on `width >= 760`), touch-scrollable PDF (`PdfReader`), keyboard zoom (`+`/`-`/`Cmd+0`), inline `ReadAloudBar`, **Full screen** toggle, audio/video `MediaReader` (`src/reader/MediaReader.tsx`), expandable provenance metadata (`sha256` and `view_sha256`), `ContentGate`, and page bookmarking.
  - **Meeting Detail (`app/meeting/[jurisdiction]/[id].tsx`):** "Take part" card tailored per jurisdiction, local **Comment notes** scratchpad (`src/data/meetingNotes.ts`), **"Draft records request"** handoff to `/request/new`, ordered agenda items with expandable roll-call member votes (`normalizeVotes` unwrapping `LiveFetchResult`), native Calendar export (`addMeetingToCalendar`), local reminder toggle initialized from `scheduled_reminders`, and dossier save.
  - **Legislative Matter (`app/matter/[jurisdiction]/[id].tsx`):** Sponsor list, chronological legislative history, `MatterRestrictViewViaWeb` warning banner when restricted, **"Request records on this matter"** handoff to `/request/new`, dossier save, and official Legistar attachment links handed off directly to the system browser (never rehosted).
  - **New Records Request (`app/request/new.tsx`):** Zero-account Wisconsin open records request builder (Wis. Stat. §§ 19.31–19.39) fed by `foia-templates.v1.json` (with `mobile-jurisdictions.v1.json` fallback), `mailto:` / Share handoff, and 10-business-day local follow-up reminders.

---

## 2. Data, Sync & Privacy Architecture (`src/`)

### 2.1 On-Device SQLite & FTS5 (`src/data/db.ts`)

`initDatabase()` initializes 12 relational tables and 2 FTS5 virtual tables (`tokenize='porter unicode61'`):

- **Reading Room:** `records`, `record_pages`, `records_fts`
- **Local Government:** `meetings`, `meeting_items`, `meetings_fts`
- **User Workspace:** `dossiers`, `dossier_items`, `favorite_records`, `starred_bodies`, `scheduled_reminders`, `saved_searches`, `meeting_notes`, `foia_requests`
- **Power Maps:** `power_maps`
- **Sync & Ephemeral Cache:** `sync_meta`, `api_cache`

### 2.2 Origin Allowlist (`src/data/allowlist.ts`)

- `assertAllowedFetchUrl(url)` permits **only** HTTPS URLs (or allowlisted `/library/`, `/feeds/`, `/legiskit/` relative paths resolved to `ORIGIN_GG` / `ORIGIN_LEGIS`) targeting `glassgovernment.org` or `legis.glassgovernment.org`, rejecting credentials and non-standard ports.
- `isAllowedExternalUrl(url)` restricts system-browser handoffs to 8 trusted civic domains (`glassgovernment.org`, `legistar.com`, `legistar1.com`, `cityofmadison.com`, `danecounty.gov`, `countyofdane.com`, `archive.org`, `foiafriend.org`) plus explicit `mailto:` recipients (`info@glassgovernment.org`, `county_board_recipients@danecounty.gov`).

### 2.3 Reading Room Sync & Retraction Purge (`src/data/roomSync.ts`)

- `syncReadingRoom()` fetches `https://glassgovernment.org/library/mobile/manifest.v1.json` and verifies `catalog.v1.json` against `manifest.catalog_sha256` before indexing.
- **Stateless Retraction Purge:** Any slug listed in `excluded_slugs`, appearing as a `redirects` source, or absent from the updated catalog is purged locally via SQLite transaction (and its local PDF file is deleted). Existing `dossier_items` pointing to that slug retain a user-visible `tombstone` (`RETRACTION_TOMBSTONE`) instead of orphaned content or silent disappearance. `purgeSingleSlug()` exposes single-slug removal.
- `fetchRecordPages()` caches per-page OCR text cleanly in `record_pages` and rebuilds `records_fts`.

### 2.4 Download & Verification Queue (`src/data/downloader.ts`)

- `downloadAndVerifyRecord()` serializes downloads through a single-concurrency promise queue (`enqueueDownload`) to protect mobile memory and storage.
- `shouldWarnCellular(bytes)` flags files `>= 25 MB` (`LARGE_FILE_BYTES = 25 * 1024 * 1024`) before transfer.
- `shouldAutoPreview(bytes)` lets a record load its preview when it opens, up to 50 MB (`AUTO_PREVIEW_MAX_BYTES`). Larger files show **Load preview** with the size.
- After download, `sha256File()` hashes the file on disk. On hash mismatch, the downloaded file is deleted immediately and `download_state` is set to `'failed'`.
- `verifyLocalRecordIntegrity()` re-hashes any saved PDF on demand; `getStorageSummary()` summarizes total verified offline bytes.

### 2.5 Legistar Hybrid Sync & District Lookup (`src/data/legisSync.ts`, `src/data/zipResolver.ts`)

- `syncStaticLegistar()` downloads the daily static exports (`mobile-meetings.v1.json`, `mobile-jurisdictions.v1.json`) for baseline offline browsing, agenda items and FTS5 indexing. It shares the `meetings` table with live and ICS rows, so it upserts by `(jurisdiction, event_id)` and never clears it: a feed row does not replace a cached row with a newer `as_of`, and `meeting_items` is replaced only for the feed's own jurisdictions. `rebuildMeetingFts()` rewrites one meeting's `meetings_fts` rows from its cached items; the static sync and `upsertMeetingsRows()` (live and ICS) both use it, so neither erases the other's search rows.
- `fetchUpstreamIcsMeetings()` reads `madison-dane-meetings.ics` for a fast first list; the Meetings list works from it and the live API even when the static feed is missing.
- Live endpoints (`fetchLiveUpcoming`, `fetchLiveMeeting`, `fetchLiveMatter`, `fetchItemVotes`) store short-lived responses in `api_cache`, retry HTTP 429 (`Retry-After` / exponential backoff), and return `{ data, mode, retrievedAt, rateLimited?, error? }` (`LiveFetchResult<T>`) so offline/stale fallbacks never pretend to be live data.
- `lookupWiAddress()` calls `POST /legiskit/wi-lookup` with `cache: "no-store"` and **never writes user street addresses or coordinates to `api_cache`**.
- `resolveZip()` (`resolve_zip`) runs completely offline against stored/default Dane County ZIP ranges and always attaches `certain: false` with municipal vs. county overlap caveats.

### 2.6 Unified Search & PII Masking (`src/search/fts.ts`)

- `maskSensitive()` strips SSN-shaped digit patterns before writing records or OCR text into `records_fts`.
- `expandCivicQuery()` expands acronyms (`alpr`, `bwc`, `foia`, `pfas`, `mou`, `nda`, `dcf`, `mpd`, `dcsx`, `rtcc`) using `SearchVocab` or built-in `CIVIC_ACRONYM_SYNONYMS` before querying `records_fts` and `meetings_fts` via `searchAll()`.

### 2.7 Local Reminders & Calendar (`src/reminders/localReminders.ts`)

- `scheduleMeetingReminder()` and `syncStarredBodyReminders()` schedule local notifications strictly on-device (`expo-notifications`) with persisted IDs in `scheduled_reminders` (`past-meeting`, `permission-denied`, `invalid-date` handled explicitly).
- `addMeetingToCalendar()` writes native calendar events (`expo-calendar`) including the official meeting URL, registration form URL (when present), and verification note.

---

## 3. Custom Native Modules & Config Plugins (`modules/`, `plugins/`)

Both custom Expo Modules live inside `modules/` and resolve via `expo-modules-autolinking` (each ships `package.json`, `expo-module.config.json`, `android/build.gradle`, `android/src/main/AndroidManifest.xml`, and `ios/*.podspec`):

### 3.1 `modules/file-hasher` (`FileHasher`)

- **Purpose:** Verify SHA-256 digests of large multi-hundred-megabyte civic PDFs without OOM crashes.
- **iOS (`FileHasherModule.swift`):** Uses `CryptoKit.SHA256` and `FileHandle.read(upToCount: 65_536)` inside `autoreleasepool` over 64 KB chunks.
- **Android (`FileHasherModule.kt`):** Uses `java.security.MessageDigest("SHA-256")` + `BufferedInputStream` (64 KB buffer), supporting both `file://` paths and Android `content://` URIs via `contentResolver`.

### 3.2 `modules/tts-media-session` (`TtsMediaSession`)

- **Purpose:** v1.0 background / lock-screen Read Aloud driven page-by-page from OCR text. Falls back to `expo-speech` cleanly in JS runtimes without native linking (`index.ts`).
- **JS Controller (`src/audio/readAloudController.ts`):** Coordinates `loadDocument`, `play`, `pause`, `resume`, `stop`, `nextPage`, `prevPage`, `goToPage`, rate clamping (`0.5x–2.0x`), voice selection (`getVoices`), generation counters to drop stale callbacks, and automatic page advance on `onPageFinished`. Surfaces `MACHINE_AUDIO_DISCLAIMER`.
- **iOS (`TtsMediaSessionModule.swift`):**
  - Activates `AVAudioSession` with `.playback`, `.spokenAudio`, and `options: []` (A2DP is implicit with `.playback`, avoiding `OSStatus -50` parameter errors).
  - Synthesizes speech via `AVSpeechSynthesizer`, updates `MPNowPlayingInfoCenter`, registers `MPRemoteCommandCenter` play/pause/toggle/next/prev targets, and handles `AVAudioSession.interruptionNotification`.
- **Android (`TtsMediaSessionModule.kt`, `TtsPlaybackService.kt`):**
  - Passes OCR page text via `@Volatile var pendingText` on `TtsPlaybackService` (with `EXTRA_TEXT` fallback under 100 KB) to prevent Binder `TransactionTooLargeException` on dense multi-page documents.
  - Runs `TtsPlaybackService` as a `mediaPlayback` foreground service (`NotificationCompat.MediaStyle`, `MediaSessionCompat`, `AudioFocusRequest`, `TextToSpeech` with `UtteranceProgressListener` offset tracking for pause/resume, guarded fallback small notification icon, and main-thread `Handler` + `AtomicBoolean` safety in `getVoices`).

### 3.3 Config Plugin (`plugins/withBackgroundAudio.js`)

- **iOS:** Ensures `UIBackgroundModes` includes `"audio"`.
- **Android:** Injects `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PLAYBACK` permissions and registers `org.glassgovernment.mobile.TtsPlaybackService` (`android:foregroundServiceType="mediaPlayback"`, `android:exported="false"`) inside `<application>`.

---

## 4. Design System, Typography & Accessibility (`src/theme/`, `assets/`)

- **Tokens (`tokens.generated.json`, `src/theme/tokens.ts`):** Warm parchment archival palette (`#f1ecdd` page background light / `#191511` dark) paired with high-contrast ink (`#291f18` light / `#e8e4dd` dark).
- **`ThemeContext.tsx`:**
  - Enforces **GG-RRPM-02**: active controls pair `colors.accent` background with `colors["on-accent"]` foreground (`>= 4.5:1` contrast in both light and dark modes).
  - Enforces `>= 48pt` (`TOUCH_TARGET_MIN = 48`, the Android minimum, used on both platforms) minimum interactive touch targets (`minTouchTargetStyle`).
  - Subscribes to `AccessibilityInfo.isReduceMotionEnabled` / `reduceMotionChanged`.
  - Switches `fontFamilies` from platform defaults (`Georgia`/`System`/`Menlo` on iOS, `serif`/`sans-serif`/`monospace` on Android) to bundled fonts (`Spectral-Regular`, `AtkinsonHyperlegible-Regular`, `AtkinsonHyperlegibleMono-Regular`) once `fontsLoaded` is true.
- **Native Assets (`assets/`):** Archival geometric mark icons (`icon.png` 1024x1024 RGB, `adaptive-icon.png` 1024x1024 RGBA within 66% safe zone, `splash-ios.png` 1200x1200 RGBA and, for Android, `splash-icon.png` 1152x1152 RGBA inside the 192dp circle Android shows, both on `#f7f5f0`, with `-dark` versions on `#191511` that `tools/make-dark-splash.py` makes from them, `notification-icon.png` 96x96 monochrome white silhouette) and 7 SHA-256-pinned Google Fonts TTFs under `assets/fonts/`.

---

## 5. Automated Verification & Physical-Device QA Checklist

### Automated Gates

- **TypeScript:** `npm run typecheck` (`tsc --noEmit`) — strict typecheck with 0 errors.
- **Unit & UI Integration (`__tests__/`):** `npm test` (`jest --runInBand`). Suites cover `roomSync` retractions and power maps, `downloader` queue/hashing, `legisSync` cache/429/wi-lookup privacy and the static-versus-live meetings cache, `fts` masking/synonyms, `dossiers` and favorites export/import/wipe, `zipResolver`, `localReminders`, `readAloudController`, the self-test, WCAG `ThemeContext` / component contracts, tablet layout, and `screenIntegration` routing/`LiveFetchResult` unwrapping. `__tests__/helpers/inMemoryDb.ts` is a small SQL interpreter, not SQLite: a `SELECT` from an FTS table runs as a search, so tests read raw FTS rows with `rowsOf()`.
- **Expo Project Health:** `npx expo-doctor` (18/18 checks) and `npx expo-modules-autolinking resolve` (both `android` and `ios`).
- **Metro Production Bundles:** `npx expo export --platform android` and `--platform ios`.
- **Native Compilation:**
  - Android: `CI=1 npx expo prebuild --platform android --clean` + `cd android && ./gradlew assembleDebug --no-daemon`.
  - iOS ($0 standalone device sideload): `CI=1 npx expo prebuild --platform ios --clean` + `pod install` + `xcodebuild -workspace GlassGovernment.xcworkspace -scheme GlassGovernment -configuration Release -sdk iphoneos CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGNING_IDENTITY="" build` -> packaged as `GlassGovernment-unsigned.ipa` (with embedded `main.jsbundle` for standalone use without Metro) in `.github/workflows/native-build.yml`, ready for USB signing via Sideloadly or AltServer/SideStore on a Developer Mode iPhone (7-day free Apple ID re-sign).

### Physical-Device QA (Before Public Release)

1. **Large PDF streaming SHA-256:** Download a >=100 MB Reading Room PDF on physical iOS and Android devices; confirm UI stays responsive, memory stays flat, >25 MB cellular prompt fires, and local re-verification passes.
2. **Lock-screen & background Read Aloud:** Start Listen mode on a multi-page OCR document, lock screen, test hardware/notification Play, Pause, Next Page, Prev Page, Bluetooth disconnect, and incoming phone-call interruption/resume.
3. **Accessibility:** Verify VoiceOver (iOS) and TalkBack (Android) focus order, announcements (`accessibilityLiveRegion`), >=48pt targets, Light/Dark contrast, 200% Dynamic Type / font scaling without clipped controls, and `Reduce Motion`.
4. **Offline retraction purge & wipe:** Save a record into a dossier, simulate a retracted slug in `excluded_slugs`, re-sync, verify local PDF + FTS entry are removed and the tombstone renders in Saved; verify Settings → `Wipe all local data` clears SQLite and disk storage completely.
