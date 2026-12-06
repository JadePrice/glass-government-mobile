import React from "react";
import { AccessibilityInfo } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { CitePanel } from "../../src/reader/CitePanel";
import { citePage, searchStatus } from "../../src/reader/contracts/cite";
import { CITE_PAGE_FALLBACK, CITE_UNRESOLVED } from "../../src/reader/contracts/messages";
import { SearchPanel } from "../../src/reader/SearchPanel";
import type { PageTextEntry } from "../../src/types/contracts";

const pages: PageTextEntry[] = [
  { n: 1, provenance: "ocr", text: "Agreement with Flock Safety.", cite: { reference: "City of Madison, Flock agreement, p. 1." } },
  { n: 2, provenance: "ocr", text: "Data retention is 30 days." },
  { n: 4, provenance: "ocr", text: "Retention schedule appendix." },
];

describe("citations (web wording, offline)", () => {
  it("cites a page, and a search hit with the web's fallback note", () => {
    expect(citePage(1, pages[0], false)).toEqual({
      title: "Citation for page 1",
      reference: "City of Madison, Flock agreement, p. 1.",
      note: null,
      announcement: "Citation for page 1 ready",
    });
    const hit = citePage(1, pages[0], true);
    expect(hit.note).toBe(CITE_PAGE_FALLBACK);
    expect(hit.announcement).toBe("Exact passage unavailable; citing page 1");
    expect(citePage(2, pages[1], true)).toMatchObject({ reference: null, note: CITE_UNRESOLVED });
    expect(citePage(2, pages[1], false, "ACLU Draft One Policy.")).toEqual({
      title: "Citation for page 2",
      reference: "ACLU Draft One Policy. (p. 2)",
      note: null,
      announcement: "Citation for page 2 ready",
    });
    expect(citePage(2, pages[1], true, "ACLU Draft One Policy.")).toEqual({
      title: "Citation for page 2",
      reference: "ACLU Draft One Policy. (p. 2)",
      note: CITE_PAGE_FALLBACK,
      announcement: "Exact passage unavailable; citing page 2",
    });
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
    announce.mockRestore();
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
