# Releasing

Every build that leaves CI for testers or users is a numbered release: a git tag `vX.Y.Z`, a CHANGELOG entry, and a GitHub release with the Android APK and AAB, the iOS IPA and their SHA-256 sums. Testers report against a version ("0.2.0 (build 3)" in Settings and in the self-test report), not a CI run number.

## Numbers

- **Version** `X.Y.Z` ([Semantic Versioning](https://semver.org/)), the same in `package.json`, `package-lock.json` and `app.json`. While it starts with `0.`, releases are test builds: they are marked prerelease and anything can change. `1.0.0` is the first release meant for the public.
  - **Z** (patch): fixes only.
  - **Y** (minor): new features or changed behavior.
  - **X** (major): after 1.0, changes that break saved data or feeds.
- **Build number**: one integer, `android.versionCode` and `ios.buildNumber` in `app.json`. It goes up by one with every release and never goes back; Android refuses to install a lower one over a higher one.
- `__tests__/release/version.test.ts` fails if the files disagree.

## Notes as you go

Add a line under `## [Unreleased]` in `CHANGELOG.md` with each change a tester could notice (Added, Changed, Fixed, Removed). Plain words; say what to check, not how the code works.

## Cutting a release

From a clean checkout of the commit to release (normally `main` after its pull requests are merged; a testing branch is fine while the version starts with `0.`):

```bash
tools/release.sh 0.2.0          # notes moved under 0.2.0, versions and build number bumped, commit + tag v0.2.0
git show --stat HEAD            # check it
git push origin HEAD && git push origin v0.2.0
```

Pushing the tag runs `.github/workflows/release.yml`:

1. **verify**: the tag matches `package.json`, `app.json` and a dated CHANGELOG section; typecheck and tests.
2. **android**: signed release APK (for direct install/testing) and signed Android App Bundle `.aab` (for Google Play), both with the JS bundle embedded and signature-checked.
3. **ios**: unsigned Release IPA for sideloading; the version inside it is checked against the tag (`app.json` also sets `ITSAppUsesNonExemptEncryption: false` for App Store Connect / TestFlight readiness).
4. **draft-release**: a **draft** GitHub release (prerelease for `0.x`) with `glass-government-X.Y.Z.apk`, `glass-government-X.Y.Z.aab`, `glass-government-X.Y.Z-unsigned.ipa`, `SHA256SUMS.txt`, and the CHANGELOG notes plus install steps.

The owner reads the draft and presses **Publish**. Nothing is public until then. If a job fails, fix it on the branch and cut the next patch version; never move or reuse a tag.

## From a finished branch to a tested release

The whole path, in order. Stop at the first step that fails: fix it and start again from step 1. After the tag is pushed, a fix means the next patch version.

1. **Check the branch.** `npm run typecheck && npm test`, and the two website checks in [PARITY.md](./PARITY.md#the-website-side), then push. The pull request runs the tests, the Android debug build and the unsigned iOS build.
2. **Run the iOS simulator pass** on the commit you will merge, for iPhone and iPad:

   ```bash
   gh workflow run ios-simulator-pass.yml --ref <branch>
   gh run watch <run id>
   gh run download <run id> -D <new empty folder>
   ```

   A push that touches `.maestro/ios-pass/` starts it by itself. Look at the screenshots too: a flow can pass on a screen that looks wrong. When a flow fails, first find out whether the app or the flow is out of date. Maestro cannot see inside Apple's New Event form, so check picture `42a` by eye. If Maestro did not start, or one download was slow, rerun that job: `gh run rerun <run id> --failed`.
3. **Merge** once every check is green on both devices.
4. **Cut the release** from a clean checkout of the merged `main`, as above, and wait for the Release workflow to finish. The tag also starts another simulator pass; check that one too before publishing.
5. **Download the draft and check it:**

   ```bash
   gh release download vX.Y.Z -D <new empty folder>
   cd <that folder> && shasum -a 256 -c SHA256SUMS.txt
   ```

6. **Test the update on the emulator.** Install the last release, save a record offline and draft a request. Then install the new APK over it without uninstalling (`tools/android-emulator.sh adb install -r <apk>`). It must install, show the new version in Settings, and still have both. The saved record must open with the network off. An APK signed with another key has to be uninstalled first, which clears the app's data.
7. **Test a new install.** Uninstall, install the new APK and check:
   - the welcome screen shows once, and not after a restart
   - Settings shows the version and build, and the self-test passes
   - a PDF opens, also in the full-screen reader
   - the meetings calendar opens on the next meeting, and **Add to calendar** opens a filled-in form (on a new emulator, Google Calendar shows its own welcome pages first)
   - a records request can be saved as a draft, reopened and deleted
   - read aloud plays, pauses from the notification, and leaves the notification area when the app is swiped away while paused
   - the app has only the permissions it needs (`adb shell dumpsys package org.glassgovernment.mobile`)
   - `tools/android-emulator.sh logs` shows no crashes

   Do not send a request or submit a form while testing. If the emulator is on another computer, run long test scripts there in the background: a laptop that goes to sleep drops the connection.
8. **Report** what passed, what failed and what was not checked. The owner then publishes the draft. TestFlight and Google Play are separate steps.

The emulator and simulators do not cover everything. Check VoiceOver, lock-screen audio and airplane mode on a real iPhone.

## Android signing key

Release APKs are signed with one key, so each release installs over the last. The workflow refuses to build without it rather than fall back to a shared debug key.

- Repository secrets: `ANDROID_RELEASE_KEYSTORE_B64` (the PKCS12 keystore, base64) and `ANDROID_RELEASE_KEYSTORE_PASSWORD` (store and key password; key alias `gg-release`).
- The owner keeps the keystore and its password outside the repo, with a backup. **Losing the key means the next release cannot install over the old one**: every tester would have to uninstall (losing saved records and dossiers) and install again.
- Never commit the keystore or put the password in a file in the repo.

The iOS IPA is unsigned; each tester signs it with their own Apple ID when sideloading (see [BUILDING.md](./BUILDING.md)). For TestFlight, see below.

## TestFlight

`.github/workflows/testflight.yml` signs an existing release tag and can upload it to App Store Connect. It runs only by hand.

One-time setup, by the owner:

1. In the Apple Developer portal, register the App ID `org.glassgovernment.mobile`. It needs no extra capabilities (no push).
2. In App Store Connect, create the app with that bundle ID.
3. In App Store Connect, **Users and Access > Integrations**, create a **Team** API key with the **Admin** role. Signing in CI is reported to fail with lesser roles. The `.p8` file downloads once; keep a backup outside the repo.
4. In the GitHub repo settings, create an environment named `app-store`, limit it to the `main` branch, and add the secrets `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (the whole file) and `APPLE_TEAM_ID`.

For each release: run **Actions > TestFlight** on `main` with the tag and **Upload** off. When that passes, run it again with **Upload** on. App Store Connect refuses a build number it already has, so a new upload needs a new release. Tags before `v0.4.0` are refused because they can carry the developer bridge.

## Testing a release

- **Android emulator**: install the release APK (`tools/android-emulator.sh install glass-government-X.Y.Z.apk`). It runs without Metro, exactly as a tester's phone would. See [ANDROID_EMULATOR.md](./ANDROID_EMULATOR.md).
- **iPhone**: sideload the IPA; Settings shows the version.
- Report findings with the version and build number.
