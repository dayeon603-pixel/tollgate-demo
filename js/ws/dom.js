/**
 * DOM helpers for the workspace views. Everything shown goes through textContent or attributes,
 * never innerHTML, because notes, labels and CSV cells are user input.
 */

import { copyText, formatAddress, formatMoney, formatStamp, formatStampPrecise, getSettings } from './settings.js';
import { ICONS, markSvg, mountSprite, OBJECTS } from './icons.js';
import { motionOff, play } from './motion.js';
import { toCsv } from './util.js';

mountSprite();

/** Name of the time zone the tables show, for column headings and notes. */
export const zoneName = () => (getSettings().timeZone === 'local' ? 'local time' : 'UTC');

export { ICONS as WS_ICONS, OBJECTS, ROUTE_KIND } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Hyperscript. attrs: class, text, on:{event:fn}, anything else becomes an attribute (true = empty). */
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') node.className = value;
    else if (name === 'text') node.textContent = value;
    else if (name === 'on') for (const [type, fn] of Object.entries(value)) node.addEventListener(type, fn);
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(name, String(value));
  for (const child of children.flat(Infinity)) if (child) node.append(child);
  return node;
}

/** One icon from the sprite (js/ws/icons.js). A name that is not in the sprite draws a dash. */
export function icon(name) {
  mountSprite();
  return svg('svg', { viewBox: '0 0 16 16', class: 'icon', 'aria-hidden': 'true', focusable: 'false' }, svg('use', { href: `#i-${ICONS[name] ? name : 'dash'}` }));
}

/** The small coloured tile for an object kind (receipt, list, address, case, pack, seal, member, key). */
export function objTile(kind, { size = 'sm', label = false } = {}) {
  const o = OBJECTS[kind] ?? OBJECTS.key;
  return h('span', { class: `otile otile--${o.token} otile--${size}`, title: label ? undefined : o.label, 'data-kind': kind }, icon(o.icon));
}

/** The receipt-timeline mark (listed, checked, frozen) at a given pixel height. */
export function mark(size = 16, { animate = false, cls = '' } = {}) {
  return markSvg(document, { size, animate, cls });
}

export function clear(node) {
  while (node.firstChild) node.firstChild.remove();
  return node;
}

// ---- formatting ------------------------------------------------------------------------

export function money(n) {
  return formatMoney(n);
}

/** "2026-11-06 10:42" in UTC. */
export function stamp(iso) {
  return iso ? formatStamp(iso) : '';
}

/** "2026-11-06 10:42:07.123" in the chosen zone, for the detail of a record or receipt. */
export function stampPrecise(iso) {
  return iso ? formatStampPrecise(iso) : '';
}

export function shortHash(hex, head = 10, tail = 6) {
  return hex && hex.length > head + tail + 1 ? `${hex.slice(0, head)}…${hex.slice(-tail)}` : hex ?? '';
}

export function shortAddr(address) {
  return formatAddress(address ?? '');
}

export const KIND_LABELS = { hit: 'List hit', hold: 'Policy hold', lookback: 'Lookback hit', watchlist: 'Watchlist hit' };
export const STATUS_LABELS = { open: 'Open', in_review: 'In review', escalated: 'Escalated', cleared: 'Cleared', confirmed: 'Confirmed' };
export const OUTCOME_LABELS = { ALLOW: 'ALLOW', HOLD: 'HOLD', BLOCK: 'BLOCK' };

/** Status chip. Colour is never the only signal: each status has a word and a distinct shape. */
export function statusChip(alert) {
  const waiting = alert.pending ? ' · approval pending' : '';
  return h('span', { class: `schip schip--${alert.status}` }, h('span', { class: 'schip__dot', 'aria-hidden': 'true' }), STATUS_LABELS[alert.status] + waiting);
}

export function outcomeTag(outcome) {
  return h('span', { class: `decision decision--${outcome.toLowerCase()}` }, OUTCOME_LABELS[outcome] ?? outcome);
}

export function mono(text, cls = '') {
  return h('span', { class: `mono ${cls}`.trim(), text });
}

/** Button that copies text, with feedback that does not rely on colour. */
export function copyButton(text, label) {
  const button = h('button', { type: 'button', class: 'iconbtn', 'aria-label': `Copy ${label}`, title: `Copy ${label}` }, icon('copy'));
  button.addEventListener('click', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(label === 'address' ? copyText(text) : text);
      ok = true;
    } catch {
      ok = false;
    }
    button.dataset.copied = String(ok);
    notify(ok ? `Copied ${label}` : `Could not copy ${label}`, ok ? 'ok' : 'bad');
    button.setAttribute('aria-label', ok ? `Copied ${label}` : `Could not copy ${label}`);
    setTimeout(() => {
      delete button.dataset.copied;
      button.setAttribute('aria-label', `Copy ${label}`);
    }, 1400);
  });
  return button;
}

/** Key/value list. rows: [[label, node-or-text], ...] */
export function kv(rows) {
  return h('dl', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', {}, v))));
}

export function card(title, { sub, actions, id } = {}, ...body) {
  return h('section', { class: 'card', id, 'aria-labelledby': id ? `${id}-h` : undefined },
    h('div', { class: 'card__head' }, h('h2', { class: 'card__title', id: id ? `${id}-h` : undefined, text: title }), sub ? h('p', { class: 'card__sub', text: sub }) : null, actions ?? null), ...body);
}

/** Empty state: a small line illustration from the icon set, a title, one line and, when given, one action. */
export function empty(title, detail, action = null, art = 'empty') {
  return h('div', { class: 'empty' }, h('span', { class: 'empty__art' }, icon(art)), h('p', { class: 'empty__title', text: title }), detail ? h('p', { class: 'empty__detail', text: detail }) : null, action);
}

/** Download a text file from the browser. */
export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`Exported ${name}`);
}

// ---- tables ----------------------------------------------------------------------------

/** Tells the workspace to show a toast. Used by copy, export and save, which have no workspace context. */
export function notify(message, kind = 'ok') {
  document.dispatchEvent(new CustomEvent('tg:toast', { detail: { message, kind } }));
}

/** Column choices kept for the session, by table name. */
const hiddenColumns = new Map();

const NUMERIC = /^[-+$]?\d[\d,]*(\.\d+)?%?$/;

function sortValue(cell) {
  const text = cell.textContent.trim();
  return NUMERIC.test(text) ? Number(text.replace(/[$,%+]/g, '')) : text.toLowerCase();
}

/**
 * Data table with a keyboard-reachable open button in the first column. On narrow screens the
 * existing stylesheet turns each row into a card using data-label.
 *
 * Args: cols [{ label, render(row), num, cls, open }], rows, rowKey(row), onOpen(row), caption.
 *   kind: object kind (or a function of the row) for the tile before the id in the open column.
 *   menu: { name } adds the options menu: export CSV of the rows and columns shown, column chooser.
 *   A column with hidden: true starts hidden and is turned on in the column chooser.
 *   Headers sort the rows on screen (text, or numbers when the column is numeric).
 */
export function dataTable({ cols, rows, rowKey, onOpen, caption, empty: emptyNode, kind = null, menu = null }) {
  if (!rows.length) return emptyNode ?? empty('Nothing here yet.');
  const sortState = { col: -1, dir: 1 };
  const table = h('table', { class: 'grid' });
  const tbody = h('tbody', {});
  const head = h('tr', {}, cols.map((c, i) => {
    const th = h('th', { scope: 'col', class: `${c.num ? 'num' : ''} ${c.cls ?? ''} sortable`.trim(), 'data-col': i }, c.label, icon('sortdown'));
    th.addEventListener('click', () => {
      sortState.dir = sortState.col === i ? -sortState.dir : 1;
      sortState.col = i;
      const before = new Map(Array.from(tbody.children).map((tr) => [tr, tr.getBoundingClientRect().top]));
      const items = Array.from(tbody.children).sort((x, y) => {
        const a = sortValue(x.children[i]);
        const b = sortValue(y.children[i]);
        const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
        return order * sortState.dir;
      });
      tbody.append(...items);
      head.querySelectorAll('th').forEach((other) => other.removeAttribute('aria-sort'));
      th.setAttribute('aria-sort', sortState.dir === 1 ? 'ascending' : 'descending');
      th.replaceChildren(c.label, icon(sortState.dir === 1 ? 'sortup' : 'sortdown'));
      if (!motionOff()) items.forEach((tr) => { const delta = before.get(tr) - tr.getBoundingClientRect().top; if (Math.abs(delta) > 1) play(tr, [{ transform: `translateY(${delta}px)` }, { transform: 'none' }]); });
    });
    return th;
  }));
  rows.forEach((row) => {
    const tr = h('tr', { class: 'grid__row', 'data-key': rowKey(row) });
    cols.forEach((c) => {
      const content = c.render(row);
      const cell = h('td', { class: `${c.num ? 'num' : ''} ${c.cls ?? ''}`.trim(), 'data-label': c.label });
      if (c.open && onOpen) {
        const button = h('button', { type: 'button', class: 'rowlink', 'data-rownav': '' }, content);
        button.addEventListener('click', (e) => { e.stopPropagation(); onOpen(row); });
        const k = typeof kind === 'function' ? kind(row) : kind;
        cell.append(k ? h('span', { class: 'cell-id' }, objTile(k, { size: 'xs' }), button) : button);
      } else append(cell, [content]);
      tr.append(cell);
    });
    if (onOpen) tr.addEventListener('click', (e) => { if (!e.target.closest('button, a, input, select, textarea')) onOpen(row); });
    tbody.append(tr);
  });
  table.append(caption ? h('caption', { class: 'sr', text: caption }) : null, h('thead', {}, head), tbody);
  const wrap = h('div', { class: 'tablewrap' });
  if (menu) wrap.append(tableBar(table, cols, menu));
  wrap.append(table);
  if (menu) applyHidden(table, menu.name, cols);
  return wrap;
}

/** The hidden set for a table: the visitor's choice for this session, else the columns marked hidden by default. */
function hiddenSet(name, cols) {
  return hiddenColumns.get(name) ?? new Set(cols.flatMap((c, i) => (c.hidden ? [i] : [])));
}

function applyHidden(table, name, cols) {
  const hidden = hiddenSet(name, cols);
  table.querySelectorAll('tr').forEach((tr) => Array.from(tr.children).forEach((cell, i) => cell.classList.toggle('is-hidden-col', hidden.has(i) && i < cols.length)));
}

/** The "..." menu above a dominant table: row count, export of what is shown, column chooser. */
function tableBar(table, cols, { name }) {
  const panel = h('div', { class: 'optmenu__panel', role: 'menu', hidden: true });
  const toggle = h('button', { type: 'button', class: 'iconbtn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Table options', title: 'Table options' }, icon('more'));
  const count = h('span', { class: 'tablebar__count', text: `${table.tBodies[0]?.rows.length ?? 0} rows` });
  const exportCsv = () => {
    const shown = Array.from(table.tHead.rows[0].cells).map((th, i) => (th.classList.contains('is-hidden-col') || cols[i].export === false ? -1 : i)).filter((i) => i >= 0);
    const lines = [shown.map((i) => cols[i].label)];
    Array.from(table.tBodies[0].rows).forEach((tr) => { if (!tr.hidden) lines.push(shown.map((i) => tr.cells[i].textContent.trim())); });
    download(`${name}.csv`, toCsv(lines), 'text/csv');
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  };
  panel.append(
    h('button', { type: 'button', class: 'optmenu__item', role: 'menuitem', on: { click: exportCsv } }, icon('download'), 'Export CSV (rows and columns shown)'),
    h('p', { class: 'eyebrow optmenu__sep', text: 'Columns' }),
    cols.map((c, i) => {
      const box = h('input', { type: 'checkbox', checked: !hiddenSet(name, cols).has(i) });
      box.addEventListener('change', () => {
        const set = new Set(hiddenSet(name, cols));
        if (box.checked) set.delete(i); else set.add(i);
        hiddenColumns.set(name, set);
        applyHidden(table, name, cols);
      });
      return h('label', { class: 'optmenu__check' }, box, c.label);
    }));
  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  document.addEventListener('click', (event) => { if (!panel.hidden && !panel.contains(event.target)) { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); } });
  return h('div', { class: 'tablebar' }, count, h('div', { class: 'optmenu' }, toggle, panel));
}

/** Previous/next controls. Returns an empty fragment when everything fits on one page. */
export function pager({ page, size, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages === 1) return document.createDocumentFragment();
  const from = page * size + 1;
  const to = Math.min(total, (page + 1) * size);
  return h('div', { class: 'pager' },
    h('span', { class: 'muted', text: `${from} to ${to} of ${total}` }),
    h('button', { type: 'button', class: 'btn', disabled: page === 0, on: { click: () => onChange(page - 1) } }, 'Previous'),
    h('button', { type: 'button', class: 'btn', disabled: page >= pages - 1, on: { click: () => onChange(page + 1) } }, 'Next'));
}

/**
 * Segmented filter. options: [{ value, label, count }]
 *
 * Default: a group of toggle buttons (aria-pressed). With `radio: true` it is a radiogroup instead (one
 * stop in the tab order, arrow keys move and select, Home and End jump), and `idPrefix` gives each button
 * the id `${idPrefix}-${value}` so a view that redraws can put the focus back.
 */
export function segmented({ label, options, value, onChange, radio = false, idPrefix = null }) {
  if (!radio) {
    return h('div', { class: 'seg', role: 'group', 'aria-label': label },
      options.map((o) => h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': String(o.value === value), on: { click: () => onChange(o.value) } },
        o.label, o.count !== undefined ? h('span', { class: 'seg__count', text: String(o.count) }) : null)));
  }
  const idOf = (v) => (idPrefix ? `${idPrefix}-${v}` : undefined);
  const choose = (v) => {
    onChange(v);
    const id = idOf(v);
    if (id) document.getElementById(id)?.focus();
  };
  const group = h('div', { class: 'seg seg--radio', role: 'radiogroup', 'aria-label': label },
    options.map((o) => h('button', {
      type: 'button', class: 'seg__btn', role: 'radio', id: idOf(o.value), 'aria-checked': String(o.value === value), tabindex: o.value === value ? 0 : -1, 'data-value': o.value,
      on: { click: () => { if (o.value !== value) choose(o.value); } },
    }, o.label, o.count !== undefined ? h('span', { class: 'seg__count', text: String(o.count) }) : null)));
  group.addEventListener('keydown', (event) => {
    const at = options.findIndex((o) => o.value === value);
    let next = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(options.length - 1, at + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, at - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    if (next < 0) return;
    event.preventDefault();
    if (next !== at) choose(options[next].value);
  });
  return group;
}

/** Labelled form field. control is a node that already has an id. */
export function field(label, control, hint) {
  return h('div', { class: 'fieldbox' }, h('label', { for: control.id, text: label }), control, hint ? h('p', { class: 'field__hint', text: hint }) : null);
}

export function select(id, options, value, onChange) {
  const node = h('select', { id, class: 'select' }, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  if (onChange) node.addEventListener('change', () => onChange(node.value));
  return node;
}
