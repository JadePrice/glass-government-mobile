import { resolveThemePalette } from "../../src/theme/ThemeContext";

type Rgb = [number, number, number];

function over(color: string, base: Rgb): Rgb {
  if (color.startsWith("#")) {
    const n = Number.parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number) as [number, number, number, number?];
  return [r, g, b].map((c, i) => c * a + base[i] * (1 - a)) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: string, bg: string): number {
  const base = over(bg, [255, 255, 255]);
  const [hi, lo] = [luminance(over(fg, base)), luminance(base)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const GROUNDS = ["page-bg", "surface", "surface-sunk"] as const;

describe.each([
  ["default", "light"],
  ["default", "dark"],
  ["colorblind", "light"],
  ["colorblind", "dark"],
] as const)("contrast: %s palette, %s", (palette, scheme) => {
  const p = resolveThemePalette(scheme, palette);

  it("text reads at 4.5 to 1 or better", () => {
    const low: string[] = [];
    const check = (name: string, fg: string, bgName: string, bg: string) => {
      const c = contrast(fg, bg);
      if (c < 4.5) low.push(`${name} on ${bgName}: ${c.toFixed(2)}`);
    };
    for (const g of GROUNDS) {
      for (const t of ["ink", "ink-soft", "link"] as const) check(t, p.colors[t], g, p.colors[g]);
      for (const k of ["ok", "warn", "bad"] as const) check(`${k}-ink`, p.status[`${k}-ink`], g, p.colors[g]);
    }
    for (const k of ["ok", "warn", "bad"] as const) {
      check(`${k}-ink`, p.status[`${k}-ink`], `${k}-bg`, p.status[`${k}-bg`]);
      check("ink", p.colors.ink, `${k}-bg`, p.status[`${k}-bg`]);
    }
    expect(low).toEqual([]);
  });

  it("control outlines and the filled star read at 3 to 1 or better", () => {
    const low: string[] = [];
    for (const g of GROUNDS) {
      for (const [name, c] of [["rule", p.colors.rule], ["star", p.starColor]] as const) {
        const r = contrast(c, p.colors[g]);
        if (r < 3) low.push(`${name} on ${g}: ${r.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });
});
