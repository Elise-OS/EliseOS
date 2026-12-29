import type { ReactNode } from 'react';

const NO_BREAK_SPACE = '\u00a0';
const NO_BREAK_HYPHEN = '\u2011';

/**
 * Keeps what belongs together on one line: French puts a space before « ? » and « : », which must
 * never start a line, a figure stays with its unit, and a title should not break inside
 * « peut-on ».
 */
export function keepTogether(text: string, title = false) {
  const spaced = text
    .replace(/(?<=\S) (?=[?!:;»])/g, NO_BREAK_SPACE)
    .replace(/« /g, `«${NO_BREAK_SPACE}`)
    .replace(/(?<=\d) (?=(?:min|h|s|%|°C?|lx|W|kWh|Mo|Go)(?![\p{L}\d]))/gu, NO_BREAK_SPACE);
  return title ? spaced.replace(/(?<=\p{L})-(?=\p{L})/gu, NO_BREAK_HYPHEN) : spaced;
}

/** The same for what a text element receives, when it is made of plain words only. */
export function tidyChildren(children: ReactNode, title = false): ReactNode {
  if (typeof children === 'string') return keepTogether(children, title);
  if (
    Array.isArray(children) &&
    children.every((child) => typeof child === 'string' || typeof child === 'number')
  )
    return keepTogether(children.join(''), title);
  return children;
}
