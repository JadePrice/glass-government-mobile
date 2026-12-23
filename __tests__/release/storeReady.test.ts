import fs from "fs";
import path from "path";
import {
  buildRequestDraft,
  FALLBACK_FOIA_TEMPLATES,
  responseTimeText,
} from "../../src/data/foiaRequests";

const root = path.join(__dirname, "../..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");

describe("store readiness", () => {
  it("does not ask iOS for push notifications, which the app never uses", () => {
    const plugins = JSON.parse(read("app.json")).expo.plugins as unknown[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === "expo-notifications") as [
      string,
      { enableRemoteNotifications?: boolean },
    ];
    expect(entry[1].enableRemoteNotifications).toBe(false);
  });

  it("keeps the app's data out of Google account backups", () => {
    expect(JSON.parse(read("app.json")).expo.android.allowBackup).toBe(false);
  });

  it("says in both privacy texts where a typed address goes and how to reach us", () => {
    for (const f of ["app/privacy.tsx", "docs/PRIVACY.md"]) {
      expect(read(f)).toContain("U.S. Census Bureau");
      expect(read(f)).toContain("glassgovernment@proton.me");
    }
  });

  it("says where the address goes on the form that asks for it", () => {
    const form = read("src/components/ZipFinderModal.tsx");
    expect(form).toContain("U.S. Census Bureau");
    expect(form).not.toContain("sent only to");
  });

  it("says the app is not a government app", () => {
    expect(read("app/privacy.tsx")).toContain("not a government app");
  });

  it("never gives a Wisconsin response deadline in days", () => {
    for (const template of FALLBACK_FOIA_TEMPLATES) {
      expect(responseTimeText(template)).toContain("no number of days");
    }
    for (const template of FALLBACK_FOIA_TEMPLATES) {
      const draft = buildRequestDraft({ template, topic: "contracts" });
      expect(draft.body).toContain("as soon as practicable and without delay");
      expect(draft.body).not.toMatch(/\d+ (business )?days/);
    }
  });
});
