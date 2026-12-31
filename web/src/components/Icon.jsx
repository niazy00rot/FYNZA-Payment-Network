// One icon set, inline SVG, 1.75 stroke, currentColor. No font, no CDN.
const paths = {
  send: 'M4 11.5 19.5 4.5 13.5 20l-2.2-6.2L4 11.5Z',
  plus: 'M11 5v12M5 11h12',
  withdraw: 'M11 4v13M5.5 12 11 17.5 16.5 12',
  receive: 'M4 13v5h14v-5M11 4v9M7.5 9.5 11 13l3.5-3.5',
  lock: 'M6.5 10V8a4.5 4.5 0 0 1 9 0v2M5.5 10h11v8.5h-11z',
  unlock: 'M6.5 10V8a4.5 4.5 0 0 1 8.6-1.9M5.5 10h11v8.5h-11z',
  key: 'M14.5 4a5 5 0 1 0-3.7 8.4L4 19.2V21h3.4l1-1v-1.6h1.6l1-1v-1.6h1.6l1.6-1.6A5 5 0 0 0 14.5 4Zm1.2 3.2h.01',
  menu: 'M4 7h14M4 11h14M4 15h14',
  check: 'M4.5 11.5 9 16l9-9',
  alert: 'M11 4.5 19 19H3L11 4.5ZM11 9.5v4M11 16.2h.01',
  volume: 'M4 9v4h3l4 3.5v-11L7 9H4ZM15.5 8a4.5 4.5 0 0 1 0 6',
  mute: 'M4 9v4h3l4 3.5v-11L7 9H4ZM15 9l4 4M19 9l-4 4',
  sun: 'M11 7.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM11 3v2M11 17v2M3 11h2M17 11h2M5.6 5.6 7 7M15 15l1.4 1.4M16.4 5.6 15 7M7 15l-1.4 1.4',
  moon: 'M15.5 13.5A6 6 0 0 1 8 6a6.5 6.5 0 1 0 7.5 7.5Z',
  shield: 'M11 3.5 18 6v5c0 4-3 6.5-7 8.5-4-2-7-4.5-7-8.5V6l7-2.5Z',
};
export function Icon({ name, size = 18, strokeWidth = 1.75, className = '', style }) {
  const d = paths[name];
  if (!d) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      className={className} style={style} aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
export default Icon;
