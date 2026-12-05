# Building Glass Government Mobile

Source is edited and committed on one machine; dependencies, tests and native builds run on a separate Linux build host, which never edits source. Either can be the same machine if it has the disk for it (expect about 5 GB for `node_modules/` plus Android output, and over 4 GB of Gradle cache).

## Toolchain

| Tool | Version |
|---|---|
| Node.js | 22.13 or later in the 22 line (`.nvmrc`; tested with 22.14.0, npm 10.9.2) |
| Java | OpenJDK 17 |
| Xcode (iOS builds) | 26 or later (Swift 6.2); Expo SDK 58 does not build with Xcode 16 |
| Android SDK | `platform-tools`, `platforms;android-35`, `build-tools;35.0.0`, `build-tools;34.0.0`, `ndk;26.1.10909125` |

Machine-specific paths (Node, Java, Android SDK, cache locations, the LLM_WIKI checkout) go in `.envrc.local`, which git ignores. Copy `.envrc.local.example` and fill it in. `.envrc` loads it, through direnv or `source .envrc`.

## Getting source to the build host

The build host's checkout is a git repo that accepts pushes into its working tree, so the source machine pushes and nothing is copied by hand. Ignored files there (`node_modules/`, `android/`, `.envrc.local`) are left alone.

One-time setup:

```bash
# on the build host, inside its checkout
git config receive.denyCurrentBranch updateInstead
# on the source machine
git remote add build <build-host>:<checkout>
```

Then, before every build:

```bash
git push build main
```

The push is refused if the build host's checkout has uncommitted edits. That is on purpose: source is never edited there.

## Checks

```bash
npm ci
npm run typecheck
npm test
npx expo-doctor
npx expo-modules-autolinking resolve --platform android --json   # must list file-hasher and tts-media-session
npx expo-modules-autolinking resolve --platform ios --json
npx expo export --platform android --output-dir /tmp/gg-export-android
npx expo export --platform ios --output-dir /tmp/gg-export-ios
```

CI (`.github/workflows/native-build.yml`) runs the same checks.

## Android

```bash
CI=1 npx expo prebuild --platform android --clean
cd android && ./gradlew assembleDebug --no-daemon
```

A clean first build took about 27 minutes. The **debug** APK needs a running Metro dev server; it is not usable on its own. For an APK you can install and open with no computer attached, use a numbered release: its APK is built and signed by `.github/workflows/release.yml` ([RELEASING.md](./RELEASING.md)).

### On a shared build host

`expo prebuild` regenerates `android/gradle.properties` with parallel builds on every core and a 2 GB heap, plus separate Kotlin and native compiler processes. On an 8-core, 15 GB machine running other services, that reached load 22 and left the machine unreachable over SSH until the build eased off. Two limits keep the host usable:

1. Gradle settings in `$GRADLE_USER_HOME/gradle.properties` override the project's and survive prebuild:

   ```properties
   org.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=768m
   org.gradle.workers.max=4
   org.gradle.parallel=true
   org.gradle.daemon=false
   kotlin.daemon.jvmargs=-Xmx1536m
   ```

2. A hard memory ceiling and low priority for the whole build (Linux with systemd):

   ```bash
   cd android && systemd-run --user --scope -p MemoryHigh=7G -p MemoryMax=9G \
     nice -n 10 ionice -c3 ./gradlew assembleDebug --no-daemon
   ```

   Over `MemoryHigh` the build is slowed; over `MemoryMax` it is killed, not the host.

### Testing on the emulator

The build host can run the debug APK in a headless Android emulator, with Metro serving this checkout: [ANDROID_EMULATOR.md](./ANDROID_EMULATOR.md). `tools/android-emulator.sh selftest` runs the in-app self-test from the command line.

## iOS

Testers should install a numbered release (GitHub Releases, see [RELEASING.md](./RELEASING.md)); the steps below apply to its `glass-government-X.Y.Z-unsigned.ipa` the same way.

No Mac build is set up (no Xcode installed for this project). The CI job `ios-unsigned-device-ipa` (on `macos-26` with Xcode 26, which SDK 58 needs for Swift 6.2; or by `workflow_dispatch`) builds `GlassGovernment-unsigned.ipa`, a Release ARM64 build with the JS bundle embedded. To install it on an iPhone:

1. Download the `glass-government-mobile-ios-unsigned-ipa` artifact.
2. Sign and install over USB with a free Apple ID, using Sideloadly or AltServer / SideStore. A free account's signature lasts 7 days, so the app has to be re-signed every week. The build needs iOS 16.4 or later.
3. First install only, on the phone: trust the signing Apple ID in **Settings → General → VPN & Device Management**, then turn on **Settings → Privacy & Security → Developer Mode** (the phone restarts). The Developer Mode switch only appears once a sideloaded app is installed.

## Keeping in step with the website

Design tokens and feed contracts come from the LLM_WIKI repo (`roomkit` and `legiskit`); set `LLM_WIKI` in `.envrc.local`. `CONTRACT_LOCK.json` pins the hash of every upstream file the app depends on. After an LLM_WIKI commit touches any of them:

```bash
tools/refresh-contract.sh           # regenerate tokens, rewrite the lock, check both
tools/refresh-contract.sh --check   # check only
```

Review `git diff`, commit, then sync to the build host and re-run the checks.

## Last verified build (2026-12-04, Expo SDK 52; superseded by SDK 58, see DEPENDENCIES.md)

- `tsc --noEmit`: 0 errors. Jest: 10 suites, 53 tests passed. `expo-doctor`: 18/18.
- Both local native modules autolink on iOS and Android.
- Metro export: Android 1,232 modules + 49 assets; iOS 1,234 modules + 48 assets; all 7 `.ttf` fonts present.
- Prebuild: iOS `Info.plist` has `UIBackgroundModes: [audio]`, `NSCalendarsUsageDescription`, `UIAppFonts`. Android manifest has `FOREGROUND_SERVICE_MEDIA_PLAYBACK` and `TtsPlaybackService` (`foregroundServiceType="mediaPlayback"`).
- `assembleDebug`: 169 MB APK containing the 7 fonts and the `FileHasherModule`, `TtsMediaSessionModule` and `TtsPlaybackService` classes.

Physical-device QA is still to do: `docs/ARCHITECTURE.md` section 5.
