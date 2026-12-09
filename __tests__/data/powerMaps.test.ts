import { createHash } from "crypto";

import { initDatabase } from "../../src/data/db";
import { wipeAllLocalData } from "../../src/data/dossiers";
import {
  cleanFeed,
  edgeHeadline,
  getPowerMap,
  listPowerMaps,
  statusText,
  syncPowerMaps,
  formatVerifiedDate,
} from "../../src/data/powerMaps";
import type { MobileManifest } from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

const sha = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
const verifySha256 = async (t: string) => sha(t);

function feed(extra: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    site: "gg",
    maps: [
      {
        slug: "alpr-flock-safety",
        title: "ALPR / Flock Safety",
        description: "Cameras sold in Dane County. Ledger 123-45-6789.",
        web_url: "https://glassgovernment.org/library/power-map/alpr-flock-safety/",
        actors: [
          { id: "flock", name: "Flock Safety", actor_type: "vendor" },
          { id: "dcso", name: "Dane County Sheriff's Office", actor_type: "agency" },
          { id: "orphan", name: "Not on any edge", actor_type: "org" },
        ],
        edges: [
          {
            from: "flock",
            to: "dcso",
            relation: "contracts_with",
            label: "A no-cost study agreement.",
            status: "inactive",
            evidence: [
              {
                citation: "gg reading room: dcso-contract",
                url: "https://glassgovernment.org/library/dcso-contract/",
                locator: "p. 2",
                quote: "no cost agreement",
                claim: "Axon paid",
                verified_at: "2026-11-26",
                room_slug: "dcso-contract",
              },
            ],
          },
          { from: "flock", to: "dcso", relation: "x", label: "no evidence", status: "active", evidence: [] },
          { from: "flock", to: "ghost", relation: "x", label: "unknown party", status: "active",
            evidence: [{ quote: "q", claim: "c" }] },
          { from: "flock", to: "dcso", relation: "x", label: "a lead", status: "lead",
            evidence: [{ quote: "q", claim: "c" }] },
        ],
        open_questions: [{ question: "Who approved the 2025 permit?", status: "open" }],
      },
      ...((extra.maps as unknown[]) ?? []),
    ],
  };
}

function served(text: string, pointer = true) {
  const manifest = {
    schema_version: 1,
    catalog_url: "/library/mobile/catalog.x.json",
    catalog_sha256: "x",
    ...(pointer
      ? { power_maps_url: "/library/mobile/power-maps.abc.json", power_maps_sha256: sha(text) }
      : {}),
  } as unknown as MobileManifest;
  const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, text: async () => text })) as unknown as typeof fetch;
  return { manifest, fetchImpl };
}

describe("power maps", () => {
  let db: InMemorySqliteAdapter;

  beforeEach(async () => {
    db = new InMemorySqliteAdapter();
    await initDatabase(db);
  });

  it("stores a verified feed and keeps only well-formed, evidenced connections", async () => {
    const text = JSON.stringify(feed());
    const { manifest, fetchImpl } = served(text);
    expect(await syncPowerMaps(db, manifest, { fetchImpl, verifySha256 })).toEqual({ updated: true, count: 1 });

    const [m] = await listPowerMaps(db);
    expect(m.slug).toBe("alpr-flock-safety");
    expect(m.edges).toHaveLength(1);
    expect(m.edges[0].evidence[0].room_slug).toBe("dcso-contract");
    expect(m.actors.map((a) => a.id)).toEqual(["flock", "dcso"]);
    expect(m.description).not.toContain("123-45-6789");
    expect(edgeHeadline(m, m.edges[0])).toBe("Flock Safety contracts with Dane County Sheriff's Office");
    expect(statusText(m.edges[0].status)).toBe("Ended");
    expect((await getPowerMap(db, "alpr-flock-safety"))?.title).toBe("ALPR / Flock Safety");
  });

  it("does not refetch an unchanged feed", async () => {
    const text = JSON.stringify(feed());
    const { manifest, fetchImpl } = served(text);
    await syncPowerMaps(db, manifest, { fetchImpl, verifySha256 });
    expect(await syncPowerMaps(db, manifest, { fetchImpl, verifySha256 })).toEqual({ updated: false, count: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses a feed whose checksum does not match and keeps the last good copy", async () => {
    const good = JSON.stringify(feed());
    const first = served(good);
    await syncPowerMaps(db, first.manifest, { fetchImpl: first.fetchImpl, verifySha256 });

    const tampered = good.replace("no cost agreement", "something else");
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, text: async () => tampered })) as unknown as typeof fetch;
    const manifest = { ...first.manifest, power_maps_sha256: sha(good + " ") };
    await expect(syncPowerMaps(db, manifest, { fetchImpl, verifySha256 })).rejects.toThrow(/mismatch/);
    expect((await listPowerMaps(db))[0].edges[0].evidence[0].quote).toBe("no cost agreement");
  });

  it("clears every map when the site stops publishing them", async () => {
    const text = JSON.stringify(feed());
    const on = served(text);
    await syncPowerMaps(db, on.manifest, { fetchImpl: on.fetchImpl, verifySha256 });
    const off = served(text, false);
    expect(await syncPowerMaps(db, off.manifest, { fetchImpl: off.fetchImpl, verifySha256 })).toEqual({ updated: true, count: 0 });
    expect(await listPowerMaps(db)).toEqual([]);
    expect(off.fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a feed it cannot verify on the device", async () => {
    const { manifest, fetchImpl } = served(JSON.stringify(feed()));
    await expect(
      syncPowerMaps(db, manifest, { fetchImpl, verifySha256: async () => null }),
    ).rejects.toThrow(/could not be verified/);
  });

  it("drops a map with no usable connection and rejects a bad payload", () => {
    expect(cleanFeed({ schema_version: 1, maps: [{ slug: "empty", actors: [], edges: [] }] })).toEqual([]);
    expect(() => cleanFeed({ schema_version: 2, maps: [] })).toThrow();
  });

  it("is cleared by Wipe", async () => {
    const { manifest, fetchImpl } = served(JSON.stringify(feed()));
    await syncPowerMaps(db, manifest, { fetchImpl, verifySha256 });
    await wipeAllLocalData(db);
    expect(await listPowerMaps(db)).toEqual([]);
  });
});

describe("formatVerifiedDate", () => {
  const savedTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = savedTz;
  });

  it("shows a date-only value as that calendar day in US Central time", () => {
    process.env.TZ = "America/Chicago";
    expect(formatVerifiedDate("2026-11-26")).toBe("November 26, 2026");
    expect(formatVerifiedDate("")).toBe("");
    expect(formatVerifiedDate("not a date")).toBe("");
  });
});
