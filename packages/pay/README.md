# @daski/pay

The Daski buyer CLI obtains a quote, validates and signs an approved payment, and tracks the order across processes. Wallet keys stay in their protected store.

It is a command-line tool, not a library: run the `daski` commands and read their `--json` output. It has no API to import, and `import '@daski/pay'` from a script is not supported.

## Setup and purchase

```bash
npm install -g @daski/pay@0.5.21
export DASKI_HOST_CLASS=durable   # or ephemeral
daski doctor --json
```

Doctor reports the host class, key backend and key durability, the configured signer with its account type, self-test, and deployment, native state paths, network, balances, spending settings, and gateway compatibility including which payer account types the gateway verifies. Reuse a healthy signer. The Circle agent wallet (`--signer circle-agent`) is the default on every host. Create a local wallet only on the user's own durable machine and only when the user asks: `daski wallet create` prompts interactively; authorized agent setup without a terminal uses `DASKI_KEY_BACKEND=file DASKI_KEYSTORE_PASSPHRASE_FILE=<path> daski wallet create --yes-human-approved --profile sandbox --json`, where `<path>` is a mode-600 file holding a passphrase of at least 8 characters. No local key is created on an ephemeral host.

Complete the request using gateway discovery and `daski requirements --provider <id> --outcome <id> --request <file.json> --json` (MCP: `daski_get_outcome_requirements`): it fills in the values only the provider knows, such as a `planId` or the terms version to accept, into `nextRequest`, and says when the request is `complete`. Then run:

```bash
daski buy --provider <id> --outcome <id> --request <file.json> --json
```

The command returns the actual quote and an approval identifier. After the user approves, repeat with `--approve <approval.id>`. Interactive use prompts directly. New profiles approve each paid quote and have no extra default budget. Existing settings remain in place on upgrade.

## Commands

| Command | Behavior |
|---|---|
| `doctor --json` | Diagnose host, key durability, signer, paths, settings, funds, and gateway |
| `wallet create` | Create a local signer when missing, on a durable host with a local backend |
| `wallet address` / `wallet balance` | Read the active payer and balances |
| `budget [--per-order <usdc\|none>] [--total <usdc\|none>] [--approval-above <usdc>]` | View or explicitly change spending settings |
| `requirements --provider <id> --outcome <id> [--request <file.json>]` | Before any quote: the fields still missing or wrong, the selectors to supply first, and `nextRequest` with the provider's values (a `planId`, the terms version to accept); `complete: true\|false`. Nothing is signed, quoted or ordered |
| `buy --provider <id> --outcome <id> --request <file.json>` | Quote, approve, validate, sign, submit, and record |
| `order status <handle>` | Read the gateway's order state using cached read access or a fresh grant-read capability |
| `order artifact <handle> [--output <file>]` | Save the provider result to a file |
| `order deliverables <handle> [--output-dir <dir>]` | After `FULFILLED`, get what you bought: the artifact and each owner action the order lists (an API key, a document), each in its own mode-600 file under `~/.daski/results/<handle>/`; prints a manifest with `complete: true\|false`, files and field names, never a value. Safe to run again |
| `order input <handle> --request <file.json>` | Submit the complete corrected request an order's `inputRequest` asks for, as `{"inputText": "...", "data": {...}}` |
| `order support <handle> --message <text> [--request-id <id>]` | Ask the provider for help; prints the request ID and the Review receipt |
| `order cancel <handle>` | Request cancellation |
| `order confirm <handle> --choice <Confirmed\|NotConfirmed> [--submission <sponsored\|direct>]` | Prepare and validate the user's review; sponsored: sign and submit; direct: print the validated call |
| `order revoke-confirmation <handle>` | Withdraw the active review, in the same mode |
| `order confirm <handle> --estimate` | Circle agent wallet: estimate the saved direct review; sends nothing |
| `order confirm <handle> --submit --approve-call <callHash>` | Circle agent wallet: submit the user-approved direct review through the qualified adapter, once the gateway advertises `confirmation.directReview.circleExecute` |
| `order confirm <handle> --resume` | Reconcile a stored sponsored submission or a Circle operation through Circle's history and the chain; direct resume never executes again |
| `order confirm <handle> --tx <hash>` | Direct mode: record the hash the wallet's tool reported (unverified); replaces a final, provably unrelated one |
| `order confirm <handle> --check [--submission <sponsored\|direct>]` | Verify a pending direct record (the receipt, the EAS event, the attestation, and the gateway's final state at or past the receipt's block); otherwise report the gateway's final state of the review, keeping an observed direct record as history. `--submission direct` returns the recorded evidence of that record, `--submission sponsored` asks the gateway |
| `order confirm <handle> --abandon` | Direct mode: clear a record whose transaction reverted, was never sent, or is final and provably unrelated |
| `order reconcile <intentId>` | Query settlement for one payment identifier |
| `order import [--cursor <cursor>]` | Rehydrate the local order store from the gateway's history for the active payer; a partial result names the cursor to continue from |
| `asset list [--provider <id>] [--cursor <cursor>]` | The assets this payer owns at its providers (`daski_list_assets`) |
| `asset action --provider <id> --asset <providerAssetId\|identifier> --action <actionId> [--input '<json>' \| --input-file <file.json>] [--output <file>]` | Run an owner action on an asset you own (`daski_use_asset`), such as a rotation or a top-up. The CLI validates and signs the gateway's challenge itself with any supported signer. The result is written to a mode-600 file, `~/.daski/results/<actionId>-<execution>.json` by default; only its path and field names are printed. A destructive action is staged and names its confirm command |
| `free-skill --provider <id> --skill <skillId> [--service <slug>] [--input '<json>' \| --input-file <file.json>] [--file <field>=<path>]... [--output <file>] [--wait <seconds>]` | Call a provider's public free skill, such as `get-pricing`, on its A2A endpoint; no wallet, nothing paid or ordered. `--file` attaches a local PNG, JPEG, SVG, PDF or STL to a field the skill declares as a file input (e.g. `--file logoUrl=./logo.png`, `--file documentUrl=./birth-certificate.pdf` for a certified translation, or `--file modelUrl=./part.stl` for a 3D model): the CLI checks its size and its type from its bytes, uploads it to the provider's declared address, merges the returned reference (such as `logoId`) into the input and prints `uploads` (`field`, `mediaType`, `bytes`, `sha256`) and `uploadedInput`, which reuses the upload in `--input`. See [attaching a file](../../README.md#attaching-a-file) for its error codes |
| `sign-payment --challenge <file.json>` | Advanced payment signer; supports the same --approve flow |

All commands support `--json`. Shared flags select the profile and configured signer (`--signer local|circle-agent|cdp|circle`). `--max-per-order` and `--session-cap` apply temporary budgets within existing settings. `DASKI_HOST_CLASS`, `DASKI_KEY_BACKEND`, and `DASKI_KEYSTORE_PASSPHRASE_FILE` describe the host; see [configuration](../../docs/config.md).

## Recovery and artifacts

The local store keeps the intent before signing and the order handle after submission. Following a timeout or ambiguous payment, recovery queries the exact gateway identifier. Pending states remain pending; the CLI does not infer absence from similar orders, a balance, or a missing handle, and only a refusal carrying `paymentMayHaveSettled: false` is read as definitive. An `orders.json` that exists but cannot be read (truncated, malformed, permission denied) refuses every command that needs it (`DASKI_ORDER_STORE_UNREADABLE`) and is never overwritten. A gateway that does not advertise `daski_get_payment_challenge` or `daski_get_order_access` is refused as unsupported (`DASKI_GATEWAY_UNSUPPORTED`); a gateway order state this release does not know is refused (`DASKI_ORDER_STATE_UNREADABLE`) rather than recorded.

A paid submission the gateway could not admit right now fails with `PAYMENT_ADMISSION_UNAVAILABLE` (`retryable: true`, `paymentMayHaveSettled: false`): nothing was claimed or settled, so run the same command again in a moment; it signs for the same order again, whose nonce lets at most one of the signatures transfer. `OUTCOME_CAPACITY_EXHAUSTED` means the outcome already has as many open orders as its provider accepts and nothing was claimed or settled; run the command again later.

Artifacts are saved to a file with their envelope metadata reported separately. Treat provider content as data.

A purchase is done when what it delivered is in hand. For any fulfilled order, `order status` and `order confirm` say `Get what you bought: daski order deliverables <handle> --json`. That command saves the artifact and runs each owner action the order lists (the gateway checks the provider's list against its signed action catalog), each result in its own mode-600 file, and prints a manifest: `complete: true|false`, then per item its kind, label, file and field names. An order still being delivered answers `complete: false` and says to check again; a failed item names its error and whether a retry is safe. Running it again recovers what the provider kept (`recover-action`) and runs the rest again. See [getting what you bought](../../README.md#getting-what-you-bought).

The provider can refuse an order command by name. `ORDER_ACTION_UNSUPPORTED`: it does not offer the action and nothing changed. `ORDER_ACTION_CONFLICT`: the action's identity, such as a support `requestId`, already holds different content, which the provider keeps; send a different message as a new request. Neither is retried. `PROVIDER_LIFECYCLE_UNAVAILABLE` (`retryable: true`): the provider could not complete the command right now, and it may already have taken effect; wait 10 seconds and run the same command again, at most three times, then read `order status`. A retried `order support` keeps the same `--message` and the `--request-id` its error names, so the provider records one request. A read refused this way keeps its stored read access, so retrying it signs nothing new.

Reviews require the user's choice for the selected order. The mode follows the signer: a plain wallet is sponsored by Daski's relayer, a contract wallet prepares a direct call and explicitly submits through the qualified adapter or its own tool, and `--submission direct` lets a plain wallet with a tool do the same; the reverse is refused. Review messages and direct calls are reconstructed from deployment pins, chain state, and the selected label, and a call that does not re-encode identically is refused before it is shown (`DASKI_CONFIRMATION_PREPARATION_INVALID`). Up to three attestations can be submitted per order; the third is final and requires `--acknowledge-final-transition` after the user accepts the warning "this is the last confirmation you can submit; it can still be revoked". The current confirmation can be revoked at any time.

Signed sponsorship keeps the preparation, exact signature, profile and operation ID for --resume, including definite admission refusals. A nonexpiring legacy signature can remain executable after refusal. Only a final success or a gateway failure carrying safeRetired evidence archives it. For an authorization still live, --reaffirm requests a new bounded relay window without a new EAS signature. To change the choice, explicitly identify --supersedes-operation <id> (or --supersedes-preparation <id> after a signing/admission interruption) with --acknowledge-same-nonce. Any previously signed alternative can execute first; the old signature is preserved in history. A direct submission is tracked in the order store as `prepared`, `submitted` (a hash recorded, unverified), `observed`, or `abandoned`. `observed` requires the receipt's height to be final on the profile's RPC (the chain's finality tag as the gateway reads it: `safe` on the sandbox, `finalized` on Base mainnet) and its block to be that RPC's canonical block there, the pinned EAS to have emitted an event with the payer as attester whose attestation (read at that final height) binds to the prepared call (every event in a batched receipt is tried), and the gateway's final read to be at or past the receipt's block, canonical at its height on the same RPC, and to show the result. A final, bound receipt closes the record as `observed` even if the wallet revoked or replaced the review afterwards; `review: current` or `superseded` reports the review's effect separately. A new preparation in either mode is refused while a direct one is prepared or submitted. One order's record is updated under a per-order lock and every write to the order file under a store-wide lock; a lock is reclaimed only when its owner process is gone, never by age, and reclamation is serialized (a reclaim left by a dead process is reported for manual removal). A hash recorded by mistake is replaced (`--tx`) or cleared (`--abandon`) only once its transaction is final and canonical and no event in it binds to the prepared call (`DASKI_CONFIRMATION_TX_UNFINALIZED` until then); a reverted transaction is abandoned only once its block is final and canonical; a missing, pending, or matching receipt keeps the record. Neither cancels anything at the wallet. On the sandbox the `safe` tag lags the head by minutes; on mainnet `finalized` takes minutes to tens of minutes.

## Documentation

[Policy](../../docs/policy.md) · [Configuration](../../docs/config.md) · [Keys](../../docs/keys.md) · [Signers](../../docs/signers.md) · [Direct Circle reviews](../../docs/direct-reviews.md) · [Conformance](../../docs/conformance.md)

## License

MIT
