#!/usr/bin/env bash
# Cut a release: tools/release.sh <X.Y.Z>
#
#  1. Moves CHANGELOG.md's "## [Unreleased]" notes under "## [X.Y.Z] - <today>".
#  2. Sets the version in package.json, package-lock.json and app.json, and
#     raises the build number (android.versionCode, ios.buildNumber) by one.
#  3. Commits "release: vX.Y.Z" and makes the annotated tag vX.Y.Z.
#
# It does not push. Pushing the tag starts .github/workflows/release.yml,
# which builds the APK and IPA and drafts a GitHub release for the owner to
# publish. See docs/RELEASING.md.
set -euo pipefail
cd "$(dirname "$0")/.."

V="${1:-}"
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: tools/release.sh X.Y.Z" >&2; exit 2; }
[ -z "$(git status --porcelain)" ] || { echo "working tree not clean; commit or stash first" >&2; exit 1; }
git rev-parse -q --verify "refs/tags/v$V" >/dev/null && { echo "tag v$V already exists" >&2; exit 1; }

python3 - "$V" <<'EOF'
import datetime, json, re, subprocess, sys

v = sys.argv[1]
key = lambda s: tuple(int(x) for x in s.split("."))

app = json.load(open("app.json"))
pkg = json.load(open("package.json"))
cur = app["expo"]["version"]
if pkg["version"] != cur:
    sys.exit(f"package.json ({pkg['version']}) and app.json ({cur}) disagree; fix that first")

tags = subprocess.run(["git", "tag", "-l", "v*"], capture_output=True, text=True).stdout.split()
first = not tags
if key(v) < key(cur) or (key(v) == key(cur) and not first):
    sys.exit(f"{v} is not newer than the current version {cur}")

# CHANGELOG: the Unreleased section becomes this release.
log = open("CHANGELOG.md").read()
m = re.search(r"^## \[Unreleased\]\n(.*?)(?=^## \[|\Z)", log, flags=re.M | re.S)
if not m or not m.group(1).strip():
    sys.exit("CHANGELOG.md has no notes under ## [Unreleased]; write them first")
today = datetime.date.today().isoformat()
log = log[: m.start()] + f"## [Unreleased]\n\n## [{v}] - {today}\n" + m.group(1).rstrip() + "\n\n" + log[m.end():]
open("CHANGELOG.md", "w").write(log.rstrip() + "\n")

# Versions. The very first release keeps the build number already in app.json.
def sub_json(path, pattern, repl, count):
    s = open(path).read()
    s2, n = re.subn(pattern, repl, s, count=count)
    if n != count:
        sys.exit(f"{path}: expected {count} replacement(s) for {pattern}, made {n}")
    json.loads(s2)
    open(path, "w").write(s2)

build = int(app["expo"]["android"]["versionCode"])
if not (key(v) == key(cur) and first):
    build += 1
sub_json("package.json", r'"version": "[^"]+"', f'"version": "{v}"', 1)
sub_json("package-lock.json", r'"version": "[^"]+"', f'"version": "{v}"', 2)
sub_json("app.json", r'"version": "[^"]+"', f'"version": "{v}"', 1)
sub_json("app.json", r'"versionCode": \d+', f'"versionCode": {build}', 1)
sub_json("app.json", r'"buildNumber": "\d+"', f'"buildNumber": "{build}"', 1)
print(f"version {v}, build {build}")
EOF

git add CHANGELOG.md package.json package-lock.json app.json
git commit -q -m "release: v$V"
git tag -a "v$V" -m "Glass Government $V"
echo "Committed and tagged v$V. Check it, then push the branch and the tag:"
echo "  git push origin HEAD && git push origin v$V"
