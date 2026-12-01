/* Product page motion: sticky device stories, a gentle hero parallax and fade-ups.
   Plain script, no dependencies. With prefers-reduced-motion nothing moves and every step shows its
   own screen; the page is complete without this file. */
(() => {
  'use strict';
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STEP_LIFT = 6; // the device finishes its tilt in the first sixth of a story
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  if (media.matches) return;
  root.classList.add('motion');

  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  document.querySelectorAll('.rise').forEach((el) => seen.observe(el));

  // Sections joined by a chain joint draw their joint, and the ledger slides its receipts in, on entry.
  const sections = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add('is-in'); sections.unobserve(e.target); }
    }
  }, { threshold: 0.18 });
  document.querySelectorAll('main > section').forEach((el) => sections.observe(el));

  const heroDevice = document.querySelector('[data-hero-device]');
  const stories = Array.from(document.querySelectorAll('.story')).map((el) => ({
    el,
    steps: Array.from(el.querySelectorAll('.tg-steps li')),
    shots: Array.from(el.querySelectorAll('.story-stage .screens img')),
    mac: el.querySelector('.story-stage .mac'),
    active: -1,
  }));

  function setActive(s, index) {
    if (s.active === index) return;
    s.active = index;
    s.steps.forEach((li, i) => li.classList.toggle('on', i === index));
    s.shots.forEach((img, i) => img.classList.toggle('on', i === index));
  }

  function update() {
    const vh = window.innerHeight;
    if (heroDevice) {
      const r = heroDevice.getBoundingClientRect();
      heroDevice.style.setProperty('--hp', clamp(-r.top / vh + 0.4, 0, 1).toFixed(3));
    }
    for (const s of stories) {
      const r = s.el.getBoundingClientRect();
      const p = clamp(-r.top / Math.max(1, r.height - vh), 0, 1);
      setActive(s, clamp(Math.floor(p * s.steps.length), 0, s.steps.length - 1));
      if (s.mac) s.mac.style.setProperty('--p', clamp(p * STEP_LIFT, 0, 1).toFixed(3));
    }
  }

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; update(); });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  media.addEventListener('change', () => window.location.reload());
  update();
})();
