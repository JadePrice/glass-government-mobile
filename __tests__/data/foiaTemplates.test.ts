import { FALLBACK_FOIA_TEMPLATES, fetchFoiaTemplates } from "../../src/data/foiaRequests";

const reply = (templates: unknown) =>
  (async () => ({ ok: true, json: async () => ({ templates }) })) as unknown as typeof fetch;

describe("fetchFoiaTemplates", () => {
  const good = FALLBACK_FOIA_TEMPLATES[0];

  it("drops a template with a missing part and keeps the rest", async () => {
    const { response_business_days: _days, ...noDays } = good;
    expect(await fetchFoiaTemplates(reply([noDays, null, { ...good, statute_cite: "" }, good]))).toEqual([good]);
  });

  it("uses the bundled templates when none is usable", async () => {
    expect(await fetchFoiaTemplates(reply([{ agency_name: "X" }]))).toEqual([...FALLBACK_FOIA_TEMPLATES]);
  });
});
