"""Takes the redesign screenshots: 1440x900 at 2x, light and dark.

Usage: python3 scripts/redesign_shots.py <base-url-ending-in-slash> <output-dir>

Screens: index, dashboard, screening, lists, explorer, evidence, alerts, plus the inspector open on a
receipt and the command palette open. The theme is stored in localStorage by the demo, so it is set
explicitly per run. The Live chain answers from the recorded mainnet data in tests/fixtures (the same
responder the browser suites use), so no third-party node is contacted.
"""
from __future__ import annotations

import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tests"))
import rpc_fixture  # noqa: E402
from playwright.sync_api import Page, sync_playwright  # noqa: E402

log = logging.getLogger("shots")
VIEWPORT = {"width": 1440, "height": 900}
SCALE = 2
SETTLE_MS = 1800
SETTINGS_KEY = "tollgate-demo-settings-v1"
PAGES = [("index", "index.html"), ("dashboard", "app.html#dashboard"), ("screening", "app.html#screening"), ("lists", "app.html#lists"),
         ("explorer", "app.html#explorer"), ("evidence", "app.html#evidence"), ("alerts", "app.html#alerts")]


def settle(page: Page) -> None:
    """Waits for the first paint animations (mark draw-in, route rise) to finish."""
    page.wait_for_timeout(SETTLE_MS)


def main(base: str, out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = rpc_fixture.patch(pw.chromium.launch())
        for theme in ("light", "dark"):
            ctx = browser.new_context(viewport=VIEWPORT, device_scale_factor=SCALE)
            ctx.add_init_script(f"localStorage.setItem('{SETTINGS_KEY}', JSON.stringify({{theme: '{theme}'}}))")
            page = ctx.new_page()
            for name, path in PAGES:
                page.goto(base + path)
                settle(page)
                page.screenshot(path=str(out / f"{name}_{theme}.png"))
                log.info("saved %s %s", name, theme)
            page.goto(base + "app.html#explorer")
            settle(page)
            page.locator("#ws-view-explorer button.rowlink").first.click()
            page.wait_for_selector("#ws-drawer[open] .receipt")
            settle(page)
            page.screenshot(path=str(out / f"inspector_{theme}.png"))
            page.keyboard.press("Escape")
            page.wait_for_function("() => !document.getElementById('ws-drawer').open")
            page.keyboard.press("Meta+k")
            page.wait_for_selector("#tg-palette[open]")
            page.keyboard.type("u5")
            settle(page)
            page.screenshot(path=str(out / f"palette_{theme}.png"))
            ctx.close()
        browser.close()
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if len(sys.argv) != 3:
        sys.exit("usage: redesign_shots.py <base-url/> <output-dir>")
    sys.exit(main(sys.argv[1], Path(sys.argv[2])))
