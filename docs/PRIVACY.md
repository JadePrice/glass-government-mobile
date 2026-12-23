# Privacy policy

This is what the Glass Government app collects, sends and keeps, checked against the code. The in-app **Privacy policy** screen (Settings, **Privacy and data**) (`app/privacy.tsx`) and the public privacy page at `https://glassgovernment.org/privacy` must say the same thing. If you change what the app sends or asks for, update this file and those pages in the same change.

## No accounts, no tracking

- There are no accounts and no sign-in.
- The app has no analytics, crash reporting, advertising or push-notification servers.
- Nothing in the app identifies you to us. Like any website, our servers see the IP address of each request the app makes, and which page or file it asks for. The `glassgovernment.org` web server keeps that log for about two weeks. The lookup service on `legis.glassgovernment.org` keeps no access log.
- Requests to our sites pass through Cloudflare, the network service we use, which also sees them.

## Where the app connects

The app connects only over HTTPS, so what it sends is encrypted on the way.

By default, the app only fetches from two sites we run (`src/data/allowlist.ts`):

- `glassgovernment.org`: the Reading Room catalog and files, power maps, meeting feeds, and the calendar feed.
- `legis.glassgovernment.org`: live meeting, agenda, vote and legislation data.

**Optional Direct Legistar fallback (`webapi.legistar.com`):** Off by default in Settings (`pref_direct_legistar_enabled`). When you turn it on, the app can fetch public meeting schedules directly from `https://webapi.legistar.com/v1/...` using your device's connection if Glass Government's proxy is held. Like any direct request, Legistar's servers see your IP address for those requests.

Links to official sources (Legistar, city and county sites, archive.org, foiafriend.org) open in a browser window. The app does not fetch them, but those sites see your visit.

## The one thing you can choose to send: your address

Find Your Jurisdiction works offline from your ZIP code. If you type a street address instead, the app sends that address to `legis.glassgovernment.org/legiskit/wi-lookup` to find your districts, and our server passes it to the U.S. Census Bureau's public geocoder (`scripts/legiskit/wi/lookup.py` in the server code). The Census Bureau gets the address from our server, not from your phone. We do not store it. This only happens when you ask for it. The app does not save the address or the answer on your device (`lookupWiAddress`, `cache: "no-store"`).

## Problem reports

The app never sends error reports by itself. It keeps its last ten errors on the device (`src/diagnostics/errorLog.ts`), with web and file paths, email addresses, long numbers and most quoted text removed. **Settings, Report a problem** shows the whole report, and the person sends it from their own email app or share sheet. We then see their email address and what they wrote. The technical details (app version, system version, recent errors) can be left out. **Wipe all local data** deletes the stored errors.

## Permissions

| Permission | Why | When it is asked for |
|---|---|---|
| Calendar (iOS 16 only) | Opens your phone's new event form when you tap Add to calendar. The app does not read your calendar. Android and iOS 17 or later need no permission for this | The first time you add a meeting on iOS 16 |
| Notifications | Meeting reminders you turn on, new matches for watched searches if you turn that on, and a follow-up reminder when you email a records request. They are scheduled on your device; no server sends them | At setup if you turn notifications on, the first time you turn on a reminder, or when you email a records request |
| Foreground media service (Android), background audio (iOS) | Keeps Read Aloud playing with the screen locked and shows its controls | Not a prompt; used only while Read Aloud plays |

The app does not ask for your location, contacts, camera, microphone or photos.

## What stays on your device

Everything below is stored only on your phone or tablet, in the app's own storage. Android backup to a Google account is turned off. Your phone's own backup or phone-to-phone transfer may still copy it, for example to iCloud on an iPhone. We never receive it.

- The Reading Room catalog, search index, and any records you save offline
- Meetings, agenda items and short-lived copies of live data
- Saved: dossiers, favorites, starred public bodies, reminders, watched searches, local meeting comment notes, and open records request drafts/tracking (`foia_requests`), with any PDF you attach
- Your settings (text size, theme, colorblind-safe palette, jurisdiction) and the ZIP code you enter at setup (`pref_user_zip`)
- Your last five Library searches, shown as suggestions. Searches never leave the device; **Clear** in the suggestion list forgets them.

Open records requests drafted in the app are handed off to your own email app (`mailto:`) or share sheet; nothing is sent through our servers.

Store builds do not include the **Developer bridge**. In development and test builds it is off by default and connects only to `ws://127.0.0.1:8765` on the device itself, for automated testing.

Dossier export makes a JSON file only when you tap Export, and you choose where it goes.

**Settings → Wipe all local data** deletes all of it: the database, saved files and settings (`wipeAllLocalData`). Uninstalling the app deletes it too. Meetings you added to your calendar and files you exported stay where you put them.

## Retracted records

When a record is taken down from the Reading Room, the app deletes its local copy at the next sync. A dossier that held it keeps a short note saying it was removed, so nothing disappears without a trace.

## Questions

Email glassgovernment@proton.me.
