import { resolveLayoutSize } from "../../src/theme/useLayout";
import { clampTextScale, TEXT_SCALE_STEPS } from "../../src/theme/ThemeContext";

describe("resolveLayoutSize", () => {
  it("selects compact single-column metrics for phones", () => {
    const phone = resolveLayoutSize(390, 844);
    expect(phone.tier).toBe("compact");
    expect(phone.isCompact).toBe(true);
    expect(phone.columns).toBe(1);
    expect(phone.railWidth).toBe(0);
    expect(phone.allowSplit).toBe(false);
    expect(phone.thumbWidth).toBe(64);

    const edgeCompact = resolveLayoutSize(767, 1024);
    expect(edgeCompact.tier).toBe("compact");
    expect(edgeCompact.columns).toBe(1);
    expect(edgeCompact.allowSplit).toBe(false);
  });

  it("selects medium 2-column metrics for tablet portrait (768..1099)", () => {
    const tabletPortrait = resolveLayoutSize(768, 1024);
    expect(tabletPortrait.tier).toBe("medium");
    expect(tabletPortrait.isMedium).toBe(true);
    expect(tabletPortrait.columns).toBe(2);
    expect(tabletPortrait.railWidth).toBe(88);
    expect(tabletPortrait.allowSplit).toBe(false);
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
    expect(wide.railWidth).toBe(220);
    expect(wide.allowSplit).toBe(true);
    expect(wide.contentMaxWidth).toBe(1120);
    expect(wide.thumbWidth).toBe(112);

    const ipadProLandscape = resolveLayoutSize(1366, 1024);
    expect(ipadProLandscape.tier).toBe("wide");
  });

  it("respects layoutMode and coverSize preferences without breaking compact phones", () => {
    const singleWide = resolveLayoutSize(1366, 1024, { layoutMode: "single" });
    expect(singleWide.columns).toBe(1);
    expect(singleWide.allowSplit).toBe(false);

    const splitMedium = resolveLayoutSize(820, 1180, { layoutMode: "split", coverSize: "large" });
    expect(splitMedium.allowSplit).toBe(true);
    expect(splitMedium.thumbWidth).toBe(120);
    expect(splitMedium.thumbHeight).toBe(156);

    const splitCompact = resolveLayoutSize(390, 844, { layoutMode: "split", coverSize: "large" });
    expect(splitCompact.allowSplit).toBe(false);
    expect(splitCompact.columns).toBe(1);
    expect(splitCompact.thumbWidth).toBe(80);

    const largeWide = resolveLayoutSize(1366, 1024, { coverSize: "large" });
    expect(largeWide.thumbWidth).toBe(140);
    expect(largeWide.thumbHeight).toBe(182);
  });

  it("supports text scale steps up to 200 percent", () => {
    expect(TEXT_SCALE_STEPS).toContain(1.75);
    expect(TEXT_SCALE_STEPS).toContain(2);
    expect(clampTextScale(1.8)).toBe(1.75);
    expect(clampTextScale(2.4)).toBe(2);
  });
});
