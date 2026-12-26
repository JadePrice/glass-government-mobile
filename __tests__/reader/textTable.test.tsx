import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { cellLabel, filterRows, nextSort, rowCitation, sortRows, TABLE_TOO_LARGE, toTable } from "../../src/reader/contracts/tableOps";
import { TableReader } from "../../src/reader/TableReader";
import { MAX_TEXT_BYTES, TEXT_TOO_LARGE, textBlocks, TextReader } from "../../src/reader/TextReader";

describe("table operations (after the web table module)", () => {
  const t = toTable([["Name", "Amount"], ["Flock", "300"], ["Axon", "25"], ["axon", "1000"]]);

  it("numbers rows from 1 in file order and cites them by that number", () => {
    expect(t.rows.map((r) => r.n)).toEqual([1, 2, 3]);
    const sorted = sortRows(t.rows, 1, "asc");
    expect(sorted.map((r) => r.cells[1])).toEqual(["25", "300", "1000"]);
    expect(rowCitation("Camera contracts", t.headers, sorted[0], 1)).toBe("Camera contracts, Row 2 (Amount: 25)");
    expect(rowCitation("Camera contracts", t.headers, sorted[0], null)).toBe("Camera contracts, Row 2");
  });

  it("filters case-insensitively and cycles sort asc, desc, none", () => {
    expect(filterRows(t.rows, " AXON ").map((r) => r.n)).toEqual([2, 3]);
    let s = nextSort({ col: -1, dir: "none" }, 0);
    expect(s).toEqual({ col: 0, dir: "asc" });
    s = nextSort(s, 0);
    expect(s).toEqual({ col: 0, dir: "desc" });
    expect(nextSort(s, 0)).toEqual({ col: -1, dir: "none" });
    expect(nextSort(s, 1)).toEqual({ col: 1, dir: "asc" });
  });

  it("labels a cell with its column header and row", () => {
    expect(cellLabel(t.headers, t.rows[0], 1)).toBe("Amount: 300, row 1");
    expect(cellLabel(["A"], { n: 4, cells: ["", "x"] }, 0)).toBe("A: empty, row 4");
  });
});

describe("TableReader", () => {
  it("announces each cell's header and row, filters, sorts, and shares a cell citation", async () => {
    const share = jest.fn(async () => undefined);
    await render(
      <TableReader uri="file:///a.csv" title="Contracts" ext="csv" read={async () => "Name,Amount\nFlock,300\nAxon,25\n"} share={share} />,
    );
    expect(await screen.findByRole("button", { name: "Amount: 300, row 1" })).toBeTruthy();
    expect(screen.getByText("2 rows")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Amount, not sorted. Sort" }));
    expect(screen.getByRole("button", { name: "Amount, sorted ascending. Sort" })).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Filter rows"), "axon");
    expect(screen.getByText("1 of 2 rows")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Amount: 300, row 1" })).toBeNull();

    const cell = screen.getByRole("button", { name: "Amount: 25, row 2" });
    await fireEvent.press(cell);
    expect(screen.getByRole("button", { name: "Amount: 25, row 2" }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByText("Contracts, Row 2 (Amount: 25)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Share citation for this row" }));
    expect(share).toHaveBeenCalledWith("Contracts, Row 2 (Amount: 25)");
  });

  it("parses tsv with tabs and refuses files over 5 MB with the web's words", async () => {
    await render(<TableReader uri="file:///a.tsv" title="T" ext="tsv" read={async () => "a,b\tc\n1,2\t3\n"} />);
    expect(await screen.findByRole("button", { name: "c: 3, row 1" })).toBeTruthy();
    await render(<TableReader uri="file:///big.csv" title="T" ext="csv" bytes={6 * 1024 * 1024} read={async () => ""} />);
    expect(screen.getByText(TABLE_TOO_LARGE)).toBeTruthy();
  });
});

describe("TextReader", () => {
  it("shows text verbatim, never as markup, with labeled size buttons", async () => {
    const raw = "<h1>Not a heading</h1>\n\n**not bold**";
    await render(<TextReader uri="file:///a.html" read={async () => raw} />);
    expect(await screen.findByText("<h1>Not a heading</h1>\n\n")).toBeTruthy();
    expect(screen.getByText("**not bold**")).toBeTruthy();
    const larger = screen.getByRole("button", { name: "Larger text" });
    await fireEvent.press(larger);
    expect(screen.getByRole("button", { name: "Smaller text" }).props.accessibilityState).toEqual({ disabled: false });
  });

  it("keeps every character when splitting into blocks", () => {
    const text = "a\n\nb\n\n" + "x".repeat(9000);
    expect(textBlocks(text).join("")).toBe(text);
    expect(textBlocks(text).every((b) => b.length <= 4000)).toBe(true);
  });

  it("refuses files over 1 MB with the web's words", async () => {
    const onTooLarge = jest.fn();
    await render(<TextReader uri="file:///big.txt" bytes={MAX_TEXT_BYTES + 1} read={async () => ""} onTooLarge={onTooLarge} />);
    await act(async () => undefined);
    expect(screen.getByText(TEXT_TOO_LARGE)).toBeTruthy();
    expect(onTooLarge).toHaveBeenCalled();
  });
});
