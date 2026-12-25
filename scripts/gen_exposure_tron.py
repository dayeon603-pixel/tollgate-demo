"""Copy the real Tron exposure trace from the Tollgate repository and record what its command line says.

Writes ``data/exposure_tron/`` (the files the features page loads) and ``tests/fixtures/exposure_tron_parity.json``
(what ``tollgate-verify`` prints for the good evidence, for the evidence with one amount edited the way the
page's Tamper button does it, and for the receipt with no evidence). ``tests/exposure.test.mjs`` runs the same
files through the verifier core this site ships and requires the same exit code and report, line for line.
The command line is the reference, so its output is recorded here, not written by hand.

The trace is REAL: raw responses of a public Tron node, recorded by ``scripts/record_tron_trace.py`` in the
Tollgate repository (see ``PROVENANCE.md``). Nothing is edited on the way; ``SHA256SUMS`` lists each file.

The checkout is verified to be the one that actually runs, so a fixture cannot carry one Tollgate's
authority and another's output; see ``scripts/tollgate_cli.py``.

Usage: python3 scripts/gen_exposure_tron.py <tollgate checkout>
"""

from __future__ import annotations

import hashlib
import json
import logging
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tollgate_cli import Tollgate  # noqa: E402 - path set above

logger = logging.getLogger("gen_exposure_tron")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "exposure_tron"
PARITY = ROOT / "tests" / "fixtures" / "exposure_tron_parity.json"
COPIED = ("evidence.json", "bundle.json", "PROVENANCE.md")
TAMPER_DELTA_RAW = 1_000_000  # one USDT at 6 decimals, as the page's Tamper button adds


def make_cli(checkout: Path) -> Tollgate:
    """The pinned ``tollgate-verify`` for this checkout.

    Args:
        checkout: the Tollgate checkout to record.

    Returns:
        The verified runner; call ``.cli(argv)`` on it and ``.commit()`` for provenance.
    """
    return Tollgate(checkout)


def tampered(evidence: dict[str, object], tx_hash: str) -> dict[str, object]:
    """The evidence with one log's amount raised, in the body text only (the response's sha256 is left as recorded)."""
    copy = json.loads(json.dumps(evidence))
    for response in copy["responses"]:  # type: ignore[index]
        doc = json.loads(response["body"])
        for log in doc.get("result", []):
            if str(log["transactionHash"]).lower() == tx_hash:
                new = "0x" + f"{int(log['data'], 16) + TAMPER_DELTA_RAW:064x}"
                assert response["body"].count(log["data"]) == 1
                response["body"] = response["body"].replace(log["data"], new)
                return copy
    raise SystemExit("no recorded response holds that transaction")


def main(checkout: Path) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    tollgate = make_cli(checkout)
    cli = tollgate.cli
    source = checkout / "tests" / "fixtures" / "exposure_tron"
    DATA.mkdir(parents=True, exist_ok=True)
    for name in COPIED:
        shutil.copyfile(source / name, DATA / name)
    bundle = DATA / "bundle.json"
    evidence_path = DATA / "evidence.json"
    signer = json.loads(bundle.read_text(encoding="utf-8"))["receipts"][0]["verdict"]["authorizer_id"]
    good = cli([str(bundle), "--exposure", str(evidence_path), "--signer", signer])
    if good["exit"] != 0:
        raise SystemExit(f"the command line does not pass the copied trace: {good}")
    (DATA / "verify.txt").write_text("\n".join(good["lines"]) + "\n", encoding="utf-8")  # type: ignore[arg-type]
    sums = []
    for name in (*COPIED[:2], "verify.txt", "PROVENANCE.md"):
        digest = hashlib.sha256((DATA / name).read_bytes()).hexdigest()
        sums.append(f"{digest}  {name}")
    (DATA / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
    params = json.loads(bundle.read_text(encoding="utf-8"))["receipts"][0]["action"]["params"]
    first_tx = params["result"]["paths"][0]["transfers"][0]["tx_hash"]
    with tempfile.TemporaryDirectory() as tmp:
        edited = Path(tmp) / "evidence.json"
        edited.write_text(json.dumps(tampered(evidence, first_tx)), encoding="utf-8")
        edit = cli([str(bundle), "--exposure", str(edited), "--signer", signer])
    out = {
        "good evidence": good,
        "one amount edited": edit,
        "no evidence": cli([str(bundle), "--signer", signer]),
        "tx_hash_edited": first_tx,
    }
    for name, value in out.items():
        if isinstance(value, dict):
            logger.info("%-20s exit %s", name, value["exit"])
    # Which build recorded this; see the note in gen_layers_parity.py. Reserved key, added after the
    # loop above so it is never mistaken for a case.
    out["source"] = {"tollgate_commit": tollgate.commit(), "generated_by": Path(__file__).name}
    PARITY.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: gen_exposure_tron.py <tollgate checkout>")
    sys.exit(main(Path(sys.argv[1])))
