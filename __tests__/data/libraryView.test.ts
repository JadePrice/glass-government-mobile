import { matchesLibraryQuery, thumbnailUri } from "../../src/data/libraryView";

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
