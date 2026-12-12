// The "what to do next" rule of the case drawer (js/ws/nextstep.js), on plain values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedReasons, nextStep, noteStatus } from '../js/ws/nextstep.js';
import { MIN_NOTE_CHARS } from '../js/ws/engine.js';

const nameOf = (id) => ({ a: 'Ana', b: 'Ben' }[id] ?? id);
const base = { userId: 'a', nameOf, final: false, fourEyes: true };
const allowed = { start_review: null, escalate: null, confirm: null, propose_clear: null, approve_clear: 'No clearance is awaiting approval.', reopen: 'Only a cleared or confirmed alert can be reopened.' };

test('open alert points at Start review', () => {
  const s = nextStep({ ...base, alert: { status: 'open', pending: null }, can: allowed });
  assert.equal(s.action, 'start_review');
});

test('in review: decide, with the note minimum and the four-eyes warning, no button forced', () => {
  const s = nextStep({ ...base, alert: { status: 'in_review', pending: null }, can: { ...allowed, start_review: 'Review has already started.' } });
  assert.equal(s.action, null);
  assert.match(s.text, new RegExp(`${MIN_NOTE_CHARS}\\+ characters`));
  assert.match(s.text, /second person/);
  assert.match(s.text, /reject/);
});

test('your own pending proposal waits; another person is pointed at Approve; a role that cannot approve is told why', () => {
  const pending = { status: 'in_review', pending: { by: 'a' } };
  assert.equal(nextStep({ ...base, alert: pending, can: { ...allowed, approve_clear: 'Four-eyes: a different user must approve or reject what you proposed.' } }).tone, 'wait');
  const other = { status: 'in_review', pending: { by: 'b' } };
  assert.equal(nextStep({ ...base, alert: other, can: { ...allowed, approve_clear: null } }).action, 'approve_clear');
  const noRole = nextStep({ ...base, alert: other, can: { ...allowed, approve_clear: 'Needs the approve clear permission, which the analyst role does not have.' } });
  assert.equal(noRole.action, null);
  assert.match(noRole.text, /does not have/);
});

test('an analyst on an escalated alert is told an approver decides', () => {
  const blocked = 'Escalated alerts are cleared by an approver or admin.';
  const s = nextStep({ ...base, alert: { status: 'escalated', pending: null }, can: { ...allowed, escalate: 'Already escalated.', confirm: blocked, propose_clear: blocked } });
  assert.equal(s.tone, 'wait');
});

test('closed alert: done, and reopen is offered only when the role may', () => {
  assert.equal(nextStep({ ...base, final: true, alert: { status: 'cleared' }, can: { ...allowed, reopen: null } }).action, 'reopen');
  assert.equal(nextStep({ ...base, final: true, alert: { status: 'confirmed' }, can: { ...allowed, reopen: 'Needs the reopen permission.' } }).action, null);
});

test('blocked reasons list only blocked decision actions with a label', () => {
  const rows = blockedReasons({ start_review: 'Review has already started.', escalate: null, housekeeping: 'x' }, { start_review: 'Start review', escalate: 'Escalate' });
  assert.deepEqual(rows, [{ action: 'start_review', label: 'Start review', reason: 'Review has already started.' }]);
});

test('note status counts characters after trimming and names the limit', () => {
  assert.match(noteStatus(''), /Required/);
  assert.match(noteStatus('  abc  '), /7 more characters/);
  assert.match(noteStatus('x'.repeat(MIN_NOTE_CHARS - 1)), /1 more character needed/);
  assert.match(noteStatus('x'.repeat(MIN_NOTE_CHARS)), /Ready to sign/);
  assert.match(noteStatus('x'.repeat(50), MIN_NOTE_CHARS, 50), /limit/);
});

test('a read-only role is told it is read only, and is not told to decide or add notes', () => {
  const blocked = Object.fromEntries(['start_review', 'escalate', 'confirm', 'propose_clear', 'approve_clear', 'reject_clear', 'reopen', 'note'].map((a) => [a, `Needs the ${a} permission, which the examiner role does not have.`]));
  for (const alert of [{ status: 'open', pending: null }, { status: 'in_review', pending: { by: 'b' } }]) {
    const s = nextStep({ ...base, alert, can: blocked });
    assert.match(s.text, /^Read only/);
    assert.doesNotMatch(s.text, /Start the review|Decide|approve or reject|add notes/);
    assert.equal(s.action, null);
  }
  const closed = nextStep({ ...base, final: true, alert: { status: 'cleared' }, can: blocked });
  assert.match(closed.text, /^Read only/);
});

test('the note requirement is only mentioned when the role may add notes', () => {
  const noNote = { ...allowed, start_review: 'Review has already started.', note: 'Needs the note permission.' };
  const s = nextStep({ ...base, alert: { status: 'in_review', pending: null }, can: noNote });
  assert.doesNotMatch(s.text, /note of/);
  const withNote = nextStep({ ...base, alert: { status: 'in_review', pending: null }, can: { ...noNote, note: null } });
  assert.match(withNote.text, /note of/);
});
