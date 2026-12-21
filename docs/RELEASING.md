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

## Android signing key

Release APKs are signed with one key, so each release installs over the last. The workflow refuses to build without it rather than fall back to a shared debug key.

- Repository secrets: `ANDROID_RELEASE_KEYSTORE_B64` (the PKCS12 keystore, base64) and `ANDROID_RELEASE_KEYSTORE_PASSWORD` (store and key password; key alias `gg-release`).
- The owner keeps the keystore and its password outside the repo, with a backup. **Losing the key means the next release cannot install over the old one**: every tester would have to uninstall (losing saved records and dossiers) and install again.
- Never commit the keystore or put the password in a file in the repo.

The iOS IPA is unsigned; each tester signs it with their own Apple ID when sideloading (see [BUILDING.md](./BUILDING.md)). App Store or TestFlight distribution would need a paid Apple developer account and is not set up.

## Testing a release

- **Android emulator**: install the release APK (`tools/android-emulator.sh install glass-government-X.Y.Z.apk`). It runs without Metro, exactly as a tester's phone would. See [ANDROID_EMULATOR.md](./ANDROID_EMULATOR.md).
- **iPhone**: sideload the IPA; Settings shows the version.
- Report findings with the version and build number.
