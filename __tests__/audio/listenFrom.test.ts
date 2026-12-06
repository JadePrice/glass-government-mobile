import { pagesStartingAt, splitParagraphs } from "../../src/audio/listenFrom";

describe("splitParagraphs", () => {
  it("splits on blank lines", () => {
    expect(splitParagraphs("One.\nstill one.\n\nTwo.\n \n\nThree.")).toEqual(["One.\nstill one.", "Two.", "Three."]);
  });
  it("cuts a long block with no blank lines every six lines", () => {
    const lines = Array.from({ length: 14 }, (_, i) => `line ${i + 1}`);
    const paras = splitParagraphs(lines.join("\n"));
    expect(paras).toHaveLength(3);
    expect(paras[1].split("\n")[0]).toBe("line 7");
  });
  it("keeps a short block whole and returns nothing for empty text", () => {
    expect(splitParagraphs("a\nb\nc")).toEqual(["a\nb\nc"]);
    expect(splitParagraphs("  \n ")).toEqual([]);
  });
});

describe("pagesStartingAt", () => {
  const pages = [
    { n: 1, provenance: "ocr", text: "First.\n\nSecond.\n\nThird." },
    { n: 2, provenance: "ocr", text: "Page two." },
  ];
  it("drops the paragraphs before the chosen one on that page only", () => {
    const out = pagesStartingAt(pages, 1, 1);
    expect(out[0].text).toBe("Second.\n\nThird.");
    expect(out[1]).toBe(pages[1]);
    expect(out).toHaveLength(2);
  });
  it("is the same list for paragraph 0", () => {
    expect(pagesStartingAt(pages, 1, 0)).toBe(pages);
  });
});
