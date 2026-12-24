import React from "react";
import { readdirSync } from "fs";
import { join } from "path";
import { render, screen } from "@testing-library/react-native";

type Options = { title?: string; headerShown?: boolean };
const mockScreens = new Map<string, Options>();

jest.mock("expo-router", () => {
  const Stack = ({ children }: { children?: React.ReactNode }) => children;
  Stack.Screen = ({ name, options }: { name: string; options: Options }) => {
    mockScreens.set(name, options);
    return null;
  };
  return { Stack };
});

import RootLayout from "../../app/_layout";

/** Every route file in app/, named as expo-router names it in the root stack. */
function rootRoutes(dir = join(__dirname, "../../app"), prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) {
      return e.name === "(tabs)" ? ["(tabs)"] : rootRoutes(join(dir, e.name), `${prefix}${e.name}/`);
    }
    return e.name.endsWith(".tsx") && e.name !== "_layout.tsx" ? [prefix + e.name.replace(/\.tsx$/, "")] : [];
  });
}

it("no screen shows its file name as a title", async () => {
  await render(<RootLayout />);
  expect(screen).toBeTruthy();
  const untitled = rootRoutes().filter((name) => {
    const options = mockScreens.get(name);
    return !options || (options.headerShown !== false && !options.title);
  });
  expect(untitled).toEqual([]);
});
