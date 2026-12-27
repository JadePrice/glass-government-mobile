# Changelog

Every release of the Glass Government app is listed here, newest first. Versions follow [Semantic Versioning](https://semver.org/); while the version starts with `0.`, releases are test builds and anything can change. How releases are made: [docs/RELEASING.md](./docs/RELEASING.md).

Write notes under **Unreleased** as changes land, in plain words a tester can check. `tools/release.sh` moves them under the new version.

## [Unreleased]

## [0.4.7] - 2026-12-27

### Added
- Settings now links to Glass Government on YouTube, Facebook and Instagram. They open in your browser.
- The **Listen** tab shows the page's text. Tap a paragraph to start listening there.

### Changed
- Read aloud uses the usual play, pause, skip and stop symbols instead of words.
- Full-screen reader: the read-aloud player is one row, so more of the page stays in view. Speed and voice are under **More**.
- The privacy policy now says the app keeps recent previews of records you opened on your device, along with any records you save offline.

### Fixed
- Full-screen reader: **Read aloud** no longer skips the first paragraph of a page, pausing keeps your place, and the skip buttons move the voice along with the page.

## [0.4.6] - 2026-12-26

### Changed
- **Library** is now the first tab, followed by Meetings, Search and Saved.
- Opening a record loads its document preview by itself for files up to 50 MB (it was 25 MB). Larger files still show **Load preview** with the size, so a very big download never starts without a tap.
- Notices are smaller and stay closed. The preview notice, your civic briefing and a record's "About these records" notice are remembered once you close them. The briefing returns only for new search matches or another open request. A closed record notice leaves a one-line link that opens it again.
- Short confirmations such as "Added to Favorites." clear by themselves after six seconds, without moving the buttons around them. Errors and instructions stay until you close them.
- The live status notice in Meetings and the catalog sync notice in Library can be closed. The line that says how old the schedule is always stays.

### Added
- **Show hidden notices again** in Settings.

### Fixed
- Meetings now says when the schedule was last checked at its source. It used to show the time our server built the file, so an old schedule could look like today's. A schedule last checked more than two days ago is labeled **Stale copy**.
- An old answer from our live meeting lookup no longer replaces a newer saved schedule or its date.
- New meetings show up in Meetings as soon as they download, not on your next visit, and a meeting listed by two of our feeds appears once.
- If you leave one record for another while its preview is loading, the first record's file or error can no longer show up on the second.

## [0.4.5] - 2026-12-26

### Removed
- The **Direct Legistar fallback** setting. The app now gets meetings only from Glass Government's own sites. When live meeting data is unavailable, Meetings still shows the calendar schedule with a notice.

### Changed
- The privacy policy says our web server's log no longer keeps IP addresses.

## [0.4.4] - 2026-12-25

### Added
- Search understands common Spanish words, such as "policía" or "cámaras corporales", and shows the English words it also searched for. Records and the app itself are still in English.

### Changed
- The launch screen has a dark version for devices set to Dark.
- Colors are easier to read. In Dark, green, yellow and red messages are light text on dark. In Light, yellow warnings and the favorite star are darker. Button and text box outlines are stronger in both.
- Store builds no longer contain the code for the developer bridge. It was already switched off in them.

### Fixed
- VoiceOver on iPhone and iPad now speaks messages such as "Saved", errors, and how many records match a search.
- Voice Control: you can say the words you see on a button to press it.
- With Reduce Motion on, sheets no longer slide in.
- Saved at large text sizes: a long title no longer shrinks to one letter per line beside its buttons.
- A few lines of text ignored the text size in Settings.
- Search finds meetings on a new install. Before, it found none until you had opened **Meetings**.
- Search handles words with accents: "José" and "Jose" find the same records.

## [0.4.3] - 2026-12-25

### Added
- Settings > **Report a problem**: write what went wrong, see exactly what will be sent, and send it from your own email app. The app never sends reports by itself.
- If a screen fails, the app shows a message with **Try again** and **Email a report** instead of a blank screen.

### Changed
- The launch screen shows a stack of records under the Glass Government magnifying glass, with the Glass Government name below it on iPhone and iPad.

### Fixed
- Opening the app no longer flashes the word "index" after the launch picture, and the Library no longer slides in.
- iPad and wide screens: "Government" in the sidebar no longer drops its last letter to a new line.

## [0.4.2] - 2026-12-23

### Changed
- Settings > **Setup & interests** now opens on your saved choices, with **Save changes** and **Cancel**. Turning a topic off stops watching it.
- **Add to calendar** opens your phone's own new event form, filled in, for you to save. The app no longer asks for calendar access on Android or on iOS 17 and later.
- Records requests: **Open PDF** opens a response you attached.

### Fixed
- Pages with a text box on iPhone and iPad, such as records requests and meeting notes: you can now scroll to the buttons while the keyboard is open.
- Meetings at large text sizes: the buttons scroll with the page instead of filling the screen, and names no longer break inside a word.
- **Add to calendar** works. It failed every time in earlier versions.
- Records with a warning on the website now show it above the record in the app too, and notices include who to write to if a record identifies you.
- Records requests: choosing another agency after editing the letter now readdresses the letter, so it no longer goes to one office while naming another.
- Records requests: a letter is marked sent only if your email app opened. Saving or sending again updates the same request instead of adding a copy, and a failed save says so.
- Records requests: **Mark sent** sets the follow-up reminder it shows, and deleting a request cancels its reminder. Attached PDFs are kept with the app's files, where the system does not clear them.
- Watched searches notify you once per new match, not at every refresh, and new matches add to the ones you have not opened.
- Saved files are kept if the system moves the app's folder during an update.
- Meetings: the calendar opens on the next meeting instead of a blank day, also when the live service is unavailable, and every week lines up with its weekday names. In week view, days from the neighboring month are read out with the right month.
- Settings shows how much storage saved files use, and **Direct Legistar fallback** shows whether it is on.
- Reader: opening a second record while another is being read aloud no longer shows **Pause** on it, and the voice shows by name.
- Android: read aloud leaves the notification area when you swipe the app away while paused, or when speech fails. The app no longer asks for storage access.
- The records request screen has a proper title, and **Meetings** is no longer cut off in the iPad sidebar.
- The comment rehearsal timer no longer has a screen reader announce every second.
- A power map that cannot load says so instead of loading forever, and the Power Maps section on the Library screen lines up with the rest.
- A search or topic you just started watching no longer says "25 new". Only matches that arrive after you start watching count as new.
- The welcome screen shows once. It used to come back every time the app opened, and the place, ZIP code, topics and notification choice made there were not saved.
- **Skip** on the welcome screen no longer changes which place's meetings you follow.
- The status bar no longer covers the top of the welcome screen, so its title is readable and **Skip** works. On Android, the same fix applies to Feeds and Exports, the Legistar Catalog, Find Your Jurisdiction and the power map records sheet.

## [0.4.1] - 2026-12-23

### Fixed
- Release builds: the signature check on the Google Play file no longer rejects our own signing key. This stopped 0.4.0 from being released, so 0.4.1 is the first version with the 0.4.0 changes below.

## [0.4.0] - 2026-12-23

### Added
- Meetings: adaptive side-by-side Calendar view on iPad and wide screens, plus a Week / Month toggle.
- Meetings: quiet freshness note when showing cached or ICS meetings while the upstream records service is temporarily held.
- Meetings & Matters: local **Comment notes** scratchpad on meeting detail screens, and **"Draft records request"** / **"Request records on this matter"** actions.
- Records Requests (`/request/new`): zero-account Wisconsin open records request builder (Wis. Stat. §§ 19.31–19.39) that hands off to your own email app (`mailto:`) or Share sheet, schedules a 10-business-day local follow-up reminder, and lets you attach a response PDF under the Saved tab.
- Saved / Search: **Watch** toggle for search queries with `"N new"` badges after catalog or meeting syncs, plus **Export Brief (.md)** for dossiers.
- Reader: viewer-first layout, dual-page spread (`Two-page`) on wide screens, touch-scrollable PDF pages, keyboard zoom (`+` / `-` / `Cmd+0`), inline **Read Aloud** bar, **Full screen** toggle, and audio/video `MediaReader`.
- Settings & Accessibility: clickable gold star buttons (`#d49b00`) for favorites and starred bodies, Okabe-Ito **Colorblind** palette option, civic color tokens, MacBook/wide-screen `1.12x` text scaling, keyboard/mouse navigation (`Cmd/Ctrl+F`, `Escape`, arrow keys), and an in-app **Privacy & Data** (`/privacy`) screen.
- Self-Test & Dev Bridge: expanded self-test checks (meetings ICS/live status, allowlist, App Store readiness, accessibility) and an opt-in, localhost-only Developer Bridge (`tools/dev-bridge.mjs`) for automated UI testing.
- Library search works like the website's: results are ranked, with the matching words in bold and the page they were found on. It shows 20 results at a time with Show more and a line like "12 of 489 records match". When fewer than 5 records have every word, it falls back as the website does: without filler words like "the" or "how", then records with some of the words (most words first), then a spelling fix from the library's own words, offered as "Did you mean" and never applied on its own. A note says which.
- Library search suggestions: while you type, the top matches plus agencies, collections and record types that match, with counts; tap one to filter by it. With nothing typed, your recent searches (with Clear) and the newest records.
- Library: a record type filter (from the suggestions), shown as a chip you tap to clear.

### Changed
- Library lists show 20 records at a time with Show more, instead of every record at once.
- Collections with no dated records (the older FBI files and COINTELPRO) now take their place by the years they cover, as on the website, once the website's catalog includes those years.
- Search tab: excerpts show the matching words in bold instead of in [brackets].
- Settings: store builds no longer include the Developer testing section. The developer bridge is only in development builds and in test builds made on purpose (see docs/DEV_BRIDGE.md).
- Records Requests: the built-in Madison Police, Dane County, Sheriff and state DOJ contacts are replaced with checked ones. Agencies that take requests only through a form get an Open Request Form button instead of a blank email.

### Changed
- Library: a Sort row matches the website reading room: Collections, newest first (the default), Date (newest), Date (oldest) and Title (A-Z). Any sort but the default lists every matching record in one list.
- Library: collections are in the website's order, newest first, instead of largest first. Records in a collection are in the website's order instead of alphabetical. The first sync after updating reloads the catalog to pick up this order.

### Fixed
- Wipe all local data now also deletes PDFs you attached to a records request and copies of imported dossier files.
- Android: the app's data is no longer included in Google account backups. To move saved work to a new phone, export it first.
- Records Requests: the reminder says it is time to follow up, instead of saying 10 business days have passed.
- Records Requests: the app no longer says Wisconsin agencies respond in 10 business days. The law says "as soon as practicable and without delay" and sets no number of days. The follow-up reminder is still 10 business days.
- Privacy & Data: says that a street address typed into Find Your Jurisdiction goes from our server to the U.S. Census Bureau's geocoder, gives a contact address, and says this is not a government app. The address form says the same before you send anything.
- iOS: the app no longer asks Apple for push notification access, which it never used. Reminders still work; they are scheduled on the device.
- Library: the agency filter offers only agencies with records in what you are looking at, each with its count, so picking one never comes up empty. It uses the same agency names as the website's Agency filter.
- Search: a record filed under several agencies counts under each of them, and switching between All, Library and Meetings no longer leaves an agency picked that has no results.
- iOS: the calendar permission prompt says what the app uses it for. The app no longer declares Reminders access, which it never used (App Store review rejects vague or unused permission texts).
- Android: the release build no longer asks to draw over other apps (`SYSTEM_ALERT_WINDOW`), which it never used.

## [0.3.0] - 2026-12-09

### Added
- Power Maps: Library shows the power maps published on glassgovernment.org. Each map lists its parties and connections; tap a connection to read the quoted records behind it and open a cited record in the app. A map the site takes down leaves the app at the next sync.

### Changed
- The Dossiers tab is now called Saved. It holds dossiers, Favorites, starred bodies and offline files.
- Wipe all local data moved from the Saved tab to the bottom of Settings, with the same confirmation.
- Every button and filter is at least 48 points tall and wide (was 44), the Android minimum, on both platforms.
- Library: Feeds / Export and Sync catalog are in a Menu button at the top. Pull down still syncs. The agency filter shows only after you search, pick a filter or open a collection.
- Library: a record that lists several agencies now gives each one its own filter chip, and long agency names stay on one line.
- Library on iPad and other wide screens: the logo shows once, in the side rail, and section headings are a little larger.
- Record: Read, Save Offline and Favorite come right after the title and summary. Official source, Share, the file check (SHA-256) and Cite follow them.
- Record: the summary shows three lines with More and Less.
- Official source and Open archived page are plain buttons, no underline.
- Empty sections ("None listed") are one plain sentence instead of a badge, a heading and a sentence.
- Self-test: a feed the site has not published yet shows as a Note, not as something to check.

### Fixed
- Meetings no longer disappear when the daily offline meetings file and the live list refresh at the same time. Meetings from the live list stay, newer live details are not replaced by the older daily file, and searching agenda items still works after a live refresh.
- Wipe all local data now cancels meeting reminders too. Before, reminders you had set still went off after a wipe.
- Syncs that run at the same time (for example the meetings file, the calendar feed and the live list) no longer cancel each other's saved rows.
- Power maps: "Verified" dates show the right day. A date such as November 26 showed as November 25 in US time zones.
- Meetings: the "updated" time from the calendar feed shows as a date and time instead of a code like 20261204T120000Z.
- Self-test: when the daily meetings file is not published yet, the Note now says agenda items are not available offline (the Meetings list itself still works).

## [0.2.0] - 2026-12-07

### Added
- Favorites: tap Favorite on a record to keep it. Library has a Favorites filter next to All and Downloaded, favorited rows show a star, and Dossiers lists your favorites with Open and Remove. Favorites stay on this device; Wipe all local data clears them.
- Library opens on a hub: search, Recently Added, and Collections with record counts. Tap a collection, search, or choose a filter to see the records; "Browse all records" lists everything.
- A small Glass Government logo on the Library hub and in Settings, and a link to the full website.
- All text uses Atkinson Hyperlegible, a typeface designed to be easy to read. Record counts, page numbers and file sizes use it too instead of the narrow code font (hashes and links still use the code font).
- Meetings refreshes when you come back to the tab, and lists more Legistar jurisdictions, with Madison and Dane County first.
- Meetings calendar view, and exports: add a meeting to your calendar (.ics), or export meetings and records as CSV, JSON or Markdown from Feeds / Export.
- Records open faster: small files load a checked preview before you save them. Save Offline reuses that preview instead of downloading again.
- Tablets, iPad and Mac: a side navigation rail, larger type and covers, and two-pane record and reader screens on wide windows. Phone layouts are unchanged by this.
- Citations now match the website: Cite shows MLA 9th, Chicago 17th and APA 7th tabs (the ones the record has), a Copy citation button, and the page on its own line, such as "Page 2 of 6". Copy opens the share sheet, where you choose Copy.
- The record screen has a Cite button that opens the same panel without opening the reader. It replaces the old "Copy / Share citation" box.
- A saved copy now says how it was checked on this device: "Saved copy: matches the file we received (SHA-256). Checked on this device December 4, 2026." or "Saved copy: not checked on this device yet." (shown for unsaved records too). Verify integrity now updates the date.
- Multi-word Search groups tight matches (metadata or words near each other) before loose matches under "Mentions both words, far apart".
- Record headers include a Share button for the canonical Glass Government link and an "Open in browser" handoff for archived web page snapshots.

### Changed
- Text starts a step bigger (115%) on a new install. If you already picked a size in Settings, it stays.
- Removed the duplicate Appearance switcher from Dossiers (theme settings remain in Settings under the header gear).
- Aligned the Record offline delete button label (`Remove offline copy`) and singular `1 file` wording across Dossiers and Self-test.

### Fixed
- Save Offline no longer fails with "FileHasher.sha256File has been rejected" after a preview was loaded (it checked the saved copy before the copy had finished).
- Wipe all local data now clears the preview cache even if another folder can't be removed.
- In dark mode the iPhone and iPad status bar (time, battery) uses light ink, so it can be read again.
- The Glass Government logo shows the name as real text, so it is readable at every text size and in dark mode (it was a small picture of the name, and sat on a lighter box in dark mode).
- Record Summary joins the PDF's line wraps inside a paragraph, so sentences no longer break mid-line.
- On iPhone the back button on Record and Settings says "Back" instead of "(tabs)".
- The record's file check line no longer repeats its label ("Verified: File check: ...").
- Added safe-area top and bottom insets to the full-screen reader so the Close button and title no longer overlap the Android status bar (including at 150% text size).
- Full-screen reader "Cite this page" now falls back to the record's citation when per-page passage citations are absent, shows the page on its own line instead of adding "(p. N)" to the citation, keeps total page counts on non-OCR PDFs, and resets reader UI state when switching records.
- Library hides the Recently Added shelf while searching, and collection headers wrap without colliding with or clipping the record count at 150% text size.
- Record screen Summary cards drop lone leading page numbers and excessive blank lines.
- Offline Self-test feed errors display plain-language connection guidance instead of raw Java network exceptions.
- Search agency filter pills split on middle-dot separators cleanly and match "City of Madison" and "Dane County" records accurately.
- Citation panel keeps the selected style tab across re-renders, scales with the app text-size setting, and handles share-sheet cancellation errors safely.
- Catalog sync backfills citation styles when missing after an upgrade even if the catalog checksum has not changed, and handles null JSON fields safely.
- Offline downloads prefer the dedicated download URL, remove partial files after failures, and report unreadable local files cleanly during integrity checks.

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
