"""Automated accessibility audit with axe-core on the workspace queue, the case drawer and docs.html.

    python3 tests/a11y_axe.py <served-url>/ [--browser chromium|webkit|firefox] [--json out.json]

axe-core is NOT part of this repository or the published site. Install it anywhere outside the tree:
    mkdir -p "$HOME/.cache/tollgate-axe" && cd "$HOME/.cache/tollgate-axe" && npm install axe-core@4 --save-exact
or point TOLLGATE_AXE at an axe.min.js. The script is injected through a context that bypasses the page's
CSP, only for this audit; the pages themselves are unchanged.

Exit 0: no serious or critical violation on any screen. Exit 1: at least one. Exit 2: axe not found.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

AXE_DEFAULT = Path.home() / ".cache/tollgate-axe/node_modules/axe-core/axe.min.js"
BLOCKING = ("serious", "critical")
TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]


def run_axe(page: Page, axe_src: str, label: str) -> list[dict[str, object]]:
    page.evaluate(axe_src)
    result = page.evaluate(
        "async (tags) => await axe.run(document, {runOnly: {type: 'tag', values: tags}})", TAGS
    )
    out = []
    for v in result["violations"]:
        out.append(
            {
                "screen": label,
                "id": v["id"],
                "impact": v["impact"],
                "help": v["help"],
                "nodes": [n["target"] for n in v["nodes"]][:6],
                "count": len(v["nodes"]),
            }
        )
    return out


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("--browser", default="chromium")
    ap.add_argument("--json")
    ap.add_argument("--theme", choices=["light", "dark"], default=None)
    args = ap.parse_args(argv)
    axe_path = Path(os.environ.get("TOLLGATE_AXE", str(AXE_DEFAULT)))
    if not axe_path.exists():
        sys.stderr.write(f"axe-core not found at {axe_path}; see the docstring\n")
        return 2
    axe_src = axe_path.read_text(encoding="utf-8")
    base = args.base.rstrip("/") + "/"
    found: list[dict[str, object]] = []
    with sync_playwright() as p:
        browser = getattr(p, args.browser).launch()
        # reduced motion: colour transitions would otherwise be measured half way, a false contrast failure
        ctx = browser.new_context(
            bypass_csp=True, viewport={"width": 1440, "height": 900}, reduced_motion="reduce"
        )
        page = ctx.new_page()
        page.goto(base + "app.html#alerts")
        page.wait_for_selector("#al-table tr[data-key]")
        found += run_axe(page, axe_src, "workspace: alert queue")
        page.locator("#al-table tr[data-key]").first.click()
        page.wait_for_selector("#case-next")
        found += run_axe(page, axe_src, "workspace: case drawer")
        page.goto(base + "docs.html")
        found += run_axe(page, axe_src, "docs.html")
        browser.close()
    for v in found:
        print(f"{v['impact']:9} {v['screen']:26} {v['id']} x{v['count']}: {v['help']} {v['nodes'][:2]}")
    if args.json:
        Path(args.json).write_text(json.dumps(found, indent=2), encoding="utf-8")
    blocking = [v for v in found if v["impact"] in BLOCKING]
    print(f"{len(found)} violation kinds, {len(blocking)} serious or critical")
    return 1 if blocking else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
