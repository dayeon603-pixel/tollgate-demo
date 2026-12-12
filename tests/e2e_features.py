"""End-to-end check of features.html (indirect exposure and wallet ownership proof) in headless Chromium.

Usage: python3 tests/e2e_features.py <base-url-ending-in-slash> <screenshot-dir>
Covers: the exposure re-derivation on load, the Etherscan links, the tamper toggle and its failing checks, undo; the second, REAL Tron trace (Tronscan links, labels, tamper, switching back);
the wallet challenge text, signing with the public test key, verified and not verified (text edited after
signing, challenge expired), a wallet injected as window.ethereum (it signs with Hardhat account 1 through the
site's own signer), no wallet present, phone width, no console error, and that no request leaves the site's own
origin (the same CSP as the other pages).
"""
from __future__ import annotations

import os
import logging
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import Browser, Page, sync_playwright

log = logging.getLogger("e2e_features")
DESKTOP = {"width": 1440, "height": 900}
PHONE = {"width": 390, "height": 844}
TX1 = "0xf61a404f84dfa192b13bce84b765c52abeb4146d0d519892475037fbb418b365"
HARDHAT1_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
EXPIRY_SKEW_MS = 16 * 60 * 1000
failures: list[str] = []

WEBKIT_SELECT_CSP = "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy."

# A stand-in wallet. It decodes the hex message and signs it with the site's own signer, so the page is driven through
# window.ethereum exactly as a real wallet would drive it, with a key that is public. The import is made absolute
# because WebKit resolves a path in an injected script against its own inspector origin, which CSP then refuses.
WALLET_STUB = """
(() => {
  const KEY = '%s';
  window.__walletCalls = [];
  window.ethereum = {
    request: async ({ method, params }) => {
      window.__walletCalls.push(method);
      const sig = await import(location.origin + '/js/eth-sig.js');
      if (method === 'eth_requestAccounts') return [sig.addressOfKey(KEY).toLowerCase()];
      if (method === 'personal_sign') {
        const text = new TextDecoder().decode(sig.hexToBytes(params[0]));
        return sig.signPersonal(text, KEY);
      }
      throw Object.assign(new Error('unsupported'), { code: 4200 });
    },
  };
})();
""" % HARDHAT1_KEY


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
    page.wait_for_selector("#fx-card[data-ready='true']", timeout=10000)
    page.wait_for_selector("#wp-card[data-ready='true']", timeout=10000)


def fails(page: Page, list_id: str) -> int:
    return page.locator(f"#{list_id} li[data-ok='false']").count()


def passes(page: Page, list_id: str) -> int:
    return page.locator(f"#{list_id} li[data-ok='true']").count()


def exposure(page: Page, shots: Path) -> None:
    expect(page.inner_text("#fx-verdict") == "Exposed: 2 hops to a listed address", "exposure: re-derived verdict on load")
    expect(passes(page, "fx-checks") == 5 and fails(page, "fx-checks") == 0, "exposure: five checks, all pass")
    nodes = page.locator("#fx-path .fx__node")
    expect(nodes.count() == 3, "exposure: three addresses on the path")
    expect("GARANTEX EUROPE OU" in nodes.nth(0).inner_text() and "0x7ff9" in nodes.nth(0).inner_text() and "e3d9" in nodes.nth(0).inner_text(), "exposure: listed address and its OFAC name")
    expect("0x71191c" in nodes.nth(1).inner_text() and "no label" in nodes.nth(1).inner_text().lower(), "exposure: middle address has no label")
    hops = page.inner_text("#fx-path")
    expect("358,003 USDT" in hops and "10,490 USDT" in hops, "exposure: both amounts shown")
    links = page.locator("#fx-path a.fx__tx")
    expect(links.count() == 2 and links.nth(0).get_attribute("href") == f"https://etherscan.io/tx/{TX1}", "exposure: Etherscan link for hop 1")
    expect(all((links.nth(i).get_attribute("rel") or "") == "noopener noreferrer" and links.nth(i).get_attribute("target") == "_blank" for i in range(2)), "exposure: new-tab links carry rel")
    expect(page.locator("#fx-files li").count() == 5, "exposure: five recorded files listed")
    expect(page.locator("#fx-files .chip--block").count() == 0, "exposure: every file sha256 matches its listed value")
    page.screenshot(path=str(shots / "exposure_good_desktop.png"), full_page=False)
    page.click("#fx-tamper")
    page.wait_for_function("() => document.getElementById('fx-card').dataset.state === 'fail'")
    expect(page.inner_text("#fx-verdict") == "Does not re-derive", "tamper: verdict fails")
    expect(fails(page, "fx-checks") == 3, "tamper: digest, logs and result fail (3 checks)")
    expect(page.get_attribute("#fx-tamper", "aria-pressed") == "true", "tamper: toggle is pressed")
    expect("358,003 USDT now reads 358,004 USDT" in page.inner_text("#fx-edit"), "tamper: the edit is stated")
    expect("No path re-derives" in page.inner_text("#fx-path"), "tamper: no path re-derives")
    page.screenshot(path=str(shots / "exposure_tampered_desktop.png"), full_page=False)
    page.click("#fx-tamper")
    page.wait_for_function("() => document.getElementById('fx-card').dataset.state === 'pass'")
    expect(passes(page, "fx-checks") == 5 and page.locator("#fx-edit").is_hidden(), "tamper: undo restores five passes")


TRON_TX1 = "0xa0c2819b8e44d7092b0cba777d306803a772713d2facba2dca765dc5c6b6115a"


def exposure_tron(page: Page, shots: Path) -> None:
    """The second recorded trace: REAL Tron data, re-derived with the verifier core exported from the Tollgate repository."""
    expect(page.get_attribute("#fx-s-eth", "aria-pressed") == "true" and page.get_attribute("#fx-s-trx", "aria-pressed") == "false", "tron: Ethereum is the default sample")
    expect(page.is_hidden("#fx-facts-trx") and page.is_visible("#fx-facts-eth"), "tron: only the Ethereum facts show by default")
    page.click("#fx-s-trx")
    page.wait_for_function("() => document.getElementById('fx-card').dataset.ready === 'true' && document.getElementById('fx-f-address').textContent.startsWith('TQt8LF')")
    expect(page.inner_text("#fx-verdict") == "Exposed: 2 hops to a listed address", "tron: re-derived verdict")
    expect(passes(page, "fx-checks") == 5 and fails(page, "fx-checks") == 0, "tron: five checks, all pass")
    nodes = page.locator("#fx-path .fx__node")
    expect(nodes.count() == 3, "tron: three addresses on the path")
    expect("XINBI GUARANTEE" in nodes.nth(0).inner_text() and "TBKpozur" in nodes.nth(0).inner_text(), "tron: listed address and its OFAC name")
    expect("TDRgd2" in nodes.nth(1).inner_text() and "no label" in nodes.nth(1).inner_text().lower(), "tron: middle address has no label")
    hops = page.inner_text("#fx-path")
    expect("7,273 USDT" in hops and "10,000 USDT" in hops, "tron: both amounts shown")
    links = page.locator("#fx-path a.fx__tx")
    expect(links.count() == 2 and links.nth(0).get_attribute("href") == f"https://tronscan.org/#/transaction/{TRON_TX1[2:]}", "tron: Tronscan link for hop 1 (hash without 0x)")
    expect(all((links.nth(i).get_attribute("rel") or "") == "noopener noreferrer" and links.nth(i).get_attribute("target") == "_blank" for i in range(2)), "tron: new-tab links carry rel")
    expect(page.locator("#fx-files li").count() == 4 and page.locator("#fx-files .chip--block").count() == 0, "tron: four recorded files, every sha256 matches its listed value")
    expect(page.is_visible("#fx-facts-trx") and page.is_hidden("#fx-facts-eth"), "tron: the Tron facts replace the Ethereum ones")
    expect("Real" in page.inner_text("#fx-facts-trx") and "cut short" in page.inner_text("#fx-facts-trx"), "tron: labelled real, and says the trace was cut")
    expect("2 of 13 senders were not followed" in page.inner_text("#fx-msg"), "tron: the result line names the cut")
    expect("REAL data" in (page.text_content("#fx-files-note") or ""), "tron: the files note says the data is real")
    expect("[PASS] exposure rcpt:tron-exposure-0 result: re-derived: exposed, 1 path(s), truncated=True" in (page.text_content("#fx-verify-txt") or ""), "tron: verify.txt is the command line's report")
    page.screenshot(path=str(shots / "exposure_tron_good_desktop.png"), full_page=False)
    page.click("#fx-tamper")
    page.wait_for_function("() => document.getElementById('fx-card').dataset.state === 'fail'")
    expect(page.inner_text("#fx-verdict") == "Does not re-derive" and fails(page, "fx-checks") == 3, "tron tamper: digest, logs and result fail")
    expect("7,273 USDT now reads 7,274 USDT" in page.inner_text("#fx-edit"), "tron tamper: the edit is stated")
    expect("No path re-derives" in page.inner_text("#fx-path"), "tron tamper: no path re-derives")
    page.screenshot(path=str(shots / "exposure_tron_tampered_desktop.png"), full_page=False)
    page.click("#fx-s-eth")
    page.wait_for_function("() => document.getElementById('fx-card').dataset.ready === 'true' && document.getElementById('fx-f-address').textContent.startsWith('0xa6bd')")
    expect(page.get_attribute("#fx-tamper", "aria-pressed") == "false" and page.locator("#fx-edit").is_hidden(), "tron: switching back clears the edit")
    expect(page.inner_text("#fx-verdict") == "Exposed: 2 hops to a listed address" and passes(page, "fx-checks") == 5, "tron: Ethereum again re-derives")
    expect(page.locator("#fx-files li").count() == 5, "tron: the Ethereum files are listed again")


def wallet(page: Page, shots: Path) -> None:
    message = page.inner_text("#wp-message")
    expect(message.startswith("Tollgate wallet ownership proof\nBy signing I confirm"), "wallet: challenge text starts with the template head")
    for line in ("workspace: Demo workspace", "customer reference: DEMO-0001", "chain: ETH", "address: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"):
        expect(line in message, f"wallet: challenge has '{line}'")
    expect(page.is_disabled("#wp-wallet"), "wallet: no wallet in this browser, so the wallet button is off")
    expect("No wallet found" in page.inner_text("#wp-wallet-note"), "wallet: says why")
    expect("Public test key" in page.inner_text(".wp__testlabel"), "wallet: the test key is labelled public")
    page.click("#wp-testkey")
    page.wait_for_function("() => document.getElementById('wp-card').dataset.state === 'pass'")
    expect(page.inner_text("#wp-verdict") == "Ownership verified", "wallet: test key signature verifies")
    expect(passes(page, "wp-checks") == 5, "wallet: five checks pass")
    expect(page.inner_text("#wp-f-screen") == "ALLOW: not on the list", "wallet: recovered address screens as not listed")
    expect(page.inner_text("#wp-f-recovered") == "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", "wallet: recovered address shown in EIP-55 form")
    page.screenshot(path=str(shots / "wallet_verified_desktop.png"), full_page=False)
    page.click("#wp-edit")
    page.wait_for_function("() => document.getElementById('wp-card').dataset.state === 'fail'")
    expect(page.inner_text("#wp-verdict") == "Ownership not verified" and fails(page, "wp-checks") >= 2, "wallet: a changed character is not verified")
    page.screenshot(path=str(shots / "wallet_not_verified_desktop.png"), full_page=False)
    page.click("#wp-again")
    page.wait_for_function("() => document.getElementById('wp-card').dataset.state === 'pass'")
    expect(page.inner_text("#wp-verdict") == "Ownership verified", "wallet: verify again on the real text passes")
    page.evaluate("(ms) => { const real = Date; const skew = ms; window.Date = class extends real { constructor(...a) { if (a.length) super(...a); else super(real.now() + skew); } static now() { return real.now() + skew; } }; }", EXPIRY_SKEW_MS)
    page.click("#wp-again")
    page.wait_for_function("() => document.getElementById('wp-card').dataset.state === 'fail'")
    expect("expired" in page.inner_text("#wp-checks"), "wallet: after 16 minutes the challenge has expired")
    page.reload()
    ready(page)
    nonce_a = page.inner_text("#wp-message")
    page.click("#wp-new")
    expect(page.inner_text("#wp-message") != nonce_a, "wallet: a new challenge has a new nonce")
    expect(page.inner_text("#wp-verdict") == "Not signed yet", "wallet: a new challenge is unsigned")


def injected_wallet(browser: Browser, base: str, origin: str, errors: list[str], foreign: list[str]) -> None:
    ctx = browser.new_context(viewport=DESKTOP)
    ctx.add_init_script(WALLET_STUB)
    page = ctx.new_page()
    watch(page, origin, errors, foreign)
    page.goto(base + "features.html")
    ready(page)
    expect(not page.is_disabled("#wp-wallet"), "injected wallet: the wallet button is on")
    page.click("#wp-wallet")
    page.wait_for_function("() => document.getElementById('wp-card').dataset.state === 'pass'")
    expect(page.inner_text("#wp-verdict") == "Ownership verified", "injected wallet: verifies")
    expect("0x70997970C51812dc3A010C7d01b50e0d17dc79C8" in page.inner_text("#wp-message"), "injected wallet: the challenge holds the wallet's address (Hardhat account 1)")
    expect(page.evaluate("() => window.__walletCalls.join(',')") == "eth_requestAccounts,personal_sign", "injected wallet: asked for the account and one personal_sign")
    expect("Your wallet" in page.inner_text("#wp-f-signer"), "injected wallet: signer labelled as the wallet")
    page.click("#wp-testkey")
    page.wait_for_function("() => document.getElementById('wp-f-signer').textContent.startsWith('Public test key')")
    expect("0xf39F" in page.inner_text("#wp-message"), "injected wallet: the test key button makes a new challenge for the test address")
    ctx.close()


def main(base: str, shots: Path) -> int:
    shots.mkdir(parents=True, exist_ok=True)
    origin = f"{urlparse(base).scheme}://{urlparse(base).netloc}"
    errors: list[str] = []
    foreign: list[str] = []
    with sync_playwright() as pw:
        browser = getattr(pw, os.environ.get("E2E_BROWSER", "chromium")).launch()
        ctx = browser.new_context(viewport=DESKTOP)
        page = ctx.new_page()
        watch(page, origin, errors, foreign)
        page.goto(base + "features.html")
        ready(page)
        page.screenshot(path=str(shots / "features_full_desktop.png"), full_page=True)
        exposure(page, shots)
        exposure_tron(page, shots)
        wallet(page, shots)
        ctx.close()
        injected_wallet(browser, base, origin, errors, foreign)

        phone = browser.new_context(viewport=PHONE)
        mobile = phone.new_page()
        watch(mobile, origin, errors, foreign)
        mobile.goto(base + "features.html")
        ready(mobile)
        mobile.click("#wp-testkey")
        mobile.wait_for_function("() => document.getElementById('wp-card').dataset.state === 'pass'")
        expect(mobile.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"), "phone: no horizontal scroll")
        mobile.screenshot(path=str(shots / "features_full_phone.png"), full_page=True)
        phone.close()

        index = browser.new_page(viewport=DESKTOP)
        index.goto(base + "index.html")
        expect(index.locator(".nav__links a[href='features.html']").count() == 1, "index.html links to features.html")
        browser.close()
    # WebKit only: a native <select> trips style-src 'self' with its own UA styling; any other error still fails
    errors = [e for e in errors if not e.startswith(WEBKIT_SELECT_CSP)]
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
