"""Record what the Tollgate command line says about the sample bundle in data/layers_sample.

``tests/layers.test.mjs`` runs the same files through the verifier core this site ships and requires
the same exit code and the same report, line for line. The command line is the reference, so its
output is recorded here rather than written by hand.

The checkout to record is named on the command line and verified to be the one that runs, so a
fixture can never carry one Tollgate's authority and another's output; see ``scripts/tollgate_cli.py``.
Before 2026-12-26 this script took no argument and recorded whatever ``pip install -e`` last pointed at.

Usage: python3 scripts/gen_layers_parity.py <tollgate checkout> [extra checkout]
"""

from __future__ import annotations

import json
import logging
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tollgate_cli import Tollgate  # noqa: E402 - path set above

logger = logging.getLogger("gen_layers_parity")

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "data" / "layers_sample"
OUTPUT = ROOT / "tests" / "fixtures" / "layers_parity.json"
PINNED = ["pqKeys", "witnesses", "priorHead", "approvers"]


def main(checkout: Path, extra: Path | None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    tollgate = Tollgate(checkout, extra_paths=() if extra is None else (extra,))
    cli = tollgate.cli
    pins = json.loads((SAMPLE / "log_keys.json").read_text(encoding="utf-8"))
    f = {name: str(SAMPLE / name) for name in (p.name for p in SAMPLE.glob("*.json"))}
    signer = json.loads((SAMPLE / "bundle.json").read_text(encoding="utf-8"))["receipts"][0]["verdict"]["authorizer_id"]
    everything = [
        f["bundle.json"],
        "--rulebook", f["rulebook.json"],
        "--pq-signatures", f["pq_signatures.json"],
        "--pq-keys", f["pq_keys.json"],
        "--require-hybrid",
        "--transparency", f["transparency.json"],
        "--log-key", pins["log_key"],
        "--log-pq-key", pins["log_pq_key"],
        "--signer", signer,
        "--witnesses", f["witness_policy.json"],
        "--prior-head", f["prior_head.json"],
        "--approvers", f["approvers.json"],
        "--vault", f["vault.json"],
        "--require-sealed-pii",
    ]  # fmt: skip
    no_pins = [
        f["bundle.json"],
        "--pq-signatures", f["pq_signatures.json"],
        "--transparency", f["transparency.json"],
        "--approvers", f["approvers.json"],
        "--vault", f["vault.json"],
    ]  # fmt: skip
    cases: dict[str, dict[str, object]] = {
        "every pin and flag": cli(everything),
        "files without pins": cli(no_pins),
        "bundle alone": cli([f["bundle.json"]]),
        "bundle and rulebook": cli([f["bundle.json"], "--rulebook", f["rulebook.json"]]),
    }
    with tempfile.TemporaryDirectory() as tmp:
        doc = json.loads((SAMPLE / "bundle.json").read_text(encoding="utf-8"))
        doc["receipts"][1]["action"]["params"]["amount_usd"] += 1
        edited = Path(tmp) / "bundle.json"
        edited.write_text(json.dumps(doc, indent=2), encoding="utf-8")
        cases["one amount changed"] = cli([str(edited), *everything[1:]])
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)

    # Which build recorded this. Reconstructing it afterwards means hashing the core at every commit
    # until one matches, which is how the five-commit gap was finally pinned down on 2026-12-26; a
    # fixture that states it saves that work and makes a mismatch visible at a glance. Reserved key:
    # the tests that iterate cases skip it, as they already skip "label".
    for name, case in cases.items():
        logger.info("%-22s exit %s", name, case["exit"])
    cases["source"] = {"tollgate_commit": tollgate.commit(), "generated_by": Path(__file__).name}
    OUTPUT.write_text(json.dumps(cases, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    if not 2 <= len(sys.argv) <= 3:
        logger.error("usage: gen_layers_parity.py <tollgate checkout> [extra checkout]")
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None))
