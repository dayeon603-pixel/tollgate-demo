# Vendored third-party code

Files here are copied byte for byte from their published release. They are served from this site's own
origin; nothing is loaded from a CDN at runtime (the pages' Content Security Policy is self-only).

## Apache ECharts 5.6.0

| | |
|---|---|
| File | `echarts.min.js` (full UMD build, sets `globalThis.echarts`) |
| Version | 5.6.0 |
| Source | https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js |
| SHA-256 | `bf4a223524e40b77c304bec67e1222cf551f14880cf42c69dc046558e11c07b1` |
| Size | 1,034,102 bytes |
| Downloaded | 2026-11-10 |
| License | Apache License 2.0, full text in `ECHARTS-LICENSE.txt` (from https://cdn.jsdelivr.net/npm/echarts@5.6.0/LICENSE, SHA-256 `634293835b43a6dd2094fa39182a3d9a6b9ca43b7fdb9ac354e8037af2a3093a`) |
| Notice | `ECHARTS-NOTICE.txt` (from https://cdn.jsdelivr.net/npm/echarts@5.6.0/NOTICE, SHA-256 `fa99ac3af859d0e13166906dc53a73ad34a08898da7e8ae83407275496e9e30c`) |

Apache ECharts, Copyright 2017-2024 The Apache Software Foundation. This product includes software
developed at The Apache Software Foundation (https://www.apache.org/). The ECharts bundle includes
ZRender (BSD-3-Clause, https://github.com/ecomfe/zrender/blob/master/LICENSE.txt).

To check the file: `shasum -a 256 js/vendor/echarts.min.js`.

It is loaded by `app.html` with a plain `<script defer>` before the app module, and used only through
`js/ws/echart.js`.

<!-- layers:begin -->
## Tollgate verifier core and its crypto (generated, do not edit)

Exported from the Tollgate repository (`scripts/export_to_demo.py`, commit `196e96d`) so that this site
and `verify.html` run the same checks as the `tollgate-verify` command line. Used by
`js/layers-ui.js` and, for the Tron trace, by `js/exposure-ui.js` (loaded when that trace is first chosen). Both files are ES modules and make no network call.

| File | SHA-256 | What it is |
|---|---|---|
| `tollgate-noble.js` | `40a6b00c2f98ef7b8f7bed69b4f5d2a4e2610643255cdf2810e535f29f96a0dc` | Ed25519 verify, ML-DSA-65 verify and SHA-256 from `@noble/curves` 2.4.0, `@noble/post-quantum` 0.7.1 and `@noble/hashes` 2.4.0 (MIT, Paul Miller), bundled by esbuild 0.28.2; sets `globalThis.__tollgateNoble` |
| `tollgate-verify-core.js` | `4fd4b0dfe966f883c7376dcaa57c6b18db99385b2d7d0ccedd63ccf36a5d7928` | the verifier: admission, canonical JSON, every check, the exposure re-derivation on Ethereum and Tron, the report; exports `run`, `checkReceiptParams` and `rederive` |

The package versions, their npm integrity hashes and the build steps are in `web/vendor/README.md` of the
Tollgate repository. The post-quantum code is not written here or there: ML-DSA-65 is the audited library's.
`tests/layers.test.mjs` runs the sample bundle through these files and requires the command line's exit code
and report; the Tollgate repository's `tests/test_verify_html_parity.py` does the same over its all-layers, layers-off, tamper, clearance, wallet-proof and fuzz cases.
To check the files: `shasum -a 256 js/vendor/tollgate-noble.js js/vendor/tollgate-verify-core.js`.

To update them, run `scripts/revendor.sh <tollgate checkout>` rather than exporting by hand: the core,
the recorded parity fixtures and the commit and hashes above have to move together, and on 2026-12-26
this site was found serving a core five commits behind with this note still claiming they could not
drift. The script does all three from one checkout, which it verifies is the one that actually runs,
and the Tollgate repository's `tests/test_export_to_demo.py` fails if the served files stop matching
their sources.
<!-- layers:end -->
