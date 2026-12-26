# Keeping iPhone, Android, developer builds and the website in step

Everything is listed in [`parity.json`](../parity.json). `npm test` checks it, so every pull request does too.

## When a test in `parity.test.ts` fails

| You did this | Do this in the same pull request |
|---|---|
| Added or removed a screen | Add or remove it in `features`. Say where the same thing is on the website, or why it is only in the app |
| Added or removed a flow in `.maestro/ios-pass/` | List it under `ios` for its feature |
| Used `Platform.OS`, `Platform.select` or `Platform.Version` in a new file | Add the file to `platformDifferences` with the reason. First check whether the difference is needed |
| Renamed a button the Android script taps | Change `androidScriptButtons` here and `scripts/ops/gg_mobile_android_pass.py` in the LLM_WIKI repo |
| Imported something from inside `src/dev/` | Import from `src/dev` instead, so store builds leave it out |

## What each entry means

- `web`: ids from the website's own list, `scripts/roomkit/sites/mobile-parity-matrix.yaml` in the LLM_WIKI repo. Otherwise `app only`, `same text` or `undecided`, with a reason.
- `ios`: the simulator flows. They run on iPhone and iPad.
- `android`: `script` and the stage name in `gg_mobile_android_pass.py`, `by hand`, or `not tested`.

`not tested` and `undecided` are allowed, so the gaps stay in plain sight. Look at them when planning a version.

## The website side

- New website features go in the matrix first. Its own test fails if one is missing there.
- `CONTRACT_LOCK.json` records which version of the website's feeds, colors and matrix the app was built against. Before a release, run this in LLM_WIKI: `python -m scripts.roomkit.sites.mobile_contract check --app-dir <app folder>`. If it says `DRIFTED`, run `tools/refresh-contract.sh` here and look at what changed.
- `docs/PRIVACY.md`, the in-app privacy screen and `https://glassgovernment.org/privacy/` must say the same thing.

- `python -m scripts.roomkit.sites.mobile_contract parity --app-dir <app folder>`, also run in LLM_WIKI, checks the website ids, Android stages and button names in `parity.json`, then prints the known gaps.

## What this does not catch

It checks that things are listed and named, not that they look right. The simulator pictures and the emulator tests do that.
