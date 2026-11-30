/**
 * Command palette (Cmd+K or Ctrl+K, or the search field in the shell bar). Sections: Go to (every route),
 * Receipts (by id), Addresses, List versions and Actions. Up and Down move, Enter opens, Esc closes.
 * Results are built with DOM calls only; nothing typed or stored reaches innerHTML.
 */
import { auditCsv } from './api.js';
import { clear, download, h, objTile } from './dom.js';
import { paletteIn } from './motion.js';
import { ROUTE_KIND } from './icons.js';

export const PALETTE_SECTION_LIMIT = 6;
const ADDRESS_LIMIT = 5;

/** Routes the palette can go to, in tree order, with the group name shown beside them. */
export const GO_TO = [
  ['chain', 'Live chain'], ['dashboard', 'Dashboard'], ['live', 'Demo stream'], ['screening', 'Screen addresses'], ['alerts', 'Alerts'], ['graph', 'Counterparties'],
  ['monitoring', 'Monitoring'], ['lists', 'List versions'], ['archive', 'List archive'], ['explorer', 'Receipt explorer'], ['receipts', 'Verify receipts'], ['evidence', 'Evidence packs'],
  ['proofgap', 'Proof gap'], ['network', 'Network'], ['policy', 'Policy and roles'], ['activity', 'Activity log'], ['integrations', 'Integrations'], ['settings', 'Settings'],
  ['start', 'Get started'], ['api', 'API examples'], ['about', 'How it runs'],
];

/** True when every word of the query appears in the text. */
export function matches(text, query) {
  const hay = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

/**
 * Builds the result list for a query. Pure function of the workspace, so it is testable without a DOM.
 * Returns [{ section, items: [{ id, label, sub, kind, mono, run }] }].
 */
export function buildResults(query, { ws, actions, go }) {
  const q = query.trim();
  const sections = [];
  const goItems = GO_TO.filter(([, label]) => matches(label, q)).slice(0, q ? PALETTE_SECTION_LIMIT * 2 : GO_TO.length)
    .map(([route, label]) => ({ id: `go-${route}`, label, kind: ROUTE_KIND[route], run: () => go(route) }));
  if (goItems.length) sections.push({ section: 'Go to', items: goItems });
  if (ws && q) {
    const receipts = ws.ledger.entries.filter((e) => matches(e.receipt.receipt_id, q)).slice(-PALETTE_SECTION_LIMIT).reverse()
      .map((e) => ({ id: e.receipt.receipt_id, label: e.receipt.receipt_id.replace('rcpt:', ''), mono: true, sub: e.receipt.action.type.replaceAll('_', ' '), kind: 'receipt', run: () => actions.openReceipt(e.receipt.receipt_id) }));
    if (receipts.length) sections.push({ section: 'Receipts', items: receipts });
    const seen = new Set();
    const addresses = [];
    for (const tx of ws.txs) {
      if (addresses.length >= ADDRESS_LIMIT) break;
      if (!tx.address || seen.has(tx.address) || !tx.address.toLowerCase().includes(q.toLowerCase())) continue;
      seen.add(tx.address);
      addresses.push({ id: `addr-${tx.address}`, label: tx.address, mono: true, sub: 'Address', kind: 'address', run: () => actions.openAddress(tx.address) });
    }
    if (addresses.length) sections.push({ section: 'Addresses', items: addresses });
    const versions = ws.versions.filter((v) => matches(`${v.label} ${v.id}`, q)).map((v) => ({ id: `ver-${v.id}`, label: v.label, sub: v.real ? 'OFAC snapshot' : 'Demo version', kind: 'list', run: () => go('lists') }));
    if (versions.length) sections.push({ section: 'List versions', items: versions });
  }
  const acts = [
    { id: 'act-theme', label: 'Switch theme', kind: 'key', run: actions.toggleTheme },
    { id: 'act-reset', label: 'Reset demo', kind: 'key', run: actions.resetDemo },
    { id: 'act-export', label: 'Export the activity log (CSV)', kind: 'receipt', run: () => { if (ws) download('tollgate-activity.csv', auditCsv(ws), 'text/csv'); } },
  ].filter((a) => matches(a.label, q));
  if (acts.length) sections.push({ section: 'Actions', items: acts });
  return sections;
}

/** Wires the palette dialog. `source()` returns { ws, actions, go } at the moment of use. */
export function initPalette(source) {
  const dialog = document.getElementById('tg-palette');
  const panel = document.getElementById('tg-palette-panel');
  const input = document.getElementById('tg-palette-q');
  const list = document.getElementById('tg-palette-list');
  let flat = [];
  let at = 0;

  const select = (index) => {
    at = Math.max(0, Math.min(flat.length - 1, index));
    flat.forEach((item, i) => { item.node.setAttribute('aria-selected', String(i === at)); });
    flat[at]?.node.scrollIntoView({ block: 'nearest' });
    if (flat[at]) input.setAttribute('aria-activedescendant', flat[at].node.id); else input.removeAttribute('aria-activedescendant');
  };
  const close = () => { if (dialog.open) dialog.close(); };
  const draw = () => {
    const sections = buildResults(input.value, source());
    clear(list);
    flat = [];
    if (!sections.length) list.append(h('p', { class: 'palette__empty', text: 'Nothing matches.' }));
    for (const { section, items } of sections) {
      list.append(h('p', { class: 'eyebrow palette__group', text: section }));
      for (const item of items) {
        const node = h('button', { type: 'button', class: 'palette__item', role: 'option', id: `pal-${item.id.replace(/[^a-z0-9_-]/gi, '_')}`, 'aria-selected': 'false' },
          objTile(item.kind, { size: 'sm' }), h('span', { class: item.mono ? 'mono' : '', text: item.label }), item.sub ? h('span', { class: 'palette__sub', text: item.sub }) : null);
        node.addEventListener('click', () => { close(); item.run(); });
        node.addEventListener('mousemove', () => select(flat.findIndex((f) => f.node === node)));
        flat.push({ node, item });
        list.append(node);
      }
    }
    select(0);
  };
  const open = () => {
    if (dialog.open) return;
    input.value = '';
    dialog.showModal();
    draw();
    input.focus();
    paletteIn(dialog, panel);
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); select(at + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); select(at - 1); }
    else if (event.key === 'Enter') { event.preventDefault(); const pick = flat[at]; if (pick) { close(); pick.item.run(); } }
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (dialog.open) close(); else open();
    }
  });
  document.getElementById('tg-search')?.addEventListener('click', open);
  return { open, close };
}
