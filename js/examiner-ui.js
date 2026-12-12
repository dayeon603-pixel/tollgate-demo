/**
 * Examiner page: runs the real verifier on the hero receipt file, on altered copies of it, and on an
 * evidence pack the visitor chooses. Everything runs in the browser; text only (textContent), no HTML strings.
 */
import { ed25519Available, verifyText } from './verifier.js';
import { verifyPack } from './ws/evidence.js';

const FILE_URL = 'data/hero_receipts.json';
const TAMPER_AMOUNT = 9000;

/** Each scenario edits a parsed copy of the file. */
export const SCENARIOS = [
  { id: 'amount', label: 'Change an amount', apply: (f) => { f.receipts[1].action.params.amount_usd = TAMPER_AMOUNT; } },
  { id: 'decision', label: 'Flip BLOCK to ALLOW', apply: (f) => { f.receipts[0].verdict.decision = 'ALLOW'; } },
  { id: 'delete', label: 'Remove a receipt', apply: (f) => { f.receipts.splice(1, 1); } },
  { id: 'reorder', label: 'Reorder the receipts', apply: (f) => { f.receipts.reverse(); } },
];

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Writes a headline and an optional list of lines into an output box. */
function show(box, state, headline, lines = []) {
  box.dataset.state = state;
  box.replaceChildren();
  const head = el('p');
  head.append(el('strong', headline));
  box.append(head);
  if (lines.length) {
    const list = el('ul');
    for (const line of lines) list.append(el('li', line));
    box.append(list);
  }
}

/** One line per failing receipt: which receipt, which checks. */
export function failureLines(outcome) {
  const lines = outcome.receipts.filter((r) => r.failed.length).map((r) => `Receipt ${r.index}: ${r.failed.map((f) => f.message).join(' ')}`);
  return lines.concat(outcome.fileProblems ?? []);
}

function describe(box, outcome) {
  if (outcome.kind === 'pass') {
    const checks = outcome.receipts.reduce((n, r) => n + r.checks.length, 0);
    show(box, 'pass', `PASS. All ${outcome.receipts.length} receipts check out.`, [`${checks} checks run in this browser.`]);
  } else if (outcome.kind === 'fail') {
    show(box, 'fail', 'FAIL. The file does not verify.', failureLines(outcome));
  } else if (outcome.kind === 'unsupported') {
    show(box, 'idle', 'This browser cannot run the check.', ['It needs Ed25519 in Web Crypto.']);
  } else {
    show(box, 'idle', 'This file cannot be checked here.', [outcome.message ?? 'It is not a receipt file this page reads.']);
  }
}

async function main() {
  const out = document.getElementById('ex-out');
  const runButton = document.getElementById('ex-run');
  const scenarioBox = document.getElementById('ex-scenarios');
  const scenarioOut = document.getElementById('ex-scenario-out');
  const packFile = document.getElementById('ex-pack-file');
  const packOut = document.getElementById('ex-pack-out');
  if (!out || !runButton || !scenarioBox || !scenarioOut || !packFile || !packOut) return;

  let text = '';
  try {
    const response = await fetch(FILE_URL);
    if (!response.ok) throw new Error(String(response.status));
    text = await response.text();
  } catch {
    show(out, 'idle', 'The receipt file could not be loaded.');
    return;
  }
  const supported = await ed25519Available();
  if (!supported) show(out, 'idle', 'This browser cannot run the check.', ['It needs Ed25519 in Web Crypto.']);
  else show(out, 'idle', 'Ready. Press the button to verify.');

  runButton.disabled = !supported;
  runButton.addEventListener('click', async () => { describe(out, await verifyText(text)); });

  for (const scenario of SCENARIOS) {
    const button = el('button', scenario.label);
    button.type = 'button';
    button.className = 'btn btn--ghost';
    button.disabled = !supported;
    button.addEventListener('click', async () => {
      const copy = JSON.parse(text);
      scenario.apply(copy);
      describe(scenarioOut, await verifyText(JSON.stringify(copy, null, 2)));
    });
    scenarioBox.append(button);
  }

  packFile.addEventListener('change', async () => {
    const file = packFile.files?.[0];
    if (!file) return;
    try {
      const { ok, checks } = await verifyPack(await file.text());
      show(packOut, ok ? 'pass' : 'fail', ok ? 'PASS. All checks passed.' : 'FAIL. One or more checks failed.', checks.map((c) => `${c.ok ? 'PASS' : 'FAIL'}  ${c.detail}`));
    } catch {
      show(packOut, 'fail', 'This file could not be read as an evidence pack.');
    }
  });
}

if (typeof document !== 'undefined') void main();
