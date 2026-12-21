import { coordinate, correct, distance, maxEdits, respell, runTiers, stripFiller, tierMessage, tierWords, type TierEntry } from "../../src/search/tiers";

// A tiny index: each record's words. search(q) needs every word of q.
const DOCS: Record<string, string[]> = {
  flock: ["flock", "camera", "contract", "madison"],
  axon: ["axon", "body", "camera", "policy"],
  budget: ["madison", "budget", "surveillance"],
  drones: ["drone", "surveillance", "policy"],
  health: ["health", "records"],
};
function search(q: string): Promise<TierEntry<string>[]> {
  const words = tierWords(q);
  return Promise.resolve(
    Object.entries(DOCS)
      .filter(([, ws]) => words.length > 0 && words.every((w) => ws.includes(w)))
      .map(([key]) => ({ key, score: 1, r: key })),
  );
}
const vocab = { terms: ["surveillance", "health", "camera", "policy", "madison"], civic: { alpr: ["license plate reader"] } };
const run = (text: string, minStrict = 5) =>
  runTiers<string>({
    words: tierWords(text),
    minStrict,
    strict: () => search(text),
    search,
    vocab: async () => vocab,
    tokens: tierWords,
  });

describe("tiers, as the website runs them", () => {
  it("stops at strict when it finds enough", async () => {
    const { entries, info } = await run("camera", 2);
    expect(entries.map((e) => e.key)).toEqual(["flock", "axon"]);
    expect(info.tier).toBe(0);
    expect(tierMessage(info, "camera")).toEqual([]);
  });

  it("drops filler words (tier 1)", async () => {
    const { entries, info } = await run("show me the drone policy", 1);
    expect(entries.map((e) => e.key)).toEqual(["drones"]);
    expect(info).toMatchObject({ tier: 1, strict: 0, shown: ["drone", "policy"] });
    expect(tierMessage(info, "show me the drone policy").join("")).toBe(
      "No exact matches. Showing close matches for: drone policy.",
    );
  });

  it("falls back to some of the words, most words first (tier 2)", async () => {
    const { entries, info } = await run("zebra surveillance policy");
    expect(entries.map((e) => e.key)).toEqual(["drones", "budget", "axon"]);
    expect(info.tier).toBe(2);
    expect(tierMessage(info, "zebra surveillance policy").join("")).toBe(
      "No exact matches. Showing records with some of: zebra surveillance policy, most matching words first.",
    );
  });

  it("offers a spelling fix from the library's own words, never applies it silently (tier 3)", async () => {
    const { entries, info } = await run("survelliance");
    expect(entries.map((e) => e.key)).toEqual(["budget", "drones"]);
    expect(info.tier).toBe(3);
    expect(info.corrections).toEqual([{ from: "survelliance", to: "surveillance" }]);
    expect(tierMessage(info, "Survelliance")).toEqual([
      "No exact matches.",
      " Showing close matches for: surveillance.",
      " Did you mean ",
      { q: "surveillance", text: "surveillance" },
      "?",
    ]);
  });

  it("keeps the strict hits first when a few exist", async () => {
    const { entries, info } = await run("madison camera");
    expect(entries[0].key).toBe("flock");
    expect(info.strict).toBe(1);
    expect(tierMessage(info, "madison camera")[0]).toBe("Only 1 exact match, listed first.");
  });
});

describe("tier helpers", () => {
  it("edit distance counts a swap as one edit", () => {
    expect(distance("helth", "health")).toBe(1);
    expect(distance("ab", "ba")).toBe(1);
    expect(maxEdits(3)).toBe(0);
    expect(maxEdits(5)).toBe(1);
    expect(maxEdits(9)).toBe(2);
  });
  it("a word the vocabulary holds is not corrected", () => {
    expect(correct("health", vocab)).toBeNull();
    expect(correct("helth", vocab)).toBe("health");
    expect(correct("cat", vocab)).toBeNull();
  });
  it("keeps a query of nothing but filler", () => {
    expect(stripFiller(["what", "is", "it"])).toEqual(["what", "is", "it"]);
  });
  it("ranks by words matched, then score, then found order", () => {
    const e = (key: string, score = 1) => ({ key, score, r: key });
    expect(coordinate([[e("a"), e("b", 5)], [e("b")]]).map((c) => c.e.key)).toEqual(["b", "a"]);
  });
  it("respells whole words only", () => {
    expect(respell("Helth records and helthy", [{ from: "helth", to: "health" }])).toBe("health records and helthy");
  });
});
