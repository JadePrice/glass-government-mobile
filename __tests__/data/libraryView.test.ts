import {
  agencyParts,
  buildCollectionSummaries,
  matchesLibraryQuery,
  savedCopyCheckLine,
  shouldShowRecentlyAdded,
  summaryPreview,
  thumbnailUri,
  tidyRecordSummary,
} from "../../src/data/libraryView";
import type { StoredRecord } from "../../src/types/contracts";

describe("thumbnailUri", () => {
  it("resolves the catalog's site-relative thumbnail on the allowed origin", () => {
    expect(thumbnailUri("/library/assets/thumbs/a.b4c2b521a1c2.webp")).toBe(
      "https://glassgovernment.org/library/assets/thumbs/a.b4c2b521a1c2.webp",
    );
  });
  it("drops missing or off-allowlist thumbnails", () => {
    expect(thumbnailUri(null)).toBeNull();
    expect(thumbnailUri("")).toBeNull();
    expect(thumbnailUri("https://example.com/x.webp")).toBeNull();
    expect(thumbnailUri("http://glassgovernment.org/library/x.webp")).toBeNull();
  });
});

describe("matchesLibraryQuery", () => {
  const rec = { title: "Flock Safety Contract", agency: "Fitchburg Police Department", summary: "ALPR cameras", group: "Contracts" };
  it("matches every word anywhere, ignoring case and accents", () => {
    expect(matchesLibraryQuery(rec, "")).toBe(true);
    expect(matchesLibraryQuery(rec, "flock fitchburg")).toBe(true);
    expect(matchesLibraryQuery(rec, "ALPR")).toBe(true);
    expect(matchesLibraryQuery(rec, "contrâct")).toBe(true);
    expect(matchesLibraryQuery(rec, "flock madison")).toBe(false);
  });
});

describe("summaryPreview", () => {
  it("drops a lone leading page number and collapses blank lines (catalog raw page text)", () => {
    const raw = "1 \n \n \n \n \nNOVEMBER 2024 \n \nPolice Departments Shouldn’t Allow Officers";
    expect(summaryPreview(raw)).toBe("NOVEMBER 2024 Police Departments Shouldn’t Allow Officers");
  });

  it("keeps a number that is part of the first line", () => {
    expect(summaryPreview("2024 budget\nfor police")).toBe("2024 budget for police");
  });

  it("keeps a leading year line (only 1-3 digit page numbers are dropped)", () => {
    expect(tidyRecordSummary("2024\nAnnual report")).toBe("2024 Annual report");
  });

  it("joins PDF line wraps inside a paragraph but keeps paragraph breaks (A13)", () => {
    const raw = "NOVEMBER 2024\n\nPolice Departments Shouldn’t Allow Officers to Use \nAI to\nDraft Police Reports\n\nJay Stanley";
    expect(tidyRecordSummary(raw)).toBe(
      "NOVEMBER 2024\n\nPolice Departments Shouldn’t Allow Officers to Use AI to Draft Police Reports\n\nJay Stanley",
    );
  });

  it("handles empty and missing summaries", () => {
    expect(summaryPreview("")).toBe("");
    expect(summaryPreview(null)).toBe("");
  });
});

describe("tidyRecordSummary", () => {
  it("strips lone leading OCR page number and collapses excessive blank lines while preserving paragraphs", () => {
    const raw = "1 \n \n \n \n \nNOVEMBER 2024 \n \nPolice Departments Shouldn’t Allow Officers\n\n\n\nSecond paragraph.";
    expect(tidyRecordSummary(raw)).toBe(
      "NOVEMBER 2024\n\nPolice Departments Shouldn’t Allow Officers\n\nSecond paragraph.",
    );
  });

  it("keeps a leading year line (only 1-3 digit page numbers are dropped)", () => {
    expect(tidyRecordSummary("2024\nAnnual report")).toBe("2024 Annual report");
  });

  it("joins PDF line wraps inside a paragraph but keeps paragraph breaks (A13)", () => {
    const raw = "NOVEMBER 2024\n\nPolice Departments Shouldn’t Allow Officers to Use \nAI to\nDraft Police Reports\n\nJay Stanley";
    expect(tidyRecordSummary(raw)).toBe(
      "NOVEMBER 2024\n\nPolice Departments Shouldn’t Allow Officers to Use AI to Draft Police Reports\n\nJay Stanley",
    );
  });

  it("handles empty and missing summaries", () => {
    expect(tidyRecordSummary("")).toBe("");
    expect(tidyRecordSummary(null)).toBe("");
  });
});

describe("shouldShowRecentlyAdded", () => {
  it("shows Recently Added only when unfiltered and query is empty", () => {
    expect(
      shouldShowRecentlyAdded({ count: 6, offlineFilter: "all", selectedAgency: "ALL", query: "" }),
    ).toBe(true);
    expect(
      shouldShowRecentlyAdded({ count: 6, offlineFilter: "all", selectedAgency: "ALL", query: "   " }),
    ).toBe(true);
    expect(
      shouldShowRecentlyAdded({ count: 6, offlineFilter: "all", selectedAgency: "ALL", query: "axon" }),
    ).toBe(false);
    expect(
      shouldShowRecentlyAdded({ count: 6, offlineFilter: "downloaded", selectedAgency: "ALL", query: "" }),
    ).toBe(false);
    expect(
      shouldShowRecentlyAdded({ count: 6, offlineFilter: "all", selectedAgency: "ACLU", query: "" }),
    ).toBe(false);
    expect(
      shouldShowRecentlyAdded({ count: 0, offlineFilter: "all", selectedAgency: "ALL", query: "" }),
    ).toBe(false);
  });
});

describe("savedCopyCheckLine", () => {
  it("covers unsaved, downloading, failed, missing date, and verified dates cleanly", () => {
    expect(savedCopyCheckLine({ download_state: "none", verified_at: null })).toBe("Saved copy: not checked on this device yet.");
    expect(savedCopyCheckLine({ download_state: "downloading", verified_at: null })).toBe("Saved copy: not checked on this device yet.");
    expect(savedCopyCheckLine({ download_state: "failed", verified_at: null })).toBeNull();
    expect(savedCopyCheckLine({ download_state: "verified", verified_at: null })).toBe("Saved copy: not checked on this device yet.");
    expect(savedCopyCheckLine({ download_state: "verified", verified_at: new Date(2026, 11, 6, 12).toISOString() })).toBe(
      "Saved copy: matches the file we received (SHA-256). Checked on this device December 6, 2026.",
    );
  });
});

describe("buildCollectionSummaries", () => {
  it("groups records and merges upstream collection blurbs cleanly", () => {
    const base = {
      citation: "",
      date: "2026-01-01",
      summary: "",
      notes: "",
      verified: "",
      archive_url: "",
      facets: {},
      browse: {},
      badge: "",
      badge_kind: "",
      sort_title: "",
      display: {},
      file: null,
      pages_url: null,
      download_state: "none" as const,
      local_pdf_path: null,
      local_pdf_sha256: null,
      verified_at: null,
      last_read_page: 1,
    };
    const records: StoredRecord[] = [
      {
        ...base,
        slug: "c1",
        title: "Doc 1",
        agency: "FBI",
        group: "FBI COINTELPRO",
        added: "2026-11-01",
        thumb_url: "/library/assets/thumbs/c1.webp",
      },
      {
        ...base,
        slug: "c2",
        title: "Doc 2",
        agency: "FBI",
        group: "FBI COINTELPRO",
        added: "2026-11-05",
        thumb_url: null,
      },
      {
        ...base,
        slug: "a1",
        title: "ALPR",
        agency: "Madison PD",
        group: "Surveillance",
        added: "2026-12-01",
        thumb_url: null,
      },
    ];
    const out = buildCollectionSummaries(records, [
      { slug: "cointelpro", title: "FBI COINTELPRO", blurb: "Declassified counterintelligence records." },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      group: "FBI COINTELPRO",
      title: "FBI COINTELPRO",
      blurb: "Declassified counterintelligence records.",
      count: 2,
      latestAdded: "2026-11-05",
      sampleThumbUrl: "https://glassgovernment.org/library/assets/thumbs/c1.webp",
    });
    expect(out[1].group).toBe("Surveillance");
    expect(out[1].count).toBe(1);
  });
});

describe("agencyParts", () => {
  it("splits a record's joined agencies so each gets its own filter", () => {
    expect(
      agencyParts("Wisconsin Department of Corrections; Wisconsin Statewide Intelligence Center"),
    ).toEqual(["Wisconsin Department of Corrections", "Wisconsin Statewide Intelligence Center"]);
    expect(agencyParts(" FBI ")).toEqual(["FBI"]);
    expect(agencyParts("")).toEqual([]);
    expect(agencyParts(null)).toEqual([]);
    expect(agencyParts("A;;B; ")).toEqual(["A", "B"]);
  });
});
