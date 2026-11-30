/**
 * The frame around every screen: brand mark, breadcrumb and page head (object badge, title, id chip,
 * data-kind tag), the status bar, the per-screen "Methods and sources" drawer and the shared route
 * transition. Everything is built with DOM calls; strings from the engine go through textContent.
 */
import { clear, h, icon, mark, objTile } from './dom.js';
import { SAMPLE_PUBLIC_KEY } from '../verifier.js';
import { BUILD_LABEL, formatStamp } from './settings.js';
import { ROUTE_KIND } from './icons.js';
import { countAll, routeIn, staggerRows } from './motion.js';

export const GROUPS = {
  chain: 'Overview', dashboard: 'Overview', live: 'Overview', screening: 'Screening', alerts: 'Screening', graph: 'Screening', monitoring: 'Screening',
  lists: 'Sanctions lists', archive: 'Sanctions lists', explorer: 'Receipts', receipts: 'Receipts', evidence: 'Evidence', proofgap: 'Evidence',
  network: 'Network', policy: 'Admin', activity: 'Admin', integrations: 'Admin', settings: 'Admin', start: 'Help', api: 'Help', about: 'Help',
};

/** What kind of data each screen shows. The wording is the demo's existing labels. */
export const DATA_KIND = {
  chain: 'Real data: Ethereum mainnet', archive: 'Real data', proofgap: 'Real data', receipts: 'Sample data', start: 'Sample data',
  dashboard: 'Demo data', live: 'Demo data', screening: 'Demo data', alerts: 'Demo data', graph: 'Demo data', monitoring: 'Demo data', lists: 'Demo data',
  explorer: 'Demo data', evidence: 'Demo data', network: 'Demo data', policy: 'Demo data', activity: 'Demo data', integrations: 'Demo data', settings: '', api: '', about: '',
};

/** Screens whose id chip shows the list version in force. */
const LIST_CHIP = new Set(['dashboard', 'screening', 'lists', 'archive', 'monitoring']);
const KEY_ID_CHARS = 8;
const BAND_MARK_PX = 40;
const SHELL_MARK_PX = 22;
const openMethods = new Map();
let statusState = { size: -1, running: false, text: 'Chain not checked', tone: '' };

const $ = (id) => document.getElementById(id);

/** Puts the animated mark next to the wordmark. Runs once. */
export function initBrand() {
  const slot = $('tg-brand-mark');
  if (slot && !slot.firstChild) slot.append(mark(SHELL_MARK_PX, { animate: true, cls: 'mark--shell' }));
}

/** Breadcrumb, badge, title, chip and data-kind tag for a route. */
export function setPageHead(route, title, { listLabel = null } = {}) {
  const group = GROUPS[route];
  const crumbs = $('tg-crumbs');
  if (crumbs) {
    clear(crumbs).append(h('a', { href: '#dashboard' }, 'Demo workspace'));
    if (group && group !== title) crumbs.append(icon('chevright'), h('span', { text: group }));
    crumbs.append(icon('chevright'), h('span', { 'aria-current': 'page', text: title }));
  }
  const badge = $('tg-badge');
  if (badge) {
    clear(badge);
    if (route === 'dashboard') badge.append(mark(BAND_MARK_PX, { animate: true }));
    else badge.append(objTile(ROUTE_KIND[route] ?? 'key', { size: 'md' }));
  }
  document.querySelector('.pagehead')?.classList.toggle('pagehead--hero', route === 'dashboard');
  setIdChip(LIST_CHIP.has(route) ? listLabel : null);
  const tag = $('tg-datakind');
  if (tag) tag.textContent = DATA_KIND[route] ?? '';
}

export function setIdChip(text) {
  const chip = $('tg-idchip');
  if (!chip) return;
  chip.hidden = !text;
  chip.textContent = text ?? '';
}

/**
 * The status bar: build, chain state, list in force, key id, last screened time, data kind. The chain
 * check runs the real verifier over every segment once per ledger size, in the background.
 */
export function updateStatus(ws, route) {
  if (!ws) return;
  const set = (id, ...nodes) => { const el = $(id); if (el) clear(el).append(...nodes); };
  set('sb-build', `Build ${BUILD_LABEL}`);
  set('sb-list', 'In force ', h('span', { class: 'mono', text: ws.inForce.label }), ws.pendingVersion ? h('a', { href: '#lists', class: 'statusbar__update', text: 'update available' }) : null);
  if (LIST_CHIP.has(route)) setIdChip(ws.inForce.label);
  set('sb-key', 'Key ', h('span', { class: 'mono', text: SAMPLE_PUBLIC_KEY.slice(0, KEY_ID_CHARS) }));
  const last = ws.ledger.entries.at(-1)?.receipt.action.requested_at;
  set('sb-last', 'Last screened ', h('span', { class: 'mono', text: last ? formatStamp(last) : 'none' }));
  set('sb-kind', route === 'chain' ? 'Real data: Ethereum mainnet' : 'Demo data');
  const size = ws.ledger.size;
  const draw = () => set('sb-chain', h('span', { class: `statusbar__dot${statusState.tone ? ` statusbar__dot--${statusState.tone}` : ''}`, 'aria-hidden': 'true' }), statusState.text);
  if (statusState.size !== size && !statusState.running) {
    statusState = { size, running: true, text: 'Checking the chain', tone: '' };
    draw();
    void ws.ledger.verifyAll().then((result) => {
      const n = ws.ledger.size.toLocaleString('en-US');
      statusState = { size: ws.ledger.size, running: false, text: result.ok ? `Chain intact · ${n} receipts` : 'Chain check failed', tone: result.ok ? 'ok' : 'bad' };
      draw();
      if (ws.ledger.size !== size) updateStatus(ws, route);
    });
  } else draw();
}

/**
 * After a view is drawn: moves every .m-note into one closed "Methods and sources" drawer at the foot
 * of the screen, unchanged. `first` is true on a route change, which plays the rise-in, the row stagger
 * and the number count-up. A refresh of the same route redraws without them.
 */
export function decorateView(route, root, { first = false } = {}) {
  const notes = Array.from(root.querySelectorAll('.m-note'));
  root.querySelectorAll(':scope > .methods').forEach((old) => old.remove());
  if (notes.length) {
    const body = h('div', { class: 'methods__body' });
    notes.forEach((note) => body.append(note));
    const details = h('details', { class: 'methods', 'data-route': route }, h('summary', {}, icon('chevright'), 'Methods and sources'), body);
    details.open = openMethods.get(route) ?? false;
    details.addEventListener('toggle', () => openMethods.set(route, details.open));
    root.append(details);
  }
  if (first) {
    routeIn(root);
    staggerRows(root);
    countAll(root);
  }
}

/** The empty-state illustration: a small line drawing from the icon set, one tile, one action. */
export function emptyArt(name = 'empty') {
  return h('span', { class: 'empty__art' }, icon(name));
}
