import fs from "fs";
import path from "path";
import { appVersionLabel } from "../../src/appInfo";

const root = path.join(__dirname, "../..");
const readJson = (f: string) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));

describe("release version", () => {
  const pkg = readJson("package.json");
  const lock = readJson("package-lock.json");
  const app = readJson("app.json").expo;

  it("is the same in package.json, package-lock.json and app.json", () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(app.version).toBe(pkg.version);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""].version).toBe(pkg.version);
  });

  it("has one build number for both platforms", () => {
    expect(Number.isInteger(app.android.versionCode)).toBe(true);
    expect(app.android.versionCode).toBeGreaterThanOrEqual(1);
    expect(app.ios.buildNumber).toBe(String(app.android.versionCode));
  });

  it("keeps an Unreleased section in the CHANGELOG for the next notes", () => {
    const log = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    expect(log).toMatch(/^## \[Unreleased\]$/m);
  });
});

describe("appVersionLabel", () => {
  const config = { version: "0.2.0", android: { versionCode: 7 }, ios: { buildNumber: "7" } };

  it("shows the version and the platform's build number", () => {
    expect(appVersionLabel(config, "android")).toBe("0.2.0 (build 7)");
    expect(appVersionLabel(config, "ios")).toBe("0.2.0 (build 7)");
  });

  it("falls back to the bare version, or nothing", () => {
    expect(appVersionLabel({ version: "0.2.0" }, "android")).toBe("0.2.0");
    expect(appVersionLabel(null, "ios")).toBeUndefined();
  });
});
