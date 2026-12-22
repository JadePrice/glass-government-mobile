import React from "react";
import { render, screen } from "@testing-library/react-native";

// A store build: no __DEV__ and no EXPO_PUBLIC_GG_DEV_BRIDGE.
jest.mock("../../src/dev/bridgeAvailable", () => ({
  DEV_BRIDGE_AVAILABLE: false,
  isDevBridgeAvailable: () => false,
}));

import SettingsScreen from "../../app/settings";
import { DevBridgeProvider } from "../../src/dev/DevBridgeProvider";
import { ThemeProvider } from "../../src/theme/ThemeContext";

jest.setTimeout(20000);

describe("SettingsScreen in a store build", () => {
  it("shows no Developer testing section or bridge switch", async () => {
    await render(
      <ThemeProvider>
        <DevBridgeProvider>
          <SettingsScreen />
        </DevBridgeProvider>
      </ThemeProvider>,
    );
    expect(screen.queryByText("Developer testing")).toBeNull();
    expect(screen.queryByLabelText("Developer bridge")).toBeNull();
    expect(screen.getByRole("link", { name: "Visit glassgovernment.org" })).toBeTruthy();
  });
});
