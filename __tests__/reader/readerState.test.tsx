import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { StoredRecord } from "../../src/types/contracts";

const fakePdfProps: { onPageChanged?: (n: number, of: number) => void } = {};

jest.mock(
  "react-native-pdf",
  () => {
    const MockPdf = (props: { onPageChanged?: (n: number, of: number) => void }) => {
      fakePdfProps.onPageChanged = props.onPageChanged;
      return null;
    };
    return { __esModule: true, default: MockPdf };
  },
  { virtual: true },
);

jest.mock("../../modules/tts-media-session", () => ({
  speakPage: jest.fn(async () => undefined),
  pause: jest.fn(async () => undefined),
  resume: jest.fn(async () => undefined),
  stop: jest.fn(async () => undefined),
  setRate: jest.fn(async () => undefined),
  getVoices: jest.fn(async () => []),
  addListener: jest.fn(() => ({ remove: () => undefined })),
}));

import ReaderScreen from "../../app/read/[slug]";
import { readAloudController } from "../../src/audio/readAloudController";

function verifiedRecord(slug: string, title: string): StoredRecord {
  return {
    slug,
    title,
    citation: `${title} Citation.`,
    citations: {},
    agency: "Agency",
    date: "2026-01-01",
    summary: "",
    notes: "",
    verified: "",
    archive_url: "https://glassgovernment.org/library/" + slug + "/",
    group: "",
    facets: {},
    browse: {},
    badge: "",
    badge_kind: "",
    added: "",
    sort_title: title,
    display: {},
    file: {
      url: "https://glassgovernment.org/file.pdf",
      download_url: "https://glassgovernment.org/file.pdf",
      sha256: "a".repeat(64),
      bytes: 1024,
      ext: "pdf",
      mime: "application/pdf",
    },
    pages_url: null,
    thumb_url: null,
    download_state: "verified",
    local_pdf_path: `file:///records/${slug}.pdf`,
    local_pdf_sha256: "a".repeat(64),
    verified_at: "2026-12-06T00:00:00Z",
    last_read_page: 1,
  };
}

describe("ReaderScreen non-OCR total pages and slug reset", () => {
  it("uses PdfReader total page count when pages.length === 0 and resets UI state on slug change", async () => {
    const loadRecord = jest.fn(async (slug: string) => ({
      record: verifiedRecord(slug, slug === "doc-1" ? "First Record" : "Second Record"),
      pages: [],
    }));

    const view = await render(<ReaderScreen slug="doc-1" page={null} loadRecord={loadRecord} />);
    await screen.findByText("First Record");

    await act(async () => {
      fakePdfProps.onPageChanged?.(2, 12);
    });

    await fireEvent.press(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByText("This document has no page text to search.")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Cite this page" }));
    expect(screen.getByTestId("cite-page-line").props.children).toBe("Page 2 of 12");

    await view.rerender(<ReaderScreen slug="doc-2" page={null} loadRecord={loadRecord} />);
    await screen.findByText("Second Record");

    expect(screen.queryByTestId("cite-panel")).toBeNull();
    expect(screen.queryByText("This document has no page text to search.")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Cite this page" }));
    expect(screen.getByTestId("cite-page-line").props.children).toBe("Page 1");
  });
});

describe("ReaderScreen read aloud", () => {
  const pages = [
    { n: 1, provenance: "ocr" as const, text: "First.\n\nSecond." },
    { n: 2, provenance: "ocr" as const, text: "Page two." },
  ];
  const button = (name: string) => screen.getByRole("button", { name });

  it("starts at the top of the page, keeps its place on pause, and moves the voice with the page", async () => {
    const loadDocument = jest.spyOn(readAloudController, "loadDocument");
    const pause = jest.spyOn(readAloudController, "pause");
    const resume = jest.spyOn(readAloudController, "resume");
    const goToPage = jest.spyOn(readAloudController, "goToPage");
    const loadRecord = async (slug: string) => ({ record: verifiedRecord(slug, "Aloud"), pages });
    await render(<ReaderScreen slug="aloud" page={null} loadRecord={loadRecord} />);
    await screen.findByText("Aloud");
    await fireEvent.press(button("Read aloud"));

    await fireEvent.press(button("Play reading aloud"));
    expect(loadDocument).toHaveBeenCalledTimes(1);
    expect((loadDocument.mock.calls[0][0] as unknown as { pages: typeof pages }).pages[0].text).toBe(pages[0].text);

    await fireEvent.press(button("Pause reading aloud"));
    expect(pause).toHaveBeenCalledTimes(1);
    await fireEvent.press(button("Play reading aloud"));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(loadDocument).toHaveBeenCalledTimes(1);

    // The player sits above the document, which has its own Next page button.
    await fireEvent.press(screen.getAllByRole("button", { name: "Next page" })[0]);
    expect(goToPage).toHaveBeenCalledWith(2);
    await act(async () => readAloudController.stop());
  });
});
