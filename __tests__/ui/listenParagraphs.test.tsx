import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ListenParagraphs } from "../../src/components/ListenParagraphs";
import { ThemeProvider } from "../../src/theme/ThemeContext";

it("starts from the paragraph you tap", async () => {
  const onPick = jest.fn();
  await render(
    <ThemeProvider initialMode="light">
      <ListenParagraphs text={"First.\n\nSecond.\n\nThird."} fontSize={16} lineHeightScale={1.5} onPick={onPick} />
    </ThemeProvider>,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Second." }));
  expect(onPick).toHaveBeenCalledWith(1);
});
