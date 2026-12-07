import { resolveLayoutSize } from "../../src/theme/useLayout";

describe("resolveLayoutSize", () => {
  it("selects compact single-column metrics for phones", () => {
    const phone = resolveLayoutSize(390, 844);
    expect(phone.tier).toBe("compact");
    expect(phone.isCompact).toBe(true);
    expect(phone.columns).toBe(1);
    expect(phone.thumbWidth).toBe(64);

    const edgeCompact = resolveLayoutSize(767, 1024);
    expect(edgeCompact.tier).toBe("compact");
    expect(edgeCompact.columns).toBe(1);
  });

  it("selects medium 2-column metrics for tablet portrait (768..1099)", () => {
    const tabletPortrait = resolveLayoutSize(768, 1024);
    expect(tabletPortrait.tier).toBe("medium");
    expect(tabletPortrait.isMedium).toBe(true);
    expect(tabletPortrait.columns).toBe(2);
    expect(tabletPortrait.proseMaxWidth).toBe(760);
    expect(tabletPortrait.thumbWidth).toBe(96);

    const edgeMedium = resolveLayoutSize(1099, 1366);
    expect(edgeMedium.tier).toBe("medium");
    expect(edgeMedium.columns).toBe(2);
  });

  it("selects wide metrics for tablet landscape and desktop windows (>= 1100)", () => {
    const wide = resolveLayoutSize(1100, 834);
    expect(wide.tier).toBe("wide");
    expect(wide.isWide).toBe(true);
    expect(wide.columns).toBe(2);
    expect(wide.contentMaxWidth).toBe(1120);
    expect(wide.thumbWidth).toBe(112);

    const ipadProLandscape = resolveLayoutSize(1366, 1024);
    expect(ipadProLandscape.tier).toBe("wide");
  });
});
