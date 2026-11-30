"""Lists Unicode pictograph, arrow and dingbat glyphs and HTML entities that draw them, in the site's own files.

Usage: python3 scripts/find_glyphs.py   (exit 1 when any is found)
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP = {"tests", "vendor", "data", "fixtures", "node_modules", ".git", "fonts", "__pycache__"}
SUFFIXES = {".html", ".js", ".mjs", ".css", ".svg"}
# Arrows, math arrows, dingbats, geometric shapes, misc symbols, emoji planes, guillemets, check and cross marks.
RANGES = [(0x2190, 0x21FF), (0x2300, 0x23FF), (0x25A0, 0x25FF), (0x2600, 0x27BF), (0x2900, 0x297F), (0x2B00, 0x2BFF), (0x1F000, 0x1FAFF), (0xAB, 0xAB), (0xBB, 0xBB), (0xFE0F, 0xFE0F)]
ENTITY = re.compile(r"&(laquo|raquo|larr|rarr|uarr|darr|check|cross|times|hearts|bull);")
ALLOWED_ENTITIES = {"times"}


def in_ranges(ch: str) -> bool:
    cp = ord(ch)
    return any(lo <= cp <= hi for lo, hi in RANGES)


def main() -> int:
    hits: list[str] = []
    for path in sorted(ROOT.rglob("*")):
        if path.suffix not in SUFFIXES or SKIP & set(path.relative_to(ROOT).parts):
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            glyphs = {ch for ch in line if in_ranges(ch)}
            entities = {m.group(0) for m in ENTITY.finditer(line) if m.group(1) not in ALLOWED_ENTITIES}
            if glyphs or entities:
                hits.append(f"{path.relative_to(ROOT)}:{number}: {''.join(sorted(glyphs))} {' '.join(sorted(entities))}".rstrip())
    for hit in hits:
        sys.stdout.write(hit + "\n")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
