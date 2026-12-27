type Rgb = [number, number, number];

/** Only `#rgb` and `#rrggbb` can be worked with; for anything else each caller has a fallback. */
function parse(color: string): Rgb | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  const hex = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : color;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

const two = (n: number) => Math.round(n).toString(16).padStart(2, "0");
const write = (rgb: Rgb) => `#${rgb.map(two).join("")}`;

/** A theme colour with an alpha. */
export function faint(color: string, alpha: number): string | null {
  const rgb = parse(color);
  return rgb && write(rgb) + two(alpha * 255);
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number | null {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return null;
  const [low, high] = [luminance(x), luminance(y)].sort((m, n) => m - n);
  return (high + 0.05) / (low + 0.05);
}

/**
 * Some themes' accent is made for surfaces and too dark for text and icons. Mixes in the text's colour until it
 * stands out enough from the background.
 */
export function legible(color: string, on: string, text: string): string {
  const [from, to] = [parse(color), parse(text)];
  if (!from || !to || (contrast(color, on) ?? 21) >= 4.5) return color;
  for (let share = 0.1; share < 1; share += 0.1) {
    const mixed = write(from.map((n, i) => n + (to[i] - n) * share) as Rgb);
    if ((contrast(mixed, on) ?? 21) >= 4.5) return mixed;
  }
  return text;
}
