# Changelog

Every release of the Glass Government app is listed here, newest first. Versions follow [Semantic Versioning](https://semver.org/); while the version starts with `0.`, releases are test builds and anything can change. How releases are made: [docs/RELEASING.md](./docs/RELEASING.md).

Write notes under **Unreleased** as changes land, in plain words a tester can check. `tools/release.sh` moves them under the new version.

## [Unreleased]

## [0.1.0] - 2026-12-05

First versioned test build: Expo SDK 58, the full-screen reader, and the fixes and requests from the first iPhone test round.

### Added
- Settings (gear in every tab header): Light, Dark or Match phone, and an app-wide text size from 85% to 150%.
- Self-test in Settings: checks the feeds, the catalog checksum, saved files and one sample download, with a report to share.
- Library search bar and record thumbnails.
- Listen from this page, this page only, or a chosen paragraph; Pause, Resume and Stop in every tab header while a record is read aloud.
- Full-screen reader for PDFs, images, text and tables, with search, citation and Listen; archived web pages open in the browser.
- The Glass Government magnifier app icon and splash screen.
- The version and build number in Settings and in the self-test report.

### Changed
- The app opens on Library instead of Meetings.
- Record screens use more of the screen width; the PDF preview runs edge to edge.
- Library summaries show as one tidy line instead of raw page text.

### Fixed
- The catalog's SHA-256 checksum is now checked on phones (sync used to skip it without saying so), and a catalog that cannot be verified is refused.
- Zooming a PDF no longer makes the page flash.
- Library and Dossiers update after saving a file or wiping local data, and an empty Library downloads the catalog again.
- Saved documents open only from verified local files, and no copy is left in a viewer cache.
