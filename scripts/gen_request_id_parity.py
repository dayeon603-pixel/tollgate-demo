"""Record what the Tollgate command line says about bundles whose receipts share a request id.

``tests/layers.test.mjs`` runs the same bundles through the verifier core this site ships and requires the
same exit code and report, line for line. The bundles are minted with the Tollgate repository's
``tests/receipt_kit.py`` (the published demo authorizer key, which authorizes nothing real): integrity is
honest, so a failure can only come from the request id.

The checkout is verified to be the one that actually runs, so a fixture cannot carry one Tollgate's
authority and another's output; see ``scripts/tollgate_cli.py``. Before 2026-12-26 the path here only
located ``tests/receipt_kit.py`` while the verifier under test came from whatever was installed.

Usage: python3 scripts/gen_request_id_parity.py <tollgate checkout>
"""

from __future__ import annotations

import json
import logging
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tollgate_cli import Tollgate  # noqa: E402 - path set above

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
    tollgate = Tollgate(checkout)
    tollgate.tests_on_path()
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
            result = tollgate.cli([str(path)])
        out[name] = {"bundle": json.dumps(bundle), **result}
        logger.info("%-34s exit %s", name, result["exit"])

    # Which build recorded this. Reconstructing it afterwards means hashing the core at every commit
    # until one matches, which is how the five-commit gap was finally pinned down on 2026-12-26; a
    # fixture that states it saves that work and makes a mismatch visible at a glance. Reserved key:
    # the tests that iterate cases skip it, as they already skip "label".
    out["source"] = {"tollgate_commit": tollgate.commit(), "generated_by": Path(__file__).name}
    OUTPUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        logger.error("usage: gen_request_id_parity.py <tollgate checkout>")
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1])))
