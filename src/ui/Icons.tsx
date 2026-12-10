import type { SVGProps } from 'react';

const PATHS: Record<string, string> = {
  plus: 'M8 3v10M3 8h10',
  chat: 'M3 4.5h10v6H7l-4 3v-9Z',
  folder: 'M2 4h4l1.2 1.5H14V13H2Z',
  file: 'M4 2h5l3 3v9H4Z M9 2v3h3',
  upload: 'M8 11V3M5 6l3-3 3 3M3 13h10',
  download: 'M8 3v8M5 8l3 3 3-3M3 13h10',
  trash: 'M3 5h10M6 5V3h4v2M5 5l.7 9h4.6L11 5',
  edit: 'M3 13l1-3 7-7 2 2-7 7Z',
  settings: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z M8 1.6v1.6M8 12.8v1.6M2.5 8h1.6M11.9 8h1.6M4.1 4.1l1.1 1.1M10.8 10.8l1.1 1.1M11.9 4.1l-1.1 1.1M5.2 10.8l-1.1 1.1',
  help: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM6.4 6.2A1.7 1.7 0 1 1 9.2 7.6c-.6.4-1.2.7-1.2 1.6M8 11.6h.01',
  close: 'M4 4l8 8M12 4l-8 8',
  chevronDown: 'M4 6l4 4 4-4',
  chevronRight: 'M6 4l4 4-4 4',
  chevronLeft: 'M10 4L6 8l4 4',
  search: 'M7 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM10 10l3 3',
  send: 'M14 2 2 7l5 2 2 5 5-12Z',
  stop: 'M4 4h8v8H4Z',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3',
  chart: 'M2 13V8M6 13V4M10 13V6M14 13V2',
  code: 'M6 4 2 8l4 4M10 4l4 4-4 4',
  copy: 'M5 5h8v8H5ZM3 10V3h7',
  sun: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1',
  moon: 'M13 9.5A5.5 5.5 0 0 1 6.5 3 5.5 5.5 0 1 0 13 9.5Z',
  monitor: 'M2 3h12v8H2ZM6 14h4M8 11v3',
  menu: 'M2 4h12M2 8h12M2 12h12',
  panelLeft: 'M2 3h12v10H2ZM6 3v10',
  panelRight: 'M2 3h12v10H2ZM10 3v10',
  check: 'M3 8.5 6 11.5 13 4.5',
  alert: 'M8 2 15 14H1ZM8 6v4M8 12h.01',
  lock: 'M4 7h8v6H4ZM6 7V5a2 2 0 0 1 4 0v2',
  key: 'M9 7a3 3 0 1 1-2.6 4.5L4 14H2v-2l2.5-2.5A3 3 0 0 1 9 7Z',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12',
  zap: 'M9 1 2 9h5l-1 6 7-8H8Z',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 4.5V8l2.5 1.5',
  database: 'M8 5c3 0 5-1 5-2S11 1 8 1 3 2 3 3s2 2 5 2ZM3 3v10c0 1 2 2 5 2s5-1 5-2V3M3 8c0 1 2 2 5 2s5-1 5-2',
  shield: 'M8 1 3 3v5c0 3 2.5 5.5 5 7 2.5-1.5 5-4 5-7V3Z',
  terminal: 'M2 3h12v10H2ZM4 6l2 2-2 2M8 10h4',
  play: 'M4 2l9 6-9 6Z',
  external: 'M9 2h5v5M14 2 7 9M11 12H3V4',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 7v4M8 5h.01',
  layers: 'M8 2 2 5l6 3 6-3ZM2 8l6 3 6-3M2 11l6 3 6-3',
  sparkle: 'M8 2l1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5Z',
  dot: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  more: 'M4 8h.01M8 8h.01M12 8h.01',
  fileText: 'M4 2h5l3 3v9H4Z M9 2v3h3M6 8h4M6 10.5h4',
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {PATHS[name].split(' M').map((segment, index) => (
        <path key={index} d={index === 0 ? segment : `M${segment}`} />
      ))}
    </svg>
  );
}
