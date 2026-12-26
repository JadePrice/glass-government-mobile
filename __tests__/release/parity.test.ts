import fs from "fs";
import path from "path";

/**
 * Keeps iPhone, iPad, Android, developer builds and the website in step.
 * When a test here fails, update parity.json (see docs/PARITY.md) in the same
 * pull request as the change that caused it.
 */
const root = path.join(__dirname, "../..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    return e.isDirectory() ? walk(p) : [p];
  });

type Where = string[] | string;
interface Feature {
  id: string;
  name: string;
  screens: string[];
  web: Where;
  ios: Where;
  android: Where;
}
const parity = JSON.parse(read("parity.json")) as {
  features: Feature[];
  platformDifferences: Record<string, string>;
  androidScriptButtons: string[];
};

const code = [...walk("app"), ...walk("src")].filter((f) => /\.tsx?$/.test(f));
const flows = fs.readdirSync(path.join(root, ".maestro/ios-pass")).filter((f) => /^\d.*\.yaml$/.test(f));

describe("parity.json", () => {
  it("lists every screen, and no screen that is gone", () => {
    const listed = new Set(parity.features.flatMap((f) => f.screens));
    expect([...listed].sort()).toEqual(walk("app").filter((f) => f.endsWith(".tsx")).sort());
  });

  it("lists every simulator flow, and no flow that is gone", () => {
    const listed = new Set(parity.features.flatMap((f) => (Array.isArray(f.ios) ? f.ios : [])));
    expect([...listed].sort()).toEqual(flows.sort());
  });

  it.each(parity.features.map((f) => [f.id, f] as const))("%s says where it is on each side, or why not", (_id, f) => {
    if (Array.isArray(f.web)) expect(f.web.length).toBeGreaterThan(0);
    else expect(f.web).toMatch(/^(app only|same text|undecided): \S/);
    if (!Array.isArray(f.ios)) expect(f.ios).toMatch(/^(by hand|not tested): \S/);
    expect(f.android).toMatch(/^(script|by hand|not tested): \S/);
  });
});

describe("Android and iOS", () => {
  it("differ only in the files listed, each with a reason", () => {
    const found = code.filter((f) => /\bPlatform\.(OS|select|Version)\b/.test(read(f)));
    expect(Object.keys(parity.platformDifferences).sort()).toEqual(found.sort());
    for (const why of Object.values(parity.platformDifferences)) expect(why.trim()).not.toBe("");
  });

  it("have no separate per-platform copies of a file", () => {
    expect(code.filter((f) => /\.(ios|android|native)\.tsx?$/.test(f))).toEqual([]);
  });

  it("keep the button names the Android test script taps", () => {
    // Renamed a button on purpose? Change this list and
    // scripts/ops/gg_mobile_android_pass.py (in the LLM_WIKI repo) together.
    const all = code.map(read).join("\n");
    expect(parity.androidScriptButtons.filter((b) => !all.includes(b))).toEqual([]);
  });
});

describe("developer builds", () => {
  it("differ from store builds in one place, src/dev", () => {
    const outside = code.filter((f) => !f.startsWith("src/dev/"));
    expect(outside.filter((f) => read(f).includes("EXPO_PUBLIC_GG_DEV_BRIDGE"))).toEqual([]);
    // Other files may import only src/dev itself, which leaves the bridge out of store builds.
    expect(outside.filter((f) => /from "[^"]*\/dev\/[^"]+"/.test(read(f)))).toEqual([]);
  });
});
