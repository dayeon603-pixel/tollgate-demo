"""Record what the Tollgate command line says about bundles whose receipts share a request id.

``tests/layers.test.mjs`` runs the same bundles through the verifier core this site ships and requires the
same exit code and report, line for line. The bundles are minted with the Tollgate repository's
``tests/receipt_kit.py`` (the published demo authorizer key, which authorizes nothing real): integrity is
honest, so a failure can only come from the request id.

Needs ``tollgate-verify`` installed from the Tollgate repository and that checkout's path.

Usage: python3 scripts/gen_request_id_parity.py <tollgate checkout>
"""

from __future__ import annotations

import json
import logging
import subprocess
import sys
import tempfile
from pathlib import Path

logger = logging.getLogger("gen_request_id_parity")

OUTPUT = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "request_id_parity.json"
CASES: dict[str, list[str | None]] = {
    "distinct request ids": ["a", "b", "c"],
    "one request id on two receipts": ["a", "a"],
    "a repeat after other receipts": ["a", None, "b", None, "a"],
    "ids that differ only in case": ["a", "A"],
}


def main(checkout: Path) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    sys.path.insert(0, str(checkout / "tests"))
    import receipt_kit  # noqa: PLC0415 - path set above

    out: dict[str, object] = {}
    for name, keys in CASES.items():
        specs = [
            (f"r{i}", "stablecoin_payment_screen", {"amount_usd": 1, "payment_id": f"p{i}"} | ({} if k is None else {"idempotency_key": k}))
            for i, k in enumerate(keys)
        ]
        bundle = {"list_snapshot": receipt_kit.SNAPSHOT, "rulebook_version": "TEST", "receipts": receipt_kit.chain(specs)}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bundle.json"
            path.write_text(json.dumps(bundle), encoding="utf-8")
            done = subprocess.run([sys.executable, "-m", "tollgate_verify.cli", str(path)], capture_output=True, text=True, check=False)
        out[name] = {"bundle": json.dumps(bundle), "exit": done.returncode, "lines": done.stdout.splitlines()}
        logger.info("%-34s exit %d", name, done.returncode)
    OUTPUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        logger.error("usage: gen_request_id_parity.py <tollgate checkout>")
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1])))
