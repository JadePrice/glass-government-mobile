import { assertAllowedFetchUrl } from "../../src/data/allowlist";

describe("assertAllowedFetchUrl", () => {
  it("refuses Legistar's own API: meetings come only through our sites", () => {
    expect(() => assertAllowedFetchUrl("https://webapi.legistar.com/v1/madison/Events")).toThrow();
    expect(
      assertAllowedFetchUrl("https://legis.glassgovernment.org/legiskit/api/upcoming").hostname,
    ).toBe("legis.glassgovernment.org");
  });
});
