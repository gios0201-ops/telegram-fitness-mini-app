// Единый набор иконок РОСТ: сетка 24, линия 1.8, скруглённые концы. Собственная отрисовка.
import type { SVGProps } from "react";

const paths = {
  home: "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z",
  dumbbell: "M3 9.5v5M6 7v10M18 7v10M21 9.5v5M6 12h12",
  food: "M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M16.5 21V3c-2.2 1.2-3.5 3.6-3.5 7v3h3.5",
  chart: "M4 20h16M7 16v-4M12 16V7M17 16v-6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20c1.2-3.5 4-5 7.5-5s6.3 1.5 7.5 5",
  plus: "M12 5v14M5 12h14",
  check: "m5 12.5 4.5 4.5L19 7.5",
  chevronLeft: "m14.5 6-6 6 6 6",
  chevronRight: "m9.5 6 6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
  scale: "M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 5a4 4 0 0 1 6 0l-2 2",
  bolt: "M13 3 5 13.5h6L10 21l8-10.5h-6z",
  calendar: "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm-1 4h16M8 3.5v4M16 3.5v4",
  play: "M8 5.5v13l10.5-6.5z",
  moon: "M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3M12 13v4M8.5 20h7M10 17h4v3h-4z",
  flame: "M12 21c3.6 0 6-2.4 6-5.8 0-3.6-2.5-5.6-3.8-8.7-.6 2-1.6 3.2-2.7 3.9C11.4 7.6 10.6 5 8.8 3 8.6 6.4 6 9 6 13.8 6 18.2 8.6 21 12 21Z",
  drop: "M12 3.5s6 6.3 6 10.5a6 6 0 0 1-12 0c0-4.2 6-10.5 6-10.5Z",
  shield: "M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z",
  sparkle: "M12 3.5 13.8 10 20.5 12l-6.7 2L12 20.5 10.2 14 3.5 12l6.7-2z",
  import: "M12 4v10m0 0 4-4m-4 4-4-4M5 16v3h14v-3",
  book: "M5 4.5h5.5A2.5 2.5 0 0 1 13 7v13a2 2 0 0 0-2-2H5zM19 4.5h-3.5A2.5 2.5 0 0 0 13 7v13a2 2 0 0 1 2-2h4z",
  edit: "m14.5 5.5 4 4L9 19H5v-4z",
  target: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Zm0-4.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-3.5h.01",
  clock: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 7.5V12l3 2",
  medal: "M8 3h3l1 4 1-4h3l-2.5 6.5M12 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11Z",
  run: "M14 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8 21l3-5.5 3 2.5V21M5.5 12l3-3.5h5l2.5 3 3 .5M11 15.5 12.5 9",
  sun: "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.5 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.5 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7 7 0 0 0 2-1.2l2.3 1 2-3.5-2-1.5c.1-.4.1-.8.1-1.2Z",
  trash: "M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z",
  minus: "M5 12h14",
  undo: "M9 14 4.5 9.5 9 5M5 9.5h9a5.5 5.5 0 0 1 0 11h-3",
  list: "M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01",
  more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={paths[name]} />
    </svg>
  );
}

/**
 * Фирменный знак: разметка беговой дорожки — три параллельные линии, каждая смещена вперёд,
 * как стартовые отметки на виражах. Ритм тех же трёх линий повторяется в отметках недели на главной.
 */
export function Logo({ size = 48, label = "Рост" }: { size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={label} className="logo">
      <rect width="48" height="48" rx="14" fill="var(--accent)" />
      <g stroke="var(--on-accent)" strokeWidth="4.6" strokeLinecap="round">
        <path d="M10.5 16.5h15" />
        <path d="M16.5 24h15" />
        <path d="M22.5 31.5h15" />
      </g>
    </svg>
  );
}
