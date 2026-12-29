import { dateLocale } from './i18n';

export const roomAreaLabel = (areaM2: number) =>
  `${new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 1 }).format(areaM2)} m²`;

/** Rough width of a label at the size used on the plan, to keep it inside its room. */
const labelWidth = (text: string, size: number) => text.length * size * 0.56;

/** One or two lines, in a size that fits the room. */
export function roomLabel(
  name: string,
  width: number,
  sizes = [23, 20, 17],
): { lines: string[]; size: number } {
  const room = width - 20;
  for (const size of sizes) {
    if (labelWidth(name, size) <= room) return { lines: [name], size };
    const words = name.split(' ');
    const halves = words
      .slice(1)
      .map((_, index) => [words.slice(0, index + 1).join(' '), words.slice(index + 1).join(' ')])
      .sort(
        (left, right) =>
          Math.max(...left.map(({ length }) => length)) -
          Math.max(...right.map(({ length }) => length)),
      )[0];
    if (halves && halves.every((half) => labelWidth(half, size) <= room))
      return { lines: halves, size };
  }
  const size = sizes[sizes.length - 1]!;
  const letters = Math.max(3, Math.floor(room / (size * 0.56)) - 1);
  return {
    lines: [name.length > letters ? `${name.slice(0, letters).trimEnd()}…` : name],
    size,
  };
}
