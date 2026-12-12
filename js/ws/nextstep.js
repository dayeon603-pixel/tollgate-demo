/** What the reviewer should do next on an alert, as one sentence and the action button that does it.
 * Pure: takes plain values, so the rule is testable without a DOM. The engine remains the authority; this
 * only reads the blockers the engine already reported in `can` (action to reason, or null when allowed). */
import { MIN_NOTE_CHARS } from './engine.js';

/** Actions whose reasons are listed when blocked. Assign and note are always-available housekeeping. */
export const DECISION_ACTIONS = ['start_review', 'escalate', 'confirm', 'propose_clear', 'approve_clear', 'reject_clear', 'reopen'];

/**
 * @param {{ alert: object, can: Record<string, string|null>, userId: string, nameOf: (id: string) => string, final: boolean, fourEyes: boolean }} input
 * @returns {{ tone: 'info'|'wait'|'done', text: string, action: string|null }}
 */
export function nextStep({ alert, can, userId, nameOf, final, fourEyes }) {
  if (DECISION_ACTIONS.every((a) => typeof can[a] === 'string' && can[a].startsWith('Needs the'))) {
    return { tone: 'info', text: `Read only. Your role cannot start, decide or reopen alerts${can.note ? '' : '; you can add notes'}. Read the evidence and the timeline, and open the receipts to check them.`, action: null };
  }
  if (final) {
    const word = alert.status === 'cleared' ? 'Cleared' : 'Confirmed';
    return { tone: 'done', text: `${word}. Nothing more to do unless new information arrives${can.reopen ? '' : '; then reopen it with a note'}.`, action: can.reopen ? null : 'reopen' };
  }
  if (alert.pending) {
    const proposer = nameOf(alert.pending.by);
    if (alert.pending.by === userId) {
      return { tone: 'wait', text: 'You proposed clearing this alert. A different approver or admin has to approve it, so it waits for them.', action: null };
    }
    if (!can.approve_clear) {
      return { tone: 'info', text: `${proposer} proposed clearing this alert. Read their note, then approve, or reject with a note of your own.`, action: 'approve_clear' };
    }
    return { tone: 'wait', text: `${proposer} proposed clearing this alert. Your role cannot approve it: ${can.approve_clear}`, action: null };
  }
  if (alert.status === 'open') {
    return { tone: 'info', text: 'Not started. Start the review to take it and record when you began.', action: can.start_review ? null : 'start_review' };
  }
  const decide = `Decide: clear${fourEyes ? ' (needs a second person)' : ''}, confirm the match, or escalate.${can.note ? '' : ` Clear, confirm, escalate and reject each need a note of ${MIN_NOTE_CHARS}+ characters.`}`;
  if (alert.status === 'escalated' && can.propose_clear && can.confirm) {
    return { tone: 'wait', text: `Escalated. An approver or admin decides this one${can.note ? '' : '; you can still add notes'}.`, action: null };
  }
  return { tone: 'info', text: decide, action: null };
}

/** The blocked decision actions with their reasons, in display order, skipping what the current state makes obvious. */
export function blockedReasons(can, labels) {
  return DECISION_ACTIONS.filter((a) => can[a] && labels[a]).map((a) => ({ action: a, label: labels[a], reason: can[a] }));
}

/** Characters still needed before a note passes the minimum, as the sentence shown under the note box. */
export function noteStatus(text, min = MIN_NOTE_CHARS, max) {
  const n = text.trim().length;
  if (n === 0) return `Required to escalate, clear, confirm, reject a clearance or reopen (${min}+ characters). Signed into the receipt.`;
  if (n < min) return `${min - n} more character${min - n === 1 ? '' : 's'} needed to escalate, clear, confirm, reject a clearance or reopen.`;
  return max && text.length >= max ? `Note is at its ${max} character limit.` : `${n} characters. Ready to sign.`;
}
