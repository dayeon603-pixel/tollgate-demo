"""End-to-end check of "Check a full bundle" (the Verify receipts view of app.html) in headless Chromium.

Usage: [E2E_BROWSER=chromium|webkit|firefox] python3 tests/e2e_layers.py <base-url-ending-in-slash> <screenshot-dir>
Covers: the sample bundle (labelled as sample), PASS with every pin; the amount changed and FAIL; the
sample files opened as a visitor's own (labelled as theirs), with and without pins, PASS and PASS with N
unchecked (not a pass); a wrong pin and FAIL; an unreadable file; a bundle alone failing as the command line
does; phone width; no console error; and that no request leaves the site's own origin.
"""
from __future__ import annotations

import json
import logging
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

log = logging.getLogger("e2e_layers")
BROWSER = os.environ.get("E2E_BROWSER", "chromium")
DESKTOP = {"width": 1440, "height": 900}
PHONE = {"width": 390, "height": 844}
SAMPLE = Path(__file__).resolve().parent.parent / "data" / "layers_sample"
FILES = [p for p in sorted(SAMPLE.glob("*.json")) if p.name != "log_keys.json"]
failures: list[str] = []
# WebKit reports this for any <select> on a page whose style-src has no 'unsafe-inline' (its own form-control
# styling is applied as an inline sheet). Reproduced on a two-line page with one <select> and nothing else; the
# select renders correctly. It is filtered in WebKit only and only this exact text; every other console error fails.
WEBKIT_SELECT_CSP = "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy."


def is_console_error(m) -> bool:
    return m.type == "error" and not (BROWSER == "webkit" and m.text == WEBKIT_SELECT_CSP)


def expect(cond: bool, what: str) -> None:
    """Records a failed expectation without stopping the run."""
    if cond:
        log.info("ok   %s", what)
    else:
        log.error("FAIL %s", what)
        failures.append(what)


def state(page: Page) -> str:
    return page.get_attribute("#ly-result", "data-state") or ""


def open_card(page: Page, base: str) -> None:
    page.goto(base + "app.html#receipts")
    page.wait_for_selector("#ly-card", state="visible", timeout=10000)


def wait_state(page: Page, wanted: str) -> None:
    page.wait_for_function("(s) => document.getElementById('ly-result').dataset.state === s", arg=wanted, timeout=15000)


def main(base: str, shots: Path) -> int:
    shots.mkdir(parents=True, exist_ok=True)
    errors: list[str] = []
    foreign: list[str] = []
    pins = json.loads((SAMPLE / "log_keys.json").read_text(encoding="utf-8"))
    with sync_playwright() as p:
        browser = getattr(p, BROWSER).launch()
        page = browser.new_page(viewport=DESKTOP)
        page.on("console", lambda m: errors.append(m.text) if is_console_error(m) else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: foreign.append(r.url) if not r.url.startswith(base) and not r.url.startswith(("data:", "blob:")) else None)
        open_card(page, base)
        expect(state(page) == "idle", "idle before anything is opened")
        expect("Sample data" in page.inner_text("#ly-label") or page.get_attribute("#ly-label", "data-kind") == "yours", "a label is always shown")

        page.click("#ly-sample")
        wait_state(page, "pass")
        expect(page.get_attribute("#ly-label", "data-kind") == "sample" and "made up" in page.inner_text("#ly-label"), "sample: labelled as made up")
        expect("Exit code 0" in page.inner_text("#ly-result") and "6 of 6" in page.inner_text("#ly-result"), "sample: PASS, 6 of 6, exit code 0")
        expect(page.locator("#ly-out tbody tr").count() == 6, "sample: six receipts listed")
        expect(page.locator("#ly-out tbody .chip--bad").count() == 0, "sample: no failing chip")
        expect("hybrid ML-DSA-65: 6 receipt(s) under a pinned key" in page.inner_text("#ly-out"), "sample: scope names the hybrid check")
        expect(not page.is_visible("#ly-stale"), "stale: nothing is marked stale right after a check")
        page.fill("#ly-logkey", "00" * 32)
        expect(page.is_visible("#ly-stale") and "earlier inputs" in page.inner_text("#ly-stale"), "stale: changing a pin marks the result as for the earlier inputs")
        page.click("#ly-check")
        expect(not page.is_visible("#ly-stale"), "stale: Check again clears the mark")
        page.fill("#ly-logkey", pins["log_key"])
        page.click("#ly-check")
        expect(page.locator("#ly-logkey").input_value() == pins["log_key"], "sample: the log key pin is filled in from the sample")
        page.screenshot(path=str(shots / "layers_sample_desktop.png"), full_page=False)

        page.click("#ly-tamper")
        wait_state(page, "fail")
        expect("Exit code 1" in page.inner_text("#ly-result"), "tamper: FAIL, exit code 1")
        expect(page.locator("#ly-out tbody .chip--bad").count() > 0, "tamper: a chip names what failed")
        expect("rcpt:p2" in page.inner_text("#ly-out .ly-problems"), "tamper: the problem list names the receipt")
        page.screenshot(path=str(shots / "layers_tampered_desktop.png"), full_page=False)

        page.click("#ly-clear")
        expect(state(page) == "idle" and page.locator("#ly-out").inner_text() == "", "clear: back to idle")

        page.set_input_files("#ly-files-input", [str(f) for f in FILES])
        wait_state(page, "caveat")
        expect(page.get_attribute("#ly-label", "data-kind") == "yours" and "not uploaded" in page.inner_text("#ly-label"), "own files: labelled as the visitor's")
        expect("PASS with" in page.inner_text("#ly-result") and "not a pass" in page.inner_text("#ly-result") and "Exit code 3" in page.inner_text("#ly-result"), "own files without pins: PASS with N unchecked, not a pass, exit code 3")
        banner = page.inner_text("#ly-result")
        unchecked = int(re.search(r"PASS with (\d+) unchecked", banner).group(1))
        expect(unchecked >= 1 and page.locator("#ly-out .plain .chip--warn").count() == unchecked, f"own files without pins: each of the {unchecked} unchecked lines is shown as a warning, not a pass")
        page.fill("#ly-signer", json.loads((SAMPLE / "bundle.json").read_text(encoding="utf-8"))["receipts"][0]["verdict"]["authorizer_id"])
        page.fill("#ly-logkey", pins["log_key"])
        page.fill("#ly-logpq", pins["log_pq_key"])
        page.check("#ly-hybrid")
        page.check("#ly-pii")
        page.click("#ly-check")
        wait_state(page, "pass")
        expect("Exit code 0" in page.inner_text("#ly-result") and page.locator("#ly-out .chip--warn").count() == 0, "own files with every pin entered: PASS, exit code 0, nothing unchecked")

        page.fill("#ly-logkey", "00" * 32)
        page.click("#ly-check")
        wait_state(page, "fail")
        expect("Exit code 1" in page.inner_text("#ly-result"), "a wrong pin is a FAIL")

        page.click("#ly-clear")
        page.set_input_files("#ly-files-input", [str(SAMPLE / "bundle.json")])
        wait_state(page, "fail")
        expect("ML-DSA" in page.inner_text("#ly-out .ly-problems"), "the bundle alone fails, saying why, as the command line does")

        page.click("#ly-clear")
        junk = shots / "junk.json"
        junk.write_text("{not json", encoding="utf-8")
        page.set_input_files("#ly-files-input", [str(junk), str(SAMPLE / "approvers.json")])
        page.set_input_files("#ly-files-input", [str(SAMPLE / "bundle.json")])
        page.set_input_files("#ly-files-input", [str(junk)])
        page.wait_for_function("() => document.getElementById('ly-result').textContent.includes('Not used')")
        expect(state(page) == "neutral", "a file the card does not know is named, not guessed")
        browser.close()

        phone = getattr(p, BROWSER).launch().new_page(viewport=PHONE)
        phone.on("console", lambda m: errors.append(m.text) if is_console_error(m) else None)
        phone.on("request", lambda r: foreign.append(r.url) if not r.url.startswith(base) and not r.url.startswith(("data:", "blob:")) else None)
        open_card(phone, base)
        phone.click("#ly-sample")
        wait_state(phone, "pass")
        expect(phone.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"), "phone: no horizontal scroll")
        phone.screenshot(path=str(shots / "layers_sample_phone.png"), full_page=False)
    expect(not errors, f"no console error: {errors[:3]}")
    expect(not foreign, f"no request leaves the site's own origin: {foreign[:3]}")
    if failures:
        log.error("%d failure(s)", len(failures))
        return 1
    log.info("all checks passed")
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    raise SystemExit(main(sys.argv[1], Path(sys.argv[2])))
