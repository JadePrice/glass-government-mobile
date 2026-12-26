import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import {
  activeTabKeyFromPathname,
  TAB_NAV_ITEMS,
  TabletNavRail,
} from "../../src/components/TabletNavRail";
import { ThemeProvider } from "../../src/theme/ThemeContext";

describe("TabletNavRail", () => {
  it("maps router pathnames to the active tab key", () => {
    expect(activeTabKeyFromPathname("/meetings")).toBe("meetings");
    expect(activeTabKeyFromPathname("/library")).toBe("library");
    expect(activeTabKeyFromPathname("/search")).toBe("search");
    expect(activeTabKeyFromPathname("/dossiers")).toBe("dossiers");
    expect(activeTabKeyFromPathname("/")).toBe("library");
  });

  it("puts Library first", () => {
    expect(TAB_NAV_ITEMS.map((t) => t.title)).toEqual(["Library", "Meetings", "Search", "Saved"]);
  });

  it("renders accessible tabs, settings, and website link on wide viewports", async () => {
    const navigated: string[] = [];
    await render(
      <ThemeProvider>
        <TabletNavRail
          tier="wide"
          railWidth={220}
          activeKey="library"
          onNavigate={(route) => navigated.push(route)}
        />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("tablet-nav-rail")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Library tab" }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole("tab", { name: "Meetings tab" }).props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(screen.getByRole("link", { name: "glassgovernment.org" })).toBeTruthy();

    await fireEvent.press(screen.getByRole("tab", { name: "Meetings tab" }));
    await fireEvent.press(screen.getByRole("button", { name: "Settings" }));
    expect(navigated).toEqual(["/meetings", "/settings"]);
  });

  it("keeps each word of the name on one line in the open sidebar", async () => {
    await render(
      <ThemeProvider>
        <TabletNavRail tier="wide" railWidth={220} activeKey="library" onNavigate={() => {}} />
      </ThemeProvider>,
    );

    for (const word of ["Glass", "Government"]) {
      const text = screen.getByText(word, { includeHiddenElements: true });
      expect(text.props.numberOfLines).toBe(1);
      expect(text.props.adjustsFontSizeToFit).toBe(true);
    }
  });

  it("omits the wide website link on medium rails while keeping all 4 tabs and Settings", async () => {
    await render(
      <ThemeProvider>
        <TabletNavRail tier="medium" railWidth={88} activeKey="search" onNavigate={() => {}} />
      </ThemeProvider>,
    );

    expect(screen.getByRole("tab", { name: "Search tab" }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "glassgovernment.org" })).toBeNull();
  });
});
