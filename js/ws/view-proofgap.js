/**
 * Proof gap: retired. An earlier study said that official public data could not order most USDC freezes.
 * That was wrong. It had read only OFAC's recent-actions pages, which carry a date and no
 * time. OFAC's Sanctions List Service times every publication, and against it all USDC freezes after
 * 2023-12-09 are ordered. This view says so and states what public data still cannot show. It shows no
 * measured figure.
 */
import { card, clear, h } from './dom.js';

const CANNOT_SHOW = [
  'Which list version a firm’s screen actually used.',
  'That an allow was made on the list in force.',
  'That a re-screen happened when a list changed.',
  'Screening at exchanges, custodians and payment firms, whose decisions never appear on chain.',
];

export async function renderProofGap(ctx, root) {
  clear(root).append(
    h('div', { class: 'proof-label', role: 'note' }, h('strong', { text: 'Retired claim.' }), ' An earlier version of this page quoted a share of freezes that public data could not order. That figure was wrong and has been removed.'),
    card('What went wrong', { id: 'pg-head' }, h('div', { class: 'cardbody' },
      h('p', { class: 'pg-lead', text: 'The earlier study read only OFAC’s recent-actions pages, which carry a date and no time. OFAC’s Sanctions List Service publishes each list update with a time, and read against it, official public data orders every USDC freeze on Ethereum after 2023-12-09.' }),
      h('p', { class: 'field__hint', text: 'So anyone can check an issuer’s freeze against a listing without Tollgate. That is ordering of events, not a finding about whether any freeze was lawful.' }))),
    card('What public data cannot show', { id: 'pg-adds' }, h('div', { class: 'cardbody' },
      h('p', { class: 'pg-lead', text: 'A Tollgate receipt covers the part of a screening decision that is not public. It binds the decision to the hash of the list snapshot in force, signed at decision time.' }),
      h('ul', { class: 'field__hint' }, CANNOT_SHOW.map((line) => h('li', { text: line }))),
      h('p', { class: 'field__hint', text: 'The Sanctions List Service record is also the publisher’s own, with no outside timestamp. It orders OFAC’s side only.' }))),
  );
}
