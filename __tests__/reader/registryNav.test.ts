import { clampPage, pageLabel, parsePageTarget, zoomIn, zoomLabel, zoomOut, ZOOM_STEPS } from "../../src/reader/pageNav";
import { pickRenderer } from "../../src/reader/registry";
import { readerPath, recordPath } from "../../src/reader/nav";

describe("renderer registry", () => {
  it("mirrors roomkit's format sets", () => {
    expect(pickRenderer({ ext: "pdf", mime: "application/pdf" })).toBe("pdf");
    expect(pickRenderer({ ext: "", mime: "application/pdf; charset=binary" })).toBe("pdf");
    for (const ext of ["jpg", "jpeg", "png", "gif", "webp"]) expect(pickRenderer({ ext, mime: "" })).toBe("image");
    for (const ext of ["csv", "tsv"]) expect(pickRenderer({ ext, mime: "" })).toBe("table");
    for (const ext of ["txt", "md", "json", "xml", "html"]) expect(pickRenderer({ ext, mime: "" })).toBe("text");
    for (const ext of ["zip", "xlsx", "xls", "docx", "doc", "pptx", "tiff", "tif"]) {
      expect(pickRenderer({ ext, mime: "" })).toBe("download-only");
    }
    expect(pickRenderer({ ext: "wacz", mime: "" })).toBe("archive");
  });

  it("never shows an archived page's html as text", () => {
    expect(pickRenderer({ ext: "html", mime: "text/html", snapshot: { kind: "html" } })).toBe("archive");
  });

  it("returns null for no file or an unknown type", () => {
    expect(pickRenderer(null)).toBeNull();
    expect(pickRenderer({ ext: "exe", mime: "application/octet-stream" })).toBeNull();
    expect(pickRenderer({ ext: "svg", mime: "image/svg+xml" })).toBeNull();
    expect(pickRenderer({ ext: "", mime: "image/tiff" })).toBeNull();
  });
});

describe("page navigation", () => {
  it("parses the web's page links", () => {
    expect(parsePageTarget("5")).toBe(5);
    expect(parsePageTarget("page-12")).toBe(12);
    expect(parsePageTarget("#page-3")).toBe(3);
    expect(parsePageTarget(["7"])).toBe(7);
    for (const bad of ["", "0", "-2", "page", "#p-3", "3.5", null, undefined]) expect(parsePageTarget(bad)).toBeNull();
  });

  it("clamps and labels pages", () => {
    expect(clampPage(0, 10)).toBe(1);
    expect(clampPage(11, 10)).toBe(10);
    expect(clampPage(4, 0)).toBe(1);
    expect(pageLabel(3, 12)).toBe("Page 3 of 12");
    expect(pageLabel(3, 0)).toBe("Page 3");
  });

  it("steps zoom within bounds", () => {
    expect(zoomIn(1)).toBe(1.25);
    expect(zoomIn(1.1)).toBe(1.25);
    expect(zoomIn(4)).toBe(4);
    expect(zoomOut(1.25)).toBe(1);
    expect(zoomOut(1)).toBe(1);
    expect(zoomOut(2.7)).toBe(2);
    expect(ZOOM_STEPS[0]).toBe(1);
    expect(zoomLabel(1.5)).toBe("150 percent");
  });

  it("builds reader and record links", () => {
    expect(readerPath("flock contract", 4)).toBe("/read/flock%20contract?page=4");
    expect(readerPath("a", null)).toBe("/read/a");
    expect(recordPath("a", { page: 2, mode: "text" })).toBe("/record/a?page=2&mode=text");
  });
});
