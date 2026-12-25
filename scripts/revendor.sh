#!/usr/bin/env bash
# Re-vendor the Tollgate verifier core into this site, and keep everything that depends on it in step.
#
# The site ships a copy of the verifier so that a visitor runs the same checks as the tollgate-verify
# command line. Three things have to move together or the copy is worse than no copy, because the page
# claims a parity it no longer has:
#
#   1. js/vendor/tollgate-verify-core.js   the core itself, generated from the Tollgate sources
#   2. tests/fixtures/*_parity.json        the command line's recorded output, the reference the core is
#                                         compared against
#   3. js/vendor/README.md                 the commit and the sha256 of what is actually served
#
# Doing them by hand is how the site came to run a core five commits behind on 2026-12-26, with a README
# that said drift was impossible. This script does all three from one named checkout and stops at the
# first failure, so a half-applied re-vendor is never committed.
#
# It does not publish. Commit and push separately, and only once the node tests are green.
#
# Usage: scripts/revendor.sh <tollgate checkout> [extra checkout]

set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: scripts/revendor.sh <tollgate checkout> [extra checkout]" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOLLGATE="$(cd "$1" && pwd)"
EXTRA="${2:-}"
if [ -n "$EXTRA" ]; then EXTRA="$(cd "$EXTRA" && pwd)"; fi

EXPORT="$TOLLGATE/scripts/export_to_demo.py"
if [ ! -f "$EXPORT" ]; then
  echo "revendor: $EXPORT not found; is $TOLLGATE a Tollgate checkout?" >&2
  exit 2
fi

COMMIT="$(git -C "$TOLLGATE" rev-parse --short HEAD)"
BRANCH="$(git -C "$TOLLGATE" rev-parse --abbrev-ref HEAD)"
DIRTY=""
if ! git -C "$TOLLGATE" diff --quiet || ! git -C "$TOLLGATE" diff --cached --quiet; then DIRTY=" (uncommitted changes)"; fi

echo "revendor: from $TOLLGATE at $COMMIT on $BRANCH$DIRTY"
if [ -n "$DIRTY" ]; then
  echo "revendor: refusing: commit the Tollgate side first, or the README will name a commit that does" >&2
  echo "          not contain what was exported." >&2
  exit 1
fi

# PYTHONPATH is set for the export script's benefit; the generators verify the pin themselves.
if [ -n "$EXTRA" ]; then
  export PYTHONPATH="$TOLLGATE/src:$EXTRA/src${PYTHONPATH:+:$PYTHONPATH}"
else
  export PYTHONPATH="$TOLLGATE/src${PYTHONPATH:+:$PYTHONPATH}"
fi

echo
echo "revendor: 1/3 exporting the verifier core"
python3 "$EXPORT" "$ROOT"

echo
echo "revendor: 2/3 regenerating the parity fixtures"
python3 "$ROOT/scripts/gen_layers_parity.py" "$TOLLGATE" ${EXTRA:+"$EXTRA"}
python3 "$ROOT/scripts/gen_request_id_parity.py" "$TOLLGATE"
python3 "$ROOT/scripts/gen_witness_rotation_parity.py" "$TOLLGATE"
python3 "$ROOT/scripts/gen_exposure_tron.py" "$TOLLGATE"

echo
echo "revendor: 3/3 recording the commit and hashes in js/vendor/README.md"
python3 "$ROOT/scripts/stamp_vendor_readme.py" "$COMMIT"

echo
echo "revendor: done. Now run the tests, and publish only if they are green:"
echo "    node --test tests/*.test.mjs"
