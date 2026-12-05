# Dependencies

## Expo SDK

The app tracks the newest stable Expo SDK. Expo publishes one about every few months; check with `npm view expo dist-tags` and read that SDK's upgrade notes before moving.

| Date | SDK | React Native | React | Node minimum |
|---|---|---|---|---|
| 2026-12-04 | 58.1.1 | 0.88.1 | 19.3.0 | 22.13 |

Upgrade steps that worked for 52 → 58:

1. Install the new `expo` and let `npx expo install --fix` rewrite the Expo-managed versions in `package.json`. If its own `npm install` fails on peer conflicts, finish `package.json` by hand from `node_modules/expo/bundledNativeModules.json`, then delete `node_modules/` and `package-lock.json` and run `npm install` once.
2. Pin `react-dom` to the SDK's React version even though the app has no web target. An optional peer otherwise pulls a newer `react-dom` that conflicts with the pinned React.
3. Check packages the SDK pins that arrive indirectly: `npm ls react-native-reanimated react-native-worklets react-native-gesture-handler`. `expo-router` needs all three through `react-native-drawer-layout`, so npm installs them even when `package.json` doesn't list them, at whatever version is newest, and `expo-doctor` only checks listed packages. They're listed in `package.json` so `npx expo install --fix` keeps them at the SDK's versions.
4. `npx expo-doctor` must pass every check. `npm run typecheck`, `npm test`, the autolinking check, both `expo export`s and an Android build must pass before merging (see `BUILDING.md`).

## Libraries outside the Expo SDK

These aren't versioned by Expo; check each one supports the new React Native before an SDK upgrade.

| Package | Why |
|---|---|
| `react-native-pdf` + `@config-plugins/react-native-pdf` | PDF viewer on the record screen |
| `react-native-blob-util` + `@config-plugins/react-native-blob-util` | Required peer of `react-native-pdf` |

## `npm audit` (production dependencies)

| Date | Total | Critical | High | Moderate |
|---|---|---|---|---|
| 2026-12-04, SDK 52 | 47 | 1 | 7 | 39 |
| 2026-12-04, SDK 58 | 22 | 0 | 0 | 22 |

The 22 remaining on SDK 58 are all advisories in `glob` and `minimatch` (filesystem pattern matching), pulled in by the Expo CLI, the two config plugins and Jest. Those run on the build machine against this repo's own files; neither library is in the app bundle. Accepted until upstream updates. `npm audit fix --force` would downgrade `expo` to 52 and the config plugins to 9, so don't run it.

## Follow-ups

- `expo-file-system`: the app uses the legacy API (`expo-file-system/legacy`: `documentDirectory`, `downloadAsync`, …). It still works in SDK 58, but the default export is now the `File`/`Directory` API. Move to it before the legacy entry is removed.
- GitHub Actions versions are updated by Dependabot (`.github/dependabot.yml`). npm packages are not: they move with SDK upgrades.
