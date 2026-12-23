import React from "react";
import { Pressable, Text, TextInput } from "react-native";
import TestRenderer, { act, type ReactTestInstance } from "react-test-renderer";

import { initDatabase } from "../../src/data/db";
import { isOnboardingComplete, loadSetupChoices } from "../../src/data/onboarding";
import { loadSelectedJurisdiction, saveSelectedJurisdiction } from "../../src/data/prefs";
import { listSavedSearches, toggleSavedSearch } from "../../src/data/savedSearches";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockDb: InMemorySqliteAdapter;
jest.mock("../../src/data/db", () => ({
  ...jest.requireActual("../../src/data/db"),
  getAppDb: async () => mockDb,
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { ThemeProvider } = require("../../src/theme/ThemeContext");
const { OnboardingModal } = require("../../src/components/OnboardingModal");
/* eslint-enable @typescript-eslint/no-require-imports */

const label = (p: ReactTestInstance) =>
  p.findAllByType(Text).map((t) => [].concat(t.props.children).join("")).join(" ");

async function open(mode: "welcome" | "settings") {
  const onClose = jest.fn();
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      <ThemeProvider fontsLoaded={true}>
        <OnboardingModal visible mode={mode} onClose={onClose} />
      </ThemeProvider>,
    );
  });
  await act(async () => {});
  const press = async (text: string) => {
    const target = r.root.findAllByType(Pressable).find((p) => label(p).includes(text));
    if (!target) throw new Error(`No button reads "${text}"`);
    await act(async () => target.props.onPress());
    await act(async () => {});
  };
  return { root: r.root, press, onClose };
}

const watched = async () => (await listSavedSearches(mockDb)).map((s) => s.query).sort();

describe("OnboardingModal", () => {
  beforeEach(async () => {
    mockDb = new InMemorySqliteAdapter();
    await initDatabase(mockDb);
  });

  it("saves the welcome choices, so it is not shown again", async () => {
    const { press, onClose } = await open("welcome");
    await press("Elsewhere in the U.S.");
    await press("Start using app");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(await isOnboardingComplete(mockDb)).toBe(true);
    expect(await loadSetupChoices(mockDb)).toEqual({
      scope: "us-other", topicIds: ["alpr", "pfas"], notifyWatched: false, zip: "",
    });
  });

  it("Skip is remembered and changes nothing else", async () => {
    await saveSelectedJurisdiction(mockDb, "dane");
    const { press, onClose } = await open("welcome");
    await press("Skip for now");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(await isOnboardingComplete(mockDb)).toBe(true);
    expect(await loadSelectedJurisdiction(mockDb)).toBe("dane");
    expect(await watched()).toEqual([]);
  });

  it("stays open and says so when the choices cannot be saved", async () => {
    const { root, press, onClose } = await open("welcome");
    jest.spyOn(mockDb, "runAsync").mockRejectedValue(new Error("disk full"));
    await press("Start using app");

    expect(onClose).not.toHaveBeenCalled();
    expect(root.findAllByType(Text).some((t) => /could not be saved/.test(String(t.props.children)))).toBe(true);
  });

  describe("from Settings", () => {
    beforeEach(async () => {
      const first = await open("welcome");
      await act(async () => first.root.findByType(TextInput).props.onChangeText("53703"));
      await first.press("Start using app");
      await saveSelectedJurisdiction(mockDb, "dane");
      await toggleSavedSearch(mockDb, "my own search");
    });

    it("opens on the saved choices and saves changes", async () => {
      const { root, press } = await open("settings");
      expect(root.findByType(TextInput).props.value).toBe("53703");

      await press("Environment & PFAS"); // off
      await press("Contracts & Budgets"); // on
      await act(async () => root.findByType(TextInput).props.onChangeText(""));
      await press("Save changes");

      expect(await watched()).toEqual(["ALPR", "contract", "my own search"]);
      expect((await loadSetupChoices(mockDb)).zip).toBe("");
      // The place did not change, so the county they follow does not either
      expect(await loadSelectedJurisdiction(mockDb)).toBe("dane");
    });

    it("Cancel changes nothing", async () => {
      const before = await loadSetupChoices(mockDb);
      const { press, onClose } = await open("settings");
      await press("National / Archive only");
      await press("Environment & PFAS");
      await press("Cancel");

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(await loadSetupChoices(mockDb)).toEqual(before);
    });
  });
});
