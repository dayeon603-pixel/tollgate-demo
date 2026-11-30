/**
 * Motion, in one place. Everything here is the Web Animations API driven by the tokens in
 * css/tokens.css (--ease, --t-fast, --t, --t-slow); CSS covers hover lifts, the mark draw-in and the
 * shimmer. Every helper returns without doing anything when motion is off: the visitor's
 * reduced-motion preference, the Settings choice, or data-motion="off" on <html> (the test hook).
 */

export const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const DUR = { fast: 150, base: 220, slow: 300, route: 240, inspector: 260, backdrop: 180 };
export const ROUTE_RISE_PX = 6;
export const INSPECTOR_SLIDE_PX = 18;
export const STAGGER_MS = 20;
export const STAGGER_CAP_MS = 100;
export const PALETTE_SCALE_FROM = 0.97;

/** True when nothing should animate. Read at call time so a changed setting applies at once. */
export function motionOff(win = typeof window === 'undefined' ? null : window) {
  if (!win) return true;
  const mode = win.document.documentElement.dataset.motion;
  return mode === 'off' || mode === 'reduce' || Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/** el.animate with the shared easing; null when motion is off. */
export function play(el, keyframes, options = {}) {
  if (!el || motionOff()) return null;
  return el.animate(keyframes, { duration: DUR.base, easing: EASE, fill: 'backwards', ...options });
}

/** Content fades in rising 6 px. */
export const routeIn = (el) => play(el, [{ opacity: 0, transform: `translateY(${ROUTE_RISE_PX}px)` }, { opacity: 1, transform: 'none' }], { duration: DUR.route });

/** Inspector slides 18 px in from the right, on every new selection. */
export const inspectorIn = (el) => play(el, [{ opacity: 0, transform: `translateX(${INSPECTOR_SLIDE_PX}px)` }, { opacity: 1, transform: 'none' }], { duration: DUR.inspector });

export const fadeIn = (el, options = {}) => play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.base, ...options });

/** Palette: the backdrop fades (180 ms) and the panel scales in from 97% (220 ms). */
export function paletteIn(dialog, panel) {
  play(dialog, [{ backgroundColor: 'rgba(7, 38, 42, 0)' }, { backgroundColor: 'rgba(7, 38, 42, 0.45)' }], { duration: DUR.backdrop, fill: 'none' });
  return play(panel, [{ opacity: 0, transform: `scale(${PALETTE_SCALE_FROM})` }, { opacity: 1, transform: 'none' }], { duration: DUR.base });
}

/** First draw of a table: rows rise in 20 ms apart, capped at 100 ms. */
export function staggerRows(scope) {
  if (motionOff()) return;
  scope.querySelectorAll('tbody tr').forEach((row, i) => {
    play(row, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: DUR.base, delay: Math.min(i * STAGGER_MS, STAGGER_CAP_MS) });
  });
}

/** Rows keyed by data-key and their top edge, to compare before and after a redraw. */
export function rowPositions(scope) {
  const map = new Map();
  scope.querySelectorAll('tr[data-key]').forEach((row) => map.set(row.dataset.key, row.getBoundingClientRect().top));
  return map;
}

/** FLIP: rows that kept their key move from where they were to where they are now. */
export function flipRows(scope, before) {
  if (motionOff() || !before.size) return;
  scope.querySelectorAll('tr[data-key]').forEach((row) => {
    const was = before.get(row.dataset.key);
    if (was === undefined) return;
    const delta = was - row.getBoundingClientRect().top;
    if (Math.abs(delta) < 1) return;
    play(row, [{ transform: `translateY(${delta}px)` }, { transform: 'none' }], { duration: DUR.base });
  });
}

const NUMBER = /(\d[\d,]*)/;

/**
 * Counts the first whole number in the element's text up from 0 over 300 ms. The text at the end is
 * always the string the engine formatted. Timing comes from a Web Animations clock, read once per frame.
 */
export function countUp(el) {
  const final = el.textContent;
  const match = NUMBER.exec(final);
  if (!match || motionOff()) return;
  const target = Number(match[1].replaceAll(',', ''));
  if (!Number.isFinite(target) || target < 2) return;
  const clock = el.animate([{ opacity: 0.999 }, { opacity: 1 }], { duration: DUR.slow, easing: EASE });
  const group = match[1].includes(',');
  const frame = () => {
    const progress = Math.min(1, (clock.currentTime ?? DUR.slow) / DUR.slow);
    if (clock.playState === 'finished' || progress >= 1) { el.textContent = final; return; }
    const value = Math.round(target * progress);
    el.textContent = final.replace(match[1], group ? value.toLocaleString('en-US') : String(value));
    requestAnimationFrame(frame);
  };
  frame();
}

export function countAll(scope) {
  scope.querySelectorAll('[data-count]').forEach(countUp);
}

/**
 * One underline element under a tab list that moves to the selected tab. Call again after the selection
 * changes, or after a route change redraws the tabs: it starts from where the underline was.
 */
export function slideUnderline(tablist, { selector = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]' } = {}) {
  let bar = tablist.querySelector(':scope > .tabbar');
  if (!bar) {
    bar = document.createElement('span');
    bar.className = 'tabbar';
    bar.setAttribute('aria-hidden', 'true');
    tablist.append(bar);
  }
  const target = tablist.querySelector(selector);
  if (!target) { bar.hidden = true; return bar; }
  bar.hidden = false;
  const parent = tablist.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  const next = { left: box.left - parent.left + tablist.scrollLeft, width: box.width };
  const last = bar.dataset.x === undefined ? null : { left: Number(bar.dataset.x), width: Number(bar.dataset.w) };
  bar.dataset.x = String(next.left);
  bar.dataset.w = String(next.width);
  bar.style.setProperty('--x', `${next.left}px`);
  bar.style.setProperty('--w', `${next.width}px`);
  if (last && !motionOff() && (last.left !== next.left || last.width !== next.width)) {
    bar.animate([{ transform: `translateX(${last.left - next.left}px) scaleX(${last.width / next.width})` }, { transform: 'none' }], { duration: DUR.base, easing: EASE });
  }
  return bar;
}
