import type { CSSProperties } from 'react';

/** What a `.range` slider needs to draw the part of its line already covered. */
export function rangeValue(value: number, min = 0, max = 100): CSSProperties {
  const share = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return { '--range-value': `${Math.min(100, Math.max(0, share))}%` } as CSSProperties;
}
