"""End-to-end check of the instant address check (index.html#check, check.html) in headless Chromium.

Usage: python3 tests/e2e_check.py <base-url-ending-in-slash> <screenshot-dir>
Covers: Enter submits, listed and clean verdicts, malformed input, receipt verify, tamper failure,
chain across reloads (localStorage), download, no layout shift, phone width, reduced motion, the
Integrate copy buttons, and that no request leaves the site's own origin.
"""
from __future__ import annotations

import json
import logging
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import Page, sync_playwright

log = logging.getLogger("e2e_check")
DESKTOP = {"width": 1440, "height": 900}
PHONE = {"width": 390, "height": 844}
CLEAN = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"
BAD_TRON = "TNrX2FwrHKoo4XACGkmSzqeK4pdnKYn6Z8"
STORAGE_KEY = "tollgate.instant-check.v1"
failures: list[str] = []


def expect(cond: bool, what: str) -> None:
    """Records a failed expectation without stopping the run."""
    if cond:
        log.info("ok   %s", what)
    else:
        log.error("FAIL %s", what)
        failures.append(what)


def watch(page: Page, origin: str, errors: list[str], foreign: list[str]) -> None:
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: foreign.append(r.url) if not r.url.startswith(origin) and not r.url.startswith("data:") and not r.url.startswith("blob:") else None)


def ready(page: Page) -> None:
    page.wait_for_selector("#ck-form[data-ready='true']", timeout=8000)


def submit(page: Page, text: str) -> None:
    page.fill("#ck-input", text)
    page.press("#ck-input", "Enter")


def card_top(page: Page) -> float:
    return page.evaluate("() => document.getElementById('ck-card').getBoundingClientRect().top + window.scrollY")


def page_height(page: Page) -> int:
    return page.evaluate("() => document.documentElement.scrollHeight")


def main(base: str, shots: Path) -> int:
    shots.mkdir(parents=True, exist_ok=True)
    origin = f"{urlparse(base).scheme}://{urlparse(base).netloc}"
    errors: list[str] = []
    foreign: list[str] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport=DESKTOP, accept_downloads=True)
        page = ctx.new_page()
        watch(page, origin, errors, foreign)
        page.goto(base + "check.html")
        ready(page)
        expect(page.evaluate("() => document.activeElement.id") == "ck-input", "check.html: the address box has focus on load")
        expect("10/21/2026" in page.evaluate("() => document.title") or "Oct 21, 2026" in page.inner_text("#ck-list-line"), "list line names the OFAC publish date")
        page.screenshot(path=str(shots / "check_idle_desktop.png"), full_page=True)
        h0 = page_height(page)
        top0 = card_top(page)

        # Listed example, one click.
        page.locator(".ck__ex[data-listed='true']").first.click()
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'block'")
        expect(page.inner_text("#ck-verdict") == "BLOCK: on the list", "listed example: verdict is 'BLOCK: on the list'")
        expect(page.inner_text("#ck-f-program") not in ("-", "None"), "listed example: program is shown")
        expect(page.locator("#ck-demo").is_visible() and "authorizes nothing" in page.inner_text("#ck-demo"), "receipt is labelled as the demo key")
        expect(page_height(page) == h0 and abs(card_top(page) - top0) < 1, "no layout shift when the first result arrives")
        page.click("#ck-verify")
        page.wait_for_function("() => document.getElementById('ck-verify-out').dataset.state !== 'running'")
        expect(page.locator("#ck-verify-out").get_attribute("data-state") == "pass", "Verify this receipt passes")
        page.screenshot(path=str(shots / "check_listed_desktop.png"), full_page=True)

        # Clean address by Enter, then a second receipt chained to the first.
        submit(page, CLEAN)
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'allow'")
        expect(page.inner_text("#ck-verdict") == "ALLOW: not on the list", "clean address: 'ALLOW: not on the list'")
        expect(page.inner_text("#ck-rid").startswith("rcpt:u2"), "second check is receipt u2")
        expect(page.locator("#ck-chain li").count() == 2, "chain strip shows two receipts")
        page.click("#ck-verify")
        page.wait_for_function("() => document.getElementById('ck-verify-out').dataset.state === 'pass'")
        expect("2 receipts" in page.inner_text("#ck-verify-out"), "verifier checked both receipts")
        with page.expect_download() as dl:
            page.click("#ck-download")
        expect(dl.value.suggested_filename.startswith("tollgate-receipts-"), "download is a receipts file")
        saved = Path(dl.value.path()).read_text()
        expect(len(json.loads(saved)["receipts"]) == 2, "downloaded JSON holds the whole chain")

        # Malformed input.
        submit(page, BAD_TRON)
        expect(page.locator("#ck-msg").get_attribute("data-state") == "error" and "checksum" in page.inner_text("#ck-msg"), "bad Tron checksum is refused inline")
        expect(page.locator("#ck-input").get_attribute("aria-invalid") == "true", "input is marked invalid")
        submit(page, "0x1234")
        expect("wrong length" in page.inner_text("#ck-msg"), "short EVM address is refused")
        submit(page, "hello world")
        expect("no spaces" in page.inner_text("#ck-msg"), "text with a space is refused")
        expect(page.locator("#ck-chain li").count() == 2, "refused input signs no receipt")

        # Chain survives a reload and the stored copy still verifies.
        page.reload()
        ready(page)
        expect(page.locator("#ck-chain li").count() == 2, "earlier checks are restored after reload")
        submit(page, CLEAN)
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'allow'")
        expect(page.inner_text("#ck-rid").startswith("rcpt:u3"), "third check chains after the reload")
        # Tampered storage is dropped, never trusted.
        page.evaluate("k => { const c = JSON.parse(localStorage.getItem(k)); c.receipts[0].action.params.outcome = 'ALLOW'; localStorage.setItem(k, JSON.stringify(c)); }", STORAGE_KEY)
        page.reload()
        ready(page)
        expect(page.locator("#ck-chain li").count() == 0 and "new chain" in page.inner_text("#ck-msg"), "edited storage is dropped and a new chain starts")
        page.click(".ck__ex[data-listed='true'] >> nth=0")
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'block'")
        page.click("#ck-clear")
        expect(page.locator("#ck-chain li").count() == 0 and page.inner_text("#ck-verdict") == "Waiting for an address", "Clear history resets the card")

        # Paste checks at once.
        page.fill("#ck-input", "")
        page.evaluate("() => { const i = document.getElementById('ck-input'); i.focus(); }")
        page.evaluate("t => { const i = document.getElementById('ck-input'); i.value = t; i.dispatchEvent(new Event('paste', { bubbles: true })); }", CLEAN)
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'allow'")
        expect(True, "pasting an address checks it without Enter")
        ctx.close()

        # Landing page: section, no horizontal scroll, copy buttons and tabs.
        ctx = browser.new_context(viewport=DESKTOP, accept_downloads=True, permissions=["clipboard-read", "clipboard-write"])
        page = ctx.new_page()
        watch(page, origin, errors, foreign)
        page.goto(base)
        ready(page)
        expect(page.locator("#check").count() == 1 and page.locator("#integrate").count() == 1, "index: check and integrate sections exist")
        expect(page.evaluate("() => document.activeElement === document.body"), "index: no autofocus scroll-jump")
        page.locator("#check").scroll_into_view_if_needed()
        page.click(".ck__ex[data-listed='true'] >> nth=1")
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'block'")
        page.locator("#check").screenshot(path=str(shots / "index_check_desktop.png"))
        page.locator("#integrate").scroll_into_view_if_needed()
        page.click("#ig-tab-py")
        expect(page.locator("#ig-pane-py").is_visible() and not page.locator("#ig-pane-curl").is_visible(), "Python tab shows its snippet")
        page.keyboard.press("ArrowRight")
        expect(page.locator("#ig-pane-js").is_visible(), "ArrowRight moves to the JavaScript tab")
        page.click("#ig-pane-js .ig__copy")
        copied = page.evaluate("() => navigator.clipboard.readText()")
        expect("/v1/screen" in copied and "Idempotency-Key" in copied, "copy button puts the snippet on the clipboard")
        page.locator("#integrate").screenshot(path=str(shots / "index_integrate_desktop.png"))
        ctx.close()

        # Phone.
        ctx = browser.new_context(viewport=PHONE, device_scale_factor=2)
        page = ctx.new_page()
        watch(page, origin, errors, foreign)
        for name in ("check.html", ""):
            page.goto(base + name)
            ready(page)
            over = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            expect(over <= 0, f"phone {name or 'index'}: no horizontal scroll ({over}px over)")
        page.goto(base + "check.html")
        ready(page)
        page.locator(".ck__ex[data-listed='true']").first.click()
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'block'")
        over = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        expect(over <= 0, f"phone result: no horizontal scroll ({over}px over)")
        page.screenshot(path=str(shots / "check_listed_phone.png"), full_page=True)
        page.goto(base)
        ready(page)
        page.locator("#integrate").scroll_into_view_if_needed()
        page.screenshot(path=str(shots / "index_integrate_phone.png"), full_page=True)
        ctx.close()

        # Reduced motion: the arrival animation is off.
        ctx = browser.new_context(viewport=DESKTOP, reduced_motion="reduce")
        page = ctx.new_page()
        watch(page, origin, errors, foreign)
        page.goto(base + "check.html")
        ready(page)
        submit(page, CLEAN)
        page.wait_for_function("() => document.getElementById('ck-card').dataset.state === 'allow'")
        name = page.evaluate("() => getComputedStyle(document.querySelector('#ck-verdict')).animationName")
        expect(name == "none", f"reduced motion: no arrival animation ({name})")
        ctx.close()
        browser.close()

    expect(not errors, f"no console errors ({errors[:3]})")
    expect(not foreign, f"no request leaves the site ({foreign[:3]})")
    if failures:
        log.error("%d failure(s)", len(failures))
        return 1
    log.info("all checks passed")
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    raise SystemExit(main(sys.argv[1], Path(sys.argv[2])))
