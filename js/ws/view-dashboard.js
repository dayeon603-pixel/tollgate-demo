/** Dashboard: volume, outcomes, open work, receipts and the list in force. All volumes are synthetic. */
import { card, clear, dataTable, h, kv, mono, money, objTile, shortHash, stamp, stampPrecise, zoneName } from './dom.js';
import { TYPE_LABELS } from './describe.js';
import { formatDate, formatNumber, getSettings } from './settings.js';
import { barList, createChart } from './chartx.js';
import { bucketLabel, rangeByKey, recordsNote, toChartPoints, zoneOf } from './timerange.js';
import { gapKey, rangeControl, sentence } from './range-ui.js';
import { gateSummary, networkSummary } from './net-metrics.js';
import { loadMoatData } from './moat-data.js';
import { chip } from './moat-ui.js';
import { sparkline } from './live-chart.js';
import { describe } from './describe.js';
import { chainHero } from './view-chain.js';
import { isOpenWork } from './engine.js';
import { summary } from './metrics.js';
import { ageLabel } from './metrics.js';

const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}% of screened` : 'no data');

/** One field of the record header: label (a link when it has a route), value in 14 px medium, a dim secondary figure. */
function field(label, value, sub, route, ctx, { count = false, mono: isMono = true } = {}) {
  const name = route ? h('a', { href: `#${route}`, on: { click: () => ctx.setParams(route, {}) } }, label) : label;
  return h('div', {}, h('dt', {}, name), h('dd', { class: isMono ? 'mono' : '' }, h('span', { text: String(value), 'data-count': count ? '' : undefined }), sub ? h('small', { text: sub }) : null));
}

function sparkCard(label, values, cls, total) {
  return h('div', { class: 'sparkcard' }, h('p', { class: 'eyebrow' }, label, h('span', { class: 'mono', text: String(total) })), sparkline(values, { cls, width: 220, height: 36 }));
}

/** The four quick-action cards on the home screen. */
function quickActions() {
  const card = (kind, icon, label, route) => h('a', { class: 'quick__card', href: `#${route}` }, objTile(kind, { size: 'md' }), label, icon);
  return h('nav', { class: 'quick', 'aria-label': 'Quick actions' },
    card('address', null, 'Screen addresses', 'screening'), card('receipt', null, 'Import a file', 'screening'),
    card('list', null, 'Lists', 'lists'), card('pack', null, 'Evidence packs', 'evidence'));
}

/** "Why this compounds": four tiles that link to the receipt network, the list archive, the gate and the proof gap. The long sentences go to the Methods drawer. */
function compounds(ctx) {
  const { ws } = ctx;
  const net = networkSummary(ws);
  const gate = gateSummary(ws);
  const notes = { archive: h('p', { class: 'm-note', id: 'cp-archive-n' }), proof: h('p', { class: 'm-note', id: 'cp-proof-n' }) };
  const tile = (id, route, label, value, sub, tag, params = {}) => h('a', { class: 'compound', id, href: `#${route}`, on: { click: () => ctx.setParams(route, params) } },
    h('span', { class: 'compound__label', text: label }), h('span', { class: 'compound__value', id: `${id}-v`, text: value }), h('span', { class: 'compound__sub', id: `${id}-s`, text: sub }), tag);
  const archive = tile('cp-archive', 'archive', 'History nobody can backfill', '...', 'Time-stamped OFAC postings', chip('Real data', 'ok'));
  const proof = tile('cp-proof', 'proofgap', 'Public proof gap', '...', 'USDC freezes on Ethereum', chip('Real data', 'ok'));
  void loadMoatData('archive').then((a) => {
    archive.querySelector('#cp-archive-v').textContent = `${a.postings.length} postings`;
    archive.querySelector('#cp-archive-s').textContent = `${a.live_proof.anchored} of ${a.live_proof.receipts} receipts anchored`;
    notes.archive.textContent = `History nobody can backfill: ${a.postings.length} OFAC postings time-stamped, real. ${a.live_proof.anchored} of ${a.live_proof.receipts} receipts anchored in Bitcoin blocks. Real.`;
  }).catch(() => { archive.querySelector('#cp-archive-v').textContent = 'unavailable'; });
  void loadMoatData('proofgap').then((p) => {
    const row = p.rows.find((r) => r.stream === 'USDC (Ethereum)' && r.subset.startsWith('after'));
    proof.querySelector('#cp-proof-v').textContent = row.gap.split(' ')[0];
    proof.querySelector('#cp-proof-s').textContent = `${row.gap.slice(row.gap.indexOf('['))}, n=${row.n}`;
    notes.proof.textContent = `Public proof gap: ${row.gap.slice(row.gap.indexOf('['))} of ${row.n} USDC freezes on Ethereum after 2023-12-09 have no provable order from public data.`;
  }).catch(() => { proof.querySelector('#cp-proof-v').textContent = 'unavailable'; });
  return h('section', { class: 'compounds', id: 'dash-compounds', 'aria-labelledby': 'dash-compounds-h' },
    h('h2', { class: 'compounds__title', id: 'dash-compounds-h', text: 'Network and proof' }),
    h('div', { class: 'compounds__grid' },
      tile('cp-network', 'network', 'Re-screens avoided via accepted receipts (demo)', formatNumber(net.avoided), `${net.pinned} members pinned, ${net.rescreened} inbound`, chip('Demo data', 'neutral')),
      archive,
      tile('cp-gate', 'network', 'Payment gate (demo)', `${formatNumber(gate.released)} released`, `${formatNumber(gate.blocked)} blocked`, chip('Demo data', 'neutral'), { focus: 'nw-gate' }),
      proof),
    h('p', { class: 'm-note', text: 'Re-screens avoided counts inbound payments whose receipts were accepted from pinned demo members instead of being screened again. The payment gate releases a payment only with a fresh, clear receipt; the blocked count is payments with a missing, stale or unclear receipt.' }),
    notes.archive, notes.proof);
}

export function renderDashboard(ctx, root) {
  const { ws } = ctx;
  const now = ctx.now();
  const rangeKey = ctx.range('dashboard');
  const range = rangeByKey(rangeKey);
  const settings = getSettings();
  const s = summary(ws, now, 30, { rangeKey, zone: zoneOf(settings) });
  // Buckets before the first record are not zeros: leave them out of the tile trends.
  const trend = (key) => s.rows.filter((r) => r.status !== 'none').map((r) => (key === 'total' ? r.values.allow + r.values.hold + r.values.block : r.values[key]));
  clear(root);
  const markers = ws.listHistory.slice(1).map((entry) => ({ date: entry.from.slice(0, 10), label: ws.version(entry.versionId).label }));
  const versionLine = s.listVersion ? `${s.listVersion.label}${s.listVersion.real ? ' (OFAC snapshot)' : ' (demo)'}` : 'none';

  root.append(
    h('dl', { class: 'rec', id: 'dash-rec' },
      field(`Screened, ${range.window}`, s.total, `${s.allow} allowed`, 'explorer', ctx, { count: true }),
      field('Held', s.hold, pct(s.hold, s.total), 'alerts', ctx, { count: true }),
      field('Hits', s.block, pct(s.block, s.total), 'alerts', ctx, { count: true }),
      field('Open alerts', s.openAlerts, `${s.awaitingApproval} awaiting approval`, 'alerts', ctx, { count: true }),
      field('List in force', s.listVersion ? s.listVersion.label : 'none', `${s.listVersion?.real ? 'OFAC' : 'demo'}${s.listChangedAt ? `, ${formatDate(s.listChangedAt)}` : ''}`, 'lists', ctx),
      field('Chain', `${s.receipts} receipts`, `${s.segments} segments`, 'explorer', ctx, { mono: true })),
    h('p', { class: 'm-note demo-line', text: 'Below the live chain: sample payments and people. The sanctions list, signatures and receipts are real.' }),
    quickActions(),
  );

  const volumeChart = createChart({
    id: 'c-volume', integerAxis: true, title: `Screenings per ${range.per} over the ${range.name}: ${s.allow} allow, ${s.hold} hold, ${s.block} hit.`, kind: 'bars', stacked: true, height: 210,
    series: [{ key: 'allow', label: 'Allow', cls: 'allow' }, { key: 'hold', label: 'Hold', cls: 'hold' }, { key: 'block', label: 'Hit', cls: 'block', pattern: true }],
    xFmt: (t, long) => bucketLabel(rangeKey, t, long, settings), tableLabel: `${sentence(range.per)} (${zoneName()})`, valueFmt: (v) => formatNumber(v ?? 0),
    markers: markers.map((m) => ({ t: Date.parse(`${m.date}T00:00:00Z`), label: m.label })),
  });
  volumeChart.update(toChartPoints(s.volume));
  const note = recordsNote(s.volume, settings);
  const volume = card(`Screenings per ${range.per}`, { id: 'dash-volume', sub: `${sentence(range.name)}, ${settings.timeZone === 'local' ? 'local time' : 'UTC'}` },
    h('div', { class: 'rangebar' },
      rangeControl({ id: 'dash-range', value: rangeKey, onPick: (key) => ctx.setRange('dashboard', key) }),
      note ? h('p', { class: 'rangenote', id: 'dash-range-note', text: s.volume.hasNone && s.volume.firstRecordAt !== null ? `${note} Earlier buckets have no records.` : note }) : null),
    volumeChart.el,
    gapKey({ none: s.volume.hasNone, off: false }));

  const statusItems = [['open', 'Open'], ['in_review', 'In review'], ['escalated', 'Escalated'], ['cleared', 'Cleared'], ['confirmed', 'Confirmed']].map(([key, label]) => ({ label, value: s.byStatus[key], cls: `s-${key}` }));
  const status = card('Alerts by status', { id: 'dash-status', sub: `${ws.alerts.length} alerts in total` },
    h('div', { class: 'chartbox' }, barList({ items: statusItems, id: 'c-status', title: `Alerts by status: ${statusItems.map((i) => `${i.label} ${i.value}`).join(', ')}.` })));

  const open = ws.alerts.filter(isOpenWork);
  const unassigned = open.filter((a) => !a.assignee);
  const oldest = open.length ? open.reduce((a, b) => (Date.parse(a.createdAt) < Date.parse(b.createdAt) ? a : b)) : null;
  const mine = ws.alerts.filter((a) => a.pending && a.pending.by !== ctx.userId && ws.can(ctx.userId, 'approve_clear'));
  const attention = [];
  if (mine.length) attention.push(['Waiting for your approval', `${mine.length} proposed`, 'alerts', { status: 'pending' }, 'case', 'info', 'Approve']);
  if (s.pendingVersion) attention.push(['List update available', `${s.pendingVersion.label}, ${s.pendingVersion.real ? s.pendingVersion.publishDate : 'demo'}`, 'lists', {}, 'list', 'warn', 'Update']);
  if (unassigned.length) attention.push(['Unassigned', `${unassigned.length} open`, 'alerts', { status: 'work', assignee: 'none' }, 'case', 'info', 'No owner']);
  if (oldest) attention.push(['Oldest open alert', `${oldest.id}, ${ageLabel(oldest.createdAt, now)}`, 'alerts', { status: 'work', q: oldest.id }, 'case', 'bad', 'Oldest']);
  const lookbackOpen = open.filter((a) => a.kind === 'lookback').length;
  if (lookbackOpen) attention.push(['Lookback hits', `${lookbackOpen} open`, 'alerts', { status: 'work', kind: 'lookback' }, 'case', 'warn', 'Lookback']);
  const needs = card('Needs attention', { id: 'dash-attn' },
    attention.length
      ? h('ul', { class: 'attn' }, attention.map(([title, text, route, params, kind, tone, tag]) => h('li', { class: 'attnrow' }, objTile(kind, { size: 'sm' }), h('a', { href: `#${route}`, on: { click: () => ctx.setParams(route, params) } }, title), h('span', { class: `chip chip--${tone === 'info' ? 'neutral' : tone} attnrow__tag attnrow__tag--${tone}`, text: tag }), h('span', { class: 'mono attnrow__detail', text }))))
      : h('p', { class: 'card__note', text: 'Nothing waiting.' }));

  const recent = ws.ledger.entries.filter((e) => !['stablecoin_payment_screen', 'segment_open', 'watchlist_rescreen'].includes(e.receipt.action.type)).slice(-4).reverse();
  const activity = card('Recent activity', { id: 'dash-activity' },
    h('ul', { class: 'feed' }, recent.map((entry) => {
      const d = describe(ws, entry);
      return h('li', {}, h('span', { class: 'feed__time tnum', text: stampPrecise(entry.receipt.action.requested_at) }), h('span', { class: 'feed__text' }, h('strong', { text: d.actor }), ' ', d.text),
        h('button', { type: 'button', class: 'linkbtn mono', on: { click: () => ctx.openReceipt(entry.receipt.receipt_id) } }, entry.receipt.receipt_id.replace('rcpt:', '')));
    })));

  const ledger = card('Ledger', { id: 'dash-ledger' }, h('div', { class: 'card__note' }, kv([
    ['Receipts', `${s.receipts} in ${s.segments} segments`],
    ['Head hash', mono(ws.ledger.head())],
  ])));
  const ledgerNote = h('p', { class: 'm-note', text: `Ledger detail. List in force: ${versionLine}, digest ${s.listVersion ? s.listVersion.digest.slice(0, 16) : ''}…. ${money(ws.txs.reduce((sum, t) => sum + (t.amountUsd ?? 0), 0))} screened (synthetic).` });

  const newest = ws.ledger.entries.slice(-4).reverse();
  const newestCard = card('Newest receipts', { id: 'dash-newest', actions: h('a', { class: 'linkbtn', href: '#explorer', text: 'All receipts' }) }, dataTable({
    caption: 'Newest receipts', rows: newest, rowKey: (e) => e.receipt.receipt_id, onOpen: (e) => ctx.openReceipt(e.receipt.receipt_id), kind: 'receipt',
    cols: [
      { label: 'Receipt', open: true, render: (e) => e.receipt.receipt_id.replace('rcpt:', '') },
      { label: `Time (${zoneName()})`, render: (e) => stamp(e.receipt.action.requested_at) },
      { label: 'Type', render: (e) => TYPE_LABELS[e.receipt.action.type] ?? e.receipt.action.type },
      { label: 'Hash', cls: 'col-addr', hidden: true, render: (e) => mono(shortHash(e.receipt.this_hash, 8, 4)) },
    ],
  }));
  const spark = h('div', { class: 'sparkrow' },
    sparkCard('Screened', trend('total'), 'allow', s.total), sparkCard('Held', trend('hold'), 'hold', s.hold), sparkCard('Hits', trend('block'), 'block', s.block));
  root.append(ledgerNote, h('div', { class: 'cols' }, needs, activity), chainHero(ctx), h('div', { class: 'cols' }, newestCard, status), spark, volume, compounds(ctx), ledger);
}
