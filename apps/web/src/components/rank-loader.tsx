/**
 * The Rank loader of the brand book ("Loading and sync"): the logo's fifteen pills lighting up one by one. Only opacity changes; with reduced
 * motion they stand still. It is decorative here: always show it with a word beside it (the word is what is announced).
 */
const COLUMNS: [number, number, number][] = [[45.5, 30.9, 5], [81.2, 51.1, 4], [116.8, 71.3, 3], [152.1, 91.5, 2], [187.4, 111.7, 1]]; // x, top, pills
const PILLS = COLUMNS.flatMap(([x, top, n]) => Array.from({ length: n }, (_, i) => ({ x, y: Math.round((top + i * 40.4) * 10) / 10 })));

export function RankLoader({ size = 32 }: { size?: number }) {
  return (
    <svg className="rank-loader" width={size} height={size} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      {PILLS.map((p, i) => <rect key={i} x={p.x} y={p.y} width="23.5" height="33" rx="11.75" style={{ animationDelay: `${(i * 0.09).toFixed(2)}s` }} />)}
    </svg>
  );
}
