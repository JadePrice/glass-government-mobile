import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { LocalityFallbackCard } from "../../src/components/LocalityFallbackCard";
import type { FoiaAgencyTemplate } from "../../src/data/foiaRequests";
import { TOUCH_TARGET_MIN, ThemeProvider } from "../../src/theme/ThemeContext";

function meetsTarget(el: { props: { style?: unknown } }) {
  const s = StyleSheet.flatten(el.props.style as never) as {
    minHeight?: number;
    minWidth?: number;
  };
  expect(s.minHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
  expect(s.minWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
}

const SAMPLE_TEMPLATE: FoiaAgencyTemplate = {
  jurisdiction: "milwaukee",
  agency_slug: "milwaukee-city-clerk",
  agency_name: "City of Milwaukee Clerk / Records Custodian",
  custodian_email: "cityclerk@milwaukee.gov",
  portal_url: "https://city.milwaukee.gov/cityclerk",
  statute_cite: "Wis. Stat. §§ 19.31–19.39",
  response_business_days: 10,
  fee_waiver_clause: "Please waive fees for public oversight.",
};

describe("LocalityFallbackCard", () => {
  it("renders agency name, statute, response window, custodian email, and fires callbacks", async () => {
    const onDraftRequest = jest.fn();
    const onOpenPortal = jest.fn();

    await render(
      <ThemeProvider initialMode="light">
        <LocalityFallbackCard
          jurisdiction="milwaukee"
          template={SAMPLE_TEMPLATE}
          portalUrl={SAMPLE_TEMPLATE.portal_url}
          onDraftRequest={onDraftRequest}
          onOpenPortal={onOpenPortal}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText("City of Milwaukee Clerk / Records Custodian")).toBeTruthy();
    expect(screen.getByText("Wis. Stat. §§ 19.31–19.39")).toBeTruthy();
    expect(
      screen.getByText("As soon as practicable and without delay. The law sets no number of days."),
    ).toBeTruthy();
    expect(screen.queryByText(/business day/)).toBeNull();
    expect(screen.getByText("cityclerk@milwaukee.gov")).toBeTruthy();

    const draftBtn = screen.getByRole("button", { name: "Draft records request" });
    const portalBtn = screen.getByRole("button", { name: "Official Portal" });
    meetsTarget(draftBtn);
    meetsTarget(portalBtn);

    await fireEvent.press(draftBtn);
    expect(onDraftRequest).toHaveBeenCalledTimes(1);

    await fireEvent.press(portalBtn);
    expect(onOpenPortal).toHaveBeenCalledWith("https://city.milwaukee.gov/cityclerk");
  });

  it("omits Official Portal button and custodian email when not provided", async () => {
    const onDraftRequest = jest.fn();
    const minimalTemplate: FoiaAgencyTemplate = {
      ...SAMPLE_TEMPLATE,
      custodian_email: null,
      portal_url: null,
      response_business_days: 1,
    };

    await render(
      <ThemeProvider initialMode="dark">
        <LocalityFallbackCard
          jurisdiction="state"
          template={minimalTemplate}
          portalUrl={null}
          onDraftRequest={onDraftRequest}
        />
      </ThemeProvider>,
    );

    expect(screen.queryByText(/business day/)).toBeNull();
    expect(screen.queryByText("Custodian email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Official Portal" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Draft records request" }));
    expect(onDraftRequest).toHaveBeenCalledTimes(1);
  });
});
