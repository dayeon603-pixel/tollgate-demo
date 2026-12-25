#!/usr/bin/env python3
"""Writes tests/fixtures/wallet_proof/parity.json: what the research repo's Python verifier answers on the cases
that repo's cross-language parity test (tests/test_wallet_proof_js.py) runs against its verify.html.

Usage: python3 scripts/gen_wallet_parity.py <path to tollgate-walletproof checkout> [out.json]

The checkout's src/ is put on the import path and nothing else is read from it except the vector files, which
are already copied to tests/fixtures/wallet_proof/. tests/wallet.test.mjs then requires js/eth-sig.js and
js/wallet-core.js to give the same answers, error text included. Read only: the checkout is not changed.
"""
from __future__ import annotations

import json
import logging
import subprocess
import sys
from pathlib import Path

log = logging.getLogger("gen_wallet_parity")
HERE = Path(__file__).resolve().parent.parent
FIXTURES = HERE / "tests" / "fixtures" / "wallet_proof"
BLOCK_RATE = 136
CHALLENGE_FIELDS = {
    "workspace_id": "ws_0123456789abcdef",
    "workspace_name": "Demo workspace",
    "customer_reference": "DEMO-0001",
    "address": "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
    "chain": "ETH",
    "nonce": "00112233445566778899aabbccddeeff",
    "issued_at": "2026-12-05T10:00:00Z",
    "expires_at": "2026-12-05T10:15:00Z",
}


def main(repo: Path, out: Path) -> int:
    sys.path.insert(0, str(repo / "src"))
    from tollgate_verify import eth_sig  # noqa: PLC0415
    from tollgate_verify.keccak import keccak256  # noqa: PLC0415
    from tollgate_verify.wallet_proof import build_challenge_message  # noqa: PLC0415

    # Putting a path first is not the same as importing from it: an already-imported or installed
    # copy wins, and the fixture would then record that copy's answers under this repo's commit. The
    # sibling parity generators had exactly that hole until 2026-12-26, so check rather than assume.
    resolved = Path(eth_sig.__file__).resolve()
    src = (repo / "src").resolve()
    if src not in resolved.parents:
        log.error("tollgate_verify resolves to %s, not under %s; refusing to record it", resolved, src)
        return 1

    ethers = json.loads((FIXTURES / "personal_sign_ethers.json").read_text("utf-8"))["vectors"]
    public = json.loads((FIXTURES / "personal_sign_public.json").read_text("utf-8"))
    web3 = public["vectors"][0]
    good = ethers[0]
    sig = good["signature"]

    keccak_inputs = [b"", b"abc", bytes(range(BLOCK_RATE - 1)), bytes(range(BLOCK_RATE)), bytes(range(BLOCK_RATE + 1)), bytes(range(256)) * 4, b"\xff" * (2 * BLOCK_RATE)]
    recover = [{"message": v["message"], "signature": v["signature"]} for v in ethers]
    recover.append({"message": web3["message"], "signature": web3["signature"]})
    recover += [
        {"message": good["message"], "signature": s}
        for s in (
            sig[:-2], sig + "00", sig[:-2] + "02", sig[:-2] + "00", sig[:-2] + "01", sig[:-2] + "1b", "0x", "zz", "0x" + "g" * 130,
            sig[2:], "0x" + sig[2:] + "0", "0x" + "00" * 32 + sig[66:], sig[:66] + "00" * 32 + sig[-2:], sig[:66] + "ff" * 32 + sig[-2:],
            "0x" + "00" * 31 + "05" + sig[66:],
        )
    ]
    s_int = int(sig[66:130], 16)
    recover.append({"message": good["message"], "signature": sig[:66] + f"{eth_sig.N - s_int:064x}" + "1b"})
    x = next(x for x in range(2, 50) if pow((x**3 + 7) % eth_sig.P, (eth_sig.P - 1) // 2, eth_sig.P) != 1)
    recover.append({"message": "m", "signature": "0x" + f"{x:064x}" + f"{1:064x}" + "1b"})
    checksum = [v["address"] for v in ethers[:3]] + [a.lower() for a in public["eip55_checksum_examples"]["valid"]] + ["0x12", "nope"]

    def attempt(fn):  # noqa: ANN001, ANN202
        try:
            return {"ok": fn()}
        except eth_sig.SignatureError as exc:
            return {"error": str(exc)}

    cases = {
        "source": "tollgate_verify (research repo, branch feat/wallet-proof) run by scripts/gen_wallet_parity.py",
        "repo_head": subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip(),
        "keccak": [{"input_hex": i.hex(), "digest": keccak256(i).hex()} for i in keccak_inputs],
        "recover": [{**c, "expect": attempt(lambda c=c: eth_sig.recover_address(eth_sig.personal_message_hash(c["message"]), c["signature"]).address)} for c in recover],
        "checksum": [{"address": a, "expect": attempt(lambda a=a: eth_sig.checksum_address(a))} for a in checksum],
        "challenge": {"fields": CHALLENGE_FIELDS, "message": build_challenge_message(**CHALLENGE_FIELDS)},
    }
    out.write_text(json.dumps(cases, indent=1, ensure_ascii=True) + "\n", "utf-8")
    log.info("wrote %s: %d keccak, %d recover, %d checksum cases", out, len(cases["keccak"]), len(cases["recover"]), len(cases["checksum"]))
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    sys.exit(main(Path(sys.argv[1]).expanduser(), Path(sys.argv[2]) if len(sys.argv) > 2 else FIXTURES / "parity.json"))
