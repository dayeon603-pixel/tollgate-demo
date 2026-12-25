"""Run the Tollgate command line from a named checkout, and prove that is the one that ran.

Every parity fixture in ``tests/fixtures`` records what ``tollgate-verify`` said, and
``tests/layers.test.mjs`` and ``tests/exposure_tron.test.mjs`` require the verifier core this site
ships to say the same thing. That comparison is only worth something if both halves come from the
same Tollgate. Nothing used to make them.

Three of the four generators took a checkout path, which looked like a pin and was not: the path was
used to import ``tests/receipt_kit.py`` while the verifier under test still came from whichever copy
``pip install -e`` had last pointed at. On 2026-12-26 that copy was a different checkout, eighteen
commits behind the core the site shipped. A fixture minted that way carries the authority of a
recorded command-line run and the contents of a different program, and nothing in the file says so.

``PYTHONPATH`` alone does not settle it either, because an installed package can win depending on how
the interpreter was started. So this module does not trust the environment it sets: it asks the
interpreter, under that exact environment, which ``tollgate_verify`` it would import, and refuses to
run if the answer is not the checkout that was asked for.

Usage from a generator::

    from tollgate_cli import Tollgate
    tg = Tollgate(checkout)          # raises if the checkout is not the one that would run
    done = tg.cli(["bundle.json", "--rulebook", "rulebook.json"])
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
from pathlib import Path

__all__ = ["Tollgate", "TollgateError"]

logger = logging.getLogger("tollgate_cli")


class TollgateError(RuntimeError):
    """The named checkout is not a Tollgate, or is not the one the interpreter would run."""


class Tollgate:
    """The Tollgate command line, pinned to one checkout and verified to be that one.

    Args:
        checkout: path to a ``tollgate`` checkout or worktree.
        extra_paths: further checkouts whose ``src`` goes on ``PYTHONPATH`` ahead of the
            environment's own, for packages the verifier imports from alongside itself.

    Raises:
        TollgateError: if the path holds no ``src/tollgate_verify``, or if a probe run under the
            pinned environment imports ``tollgate_verify`` from somewhere else.
    """

    def __init__(self, checkout: Path, extra_paths: tuple[Path, ...] = ()) -> None:
        self.checkout = Path(checkout).expanduser().resolve()
        self.src = self.checkout / "src"
        if not (self.src / "tollgate_verify" / "cli.py").is_file():
            raise TollgateError(f"{self.checkout} holds no src/tollgate_verify/cli.py")
        self.env = dict(os.environ)
        paths = [str(self.src), *(str(Path(p).expanduser().resolve() / "src") for p in extra_paths)]
        existing = self.env.get("PYTHONPATH", "")
        self.env["PYTHONPATH"] = os.pathsep.join([*paths, existing]) if existing else os.pathsep.join(paths)
        self._verify_pin()

    def _verify_pin(self) -> None:
        """Ask the interpreter which ``tollgate_verify`` it imports, and require it to be ours.

        Raises:
            TollgateError: if the import resolves outside this checkout.
        """
        probe = subprocess.run(
            [sys.executable, "-c", "import tollgate_verify; print(tollgate_verify.__file__)"],
            capture_output=True,
            text=True,
            env=self.env,
            check=False,
        )
        if probe.returncode != 0:
            raise TollgateError(f"cannot import tollgate_verify under the pinned environment: {probe.stderr.strip()}")
        resolved = Path(probe.stdout.strip()).resolve()
        if self.src not in resolved.parents:
            raise TollgateError(
                f"the pin did not take: tollgate_verify resolves to {resolved}, not under {self.src}. "
                f"An installed copy is winning over PYTHONPATH; recording a fixture now would attribute "
                f"that copy's output to {self.commit()}."
            )
        logger.info("tollgate-verify: %s (%s)", self.checkout, self.commit())

    def commit(self) -> str:
        """The checkout's short commit, or ``unknown`` outside git.

        Returns:
            The abbreviated commit, so a fixture or a README can name what produced it.
        """
        done = subprocess.run(
            ["git", "-C", str(self.checkout), "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            check=False,
        )
        return done.stdout.strip() if done.returncode == 0 else "unknown"

    def cli(self, argv: list[str]) -> dict[str, object]:
        """Run ``tollgate-verify`` with these arguments under the pinned checkout.

        A run that refused the arguments is not a result to record. The command line answers an
        unknown option with exit 2 and an empty stdout, which stores as ``{"exit": 2, "lines": []}``:
        indistinguishable, in the fixture, from a real refusal of a real input. A stale flag in a
        generator would then be frozen as the expected answer and the browser core held to it. This
        is not hypothetical - on 2026-12-25 an unrecognised ``--signer`` made 51 parity tests fail at
        once, and the cause took three wrong hypotheses to find because the exit code looked like a
        verdict. So an empty report with a non-zero exit raises instead of returning.

        Args:
            argv: arguments after the program name.

        Returns:
            ``{"exit": int, "lines": list[str]}`` - the shape every parity fixture stores.

        Raises:
            TollgateError: if the run produced no report and failed, which means the arguments were
                refused rather than judged.
        """
        done = subprocess.run(
            [sys.executable, "-m", "tollgate_verify.cli", *argv],
            capture_output=True,
            text=True,
            env=self.env,
            check=False,
        )
        lines = done.stdout.splitlines()
        if done.returncode != 0 and not lines:
            raise TollgateError(
                f"tollgate-verify exited {done.returncode} with no report, so there is nothing to "
                f"record: it refused the arguments rather than judging the input.\n"
                f"  argv:   {argv}\n"
                f"  stderr: {done.stderr.strip()[:500]}"
            )
        return {"exit": done.returncode, "lines": lines}

    def tests_on_path(self) -> None:
        """Put the checkout's ``tests`` directory on ``sys.path`` for ``receipt_kit`` and friends."""
        sys.path.insert(0, str(self.checkout / "tests"))
