// Writes data/hero_receipts.json: the three receipts the product page shows and verifies.
//
// They are made with the same code the page's own check uses (js/workbench.js): each address is screened
// against the bundled OFAC list file, and the decision is signed with the published demo key and chained.
// Nothing is typed in by hand. The addresses are the first EVM address in the bundled list (a listed one)
// and two placeholder addresses that are not on it. The time is the moment the script runs unless a start
// time is given. The demo key is public and authorizes nothing.
//
// Usage: node scripts/gen_hero_receipts.mjs [ISO start time]
import { readFile, writeFile } from 'node:fs/promises';
import { appendReceipt, emptyChain, packageText, prepareList, screen } from '../js/workbench.js';
import { verifyText } from '../js/verifier.js';

const LIST = new URL('../data/ofac_crypto_addresses.json', import.meta.url);
const OUT = new URL('../data/hero_receipts.json', import.meta.url);
const STEP_MS = 60_000;
const CLEAN = ['0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222'];
const AMOUNTS_USD = [1000, 1000, 250];

const startArg = process.argv[2];
const start = startArg ? new Date(startArg) : new Date();
if (Number.isNaN(start.getTime())) throw new Error(`Not a time: ${startArg}`);
start.setUTCSeconds(0, 0);

const listText = await readFile(LIST, 'utf8');
const prepared = await prepareList(JSON.parse(listText), listText);
const listedKey = [...prepared.index.keys()].find((key) => key.startsWith('0x'));
const listed = prepared.index.get(listedKey)[0].address;
const chain = emptyChain(prepared.meta);
const addresses = [listed, CLEAN[0], CLEAN[1]];
for (const [i, address] of addresses.entries()) {
  const decided = screen(prepared, address);
  await appendReceipt(chain, prepared.meta, { address, amount: AMOUNTS_USD[i], ...decided }, new Date(start.getTime() + i * STEP_MS));
}
const text = packageText(chain);
const outcome = await verifyText(text);
if (outcome.kind !== 'pass') throw new Error(`The generated file does not verify: ${outcome.kind}`);
await writeFile(OUT, text);
process.stdout.write(`${chain.receipts.map((r) => `${r.receipt_id} ${r.action.params.outcome} ${r.action.requested_at}`).join('\n')}\n`);
