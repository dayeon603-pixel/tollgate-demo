// Rewrites the shared header and footer of every public page from one template, so the nav, the footer
// and the mobile menu cannot drift between pages. app.html (the workspace) has its own shell and is skipped.
// Usage: node scripts/sync_chrome.mjs [--check]   (--check exits 1 if any page differs, writes nothing)
import { readFile, readdir, writeFile } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const SKIP = new Set(['app.html']);
const MENU_SCRIPT = '<script type="module" src="js/menu.js"></script>';

/** [label, href, page file the link belongs to (for aria-current)] */
export const NAV_LINKS = [
  ['Tour', 'tour.html', 'tour.html'],
  ['Check an address', 'check.html', 'check.html'],
  ['Examiner', 'examiner.html', 'examiner.html'],
  ['Features', 'features.html', 'features.html'],
  ['API', 'docs.html', 'docs.html'],
  ['Try it', 'app.html', 'app.html'],
];
export const FOOT_LINKS = [
  ['Product', 'index.html#product'], ['Tour', 'tour.html'], ['Check an address', 'check.html'], ['Examiner', 'examiner.html'],
  ['Features', 'features.html'], ['Try it', 'app.html'], ['Contact', 'contact.html'], ['Early access', 'waitlist.html'],
  ['Report a problem', 'report.html'], ['API', 'docs.html'], ['FAQ', 'faq.html'], ['Security', 'security.html'],
  ['Privacy', 'privacy.html'], ['Terms', 'terms.html'],
];

export function header(page) {
  const links = NAV_LINKS.map(([label, href, owner]) => `        <a href="${href}"${owner === page ? ' aria-current="page"' : ''}>${label}</a>`).join('\n');
  return `<header class="nav">
    <div class="wrap nav__inner">
      <a class="brand" href="./" aria-label="Tollgate home">
        <img src="favicon.svg" alt="" width="22" height="22">
        <span>Tollgate</span>
      </a>
      <button type="button" class="nav__toggle" id="nav-toggle" aria-expanded="false" aria-controls="nav-links" aria-label="Menu">
        <span class="nav__bars" aria-hidden="true"></span>
      </button>
      <nav class="nav__links" id="nav-links" aria-label="Main">
${links}
        <a class="nav__signin" href="signin.html"${page === 'signin.html' ? ' aria-current="page"' : ''}>Sign in</a>
        <a class="btn btn--ghost btn--sm nav__cta" href="waitlist.html"${page === 'waitlist.html' ? ' aria-current="page"' : ''}>Early access</a>
      </nav>
    </div>
  </header>`;
}

export function footer() {
  const links = FOOT_LINKS.map(([label, href]) => `        <a href="${href}">${label}</a>`).join('\n');
  return `<footer class="foot">
    <div class="wrap">
      <div class="foot__inner">
        <a class="brand brand--foot" href="./"><img src="favicon.svg" alt="" width="22" height="22"><span>Tollgate</span></a>
        <p>Dayeon Kang, Founder</p>
        <a href="mailto:dayeon603@gmail.com">dayeon603@gmail.com</a>
      </div>
      <nav class="foot__links" aria-label="Site">
${links}
      </nav>
    </div>
  </footer>`;
}

export function apply(html, page) {
  let out = html.replace(/<header class="nav">[\s\S]*?<\/header>/, () => header(page));
  out = out.replace(/<footer class="foot">[\s\S]*?<\/footer>/, () => footer());
  if (!out.includes(MENU_SCRIPT)) out = out.replace('</head>', `  ${MENU_SCRIPT}\n</head>`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes('--check');
  const pages = (await readdir(ROOT)).filter((f) => f.endsWith('.html') && !SKIP.has(f));
  let drift = 0;
  for (const page of pages) {
    const url = new URL(page, ROOT);
    const before = await readFile(url, 'utf8');
    const after = apply(before, page);
    if (after !== before) {
      drift += 1;
      if (!check) await writeFile(url, after);
    }
  }
  process.stdout.write(`${check ? 'drift' : 'rewritten'}: ${drift} of ${pages.length} pages\n`);
  if (check && drift) process.exit(1);
}
