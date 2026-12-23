import React from "react";
import { Text } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { ContentGate, recordNotice } from "../../src/components/ContentGate";
import { ThemeProvider } from "../../src/theme/ThemeContext";

describe("recordNotice", () => {
  it("lifts notes that frame the record above it, as the website does", () => {
    const r = recordNotice(undefined, "About these records\nMany claims here are unverified.");
    expect(r).toEqual({
      notice: { heading: "About these records", body: "Many claims here are unverified." },
      notes: "",
    });
  });

  it("keeps the feed's notice and ordinary notes", () => {
    const feed = { heading: "Legal hold", body: "May change." };
    expect(recordNotice(feed, "Page 3 is blank.")).toEqual({ notice: feed, notes: "Page 3 is blank." });
    expect(recordNotice(undefined, "Page 3 is blank.").notice).toBeUndefined();
  });

  it("does not repeat notes the feed already sent as the notice", () => {
    const feed = { heading: "About these records", body: "Text.", lead: "Unverified claims." };
    expect(recordNotice(feed, "About these records\nText.")).toEqual({ notice: feed, notes: "" });
  });
});

it("shows the warning line and who to write to if a record identifies you", async () => {
  await render(
    <ThemeProvider initialMode="light">
      <ContentGate notice={{ heading: "H", body: "B", lead: "Unverified claims.", report: "Write to us." }}>
        <Text>record</Text>
      </ContentGate>
    </ThemeProvider>,
  );
  expect(screen.getByText("Unverified claims.")).toBeTruthy();
  expect(screen.getByText("Write to us.")).toBeTruthy();
});
