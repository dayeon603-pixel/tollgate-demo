"""Generates the product screens shown in device frames on the product page (img/screens/*.webp).

Usage: python3 scripts/showcase_screens.py <served-base-url-ending-in-slash>

Every screen is a screenshot of the real workspace (app.html) on its seeded demo data, light theme,
taken by Playwright at 1440x900 (2x) for the laptop frame and 390x844 (3x) for the phone frame. The
Live chain answers from the recorded mainnet data in tests/fixtures, so no third-party node is
contacted. PNGs are converted to WebP with cwebp. Rerun after any change to the workspace look.
"""
from __future__ import annotations

import logging
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests"))
import rpc_fixture  # noqa: E402
from playwright.sync_api import Page, sync_playwright  # noqa: E402

log = logging.getLogger("screens")
OUT = ROOT / "img" / "screens"
DESKTOP = {"width": 1440, "height": 900}
PHONE = {"width": 390, "height": 844}
SETTLE_MS = 1800
WEBP_QUALITY = "80"
SETTINGS_KEY = "tollgate-demo-settings-v1"
INIT = (
    f"localStorage.setItem('{SETTINGS_KEY}', JSON.stringify({{theme: 'light'}}));"
    "document.documentElement.dataset.motion = 'off';"
)


def ready(page: Page, base: str, route: str) -> None:
    """Opens one workspace route and waits for its first card to render."""
    page.goto(f"{base}app.html#{route}")
    page.wait_for_selector(f"#ws-view-{route} .card, #ws-view-{route} .banner, #ws-view-{route} .rec", timeout=15000)
    page.wait_for_timeout(SETTLE_MS)


def desktop_shots(page: Page, base: str, tmp: Path) -> list[Path]:
    """Dashboard, screening result, receipt inspector, alert with a pending approval, live chain, evidence."""
    shots: list[Path] = []

    def save(name: str) -> None:
        path = tmp / f"{name}.png"
        page.screenshot(path=str(path))
        shots.append(path)
        log.info("saved %s", name)

    ready(page, base, "dashboard")
    save("dashboard")

    ready(page, base, "screening")
    page.locator("#sc-single .screen__try button").click()
    page.fill("#sc-amount", "1000")
    page.locator("#sc-single form button[type=submit]").click()
    page.wait_for_selector("#sc-single .screen__detail")
    page.wait_for_timeout(SETTLE_MS)
    save("screening")

    ready(page, base, "explorer")
    page.locator("#ws-view-explorer button.rowlink").first.click()
    page.wait_for_selector("#ws-drawer[open] .receipt")
    page.wait_for_timeout(SETTLE_MS)
    save("receipt")
    page.keyboard.press("Escape")

    ready(page, base, "alerts")
    page.locator("tr.grid__row", has_text="approval pending").first.locator("button.rowlink").click()
    page.wait_for_selector("#ws-drawer[open] .case")
    pending = page.locator("#ws-drawer .pending")
    if pending.count():
        pending.first.scroll_into_view_if_needed()
    page.wait_for_timeout(SETTLE_MS)
    save("alert")
    page.keyboard.press("Escape")

    ready(page, base, "chain")
    save("chain")

    ready(page, base, "evidence")
    save("evidence")
    return shots


def phone_shots(page: Page, base: str, tmp: Path) -> list[Path]:
    """The sample chain verified in the browser, on a phone."""
    page.goto(f"{base}app.html#receipts")
    page.wait_for_function("() => !document.getElementById('tg-verify').disabled", timeout=15000)
    page.click("#tg-verify")
    page.wait_for_timeout(SETTLE_MS)
    path = tmp / "verify-phone.png"
    page.screenshot(path=str(path), full_page=False)
    log.info("saved verify-phone")
    return [path]


def to_webp(png: Path) -> Path:
    """Converts one PNG into img/screens/<name>.webp."""
    target = OUT / f"{png.stem}.webp"
    subprocess.run(["cwebp", "-quiet", "-q", WEBP_QUALITY, str(png), "-o", str(target)], check=True)
    return target


def main(base: str) -> int:
    if shutil.which("cwebp") is None:
        log.error("cwebp is not installed")
        return 2
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir, sync_playwright() as pw:
        tmp = Path(tmpdir)
        browser = rpc_fixture.patch(pw.chromium.launch())
        ctx = browser.new_context(viewport=DESKTOP, device_scale_factor=2)
        ctx.add_init_script(INIT)
        pngs = desktop_shots(ctx.new_page(), base, tmp)
        ctx.close()
        ctx = browser.new_context(viewport=PHONE, device_scale_factor=3, is_mobile=True, has_touch=True)
        ctx.add_init_script(INIT)
        pngs += phone_shots(ctx.new_page(), base, tmp)
        ctx.close()
        browser.close()
        for png in pngs:
            log.info("wrote %s", to_webp(png).relative_to(ROOT))
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if len(sys.argv) != 2:
        sys.exit("usage: showcase_screens.py <base-url/>")
    sys.exit(main(sys.argv[1]))
