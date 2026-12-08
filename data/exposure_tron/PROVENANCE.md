# exposure_tron fixture: REAL data

Label: REAL (not synthetic). Every response body in `evidence.json` is the raw text a public Tron full
node returned; nothing in it was edited, generated or filled in.

| Item | Value |
|---|---|
| Endpoint | `https://api.trongrid.io/jsonrpc` (TronGrid public JSON-RPC, no API key) |
| Methods | `eth_getLogs` (one call per node read), `eth_chainId` (once) |
| Fetched | 2026-12-08, 21:03 to 21:04 UTC (`meta.started_at`, `meta.finished_at`) |
| Chain | Tron mainnet, `eth_chainId` = `0x2b6653dc` |
| Token | USDT-TRC20, `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t` |
| Blocks | 73340000 to 73344998 (4999 blocks, inside the node's default 5000 block span) |
| Target | `TQt8LFxeZLSDSxTPkbugLu1X5uzVAkra8V`, incoming, 2 hops |
| List | OFAC SDN, published 10/21/2026, fetched 2026-10-27T00:39:48Z from `https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML`; digest `112dfd2697e20e56d62eaff71d86993856600bd1502dc1ff3ee65ddeed2efff7`; the 341 Tron addresses of that snapshot |
| Listed address on the path | `TBKpozurdWLrbKkxtDqkveeq1dSB8Axj3V`, entry id `OFAC-TRX-tbkpozurdw`, SDN uid 58361, name `XINBI GUARANTEE` |
| Receipt | one `exposure_trace` receipt signed with the published demo key (it authorizes nothing real) |

Recorded with `scripts/record_tron_trace.py`. Tests never touch the network.

What this shows: the recorded logs contain a transfer of 7273 USDT from the listed address to
`TDRgd2...` (block 73343843) and one of 10000 USDT from `TDRgd2...` to the target (block 73344675). The
amount reaching the target (7273 USDT) is the smaller transfer: the most that could have travelled the
path, not a measured share of anyone's funds. The result is `truncated`: `TDRgd2...` had 13 senders and
the fan-out cap of 10 kept 11 of them (the listed one is always kept, plus 10 others), so 2 were not followed.

What it does not show: that the node's answers are what the chain holds (one endpoint answered), or who
controls any address.
