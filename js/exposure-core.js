/**
 * Indirect exposure: the walk over recorded Ethereum logs, re-derived in the page, with no DOM.
 *
 * This is a port of the research repo's tollgate_verify/exposure_core.py (rederive and what it calls),
 * covering the same checks the offline verifier runs on an exposure receipt: the evidence is the
 * document the receipt signed, the signed request is the recorded one, the list entries hash to the
 * signed commitments, every recorded response matches its sha256 and answers its query, and the walk
 * run again over those responses alone gives the recorded result. Amounts are BigInt, as an ERC-20
 * amount does not fit a double. Nothing here reads the network.
 *
 * What a pass means: the recorded paths follow from the recorded logs. It does not show that the logs
 * are what the chain holds (the evidence records what one RPC endpoint returned), and it does not say
 * who owns an address.
 */
import { keccak256Hex } from './keccak.js';
import { canon } from './verifier.js';
import { sha256Hex } from './workbench.js';

export const FORMAT = 'tollgate-exposure-evidence/1';
export const MAX_HOPS_LIMIT = 3;
const ZERO_ADDRESS = `0x${'00'.repeat(20)}`;
const DEAD_ADDRESS = '0x000000000000000000000000000000000000dead';
const EVM = /^0x[0-9a-f]{40}$/;
const HASH = /^0x[0-9a-f]{64}$/;
const HEX = /^0x[0-9a-f]+$/;
const DATA_HEX_LENGTH = 66;
const LIMIT_KEYS = ['max_fanout', 'max_requests', 'max_paths', 'max_seconds'];
const MAX_NODE_LIST = 20;
const ROLES = { incoming: 'to', outgoing: 'from' };
const DIRECTIONS = ['incoming', 'outgoing'];
const MAX_DECIMALS = 36;
/** The `result` keys the verifier re-derives; `diagnostics` (timings, causes) is outside it. */
export const RESULT_KEYS = ['status', 'shortest_hops', 'target_listed', 'paths', 'truncated', 'truncation', 'stats'];

export const TRANSFER_TOPIC = `0x${keccak256Hex(new TextEncoder().encode('Transfer(address,address,uint256)'))}`;

export class EvidenceError extends Error {}

const isInt = (value) => Number.isSafeInteger(value);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The digest a receipt signs for an evidence document: sha256 of the canonical JSON of {"v": value}. */
export function digestOf(value) {
  return sha256Hex(canon({ v: value }));
}

/** `raw` token units as a decimal string with no float in the path. */
export function formatAmount(raw, decimals) {
  const negative = raw < 0n;
  const digits = (negative ? -raw : raw).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const frac = digits.slice(digits.length - decimals);
  return `${negative ? '-' : ''}${decimals ? `${whole}.${frac}` : whole}`;
}

function padTopic(address) {
  return `0x${'0'.repeat(24)}${address.slice(2)}`;
}

/** Checks a request and returns it in the form that is signed and replayed. Raises EvidenceError. */
export function normaliseRequest(raw) {
  for (const key of ['address', 'direction', 'max_hops', 'from_block', 'to_block', 'tokens', 'limits', 'dust_raw', 'chain']) {
    if (raw === null || typeof raw !== 'object' || !(key in raw)) throw new EvidenceError(`the request has no '${key}'`);
  }
  const { address, direction, max_hops: maxHops, from_block: fromBlock, to_block: toBlock, tokens, limits, dust_raw: dustRaw, chain } = raw;
  if (chain !== 'ETH') throw new EvidenceError('only chain ETH is traced');
  if (typeof address !== 'string' || !EVM.test(address) || address === ZERO_ADDRESS || address === DEAD_ADDRESS) throw new EvidenceError('address must be a lower-case 0x address that is not a burn address');
  if (![...DIRECTIONS, 'both'].includes(direction)) throw new EvidenceError('direction must be incoming, outgoing or both');
  if (!isInt(maxHops) || maxHops < 1 || maxHops > MAX_HOPS_LIMIT) throw new EvidenceError(`max_hops must be 1 to ${MAX_HOPS_LIMIT}`);
  if (!isInt(fromBlock) || !isInt(toBlock) || fromBlock < 0 || fromBlock > toBlock) throw new EvidenceError('the block range needs 0 <= from_block <= to_block');
  if (!Array.isArray(tokens) || !tokens.length) throw new EvidenceError('tokens must be a non-empty list');
  const seen = new Set();
  const toks = [];
  for (const t of tokens) {
    const keys = t !== null && typeof t === 'object' ? Object.keys(t).sort().join(',') : '';
    if (keys !== 'address,decimals,symbol') throw new EvidenceError('each token needs symbol, address and decimals');
    if (!(typeof t.symbol === 'string' && t.symbol && EVM.test(String(t.address)) && isInt(t.decimals) && t.decimals >= 0 && t.decimals <= MAX_DECIMALS)) throw new EvidenceError('a token is malformed');
    if (seen.has(t.symbol)) throw new EvidenceError(`token ${t.symbol} is listed twice`);
    seen.add(t.symbol);
    toks.push({ symbol: t.symbol, address: t.address, decimals: t.decimals });
  }
  toks.sort((a, b) => cmp(a.symbol, b.symbol));
  if (limits === null || typeof limits !== 'object' || !LIMIT_KEYS.every((k) => isInt(limits[k]) && limits[k] >= 1)) throw new EvidenceError(`limits need ${LIMIT_KEYS.join(', ')} as whole numbers of at least 1`);
  if (dustRaw === null || typeof dustRaw !== 'object' || Object.keys(dustRaw).sort().join(',') !== [...seen].sort().join(',') || !Object.values(dustRaw).every((v) => isInt(v) && v >= 0)) throw new EvidenceError('dust_raw needs one whole number of at least 0 for each token');
  const dust = {};
  for (const k of Object.keys(dustRaw).sort()) dust[k] = dustRaw[k];
  return {
    chain,
    address,
    direction,
    max_hops: maxHops,
    from_block: fromBlock,
    to_block: toBlock,
    tokens: toks,
    limits: Object.fromEntries(LIMIT_KEYS.map((k) => [k, limits[k]])),
    dust_raw: dust,
  };
}

/** Address to the lists and entries that name it. */
export function listedMap(lists) {
  const out = new Map();
  for (const list of lists) {
    for (const e of list.entries) {
      if (!out.has(e.address)) out.set(e.address, []);
      out.get(e.address).push({ list_id: String(list.list_id), entry_id: String(e.entry_id), entry_name: String(e.entry_name ?? '') });
    }
  }
  for (const [address, rows] of out) rows.sort((a, b) => cmp(a.list_id, b.list_id) || cmp(a.entry_id, b.entry_id));
  return out;
}

const byOrder = (a, b) => a.block - b.block || a.logIndex - b.logIndex || cmp(a.txHash, b.txHash);

/**
 * Decodes one recorded eth_getLogs body, refusing any log that does not answer the query.
 *
 * Returns: { transfers, ignoredLogs }. Raises EvidenceError for a body that is not what the query asked for.
 */
export function parseLogs(body, token, role, node, fromBlock, toBlock) {
  let doc;
  try {
    doc = JSON.parse(body);
  } catch (error) {
    if (error instanceof SyntaxError) throw new EvidenceError('a response body is not JSON (SyntaxError)');
    throw error;
  }
  const result = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.result : undefined;
  if (!Array.isArray(result)) throw new EvidenceError('a response body has no result list');
  const out = [];
  let ignored = 0;
  const seen = new Set();
  for (const log of result) {
    if (log === null || typeof log !== 'object' || Array.isArray(log)) throw new EvidenceError('a log is not an object');
    const topics = log.topics;
    if (!Array.isArray(topics) || !topics.length || String(topics[0]).toLowerCase() !== TRANSFER_TOPIC) throw new EvidenceError('a log is not a Transfer');
    if (String(log.address ?? '').toLowerCase() !== token.address) throw new EvidenceError("a log is from another contract than the query's token");
    if (log.removed === true) {
      ignored += 1;
      continue;
    }
    if (topics.length !== 3) {
      ignored += 1; // ERC-721 shares the signature and carries the token id as a fourth topic
      continue;
    }
    const [topicFrom, topicTo] = [String(topics[1]).toLowerCase(), String(topics[2]).toLowerCase()];
    const sender = `0x${topicFrom.slice(-40)}`;
    const receiver = `0x${topicTo.slice(-40)}`;
    if ((role === 'to' ? receiver : sender) !== node) throw new EvidenceError('a log does not name the queried address in the queried position');
    const data = String(log.data);
    const txHash = String(log.transactionHash).toLowerCase();
    if (!HASH.test(txHash) || !HEX.test(data.toLowerCase()) || data.length !== DATA_HEX_LENGTH) throw new EvidenceError('a log has a malformed hash or amount');
    const block = Number(BigInt(String(log.blockNumber)));
    const logIndex = Number(BigInt(String(log.logIndex)));
    const amount = BigInt(data);
    if (!(fromBlock <= block && block <= toBlock)) throw new EvidenceError('a log is outside the block range of its query');
    const key = `${txHash}:${logIndex}`;
    if (seen.has(key)) throw new EvidenceError('a log appears twice in one response');
    seen.add(key);
    out.push({ txHash, block, logIndex, token: String(token.symbol), sender, receiver, amount });
  }
  return { transfers: out.sort(byOrder), ignoredLogs: ignored };
}

/** The time-ordered chain, one transfer per hop, whose smallest transfer is as large as it can be. */
function bestChain(hops) {
  const floors = [...new Set(hops.flat().map((t) => t.amount))].sort(cmp);
  const build = (floor) => {
    const chain = [];
    let at = [-1, -1];
    for (const hop of hops) {
      const pick = hop.find((t) => t.amount >= floor && (t.block > at[0] || (t.block === at[0] && t.logIndex >= at[1])));
      if (!pick) return null;
      chain.push(pick);
      at = [pick.block, pick.logIndex];
    }
    return chain;
  };
  let lo = 0;
  let hi = floors.length - 1;
  let best = null;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const got = build(floors[mid]);
    if (got === null) hi = mid - 1;
    else {
      best = got;
      lo = mid + 1;
    }
  }
  return best;
}

function makePath(token, direction, nodes, adj, listed, stats) {
  const hopsWalk = [];
  for (let i = 0; i < nodes.length - 1; i++) hopsWalk.push(adj.get(nodes[i]).get(nodes[i + 1]));
  const hopsTime = direction === 'incoming' ? [...hopsWalk].reverse() : hopsWalk;
  const chain = bestChain(hopsTime.map((h) => [...h].sort((a, b) => a.block - b.block || a.logIndex - b.logIndex)));
  if (chain === null) {
    stats.paths_rejected_time_order += 1;
    return null;
  }
  const floor = chain.reduce((m, t) => (t.amount < m ? t.amount : m), chain[0].amount);
  const end = nodes[nodes.length - 1];
  return {
    direction,
    token: String(token.symbol),
    hops: chain.length,
    listed_address: end,
    listed_on: listed.get(end),
    nodes: direction === 'incoming' ? [...nodes].reverse() : [...nodes],
    amount_reaching_target_raw: floor.toString(),
    amount_reaching_target: formatAmount(floor, token.decimals),
    transfers: chain.map((t, i) => ({
      hop: i + 1,
      tx_hash: t.txHash,
      block: t.block,
      log_index: t.logIndex,
      token: t.token,
      amount_raw: t.amount.toString(),
      amount: formatAmount(t.amount, token.decimals),
      from: t.sender,
      to: t.receiver,
    })),
  };
}

function walkOne(req, token, direction, listed, expand, stats, unexpanded, cutFanout) {
  const role = ROLES[direction];
  const symbol = String(token.symbol);
  const target = req.address;
  const dustRaw = BigInt(req.dust_raw[symbol]);
  const dust = dustRaw > 1n ? dustRaw : 1n; // a zero-value transfer carries no funds, whatever the dust is
  const never = new Set([ZERO_ADDRESS, DEAD_ADDRESS, String(token.address)]);
  const adj = new Map();
  const seen = new Set([target]);
  let frontier = [target];
  for (let level = 0; level < req.max_hops; level++) {
    const following = [];
    for (const node of [...frontier].sort()) {
      const got = expand(token, role, node);
      if (got === null) {
        unexpanded.push(`${symbol}:${role}:${node}`);
        continue;
      }
      stats.nodes_expanded += 1;
      stats.ignored_logs += got.ignoredLogs;
      stats.transfers_read += got.transfers.length;
      const byPeer = new Map();
      for (const t of got.transfers) {
        if (t.sender === t.receiver) stats.self_transfers += 1;
        else if (t.amount === 0n) stats.dropped_zero_value += 1;
        else if (t.amount < dust) stats.dropped_dust += 1;
        else {
          const peer = role === 'to' ? t.sender : t.receiver;
          if (!byPeer.has(peer)) byPeer.set(peer, []);
          byPeer.get(peer).push(t);
        }
      }
      const total = (p) => byPeer.get(p).reduce((sum, t) => sum + t.amount, 0n);
      // A listed peer is always kept; the cap limits how many other peers are followed one hop further.
      const others = [...byPeer.keys()].filter((p) => !listed.has(p)).sort((a, b) => cmp(total(b), total(a)) || cmp(a, b));
      const kept = new Set([...byPeer.keys()].filter((p) => listed.has(p)));
      for (const p of others.slice(0, req.limits.max_fanout)) kept.add(p);
      if (others.length > req.limits.max_fanout) cutFanout.push({ node, token: symbol, role, peers: byPeer.size, kept: kept.size, unlisted_dropped: others.length - req.limits.max_fanout });
      const mine = new Map();
      for (const p of [...kept].sort()) mine.set(p, byPeer.get(p));
      adj.set(node, mine);
      for (const p of [...kept].sort()) {
        if (!seen.has(p) && !listed.has(p) && !never.has(p)) {
          seen.add(p);
          following.push(p);
        }
      }
    }
    frontier = following;
    if (!frontier.length) break;
  }
  const paths = [];
  const descend = (trail) => {
    const here = trail[trail.length - 1];
    for (const peer of [...(adj.get(here) ?? new Map()).keys()].sort()) {
      if (trail.includes(peer)) continue;
      if (listed.has(peer)) {
        const found = makePath(token, direction, [...trail, peer], adj, listed, stats);
        if (found !== null) paths.push(found);
      } else if (trail.length < req.max_hops) descend([...trail, peer]);
    }
  };
  descend([target]);
  return paths;
}

function listCmp(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = cmp(a[i], b[i]);
    if (c) return c;
  }
  return a.length - b.length;
}

/**
 * Runs the whole walk.
 *
 * Args: req, from normaliseRequest; lists, the recorded list entries; expand(token, role, address) returns
 *   { transfers, ignoredLogs } for a node over the whole block range, or null when it could not be read.
 * Returns: the result document without diagnostics (RESULT_KEYS).
 */
export async function runWalk(req, lists, expand) {
  const listed = listedMap(lists);
  const stats = { nodes_expanded: 0, transfers_read: 0, dropped_zero_value: 0, dropped_dust: 0, self_transfers: 0, ignored_logs: 0, paths_rejected_time_order: 0 };
  const unexpanded = [];
  const cutFanout = [];
  let paths = [];
  const directions = req.direction === 'both' ? DIRECTIONS : [req.direction];
  for (const token of req.tokens) for (const direction of directions) paths.push(...walkOne(req, token, direction, listed, expand, stats, unexpanded, cutFanout));
  paths.sort((a, b) => a.hops - b.hops || cmp(BigInt(b.amount_reaching_target_raw), BigInt(a.amount_reaching_target_raw)) || cmp(a.direction, b.direction) || cmp(a.token, b.token) || listCmp(a.nodes, b.nodes));
  const truncation = [];
  if (unexpanded.length) {
    const ordered = [...unexpanded].sort();
    truncation.push({ reason: 'nodes_not_expanded', count: ordered.length, nodes: ordered.slice(0, MAX_NODE_LIST), nodes_sha256: await digestOf(ordered) });
  }
  if (cutFanout.length) {
    cutFanout.sort((a, b) => cmp(a.token, b.token) || cmp(a.role, b.role) || cmp(a.node, b.node));
    truncation.push({ reason: 'fanout_cap', count: cutFanout.length, nodes: cutFanout.slice(0, MAX_NODE_LIST), nodes_sha256: await digestOf(cutFanout) });
  }
  if (paths.length > req.limits.max_paths) {
    truncation.push({ reason: 'path_cap', found: paths.length, kept: req.limits.max_paths });
    paths = paths.slice(0, req.limits.max_paths);
  }
  const truncated = truncation.length > 0;
  return {
    status: paths.length ? 'exposed' : truncated ? 'inconclusive' : 'no_exposure_found',
    shortest_hops: paths.length ? Math.min(...paths.map((p) => p.hops)) : null,
    target_listed: listed.get(req.address) ?? [],
    paths,
    truncated,
    truncation,
    stats,
  };
}

function coverage(spans, fromBlock, toBlock) {
  let at = fromBlock;
  for (const [lo, hi] of [...spans].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (lo !== at) return false;
    at = hi + 1;
  }
  return at === toBlock + 1;
}

/**
 * Groups the recorded responses by node, checking each body against its sha256 and its query.
 *
 * Returns: { nodes: Map of 'SYMBOL:role:node' to its expansion, problems: [text], bodies: [{ index, ok, sha256 }] }.
 */
async function indexResponses(evidence, req) {
  const tokens = new Map(req.tokens.map((t) => [t.address, t]));
  const problems = [];
  const bodies = [];
  const pages = new Map();
  for (const [i, r] of evidence.responses.entries()) {
    let hashOk = false;
    try {
      const q = r.query;
      const token = tokens.get(q.token_address);
      if (!token) throw new TypeError('unknown token');
      const { role, node, from_block: lo, to_block: hi } = q;
      if (!['to', 'from'].includes(role) || !EVM.test(String(node)) || !(isInt(lo) && isInt(hi) && req.from_block <= lo && lo <= hi && hi <= req.to_block)) throw new EvidenceError('the query is malformed or outside the request\'s range');
      if (typeof r.body !== 'string' || (await sha256Hex(r.body)) !== r.sha256) throw new EvidenceError('the body does not match its sha256');
      hashOk = true;
      const key = `${token.symbol}:${role}:${node}`;
      if (!pages.has(key)) pages.set(key, []);
      pages.get(key).push([lo, hi, parseLogs(r.body, token, role, node, lo, hi)]);
    } catch (error) {
      if (error instanceof EvidenceError) problems.push(`response ${i}: ${error.message}`);
      else if (error instanceof TypeError) problems.push(`response ${i}: a field is missing or of the wrong type`);
      else throw error;
    }
    bodies.push({ index: i, ok: hashOk, sha256: r.sha256 });
  }
  const nodes = new Map();
  for (const [key, got] of pages) {
    if (coverage(got.map(([lo, hi]) => [lo, hi]), req.from_block, req.to_block)) {
      const merged = got.flatMap(([, , e]) => e.transfers).sort(byOrder);
      nodes.set(key, { transfers: merged, ignoredLogs: got.reduce((n, [, , e]) => n + e.ignoredLogs, 0) });
    } else {
      problems.push(`the recorded pages for ${key} do not cover blocks ${req.from_block} to ${req.to_block} exactly once`);
    }
  }
  return { nodes, problems, bodies };
}

/**
 * Runs the walk again over the recorded responses and nothing else.
 *
 * Returns: { result, problems, bodies, request }. A node whose pages are incomplete counts as not expanded,
 *   which the result then says.
 * Raises: EvidenceError when the request or the document's shape is unusable.
 */
export async function rederive(evidence) {
  if (evidence === null || typeof evidence !== 'object' || evidence.format !== FORMAT) throw new EvidenceError(`the evidence format is not ${FORMAT}`);
  for (const key of ['request', 'lists', 'responses']) if (!(key in evidence)) throw new EvidenceError(`the evidence has no '${key}'`);
  const request = normaliseRequest(evidence.request);
  if (!Array.isArray(evidence.responses)) throw new EvidenceError('responses are malformed');
  if (!Array.isArray(evidence.lists) || !evidence.lists.every((x) => x !== null && typeof x === 'object' && 'list_id' in x && 'entries' in x)) throw new EvidenceError('lists are malformed');
  const { nodes, problems, bodies } = await indexResponses(evidence, request);
  const expand = (token, role, node) => nodes.get(`${token.symbol}:${role}:${node}`) ?? null;
  return { result: await runWalk(request, evidence.lists, expand), problems, bodies, request };
}

/** Picks the keys the verifier re-derives out of a recorded output.json. */
export function resultCore(output) {
  return Object.fromEntries(RESULT_KEYS.map((k) => [k, output[k]]));
}

function check(id, ok, detail) {
  return { id, ok, detail };
}

/**
 * The offline verifier's exposure checks, over evidence and the receipt's signed params.
 *
 * Args: evidence, parsed evidence.json (possibly edited); output, parsed output.json (the recorded
 *   result and the receipt).
 * Returns: { checks: [{ id, ok, detail }], derived, ok }. Never throws for tampered evidence; a document
 *   the walk cannot read at all is one failed check.
 */
export async function verifyExposure({ evidence, output }) {
  const params = output.receipt.action.params;
  const checks = [];
  const signed = params.evidence_sha256;
  const got = await digestOf(evidence);
  checks.push(check('evidence_digest', got === signed, got === signed ? `the evidence hashes to ${got}, the digest the receipt signs` : `the receipt signs ${signed.slice(0, 16)}..., the evidence hashes to ${got.slice(0, 16)}...`));
  let derived = null;
  let derivation = null;
  try {
    derivation = await rederive(evidence);
    derived = derivation.result;
  } catch (error) {
    if (!(error instanceof EvidenceError)) throw error;
    checks.push(check('request', false, error.message));
  }
  if (derivation !== null) {
    const sameRequest = canon(derivation.request) === canon(params.request);
    checks.push(check('request', sameRequest, sameRequest ? 'the signed request is the recorded one' : 'the signed request is not the recorded one'));
    const commitments = [];
    for (const [i, list] of evidence.lists.entries()) {
      const want = params.lists?.[i];
      const entriesSha = await digestOf(list.entries.map((e) => ({ ...e })));
      commitments.push(want !== undefined && want.digest === list.digest && want.entries_sha256 === entriesSha);
    }
    const listsOk = commitments.length === (params.lists?.length ?? 0) && commitments.every(Boolean);
    checks.push(check('lists', listsOk, listsOk ? 'the list entries hash to the signed commitments' : 'the list entries do not hash to the signed commitments'));
    const goodBodies = derivation.bodies.filter((b) => b.ok).length;
    const logsOk = derivation.problems.length === 0;
    checks.push(check('logs', logsOk, logsOk ? `${goodBodies} recorded response(s) hash, answer their queries and cover their ranges` : derivation.problems[0]));
    const same = canon(resultCore(derived)) === canon(resultCore(output));
    checks.push(check('result', same, same ? `re-derived: ${derived.status}, ${derived.paths.length} path(s), truncated=${derived.truncated}` : `the walk over the recorded logs gives ${derived.status} with ${derived.paths.length} path(s), not the recorded ${output.status} with ${output.paths.length}`));
  }
  return { checks, derived, bodies: derivation?.bodies ?? [], ok: checks.every((c) => c.ok) };
}

/**
 * Edits one amount in a copy of the evidence, as someone hiding or inflating a transfer would.
 *
 * Args: evidence, parsed evidence.json; txHash, the transaction whose log is changed; deltaRaw, BigInt added to the amount.
 * Returns: { evidence: the edited copy, from, to: the old and new raw amounts }. The input is not changed.
 * Raises: Error when no response holds the transaction, or its amount text is not unique in the body.
 */
export function tamperAmount(evidence, txHash, deltaRaw) {
  const copy = structuredClone(evidence);
  for (const response of copy.responses) {
    const doc = JSON.parse(response.body);
    const log = (doc.result ?? []).find((l) => String(l.transactionHash).toLowerCase() === txHash);
    if (!log) continue;
    const oldAmount = BigInt(log.data);
    const newData = `0x${(oldAmount + deltaRaw).toString(16).padStart(DATA_HEX_LENGTH - 2, '0')}`;
    if (response.body.split(log.data).length !== 2) throw new Error('the amount text is not unique in the body');
    response.body = response.body.replace(log.data, newData);
    return { evidence: copy, from: oldAmount, to: oldAmount + deltaRaw };
  }
  throw new Error('no recorded response holds that transaction');
}
