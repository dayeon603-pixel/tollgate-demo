"""Case drawer and alert queue, in any engine.

Usage: [E2E_BROWSER=chromium|webkit|firefox] python3 tests/e2e_cases.py <base-url-ending-in-slash> <screenshot-dir>

Covers: the Next line in the drawer, the visible reasons for unavailable actions, the live note counter,
the keyboard hints and empty state of the queue, and Escape closing the drawer.
"""

from __future__ import annotations

import logging
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

log = logging.getLogger("e2e_cases")
BROWSER = os.environ.get("E2E_BROWSER", "chromium")
WEBKIT_SELECT_CSP = "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy."
failures: list[str] = []


def expect(cond: bool, what: str) -> None:
    if cond:
        log.info("ok   %s", what)
    else:
        failures.append(what)
        log.error("FAIL %s", what)


def main(argv: list[str]) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    base, shots = argv[0], Path(argv[1])
    shots.mkdir(parents=True, exist_ok=True)
    errors: list[str] = []
    with sync_playwright() as p:
        browser = getattr(p, BROWSER).launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda e: errors.append(f"pageerror {e}"))
        page.on(
            "console",
            lambda m: errors.append(m.text)
            if m.type == "error" and not (BROWSER == "webkit" and m.text == WEBKIT_SELECT_CSP)
            else None,
        )
        page.goto(base + "app.html#alerts")
        page.wait_for_selector("#al-table tr[data-key]")
        expect("Keys:" in page.inner_text(".keyhint") and page.locator(".keyhint kbd").count() >= 6, f"{BROWSER}: key hints are visible text")
        page.locator("#al-table tr[data-key]").first.click()
        page.wait_for_selector("#case-next")
        nxt = page.inner_text("#case-next")
        expect(nxt.startswith("Next:") and len(nxt) > 20, f"{BROWSER}: the drawer opens with a Next line ({nxt[:50]!r})")
        expect(page.locator("#case-note-hint").inner_text().startswith("Required"), f"{BROWSER}: note hint starts as the requirement")
        page.fill("#case-note", "short")
        expect("5 more characters" in page.inner_text("#case-note-hint"), f"{BROWSER}: counter says 5 more characters")
        page.fill("#case-note", "checked the list entry")
        expect("Ready to sign" in page.inner_text("#case-note-hint"), f"{BROWSER}: counter says ready once long enough")
        blocked = page.locator("#case-blocked li")
        expect(blocked.count() == 0 or all(len(t) > 10 for t in blocked.all_inner_texts()), f"{BROWSER}: unavailable actions list their reasons as text ({blocked.count()})")
        page.screenshot(path=str(shots / f"cases_{BROWSER}.png"))
        page.keyboard.press("Escape")
        page.wait_for_function("!document.getElementById('case-next') || document.getElementById('case-next').offsetParent === null")
        expect(True, f"{BROWSER}: Escape closes the drawer")
        page.fill("#al-q", "zzzz-no-such-alert")
        expect("No alerts match" in page.inner_text("#al-table"), f"{BROWSER}: a search with no result says so")
        page.fill("#al-q", "")
        browser.close()
    expect(errors == [], f"{BROWSER}: no console or page errors ({errors[:2]})")
    log.info("%d failure(s)", len(failures))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
