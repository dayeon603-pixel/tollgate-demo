"""Record the 30-second Tollgate demo workflow: dashboard, palette, screen an address, receipt inspector, evidence.

Usage: [TOLLGATE_CHROMIUM=<browser binary>] python3 workflow_video.py <base-url-ending-in-slash> <out-dir>
Writes <out-dir>/tollgate_workflow.webm and .mp4 (ffmpeg on PATH). No network beyond the base URL.
"""
import os, shutil, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

base, out = sys.argv[1], Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
SHELL = os.environ.get("TOLLGATE_CHROMIUM") or None  # optional path to a Chromium binary; default is Playwright's own

def pause(page, ms):
    page.wait_for_timeout(ms)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=SHELL)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, record_video_dir=str(out / "raw"), record_video_size={"width": 1440, "height": 900}, color_scheme="light")
    page = ctx.new_page()
    page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(base) else r.continue_())
    page.goto(base + "app.html#dashboard")
    page.evaluate("localStorage.setItem('tg-theme','light')")
    page.goto(base + "app.html#dashboard")
    pause(page, 3200)
    page.keyboard.press("Meta+k"); pause(page, 700)
    page.keyboard.type("Screen", delay=90); pause(page, 900)
    page.keyboard.press("Enter"); pause(page, 1800)
    page.locator(".screen__try button").first.click(); pause(page, 900)
    page.locator("#sc-amount").fill("12500"); pause(page, 600)
    page.locator("#sc-single button[type=submit]").click(); pause(page, 3000)
    page.keyboard.press("Meta+k"); pause(page, 600)
    page.keyboard.type("Receipt explorer", delay=70); pause(page, 700)
    page.keyboard.press("Enter"); pause(page, 1800)
    page.locator("#ws-view-explorer tbody tr").first.click(); pause(page, 2200)
    for name in ("Chain", "Seal"):
        tab = page.get_by_role("tab", name=name)
        if tab.count():
            tab.first.click(); pause(page, 1500)
    page.keyboard.press("Escape"); pause(page, 900)
    page.keyboard.press("Meta+k"); pause(page, 600)
    page.keyboard.type("Evidence", delay=80); pause(page, 700)
    page.keyboard.press("Enter"); pause(page, 2600)
    page.keyboard.press("Meta+k"); pause(page, 600)
    page.keyboard.type("Verify", delay=80); pause(page, 700)
    page.keyboard.press("Enter"); pause(page, 2600)
    ctx.close()
    browser.close()
webm = next((out / "raw").glob("*.webm"))
final = out / "tollgate_workflow.webm"
shutil.move(str(webm), final)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(final), "-t", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", str(out / "tollgate_workflow.mp4")], check=True)
print("wrote", out / "tollgate_workflow.mp4")
