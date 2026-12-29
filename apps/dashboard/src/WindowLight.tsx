import { useId } from 'react';

/**
 * The light of the living room window, thrown on the wall behind the greeting. It follows the hour
 * at the home of the resident: pale in the morning, warm in the evening, moonlight at night.
 */
export type DayPhase = 'morning' | 'day' | 'evening' | 'night';

export function dayPhase(at: Date, timeZone: string): DayPhase {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at),
  );
  if (hour < 6 || hour >= 21) return 'night';
  if (hour < 11) return 'morning';
  return hour < 17 ? 'day' : 'evening';
}

const panes = [0, 1, 2].flatMap((column) =>
  [0, 1, 2].map((row) => ({ x: column * 178, y: row * 150, width: 164, height: 136 })),
);
// One leaf, drawn once and laid along the branches.
const leaf = 'M0 0C18-22 58-30 96-6 62 14 24 18 0 0Z';
const branches = [
  { x: 60, y: 10, turn: 24, count: 9, size: 0.9 },
  { x: 380, y: -40, turn: 46, count: 8, size: 0.8 },
];

export function WindowLight({ phase }: { phase: DayPhase }) {
  const id = useId();
  return (
    <div className={`window-light window-light--${phase}`} aria-hidden="true">
      <svg className="window-light__panes" viewBox="0 0 900 420" fill="none">
        <filter id={`${id}-panes`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <g filter={`url(#${id}-panes)`} transform="matrix(1 0.18 -0.26 1 190 -40)">
          {panes.map((pane) => (
            <rect key={`${pane.x}-${pane.y}`} {...pane} rx="3" />
          ))}
        </g>
      </svg>
      <svg className="window-light__leaves" viewBox="0 0 900 420" fill="none">
        <filter id={`${id}-leaves`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <g filter={`url(#${id}-leaves)`}>
          {branches.map(({ x, y, turn, count, size }) => (
            <g key={x} transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}>
              <path
                className="window-light__branch"
                d={`M-40 0Q${count * 32} 26 ${count * 68} -6`}
                strokeWidth="7"
              />
              {Array.from({ length: count }, (_, index) => (
                <path
                  key={index}
                  d={leaf}
                  transform={`translate(${index * 66} ${Math.round(Math.sin(index * 1.3) * 8) + 6}) rotate(${(index % 2 ? 46 : -52) + index * 3}) scale(${1.15 - index * 0.05})`}
                />
              ))}
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
