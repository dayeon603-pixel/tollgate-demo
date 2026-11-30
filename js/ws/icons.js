/**
 * The icon set. One family drawn to one spec: a 16 px grid, 1.5 px stroke, round caps and joins, no
 * emoji and no Unicode pictographs. Every icon is a list of path strings. The same table builds the
 * SVG sprite mounted in the page (mountSprite) and the file icons/sprite.svg (scripts/build_sprite.mjs),
 * and icon() in dom.js draws one with <use>, which the page's CSP allows because the sprite is inline.
 *
 * A dot is a zero-length path ("M8 8h.01"), which the round cap draws as a disc.
 */

export const ICON_GRID = 16;
export const ICON_STROKE = 1.5;
export const SVG_NS = 'http://www.w3.org/2000/svg';
export const SPRITE_ID = 'tg-sprite';

export const ICONS = {
  // Object types (one colour each, see OBJECTS)
  receipt: ['M3 3.5h10v3a1.5 1.5 0 0 0 0 3v3H3v-3a1.5 1.5 0 0 0 0-3v-3Z', 'M6 6.5h4M6 9.5h3'],
  listversion: ['M3 4h.01M6 4h7.5M2.5 8h11M2.5 12h11'],
  address: ['M8 2 13.5 5v6L8 14 2.5 11V5L8 2Z', 'M8 8h.01'],
  case: ['M4.5 14V2.5', 'M4.5 3h8l-2 3 2 3h-8'],
  pack: ['M2.5 4.5h11v9h-11Z', 'M2.5 8.5h11', 'M7 4.5v4h2v-4'],
  seal: ['M8 2.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M8 5.5v8M5.5 8h5', 'M3 10.5c.5 2 2.5 3 5 3s4.5-1 5-3'],
  member: ['M8 2.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M3.5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M12.5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M4.4 10.6 7.2 5.4M8.8 5.4l2.8 5.2'],
  key: ['M5.5 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z', 'M7.3 8.7 13.5 2.5M11 5l1.5 1.5'],
  // Interface
  gear: ['M6.7 1.8h2.6l.4 1.7 1.2.7 1.6-.6 1.3 2.2-1.2 1.2v1.4l1.2 1.2-1.3 2.2-1.6-.6-1.2.7-.4 1.7H6.7l-.4-1.7-1.2-.7-1.6.6-1.3-2.2 1.2-1.2V7.2L2.2 6l1.3-2.2 1.6.6 1.2-.7Z', 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  grid: ['M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z'],
  bell: ['M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11Z', 'M6.5 14h3'],
  scan: ['M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3M2.5 8h11'],
  eye: ['M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z', 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  layers: ['M8 2 14 5.5 8 9 2 5.5 8 2Z', 'M2 8.5 8 12l6-3.5M2 11.5 8 15l6-3.5'],
  search: ['M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z', 'M10.5 10.5 14 14'],
  file: ['M4 2h5l3 3v9H4zM9 2v3h3', 'M6 8h4M6 10.5h4'],
  sliders: ['M3 4h10M3 8h10M3 12h10', 'M6 2.5v3M10 6.5v3M5 10.5v3'],
  clock: ['M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z', 'M8 4.5V8l2.5 1.5'],
  plug: ['M6 2v3M10 2v3', 'M4.5 5h7v3a3.5 3.5 0 0 1-7 0V5Z', 'M8 11.5V14'],
  download: ['M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10'],
  upload: ['M8 11V3M4.5 6 8 2.5 11.5 6M3 13.5h10'],
  moon: ['M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5Z'],
  sun: ['M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1'],
  back: ['M10 3 5 8l5 5'],
  shield: ['M8 14S3 11.5 3 7V3.5L8 2l5 1.5V7c0 4.5-5 7-5 7Z', 'M6 8l1.5 1.5L10.5 6.5'],
  user: ['M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M2.5 14c.5-3 2.7-4.5 5.5-4.5s5 1.5 5.5 4.5'],
  pause: ['M5 3v10M11 3v10'],
  play: ['M5 3l8 5-8 5z'],
  command: ['M5.5 5.5v5M10.5 5.5v5M5.5 5.5h5M5.5 10.5h5', 'M5.5 5.5A1.5 1.5 0 1 0 4 4M10.5 5.5A1.5 1.5 0 1 1 12 4M5.5 10.5A1.5 1.5 0 1 0 4 12M10.5 10.5A1.5 1.5 0 1 1 12 12'],
  pulse: ['M1.5 8h3l1.5-4 3 8 1.5-4h4'],
  graph: ['M4 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM12 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', 'M5 5.2 7.2 10.4M11 5.2 8.8 10.4M5.5 4h5'],
  chart: ['M2.5 13.5h11M4 11V8M7 11V4M10 11V6.5M13 11V9'],
  timer: ['M8 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z', 'M8 6.5V9M6.5 2h3'],
  net: ['M8 2.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M3.5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M12.5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z', 'M4.4 10.6 7.2 5.4M8.8 5.4l2.8 5.2'],
  archive: ['M2.5 3.5h11v3h-11zM3.5 6.5v7h9v-7', 'M6.5 9h3'],
  gate: ['M3 13.5V4.5M13 13.5V4.5M3 6h10M3 10h10M8 6v4'],
  gap: ['M2.5 13.5h11M4.5 11V6M8 11V3M11.5 11V8', 'M2.5 8h3M10.5 5.5h3'],
  link: ['M6.5 9.5a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-1 1M9.5 6.5a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l1-1'],
  list: ['M3 4.5h10M3 8h10M3 11.5h10'],
  code: ['M6 4.5 2.5 8 6 11.5M10 4.5 13.5 8 10 11.5'],
  info: ['M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z', 'M8 7.5V11M8 5h.01'],
  scale: ['M8 2.5v11M5 13.5h6M3 4.5h10', 'M3 4.5 1.5 9h3L3 4.5ZM13 4.5 11.5 9h3L13 4.5Z'],
  close: ['M4 4l8 8M12 4l-8 8'],
  copy: ['M6 6h7v7H6z', 'M3 10V3h7'],
  check: ['M3 8.5 6.5 12 13 4.5'],
  cross: ['M4 4l8 8M12 4l-8 8'],
  flag: ['M4 14V2.5', 'M4 3h8l-2 3 2 3H4'],
  alert: ['M8 2.5 14.5 13.5h-13L8 2.5Z', 'M8 6.5v3.5M8 11.8h.01'],
  dash: ['M4 8h8'],
  up: ['M4 10l4-4 4 4'],
  down: ['M4 6l4 4 4-4'],
  more: ['M3.5 8h.01M8 8h.01M12.5 8h.01'],
  chevright: ['M6 3.5 10.5 8 6 12.5'],
  chevleft: ['M10 3.5 5.5 8 10 12.5'],
  chevdown: ['M3.5 6 8 10.5 12.5 6'],
  columns: ['M2.5 3h11v10h-11z', 'M6.2 3v10M9.8 3v10'],
  filter: ['M2.5 3.5h11L9.5 8.5V13l-3-1.5V8.5l-4-5Z'],
  plus: ['M8 3v10M3 8h10'],
  arrow: ['M3 8h10M9 4l4 4-4 4'],
  external: ['M9 3h4v4M13 3 7.5 8.5', 'M11 9.5V13H3V5h3.5'],
  sortup: ['M4.5 9.5 8 6l3.5 3.5'],
  sortdown: ['M4.5 6.5 8 10l3.5-3.5'],
  panel: ['M2.5 3h11v10h-11z', 'M10 3v10'],
  reset: ['M3 8a5 5 0 1 0 1.6-3.7', 'M3 2.5v3h3'],
  empty: ['M2.5 9.5 4.5 3.5h7l2 6', 'M2.5 9.5v3h11v-3h-3.5a2 2 0 0 1-4 0H2.5Z'],
};

/**
 * Object types: one colour and one icon each. `css` is the class suffix used by .otile--NAME and
 * .oc--NAME in css/design.css, which read --o-NAME and --o-NAME-t from css/tokens.css.
 */
export const OBJECTS = {
  receipt: { label: 'Receipt', icon: 'receipt', token: 'receipt' },
  list: { label: 'List version', icon: 'listversion', token: 'list' },
  address: { label: 'Address', icon: 'address', token: 'address' },
  case: { label: 'Alert', icon: 'case', token: 'case' },
  pack: { label: 'Evidence pack', icon: 'pack', token: 'pack' },
  seal: { label: 'Seal', icon: 'seal', token: 'seal' },
  member: { label: 'Network member', icon: 'member', token: 'member' },
  key: { label: 'Key or account', icon: 'key', token: 'key' },
};

/** Which object kind stands for each workspace route, for the tree, the page head and the palette. */
export const ROUTE_KIND = {
  chain: 'receipt', dashboard: 'receipt', live: 'receipt', network: 'member', archive: 'list', proofgap: 'seal', alerts: 'case', screening: 'address',
  monitoring: 'address', graph: 'address', lists: 'list', explorer: 'receipt', evidence: 'pack', policy: 'key', activity: 'receipt',
  integrations: 'key', api: 'key', settings: 'key', start: 'receipt', receipts: 'receipt', about: 'seal',
};

/** Markup for one symbol, used for the sprite file. Build the in-page sprite with mountSprite(). */
export function symbolMarkup(name) {
  const paths = ICONS[name].map((d) => `<path d="${d}"/>`).join('');
  return `<symbol id="i-${name}" viewBox="0 0 ${ICON_GRID} ${ICON_GRID}">${paths}</symbol>`;
}

/** The whole sprite as a standalone SVG file (written to icons/sprite.svg by scripts/build_sprite.mjs). */
export function spriteFile() {
  const symbols = Object.keys(ICONS).map(symbolMarkup).join('\n');
  return `<svg xmlns="${SVG_NS}" fill="none" stroke="currentColor" stroke-width="${ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round">\n${symbols}\n</svg>\n`;
}

/** Puts the sprite into the page once. Built with createElementNS, never innerHTML. */
export function mountSprite(doc = typeof document === 'undefined' ? null : document) {
  if (!doc || doc.getElementById(SPRITE_ID)) return;
  const root = doc.createElementNS(SVG_NS, 'svg');
  root.setAttribute('id', SPRITE_ID);
  root.setAttribute('class', 'sprite');
  root.setAttribute('aria-hidden', 'true');
  for (const [name, paths] of Object.entries(ICONS)) {
    const symbol = doc.createElementNS(SVG_NS, 'symbol');
    symbol.setAttribute('id', `i-${name}`);
    symbol.setAttribute('viewBox', `0 0 ${ICON_GRID} ${ICON_GRID}`);
    for (const d of paths) {
      const path = doc.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      symbol.append(path);
    }
    root.append(symbol);
  }
  doc.body.prepend(root);
}

// ---- the receipt-timeline mark ------------------------------------------------------------

/**
 * The signature mark: a rail with three stops, listed (hollow ring), checked (disc with a tick) and
 * frozen (square). Drawn in a 48 x 16 box. Colours come from CSS (.mark in css/design.css), so it
 * follows the theme. `animate` adds the first-paint draw-in.
 */
export function markSvg(doc, { size = 16, animate = false, cls = '' } = {}) {
  const el = (tag, attrs) => {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const svg = el('svg', { viewBox: '0 0 48 16', class: `mark ${animate ? 'mark--draw ' : ''}${cls}`.trim(), height: size, width: size * 3, 'aria-hidden': 'true', focusable: 'false' });
  svg.append(
    el('path', { class: 'mark__rail', d: 'M6 8H42', pathLength: 1 }),
    el('circle', { class: 'mark__s mark__s1', cx: 6, cy: 8, r: 3.4 }),
    el('g', { class: 'mark__s mark__s2' }, []),
    el('rect', { class: 'mark__s mark__s3', x: 38.5, y: 4.5, width: 7, height: 7, rx: 1 }),
  );
  const disc = svg.querySelector('.mark__s2');
  disc.append(el('circle', { cx: 24, cy: 8, r: 4 }), el('path', { class: 'mark__tick', d: 'M22 8.2 23.5 9.7 26.2 6.6' }));
  return svg;
}
