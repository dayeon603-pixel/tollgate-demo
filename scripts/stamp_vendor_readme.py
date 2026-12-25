"""Write the served files' real hashes and their source commit into ``js/vendor/README.md``.

The README tells a reader which Tollgate commit the vendored verifier came from and what to expect
from ``shasum -a 256``, and ``tests/layers.test.mjs`` reads the hashes back out of it. Those numbers
were maintained by hand, so a re-vendor that forgot this step left the README describing files that
are no longer there, which is worse than no README: a reader who checks the hash and finds a mismatch
cannot tell a stale note from a tampered file.

This reads the bytes that are actually on disk rather than being told what they should be, so the
README cannot claim a hash that nothing has. It rewrites only the generated block between the
``layers:begin`` and ``layers:end`` markers and leaves the hand-written sections alone.

Usage: python3 scripts/stamp_vendor_readme.py <tollgate commit>
"""

from __future__ import annotations

import hashlib
import logging
import re
import sys
from pathlib import Path

logger = logging.getLogger("stamp_vendor_readme")

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "js" / "vendor" / "README.md"
FILES = ("tollgate-noble.js", "tollgate-verify-core.js")
BEGIN = "<!-- layers:begin -->"
END = "<!-- layers:end -->"


def sha256(path: Path) -> str:
    """The hex sha256 of a file as it sits on disk.

    Args:
        path: the file to hash.

    Returns:
        64 lowercase hex digits.

    Raises:
        FileNotFoundError: if the file is missing, rather than stamping a hash for nothing.
    """
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(commit: str) -> int:
    """Rewrite the generated block with the current commit and hashes.

    Args:
        commit: the Tollgate commit the files were exported from.

    Returns:
        0 on success, 1 if the markers or a hash line are missing.
    """
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    text = README.read_text(encoding="utf-8")
    if BEGIN not in text or END not in text:
        logger.error("%s has no %s / %s block", README, BEGIN, END)
        return 1
    head, rest = text.split(BEGIN, 1)
    block, tail = rest.split(END, 1)

    before = dict(re.findall(r"`(tollgate-[a-z-]+\.js)` \| `([0-9a-f]{64})`", block))
    updated = block
    for name in FILES:
        digest = sha256(ROOT / "js" / "vendor" / name)
        pattern = re.compile(rf"(`{re.escape(name)}` \| `)[0-9a-f]{{64}}(`)")
        if not pattern.search(updated):
            logger.error("no hash row for %s in the generated block", name)
            return 1
        updated = pattern.sub(rf"\g<1>{digest}\g<2>", updated)
        was = before.get(name)
        logger.info("%s  %s  %s", name, digest[:16], "unchanged" if was == digest else f"was {was[:16] if was else '?'}")

    commits = re.findall(r"commit `([0-9a-f]{7,40})`", updated)
    updated = re.sub(r"(commit `)[0-9a-f]{7,40}(`)", rf"\g<1>{commit}\g<2>", updated)
    if not commits:
        logger.error("no `commit <sha>` reference in the generated block")
        return 1
    logger.info("commit %s  %s", commit, "unchanged" if commits[0] == commit else f"was {commits[0]}")

    README.write_text(head + BEGIN + updated + END + tail, encoding="utf-8")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        logger.error("usage: stamp_vendor_readme.py <tollgate commit>")
        sys.exit(2)
    sys.exit(main(sys.argv[1]))
