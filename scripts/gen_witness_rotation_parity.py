"""Record what the Tollgate command line says about witness policies with ``rotations`` and ``revoked``.

``tests/layers.test.mjs`` runs the same bundle, transparency file and policies through the verifier core
this site ships and requires the same exit code and report, line for line. Everything here is SAMPLE data:
the keys are throwaway (generated on each run with ``tollgate_verify``'s own ``sign_rotation`` and the
Tollgate repository's ``tests/receipt_kit.py``, then discarded; only public keys and signatures are
recorded) and the receipts authorize nothing real.

The checkout is verified to be the one that actually runs, so a fixture cannot carry one Tollgate's
authority and another's output; see ``scripts/tollgate_cli.py``. Before 2026-12-26 the path here only
located ``tests/receipt_kit.py`` while the verifier under test came from whatever was installed.

Usage: python3 scripts/gen_witness_rotation_parity.py <tollgate checkout>
"""

from __future__ import annotations

import json
import logging
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tollgate_cli import Tollgate  # noqa: E402 - path set above
from typing import Any

logger = logging.getLogger("gen_witness_rotation_parity")

OUTPUT = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "witness_rotation_parity.json"
STAMP = "2026-12-09T00:00:00Z"
RECEIPTS = 3
# name -> (cosigning keys, (old, new) rotations, revoked keys, threshold)
CASES: dict[str, tuple[list[str], list[tuple[str, str]], list[str], int]] = {
    "no rotation": (["a", "b"], [], [], 2),
    "rotated slot counts the new key": (["a2", "b"], [("a", "a2")], [], 2),
    "the superseded key stops counting": (["a", "b"], [("a", "a2")], [], 2),
    "a chain of two": (["a3", "b"], [("a", "a2"), ("a2", "a3")], [], 2),
    "a revoked key never counts": (["a", "b"], [], ["a"], 2),
    "a rotation by a revoked key is not followed": (["a2", "b"], [("a", "a2")], ["a"], 2),
}


def main(checkout: Path) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    tollgate = Tollgate(checkout)
    tollgate.tests_on_path()
    sys.path.insert(0, str(checkout / "src"))
    import receipt_kit  # noqa: PLC0415 - path set above
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: PLC0415
    from cryptography.hazmat.primitives.asymmetric.mldsa import MLDSA65PrivateKey  # noqa: PLC0415

    from tollgate_verify.merkle import TransparencyLog  # noqa: PLC0415
    from tollgate_verify.verify import recomputed_hash  # noqa: PLC0415
    from tollgate_verify.witness import Witness, sign_rotation  # noqa: PLC0415

    log_key = Ed25519PrivateKey.generate()
    log_pub = log_key.public_key().public_bytes_raw().hex()
    receipts = receipt_kit.chain([(f"r{i}", "stablecoin_payment_screen", {"amount_usd": i}) for i in range(RECEIPTS)])
    bundle = receipt_kit.bundle_of(receipts)
    log = TransparencyLog("tollgate-demo-sample-rotation", log_key)
    for r in bundle.receipts:
        log.append(bytes.fromhex(recomputed_hash(r)))
    head = log.tree_head(STAMP)
    names = ("a", "b", "a2", "a3")
    eds = {n: Ed25519PrivateKey.generate() for n in names}
    pqs = {n: MLDSA65PrivateKey.generate() for n in names}
    ids = {n: eds[n].public_key().public_bytes_raw().hex() for n in names}
    pub = {n: pqs[n].public_key().public_bytes_raw().hex() for n in names}
    bundle_doc = {"list_snapshot": receipt_kit.SNAPSHOT, "rulebook_version": "TEST", "receipts": receipts}
    proofs = [
        {"receipt_hash": recomputed_hash(r), "proof": json.loads(log.inclusion_proof(i).model_dump_json())}
        for i, r in enumerate(bundle.receipts)
    ]

    out: dict[str, Any] = {"label": "Sample data. Throwaway keys, made up receipts; nothing here authorizes anything."}
    with tempfile.TemporaryDirectory() as tmp:
        for name, (cosigners, rotate, revoked, threshold) in CASES.items():
            cosigs = [json.loads(Witness(eds[n], log_pub, pqs[n]).cosign(head).model_dump_json()) for n in cosigners]
            records = [
                json.loads(sign_rotation(eds[o], ids[n], pub[n], STAMP, pqs[o]).model_dump_json()) for o, n in rotate
            ]
            policy: dict[str, Any] = {
                "threshold": threshold,
                "witnesses": [ids["a"], ids["b"]],
                "pq_keys": {ids["a"]: pub["a"], ids["b"]: pub["b"]},
                "hybrid": True,
            }
            if records:
                policy["rotations"] = records
            if revoked:
                policy["revoked"] = [ids[n] for n in revoked]
            transparency = {
                "format": "tollgate-transparency/1",
                "tree_head": json.loads(head.model_dump_json()),
                "cosignatures": cosigs,
                "proofs": proofs,
            }
            files = {"bundle.json": bundle_doc, "transparency.json": transparency, "witnesses.json": policy}
            for fname, content in files.items():
                (Path(tmp) / fname).write_text(json.dumps(content), encoding="utf-8")
            argv = [
                str(Path(tmp) / "bundle.json"),
                "--transparency", str(Path(tmp) / "transparency.json"),
                "--log-key", log_pub,
                "--witnesses", str(Path(tmp) / "witnesses.json"),
            ]  # fmt: skip
            result = tollgate.cli(argv)
            out[name] = {
                "bundle": json.dumps(bundle_doc),
                "transparency": json.dumps(transparency),
                "witnesses": json.dumps(policy),
                "logKey": log_pub,
                **result,
            }
            logger.info("%-46s exit %s", name, result["exit"])

    # Which build recorded this. Reconstructing it afterwards means hashing the core at every commit
    # until one matches, which is how the five-commit gap was finally pinned down on 2026-12-26; a
    # fixture that states it saves that work and makes a mismatch visible at a glance. Reserved key:
    # the tests that iterate cases skip it, as they already skip "label".
    out["source"] = {"tollgate_commit": tollgate.commit(), "generated_by": Path(__file__).name}
    OUTPUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        logger.error("usage: gen_witness_rotation_parity.py <tollgate checkout>")
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1])))
