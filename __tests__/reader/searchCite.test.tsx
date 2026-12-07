import React from "react";
import { AccessibilityInfo, Share } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { CitePanel } from "../../src/reader/CitePanel";
import { citePage, citeRecord, searchStatus } from "../../src/reader/contracts/cite";
import { CITE_PAGE_FALLBACK, CITE_UNRESOLVED } from "../../src/reader/contracts/messages";
import { SearchPanel } from "../../src/reader/SearchPanel";
import type { PageTextEntry } from "../../src/types/contracts";

const pages: PageTextEntry[] = [
  { n: 1, provenance: "ocr", text: "Agreement with Flock Safety.", cite: { reference: "City of Madison, Flock agreement, p. 1." } },
  { n: 2, provenance: "ocr", text: "Data retention is 30 days." },
  { n: 4, provenance: "ocr", text: "Retention schedule appendix." },
];

const STYLES = {
  mla: "MLA text for Draft One.",
  chicago: "Chicago text for Draft One.",
  apa: "APA text for Draft One.",
};

describe("citations (web wording, offline)", () => {
  it("cites a page by its own passage reference, with the web's fallback note for a search hit", () => {
    expect(citePage(1, pages[0], false)).toEqual({
      title: "Citation for page 1",
      reference: "City of Madison, Flock agreement, p. 1.",
      note: null,
      announcement: "Citation for page 1 ready",
      styles: [],
      pageLine: null,
    });
    const hit = citePage(1, pages[0], true);
    expect(hit.note).toBe(CITE_PAGE_FALLBACK);
    expect(hit.announcement).toBe("Exact passage unavailable; citing page 1");
    expect(citePage(2, pages[1], true)).toMatchObject({ reference: null, note: CITE_UNRESOLVED, styles: [], pageLine: null });
  });

  it("offers the styles the feed has, MLA first, with the page on its own line and no (p. N) in the text", () => {
    const cite = citePage(2, pages[1], false, { citation: "Single.", citations: { apa: STYLES.apa, mla: STYLES.mla } }, 6);
    expect(cite.styles.map((s) => s.label)).toEqual(["MLA 9th", "APA 7th"]);
    expect(cite.reference).toBe(STYLES.mla);
    expect(cite.pageLine).toBe("Page 2 of 6");
    expect(cite.reference).not.toMatch(/\(p\. /);
    expect(citePage(2, pages[1], false, { citations: STYLES }).pageLine).toBe("Page 2");
  });

  it("falls back to the single citation, then to the unresolved message", () => {
    expect(citePage(2, pages[1], false, { citation: "ACLU Draft One Policy.", citations: {} }, 6)).toEqual({
      title: "Citation for page 2",
      reference: "ACLU Draft One Policy.",
      note: null,
      announcement: "Citation for page 2 ready",
      styles: [],
      pageLine: "Page 2 of 6",
    });
    expect(citePage(2, pages[1], false, "ACLU Draft One Policy.").reference).toBe("ACLU Draft One Policy.");
    expect(citePage(2, pages[1], false, { citation: "  ", citations: {} })).toMatchObject({ reference: null, note: CITE_UNRESOLVED });
    expect(citeRecord({ citation: "", citations: undefined })).toMatchObject({ reference: null, note: CITE_UNRESOLVED });
  });

  it("cites the whole record with no page line", () => {
    const cite = citeRecord({ citation: "Single.", citations: STYLES });
    expect(cite.pageLine).toBeNull();
    expect(cite.styles.map((s) => s.label)).toEqual(["MLA 9th", "Chicago 17th", "APA 7th"]);
  });

  it("counts like the web's find bar", () => {
    expect(searchStatus(0, 0)).toBe("No matches");
    expect(searchStatus(0, 1)).toBe("1 of 1 page");
    expect(searchStatus(1, 4)).toBe("2 of 4 pages");
  });

  it("panel announces itself and shares only a real reference", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const share = jest.fn(async () => undefined);
    await render(<CitePanel cite={citePage(1, pages[0], true)} onClose={() => {}} share={share} />);
    expect(announce).toHaveBeenLastCalledWith("Exact passage unavailable; citing page 1");
    expect(screen.getByRole("header").props.children).toBe("Citation for page 1");
    await fireEvent.press(screen.getByRole("button", { name: "Share citation" }));
    expect(share).toHaveBeenCalledWith("City of Madison, Flock agreement, p. 1.");
    await render(<CitePanel cite={citePage(2, pages[1], false)} onClose={() => {}} share={share} />);
    expect(screen.getByText(CITE_UNRESOLVED)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share citation" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy citation" })).toBeNull();
    announce.mockRestore();
  });

  it("panel shows three style tabs, switches between them, copies the shown style and shows the page line", async () => {
    const share = jest.fn(async () => undefined);
    const copy = jest.fn(async () => undefined);
    await render(
      <CitePanel cite={citePage(2, pages[1], false, { citation: "Single.", citations: STYLES }, 6)} onClose={() => {}} share={share} copy={copy} />,
    );
    expect(screen.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual(["MLA 9th", "Chicago 17th", "APA 7th"]);
    expect(screen.getByRole("tab", { name: "MLA 9th" }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId("cite-reference").props.children).toBe(STYLES.mla);
    expect(screen.getByTestId("cite-page-line").props.children).toBe("Page 2 of 6");
    await fireEvent.press(screen.getByRole("tab", { name: "Chicago 17th" }));
    expect(screen.getByRole("tab", { name: "Chicago 17th" }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId("cite-reference").props.children).toBe(STYLES.chicago);
    await fireEvent.press(screen.getByRole("button", { name: "Copy citation" }));
    expect(copy).toHaveBeenCalledWith(STYLES.chicago);
    await fireEvent.press(screen.getByRole("button", { name: "Share citation" }));
    expect(share).toHaveBeenCalledWith(STYLES.chicago);
  });

  it("panel with only the single citation shows no tabs and no page line on the record screen", async () => {
    await render(<CitePanel cite={citeRecord({ citation: "Single.", citations: {} })} onClose={() => {}} />);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByTestId("cite-reference").props.children).toBe("Single.");
    expect(screen.queryByTestId("cite-page-line")).toBeNull();
  });

  it("swallows Share.share rejections cleanly on default Copy/Share actions", async () => {
    const shareSpy = jest.spyOn(Share, "share").mockRejectedValue(new Error("share failed"));
    await render(<CitePanel cite={citeRecord({ citation: "Single.", citations: {} })} onClose={() => {}} />);
    await fireEvent.press(screen.getByRole("button", { name: "Copy citation" }));
    await fireEvent.press(screen.getByRole("button", { name: "Share citation" }));
    expect(shareSpy).toHaveBeenCalledTimes(2);
    shareSpy.mockRestore();
  });
});

describe("SearchPanel", () => {
  it("searches with the engine's rules, lists results as buttons, jumps and announces", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const onJump = jest.fn();
    const onCite = jest.fn();
    await render(<SearchPanel pages={pages} onJump={onJump} onCite={onCite} />);
    await fireEvent.changeText(screen.getByLabelText("Search this document"), "retention");
    await fireEvent.press(screen.getByRole("button", { name: "Search" }));
    expect(announce).toHaveBeenLastCalledWith("1 of 2 pages");
    expect(onJump).toHaveBeenLastCalledWith(2);
    const second = screen.getByRole("button", { name: /^Page 4: Retention schedule/ });
    await fireEvent.press(second);
    expect(onJump).toHaveBeenLastCalledWith(4);
    expect(announce).toHaveBeenLastCalledWith("2 of 2 pages");
    expect(screen.getByRole("button", { name: /^Page 4:/ }).props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByRole("button", { name: "Cite page 4" }));
    expect(onCite).toHaveBeenCalledWith(4);

    await fireEvent.changeText(screen.getByLabelText("Search this document"), "zzzz");
    await fireEvent.press(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByText("No matches")).toBeTruthy();
    announce.mockRestore();
  });

  it("says plainly when there is no page text", async () => {
    await render(<SearchPanel pages={[]} onJump={() => {}} />);
    expect(screen.getByText("This document has no page text to search.")).toBeTruthy();
  });
});
