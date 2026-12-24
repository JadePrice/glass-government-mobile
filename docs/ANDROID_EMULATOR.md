# Testing on the Android emulator

A headless Android emulator on the Linux build host runs the real app (debug build, real network, real native modules), so a person or an agent can check a change before it goes to a phone. `tools/android-emulator.sh` does everything: start and stop, screenshots, tapping by accessibility label, and running the in-app self-test.

The emulator does not replace a real iPhone. It cannot check VoiceOver, iOS speech voices, the iOS PDF view, or anything about sideloading. Use it to catch problems before each round of phone testing.

## How it fits together

- The **debug APK** from CI (`glass-government-mobile-android-debug` artifact) has no JavaScript inside it. It loads the app's code from a Metro dev server.
- `up` starts Metro from this checkout and forwards it into the emulator (`adb reverse tcp:8081`), so **the emulator runs whatever commit the checkout is on**. You only reinstall the APK when native code changes (new or upgraded native modules, `app.json` plugin changes).
- Metro runs in CI mode and does not watch files. After pushing new commits to the build host, run `restart-metro`.
- To test a **numbered release** exactly as testers get it, install its signed APK instead (`install glass-government-X.Y.Z.apk`). It has the JS bundle inside and ignores Metro. Its signature differs from the debug build's, so uninstall first when switching between them (`tools/android-emulator.sh adb uninstall org.glassgovernment.mobile`, which clears the app's data). `up` still works; Metro then simply goes unused.

## Requirements

- Linux with hardware virtualization and read/write access to `/dev/kvm` (check with `ls -l /dev/kvm`; being in the `kvm` group, or a desktop session's ACL, gives it). Without KVM the emulator is too slow to use.
- About 4 GB of free memory while running, and about 8 GB of disk for the emulator and one system image.
- JDK 17 (`JAVA_HOME`), the Android SDK (`ANDROID_HOME`) with `cmdline-tools/latest`, and Node 22. Set these in `.envrc.local` (see `.envrc.local.example`); the script loads `.envrc` itself.
- `npm ci` done in the checkout (Metro needs `node_modules/`).
- `python3` and `curl` on the host.

## One-time setup

```bash
tools/android-emulator.sh setup        # emulator, platform-tools, Android 15 image; creates AVD "gg-pixel"
# download the debug APK from the latest green CI run, then:
tools/android-emulator.sh install path/to/app-debug.apk
```

`install` boots the emulator if it is down, installs, and saves the `default_boot` snapshot. The emulator always starts from that snapshot and never saves on exit (`-no-snapshot-save`), so an APK installed any other way (`adb install` by hand) is gone at the next boot.

The AVD is a Pixel 7 screen (1080 x 2400), Android 15 (API 35, Google APIs, x86_64), 3 GB of memory. Override with `GG_AVD` and `GG_AVD_IMAGE` if needed.

## Everyday commands

| Command | What it does |
|---|---|
| `up` | Boot the emulator with no window, start Metro, launch the app. About 2 minutes from cold, then about 40 seconds for the first bundle. |
| `status` | Devices, emulator and Metro state. |
| `restart-metro` | Load newly pushed commits and relaunch the app. |
| `shot [file.png]` | Screenshot (default `$GG_EMU_STATE/shot.png`). |
| `labels` | Every piece of text and accessibility label on screen, one per line. |
| `nodes` | The same, each with its center on screen (`x y`), for scripts. |
| `tap "<label>"` | Tap the first element whose text or accessibility label matches exactly. |
| `back` | Android back button. On Library it leaves the app; use `launch` to return. |
| `launch` | Bring the app to the front. |
| `type "<text>"` | Type into the focused field. |
| `scroll down` / `scroll up` | Swipe the screen. |
| `adb <args>` | Run any adb command with the SDK's paths set. |
| `selftest` | Open Settings, run the self-test, print each result and the summary line. |
| `logs` | Recent app JavaScript logs and crashes. |
| `down` | Stop the emulator and Metro. |

Logs and pid files live in `$GG_EMU_STATE` (default `~/.cache/gg-emulator`): `emulator.log`, `metro.log`.

## The emulators on mint

All are listed in `$ANDROID_HOME/avd` on the SSD (`ANDROID_AVD_HOME`); `gg-tablet`'s folder there is a link to `~/.android/avd/gg-tablet.avd`. Pick one with `GG_AVD`. Each has 4 cores and 3 GB of memory (`gg-play` 4 GB; `gg-tablet` was 1.5 GB until 2026-12-08, which made landscape boots time out).

| AVD | Shape | Image | Used for |
|---|---|---|---|
| `gg-pixel` (default) | Pixel 7, 1080 x 2400 | Google APIs | Runner passes |
| `gg-tablet` | 2560 x 1600 tablet | Google APIs | Runner passes, portrait and landscape |
| `gg-fold` | 7.6" foldable, 1768 x 2208 open, fold region defined | Google APIs | Foldable layout checks |
| `gg-small` | Small phone, 720 x 1280 at 320 dpi (360 x 640 dp) | Google APIs | Worst case for 48-point targets and large text |
| `gg-play` | Pixel 7, hardware keyboard on | **Google Play** (Play Store, Play Services) | Hands-on testing by a person; installing apps from the Play Store |

The test AVDs boot their saved `default_boot` snapshot every time, so each run starts the same way. To use one by hand, show it in a window on mint's desktop and keep what you change:

```bash
GG_AVD=gg-play GG_WINDOW=1 GG_KEEP_STATE=1 tools/android-emulator.sh up
```

Emulators draw with mint's GPU (`-gpu host`) whenever mint's desktop is running, headless runs included; that is much faster than software rendering. Set `GG_GPU=swiftshader_indirect` if you see graphics glitches. Then open mint's desktop over RustDesk; the window is titled "Android Emulator - gg-play:5554". Click inside it before typing. `up` also starts Metro and launches the app, and stops with "app not installed" on an AVD without it; the emulator keeps running. Stop it with `GG_AVD=gg-play tools/android-emulator.sh down`. Only one emulator runs at a time, and the runner refuses to start while mint is busy, so stop a hand-run emulator before a runner pass.

`gg-play` cannot stand in for a physical phone where Google requires one: Play Console device verification refused it on 2026-12-08.

**Desktop shortcuts on mint.** For hands-on use without a terminal, mint's desktop has "Android (Play Store)", "Android test: Pixel / Small / Foldable / Tablet" and "Stop emulator". They run `~/.local/bin/gg-emu <avd>|stop` (outside this repo): a window with the host GPU, no Metro, and only one emulator at a time. `gg-play` keeps its state; the test AVDs reset to their snapshot when closed, so hands-on use never changes the runner's starting point. They share this script's pid file, so `down` and `status` see them.

## Testing as an agent

Drive the app by **accessibility labels**, not screen coordinates. Every button in the app has one (see `accessibilityLabel` in the code), so `labels` shows what you can press and `tap` presses it. If an expected label is missing, that is often a real accessibility bug: report it.

A typical pass:

```bash
T=tools/android-emulator.sh
$T up
sleep 45                      # first bundle
$T selftest                   # must print "... 0 failed."
$T labels                     # Library: search box, filters, records
$T tap "Search the library by title, agency, summary or text"
$T type "axon"
$T shot /tmp/library-search.png
$T back                       # closes the keyboard / leaves a screen
$T down
```

### Reusable checks

Write a check you will want again as a script in `tools/`, built on these commands, not as one-off commands. Each prints `PASS` or `FAIL` per check, saves screenshots, and exits nonzero on any failure.

| Script | What it checks |
|---|---|
| `tools/library-check.sh` | Library search: suggestions (empty and typed), ranked results and the count line, Show more, the agency filter, sort, Did you mean, and the no-results message. Queries can be overridden with `GG_CHECK_*` (see the script's header) when the catalog changes. |
| `$T selftest` | The in-app self-test. |

The iOS simulator runs the same journeys as Maestro flows in `.maestro/ios-pass/` (02 and 07 Library search, 08 read aloud, 09 meetings and the calendar form, 10 records requests, 11 wipe); keep the two in step when a screen changes. Not covered on the simulator: airplane mode and lock-screen audio controls, which need a real iPhone.

Look at every screenshot you take; a test that only reads labels misses layout problems (cut-off text, overlap, wrong colors in dark mode).

What to report for each finding: the screen, the steps, what you expected, what happened, and the screenshot path. Note whether it is Android-only or likely on iOS too (shared JavaScript code is usually both).

## Known quirks

- **"... isn't responding" dialogs** are normal with software rendering: System UI after a cold boot, the home screen launcher whenever the app is left. `tap`, `labels`, `launch` and `selftest` clear them first (Wait for System UI, Close app for anything else).
- **Restarting Metro reloads the app once**, which returns it to Library. Wait until the app is idle before tapping.
- **`uiautomator` sometimes cannot read the screen** while it redraws ("null root node"). The script retries; if `labels` prints nothing, try again a second later.
- **`expo start` rewrites `tsconfig.json` and `.gitignore`** unless `EXPO_NO_TYPESCRIPT_SETUP=1` is set. The script sets it. Never commit those edits; if they appear, `git checkout -- tsconfig.json .gitignore`.
- **A dev-mode banner** ("Open debugger to view warnings") can cover the tab bar and the bottom of a list, and a `tap` on something under it hits the banner. Its close button has no label: `library-check.sh` has a `dismiss_toast` you can copy. Release builds do not show it.
- **Text with a double quote** in it (`No records match "x"`) is written by `uiautomator` in single quotes. `labels` and `tap` read both forms since 2026-12-09; before that such text was missing from `labels`.
- **Over SSH, the host GPU is used only when mint's desktop accepts the connection.** Otherwise `up` says so and uses software rendering; a stale `~/.Xauthority` cookie used to crash the boot and leave a lock that blocked the next one (now cleared on boot).
- The emulator's voices are Google's, not Apple's. A pass on "Listen voices" here says nothing about the iPhone.
