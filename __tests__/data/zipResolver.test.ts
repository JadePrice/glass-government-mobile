import jurisdictionsGolden from "../../fixtures/mobile-jurisdictions.golden.json";
import { resolve_zip } from "../../src/data/zipResolver";
import type { MobileJurisdictionsFeed } from "../../src/types/contracts";

describe("zipResolver", () => {
  it("resolves Madison ZIP 53703 to both Madison and Dane with certain: false and address-check caveats", () => {
    const res = resolve_zip("53703");
    expect(res.valid).toBe(true);
    expect(res.found).toBe(true);
    expect(res.place).toBe("Madison");
    expect(res.recommended_slug).toBe("madison");
    expect(res.check_address_url).toBe(
      "https://www.cityofmadison.com/council/council-members/find-my-alder",
    );
    expect(res.county_lookup_url).toBe(
      "https://board.danecounty.gov/supervisors",
    );
    expect(res.matches).toHaveLength(2);
    expect(res.matches.every((m) => m.certain === false)).toBe(true);
    expect(res.matches.map((m) => m.slug)).toEqual(["madison", "dane"]);
    expect(res.message).toContain("Madison mailing ZIP");
    expect(res.message).toContain("check your street address");
  });

  it("resolves outer Dane County ZIP 53562 (Middleton) to Dane County only with caveat", () => {
    const res = resolve_zip(" 53562 ");
    expect(res.valid).toBe(true);
    expect(res.found).toBe(true);
    expect(res.place).toBe("Middleton");
    expect(res.recommended_slug).toBe("dane");
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0]).toMatchObject({
      slug: "dane",
      name: "Dane County",
      certain: false,
    });
    expect(res.message).toContain("Middleton mailing ZIP");
    expect(res.message).toContain("street address decides");
  });

  it("returns valid: true, found: false for out-of-area ZIP 90210", () => {
    const res = resolve_zip("90210");
    expect(res.valid).toBe(true);
    expect(res.found).toBe(false);
    expect(res.matches).toEqual([]);
    expect(res.message).toContain("outside the currently covered");
  });

  it("rejects malformed or empty ZIP inputs", () => {
    for (const bad of ["", "1234", "abcde", "53703-1234"]) {
      const res = resolve_zip(bad);
      expect(res.valid).toBe(false);
      expect(res.matches).toEqual([]);
      expect(res.message).toBe("Please enter a valid 5-digit ZIP code.");
    }
  });

  it("uses an injected synced feed when provided", () => {
    const customFeed: MobileJurisdictionsFeed = {
      ...(jurisdictionsGolden as MobileJurisdictionsFeed),
      zip_places: {
        ...jurisdictionsGolden.zip_places,
        "53599": "Test Town",
      },
      jurisdictions: jurisdictionsGolden.jurisdictions.map((j) =>
        j.slug === "dane"
          ? { ...j, zip_codes: [...j.zip_codes, "53599"] }
          : j,
      ),
    };
    const res = resolve_zip("53599", customFeed);
    expect(res.valid).toBe(true);
    expect(res.found).toBe(true);
    expect(res.place).toBe("Test Town");
    expect(res.matches[0].slug).toBe("dane");
    expect(res.matches[0].certain).toBe(false);
  });
});
