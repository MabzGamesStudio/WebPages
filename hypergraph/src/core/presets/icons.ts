/**
 * Line icons for the architecture preset, as SVG data: URIs for a node's image background.
 * The canvas is the size of the node (ICON_NODE) with the icon in its upper part, which leaves
 * the lower part for the label.
 */
export const ICON_NODE = { w: 132, h: 104 };

const SHAPES = {
  web: '<rect x="3" y="5" width="34" height="28" rx="3"/><path d="M3 13h34M8 9h1M13 9h1"/>',
  mobile: '<rect x="11" y="2" width="18" height="36" rx="3"/><path d="M17 33h6"/>',
  globe: '<circle cx="20" cy="20" r="16"/><path d="M4 20h32M20 4c11 9 11 23 0 32M20 4c-11 9-11 23 0 32"/>',
  balancer: '<circle cx="20" cy="8" r="5"/><circle cx="7" cy="33" r="4"/><circle cx="20" cy="33" r="4"/><circle cx="33" cy="33" r="4"/><path d="M20 13v16M17 12L8 29M23 12l9 17"/>',
  gateway: '<path d="M7 37V9l13-6 13 6v28M15 37V23a5 5 0 0110 0v14"/>',
  server: '<rect x="5" y="4" width="30" height="13" rx="2"/><rect x="5" y="23" width="30" height="13" rx="2"/><path d="M10 10.500h1M15 10.500h1M10 29.500h1M15 29.500h1M24 10.500h6M24 29.500h6"/>',
  auth: '<rect x="7" y="18" width="26" height="19" rx="3"/><path d="M12 18v-5a8 8 0 0116 0v5M20 25v5"/>',
  cache: '<path d="M23 2L7 23h11l-2 15 17-23H22z"/>',
  database: '<ellipse cx="20" cy="8" rx="15" ry="5"/><path d="M5 8v24c0 3 7 5 15 5s15-2 15-5V8M5 20c0 3 7 5 15 5s15-2 15-5"/>',
  router: '<path d="M4 20h13M17 20c8 0 6-13 18-13M17 20c8 0 6 13 18 13M17 20h18M31 3l4 4-4 4M31 16l4 4-4 4M31 29l4 4-4 4"/>',
  queue: '<rect x="3" y="11" width="9" height="18" rx="1"/><rect x="15" y="11" width="9" height="18" rx="1"/><rect x="27" y="11" width="9" height="18" rx="1"/>',
  worker: '<circle cx="20" cy="20" r="7"/><path d="M20 3v8M20 29v8M3 20h8M29 20h8M8 8l6 6M26 26l6 6M32 8l-6 6M14 26l-6 6"/>',
  storage: '<path d="M5 8h30l-4 29H9zM5 8c0-7 30-7 30 0M8 20h24"/>',
  search: '<circle cx="17" cy="17" r="12"/><path d="M26 26l11 11"/>',
  monitor: '<rect x="3" y="4" width="34" height="26" rx="3"/><path d="M8 19h6l4-9 5 14 3-5h6M13 37h14M20 30v7"/>',
};

export type IconName = keyof typeof SHAPES;

export function iconDataUri(name: IconName): string {
  const { w, h } = ICON_NODE;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}"><g transform="translate(${w / 2 - 24} 14) scale(1.2)" fill="none" stroke="#ffffff" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name]}</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
