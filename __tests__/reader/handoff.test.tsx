import React from "react";
import { Linking } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import ReaderScreen from "../../app/read/[slug]";
import { initDatabase } from "../../src/data/db";
import { downloadAndVerifyRecord } from "../../src/data/downloader";
import { FileHandoff, formatBytes } from "../../src/reader/FileHandoff";
import type { StoredRecord } from "../../src/types/contracts";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

function rec(over: Partial<StoredRecord>): StoredRecord {
  return {
    slug: "r",
    title: "Record",
    citation: "",
    agency: "",
    date: "",
    summary: "",
    notes: "",
    verified: "",
    archive_url: null,
    group: "",
    facets: {},
    browse: {},
    badge: "",
    badge_kind: "",
    added: "",
    sort_title: "",
    display: {},
    file: null,
    pages_url: null,
    thumb_url: null,
    download_state: "none",
    local_pdf_path: null,
    local_pdf_sha256: null,
    verified_at: null,
    last_read_page: 1,
    ...over,
  } as StoredRecord;
}

const snapshotFile = {
  url: "https://glassgovernment.org/archive/page.wacz",
  download_url: "https://glassgovernment.org/archive/page.wacz",
  sha256: "",
  bytes: 0,
  ext: "wacz",
  mime: "",
  snapshot: { kind: "wacz", captured: "2026-01-31", source: "wayback", page_url: "https://glassgovernment.org/library/r/" },
};

describe("archived pages (D3)", () => {
  jest.setTimeout(20000);
  it("hand off to the browser with a line saying why, never on their own", async () => {
    const open = jest.spyOn(Linking, "openURL");
    await render(<ReaderScreen slug="r" page={null} loadRecord={async () => ({ record: rec({ file: snapshotFile }), pages: [] })} />);
    expect(await screen.findByText(/archived web page captured 2026-01-31/)).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Open in your browser" }));
    expect(open).toHaveBeenCalledWith("https://glassgovernment.org/library/r/");
    open.mockRestore();
  });

  it("are never downloaded into the app", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    const res = await downloadAndVerifyRecord(db, rec({ file: snapshotFile }));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/open on Glass Government/);
  });
});

describe("download-only files (D4)", () => {
  const ops = {
    canPreview: jest.fn(async () => true),
    preview: jest.fn(async () => undefined),
    share: jest.fn(async () => true),
  };

  it("offer the system viewer when it can show the type, plus the share sheet", async () => {
    await render(<FileHandoff uri="file:///d/gg-records/r.docx" title="Memo" ext="docx" mime="application/msword" bytes={2400000} ops={ops} />);
    await act(async () => undefined);
    expect(screen.getByText(/This is a DOCX file \(2\.3 MB\), saved and checked/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open with the system viewer" }));
    expect(ops.preview).toHaveBeenCalledWith("file:///d/gg-records/r.docx", { title: "Memo", mimeType: "application/msword" });
    await fireEvent.press(screen.getByRole("button", { name: "Open in another app or save" }));
    expect(ops.share).toHaveBeenCalled();
  });

  it("offer only the share sheet when the system can't preview", async () => {
    await render(<FileHandoff uri="file:///a.zip" title="Z" ext="zip" mime="" ops={{ ...ops, canPreview: async () => false }} />);
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: "Open with the system viewer" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open in another app or save" })).toBeTruthy();
  });

  it("state size and type before the download", async () => {
    const file = { url: "", download_url: "", sha256: "", bytes: 52000, ext: "xlsx", mime: "" };
    await render(<ReaderScreen slug="r" page={null} loadRecord={async () => ({ record: rec({ file }), pages: [] })} />);
    expect(await screen.findByText("This is an XLSX file (51 KB). Save it on the record screen, then open it in another app.")).toBeTruthy();
    expect(formatBytes(0)).toBe("");
  });
});
