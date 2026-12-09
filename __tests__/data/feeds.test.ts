import { isAllowedExternalUrl } from "../../src/data/allowlist";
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
