import React, { useImperativeHandle } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Fallback } from "../../src/reader/Fallback";
import { PageControls } from "../../src/reader/PageControls";
import { pageA11yLabel, PdfReader, type PdfViewHandle } from "../../src/reader/PdfReader";
import ReaderScreen, { fallbackMessage } from "../../app/read/[slug]";
import { TOUCH_TARGET_MIN } from "../../src/theme/ThemeContext";
import type { StoredRecord } from "../../src/types/contracts";

// Accessibility acceptance criteria (plan: "Mobile accessibility
// requirements") checked at render level: roles, labels naming the action,
// states, 44-point targets, announcements, and the one-way page flow.

function meetsTarget(el: { props: { style?: unknown } }) {
  const s = StyleSheet.flatten(el.props.style as never) as { minHeight?: number; minWidth?: number };
  expect(s.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
  expect(s.minWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
}

describe("Fallback", () => {
  it("states the reason in a live region and offers labeled, full-size actions", async () => {
    const onText = jest.fn();
    await render(
      <Fallback
        message="This XLSX file can't be shown in the reader."
        actions={[{ key: "t", label: "Read in Text mode", hint: "Shows the text.", onPress: onText }]}
      />,
    );
    const msg = screen.getByText("This XLSX file can't be shown in the reader.");
    expect(msg.props.accessibilityLiveRegion).toBe("polite");
    const btn = screen.getByRole("button", { name: "Read in Text mode" });
    expect(btn.props.accessibilityHint).toBe("Shows the text.");
    meetsTarget(btn);
    await fireEvent.press(btn);
    expect(onText).toHaveBeenCalled();
  });
});

describe("PageControls", () => {
  it("names each action, disables Previous on page 1, and goes to a typed page", async () => {
    const onGoTo = jest.fn();
    await render(<PageControls page={1} total={12} onGoTo={onGoTo} scale={1} onZoomIn={() => {}} onZoomOut={() => {}} canZoomOut={false} />);
    const prev = screen.getByRole("button", { name: "Previous page" });
    expect(prev.props.accessibilityState).toEqual({ disabled: true });
    const next = screen.getByRole("button", { name: "Next page" });
    expect(next.props.accessibilityState).toEqual({ disabled: false });
    for (const b of [prev, next, screen.getByRole("button", { name: "Zoom in, now 100 percent" })]) meetsTarget(b);
    expect(screen.getByRole("button", { name: "Zoom out, now 100 percent" }).props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByText("Page 1 of 12")).toBeTruthy();

    await fireEvent.press(next);
    expect(onGoTo).toHaveBeenLastCalledWith(2);
    await fireEvent.changeText(screen.getByLabelText("Go to page, 1 to 12"), "40");
    await fireEvent.press(screen.getByRole("button", { name: "Go to page" }));
    expect(onGoTo).toHaveBeenLastCalledWith(12);
  });
});

describe("PdfReader", () => {
  function makeFakePdf() {
    const calls: { setPage: number[]; props: Record<string, unknown> | null } = { setPage: [], props: null };
    function FakePdf(props: Record<string, unknown> & { ref?: React.Ref<PdfViewHandle> }) {
      calls.props = props;
      useImperativeHandle(props.ref, () => ({ setPage: (n: number) => calls.setPage.push(n) }), []);
      return null;
    }
    return { FakePdf, calls };
  }

  it("flows page changes one way, announces them, and labels the page as an image", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { FakePdf, calls } = makeFakePdf();
    const onShowText = jest.fn();
    await render(
      <PdfReader uri="file:///d/gg-records/a.pdf" initialPage={2} pagesWithText={new Set([3])} onShowText={onShowText} PdfComponent={FakePdf} />,
    );
    expect(calls.props?.source).toEqual({ uri: "file:///d/gg-records/a.pdf", cache: false });
    expect(calls.props?.enableTextSelection).toBe(false);

    // The viewer loads and reports page 2: that is the only writer of the page.
    const props = calls.props as { onLoadComplete: (n: number) => void; onPageChanged: (n: number, of: number) => void };
    await act(async () => props.onLoadComplete(5));
    await act(async () => props.onPageChanged(2, 5));
    expect(screen.getByText("Page 2 of 5")).toBeTruthy();
    expect(announce).toHaveBeenLastCalledWith("Page 2 of 5");
    expect(screen.getByRole("image").props.accessibilityLabel).toBe(pageA11yLabel(2, 5, false));
    expect(screen.getByRole("button", { name: "No text on this page, page 2" }).props.accessibilityState).toEqual({ disabled: true });

    // Next asks the viewer; the label doesn't move until the viewer reports.
    await fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    expect(calls.setPage).toEqual([3]);
    expect(screen.getByText("Page 2 of 5")).toBeTruthy();
    await act(async () => (calls.props as typeof props).onPageChanged(3, 5));
    expect(announce).toHaveBeenLastCalledWith("Page 3 of 5");
    await fireEvent.press(screen.getByRole("button", { name: "Read this page as text, page 3" }));
    expect(onShowText).toHaveBeenCalledWith(3);

    // Zoom buttons are the pinch alternative.
    await fireEvent.press(screen.getByRole("button", { name: "Zoom in, now 100 percent" }));
    expect((calls.props as { scale: number }).scale).toBe(1.25);
    announce.mockRestore();
  });

  it("never feeds a pinch back into the viewer (the zoom flash loop)", async () => {
    const { FakePdf, calls } = makeFakePdf();
    await render(<PdfReader uri="file:///a.pdf" pagesWithText={new Set()} PdfComponent={FakePdf} />);
    const sourceBefore = calls.props?.source;
    const onScale = (calls.props as { onScaleChanged: (s: number) => void }).onScaleChanged;
    // iOS reports the pinch scale rounded to 6 places.
    await act(async () => onScale(1.734512));
    expect((calls.props as { scale: number }).scale).toBe(1);
    expect(calls.props?.source).toBe(sourceBefore);
    // The buttons step from what is shown, and do reach the viewer.
    expect(screen.getByRole("button", { name: "Zoom in, now 173 percent" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Zoom in, now 173 percent" }));
    expect((calls.props as { scale: number }).scale).toBe(2);
    // Pinch back to 1.5, then zoom in: 2 again, the value last requested. The view
    // sits at 1.5 now, so the request must still change the prop.
    await act(async () => onScale(1.5));
    await fireEvent.press(screen.getByRole("button", { name: "Zoom in, now 150 percent" }));
    const again = (calls.props as { scale: number }).scale;
    expect(again).not.toBe(2);
    expect(again).toBeCloseTo(2, 4);
    await fireEvent.press(screen.getByRole("button", { name: "Zoom out, now 200 percent" }));
    expect((calls.props as { scale: number }).scale).toBe(1.5);
  });

  it("turns off double-tap zoom when Reduce Motion is on", async () => {
    const { FakePdf, calls } = makeFakePdf();
    await render(<PdfReader uri="file:///a.pdf" pagesWithText={new Set()} reduceMotion PdfComponent={FakePdf} />);
    expect(calls.props?.enableDoubleTapZoom).toBe(false);
  });
});

function record(over: Partial<StoredRecord>): StoredRecord {
  return {
    slug: "doc",
    title: "Flock contract",
    citation: "",
    agency: "",
    date: "",
    summary: "",
    notes: "",
    verified: "",
    archive_url: "https://glassgovernment.org/library/doc/",
    group: "",
    facets: {},
    browse: {},
    badge: "",
    badge_kind: "",
    added: "",
    sort_title: "",
    display: {},
    file: { url: "", download_url: "", sha256: "", bytes: 1, ext: "pdf", mime: "application/pdf" },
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

describe("ReaderScreen", () => {
  it("puts the title first as a heading and explains an unsaved PDF with working actions", async () => {
    await render(
      <ReaderScreen
        slug="doc"
        page={null}
        loadRecord={async () => ({ record: record({}), pages: [{ n: 1, provenance: "ocr", text: "hello" }] })}
      />,
    );
    const title = await screen.findByRole("header");
    expect(title.props.children).toBe("Flock contract");
    expect(screen.getByRole("button", { name: "Close reader" })).toBeTruthy();
    expect(screen.getByText(/Save this record on the record screen/)).toBeTruthy();
    for (const name of ["Back to the record to save it", "Read in Text mode", "Open the official source"]) {
      meetsTarget(screen.getByRole("button", { name }));
    }
  });

  it("says plainly when the record is not on the device", async () => {
    await render(<ReaderScreen slug="gone" page={null} loadRecord={async () => ({ record: null, pages: [] })} />);
    expect(await screen.findByText(/not on this device/)).toBeTruthy();
  });

  it("words the fallback by file type", () => {
    const r = record({ file: { url: "", download_url: "", sha256: "", bytes: 1, ext: "docx", mime: "" } });
    expect(fallbackMessage("download-only", r, null)).toBe("This is a DOCX file (1 KB). Save it on the record screen, then open it in another app.");
    expect(fallbackMessage(null, record({ file: null }), null)).toMatch(/No file is attached/);
  });

  it("applies top and bottom safe-area insets to keep Close reader below the status bar", async () => {
    await render(
      <ReaderScreen
        slug="doc"
        page={null}
        insets={{ top: 48, bottom: 24 }}
        loadRecord={async () => ({ record: record({}), pages: [] })}
      />,
    );
    await screen.findByRole("header");
    const rootStyle = StyleSheet.flatten(screen.getByTestId("reader-screen").props.style as never) as {
      paddingBottom?: number;
    };
    const headerStyle = StyleSheet.flatten(screen.getByTestId("reader-header").props.style as never) as {
      paddingTop?: number;
    };
    expect(rootStyle.paddingBottom).toBe(24);
    expect(headerStyle.paddingTop).toBe(56);
  });
});
