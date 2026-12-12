"""Record what the Tollgate command line says about the sample bundle in data/layers_sample.

``tests/layers.test.mjs`` runs the same files through the verifier core this site ships and requires
the same exit code and the same report, line for line. The command line is the reference, so its
output is recorded here rather than written by hand.

Needs ``tollgate-verify`` (the Tollgate repository, ``pip install -e``). The demo itself does not.

Usage: python3 scripts/gen_layers_parity.py
"""

from __future__ import annotations

import json
import logging
import subprocess
import sys
import tempfile
from pathlib import Path

logger = logging.getLogger("gen_layers_parity")

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "data" / "layers_sample"
OUTPUT = ROOT / "tests" / "fixtures" / "layers_parity.json"
PINNED = ["pqKeys", "witnesses", "priorHead", "approvers"]


def cli(argv: list[str]) -> dict[str, object]:
    done = subprocess.run(
        [sys.executable, "-m", "tollgate_verify.cli", *argv], capture_output=True, text=True, check=False
    )
    return {"exit": done.returncode, "lines": done.stdout.splitlines()}


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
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
    OUTPUT.write_text(json.dumps(cases, indent=2) + "\n", encoding="utf-8")
    for name, case in cases.items():
        logger.info("%-22s exit %s", name, case["exit"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
