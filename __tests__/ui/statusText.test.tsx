import React from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { StatusText } from "../../src/components/StatusText";

const os = Platform as { OS: string };

describe("StatusText", () => {
  let said: string[];
  beforeEach(() => {
    said = [];
    jest
      .spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions")
      .mockImplementation((m: string) => void said.push(m));
  });
  afterEach(() => {
    os.OS = "ios";
    jest.restoreAllMocks();
  });

  it("speaks on iOS when it appears and when its words change, not on every draw", async () => {
    const view = await render(<StatusText>Saved to {"Budget"}.</StatusText>);
    await view.rerender(<StatusText>Saved to {"Budget"}.</StatusText>);
    await view.rerender(<StatusText>Removed.</StatusText>);
    expect(said).toEqual(["Saved to Budget.", "Removed."]);
  });

  it("leaves Android to its live region, so nothing is said twice", async () => {
    os.OS = "android";
    await render(<StatusText>Saved.</StatusText>);
    expect(said).toEqual([]);
    expect(screen.getByText("Saved.").props.accessibilityLiveRegion).toBe("polite");
  });

  it("can stay quiet until the first change, and speak other words than it shows", async () => {
    const view = await render(<StatusText speakFirst={false} spoken="Text size 100 percent">100%</StatusText>);
    expect(said).toEqual([]);
    await view.rerender(<StatusText speakFirst={false} spoken="Text size 115 percent">115%</StatusText>);
    expect(said).toEqual(["Text size 115 percent"]);
  });
});
