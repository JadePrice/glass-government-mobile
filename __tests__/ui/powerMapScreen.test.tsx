import React from "react";
import { Pressable, Text } from "react-native";
import TestRenderer, { act, type ReactTestInstance } from "react-test-renderer";

import type { PowerMap } from "../../src/types/contracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = jest.fn();
jest.mock(
  "expo-router",
  () => ({
    useLocalSearchParams: () => ({ slug: "alpr-flock-safety" }),
    router: { push: (p: string) => mockPush(p) },
  }),
  { virtual: true },
);

const mockMap: PowerMap = {
  slug: "alpr-flock-safety",
  title: "ALPR / Flock Safety",
  description: "Cameras sold in Dane County.",
  web_url: "https://glassgovernment.org/library/power-map/alpr-flock-safety/",
  actors: [
    { id: "flock", name: "Flock Safety", actor_type: "vendor" },
    { id: "dcso", name: "Dane County Sheriff's Office", actor_type: "agency" },
    { id: "aclu", name: "ACLU of Wisconsin", actor_type: "org" },
  ],
  edges: [
    {
      from: "flock", to: "dcso", relation: "contracts_with", label: "A no-cost study.", status: "inactive",
      evidence: [{ citation: "gg reading room: dcso", url: "https://glassgovernment.org/library/dcso/",
        locator: "p. 2", quote: "no cost agreement", claim: "Axon paid", verified_at: "2026-11-26T02:30:15+00:00",
        room_slug: "dcso" }],
    },
    {
      from: "aclu", to: "flock", relation: "opposes", label: "Publishes against expansion.", status: "disputed",
      evidence: [{ citation: "aclu-wi.org", url: "https://www.aclu-wi.org/x", locator: "para 3",
        quote: "more surveillance", claim: "Opposes", verified_at: "2026-11-20" }],
    },
  ],
  open_questions: [{ question: "Who approved the 2025 permit?", status: "open" }],
};

jest.mock(
  "../../src/data/db",
  () => ({ getAppDb: async () => ({}) }),
  { virtual: true },
);
jest.mock("../../src/data/powerMaps", () => {
  const actual = jest.requireActual("../../src/data/powerMaps");
  return { ...actual, getPowerMap: async () => mockMap };
});
jest.mock("../../src/data/roomSync", () => ({ listRecords: async () => [{ slug: "dcso" }] }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const PowerMapScreen = require("../../app/power-map/[slug]").default as React.ComponentType;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ThemeProvider } = require("../../src/theme/ThemeContext");

const texts = (root: ReactTestInstance) =>
  root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));

const byLabel = (root: ReactTestInstance, label: string | RegExp) =>
  root.findAllByType(Pressable).find((p) =>
    typeof label === "string" ? p.props.accessibilityLabel === label : label.test(p.props.accessibilityLabel ?? ""),
  );

async function render() {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      <ThemeProvider fontsLoaded={true}>
        <PowerMapScreen />
      </ThemeProvider>,
    );
  });
  await act(async () => {});
  return r;
}

describe("power map screen", () => {
  beforeEach(() => mockPush.mockReset());

  it("lists connections as sentences with a status in words", async () => {
    const r = await render();
    const t = texts(r.root);
    expect(t).toContain("Flock Safety contracts with Dane County Sheriff's Office");
    expect(t).toContain("ACLU of Wisconsin opposes Flock Safety");
    expect(t).toContain("Ended");
    expect(t).toContain("Disputed");
    expect(t).toContain("Who approved the 2025 permit?");
    expect(byLabel(r.root, /^Flock Safety contracts with Dane County Sheriff's Office\. Ended\. 1 quoted record\.$/)).toBeTruthy();
  });

  it("filters to one party's connections and back", async () => {
    const r = await render();
    await act(async () => byLabel(r.root, "Show only ACLU of Wisconsin's connections")!.props.onPress());
    let t = texts(r.root);
    expect(t).toContain("Connections of ACLU of Wisconsin (1)");
    expect(t).not.toContain("Flock Safety contracts with Dane County Sheriff's Office");
    await act(async () => byLabel(r.root, "ACLU of Wisconsin, showing only its connections")!.props.onPress());
    t = texts(r.root);
    expect(t).toContain("Connections (2)");
  });

  it("opens the records sheet and the cited record in the app", async () => {
    const r = await render();
    await act(async () => byLabel(r.root, /^Flock Safety contracts with/)!.props.onPress());
    expect(texts(r.root)).toContain("“no cost agreement”");
    await act(async () => byLabel(r.root, "Open this record in the app")!.props.onPress());
    expect(mockPush).toHaveBeenCalledWith("/record/dcso");
  });
});
