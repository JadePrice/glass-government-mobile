import { isAllowedExternalUrl, SOCIAL_LINKS } from "../../src/data/allowlist";
import {
  agendasAtomUrl,
  bodyAtomUrl,
  fileAtomUrl,
  STATIC_UPSTREAM_FEEDS,
  WEBSITE_HOME_URL,
  WEBSITE_LIBRARY_URL,
} from "../../src/data/feeds";

describe("upstream feeds and website links", () => {
  it("only lists verified allowlisted Glass Government URLs", () => {
    expect(isAllowedExternalUrl(WEBSITE_HOME_URL)).toBe(true);
    expect(isAllowedExternalUrl(WEBSITE_LIBRARY_URL)).toBe(true);
    for (const f of STATIC_UPSTREAM_FEEDS) {
      expect(isAllowedExternalUrl(f.url)).toBe(true);
    }
  });

  it("allows our own social pages but nothing else on those sites", () => {
    for (const link of SOCIAL_LINKS) {
      expect(isAllowedExternalUrl(link.url)).toBe(true);
    }
    expect(isAllowedExternalUrl("https://www.youtube.com/@someoneelse")).toBe(false);
    expect(isAllowedExternalUrl("https://www.facebook.com/profile.php?id=1")).toBe(false);
    expect(isAllowedExternalUrl("https://www.instagram.com/someoneelse/")).toBe(false);
  });

  it("builds valid allowlisted Legiskit Atom feed URLs", () => {
    expect(agendasAtomUrl("dane")).toBe(
      "https://legis.glassgovernment.org/legiskit/feeds/agendas/dane.atom",
    );
    expect(bodyAtomUrl("madison", "Common Council")).toBe(
      "https://legis.glassgovernment.org/legiskit/feeds/body/madison/common-council.atom",
    );
    expect(fileAtomUrl("madison", "89779")).toBe(
      "https://legis.glassgovernment.org/legiskit/feeds/file/madison/89779.atom",
    );
  });
});
