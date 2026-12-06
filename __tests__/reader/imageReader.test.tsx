import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { MACHINE_TEXT_NOTICE } from "../../src/reader/contracts/messages";
import { imageA11yLabel, ImageReader, matchingBoxes, nextRotation } from "../../src/reader/ImageReader";
import { TOUCH_TARGET_MIN } from "../../src/theme/ThemeContext";
import type { PageTextEntry } from "../../src/types/contracts";

const page: PageTextEntry = {
  n: 1,
  provenance: "ocr",
  text: "Purchase order 4471 for Flock Safety cameras",
  boxes: [
    { box: [0.1, 0.1, 0.2, 0.5], text: "Purchase order 4471", confidence: 0.9 },
    { box: [0.3, 0.1, 0.4, 0.6], text: "Flock Safety cameras", confidence: 0.8 },
  ],
};

describe("ImageReader", () => {
  it("labels the image with a route to its text and offers button alternatives to gestures", async () => {
    await render(<ImageReader uri="file:///d/gg-records/scan.png" title="Purchase order" page={page} />);
    expect(screen.getByRole("image").props.accessibilityLabel).toBe(imageA11yLabel("Purchase order", true));
    for (const name of ["Zoom in, now 100 percent", "Zoom out, now 100 percent", "Rotate a quarter turn, now 0 degrees", "Show text"]) {
      const b = screen.getByRole("button", { name });
      const st = StyleSheet.flatten(b.props.style) as { minHeight: number; minWidth: number };
      expect(st.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
      expect(st.minWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
    }
    expect(screen.getByRole("button", { name: "Zoom out, now 100 percent" }).props.accessibilityState).toEqual({ disabled: true });

    await fireEvent.press(screen.getByRole("button", { name: "Rotate a quarter turn, now 0 degrees" }));
    expect(screen.getByRole("button", { name: "Rotate a quarter turn, now 90 degrees" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Zoom in, now 100 percent" }));
    expect(screen.getByRole("button", { name: "Zoom in, now 125 percent" })).toBeTruthy();
  });

  it("opens the transcript under the machine-read notice, with expanded state", async () => {
    await render(<ImageReader uri="file:///a.png" title="Scan" page={page} />);
    const toggle = screen.getByRole("button", { name: "Show text" });
    expect(toggle.props.accessibilityState).toEqual({ expanded: false });
    await fireEvent.press(toggle);
    expect(screen.getByRole("button", { name: "Hide text" }).props.accessibilityState).toEqual({ expanded: true });
    expect(screen.getByText(MACHINE_TEXT_NOTICE)).toBeTruthy();
    expect(screen.getByText(page.text)).toBeTruthy();
  });

  it("says plainly when an image has no text, and offers no text toggle", async () => {
    await render(<ImageReader uri="file:///a.png" title="Photo" page={null} />);
    expect(screen.getByRole("image").props.accessibilityLabel).toBe("Photo, scanned image. This image has no machine-read text.");
    expect(screen.queryByRole("button", { name: "Show text" })).toBeNull();
  });

  it("outlines only matching OCR boxes, hidden from screen readers", async () => {
    await render(<ImageReader uri="file:///a.png" title="Scan" page={page} highlight="flock" />);
    // Hidden from screen readers on purpose, so ask for hidden elements.
    expect(screen.queryAllByTestId("ocr-box")).toHaveLength(0);
    const boxes = screen.queryAllByTestId("ocr-box", { includeHiddenElements: true });
    expect(boxes).toHaveLength(1);
    expect(boxes[0].props.accessibilityElementsHidden).toBe(true);
    expect(matchingBoxes(page.boxes, "")).toEqual([]);
    expect(matchingBoxes(undefined, "x")).toEqual([]);
  });

  it("rotates in quarter turns", () => {
    expect([0, 90, 180, 270].map(nextRotation)).toEqual([90, 180, 270, 0]);
  });
});
