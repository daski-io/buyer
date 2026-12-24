# Changelog

Notable changes to `@daski/pay` and `@daski/x402-scheme`. The two packages
share a version.

## 0.5.21 — unreleased

### @daski/pay

- **`daski free-skill … --file` sends an STL file.** The CLI now reads a 3D model as `model/stl`, so a field that takes one gets the file instead of `DASKI_FILE_TYPE_UNRECOGNIZED`. A binary STL is one whose size is exactly 84 bytes plus 50 for each triangle it counts, at least one; this is checked first, because some binary files also begin with `solid`. An ASCII STL begins with `solid`, holds at least one complete facet and ends with an `endsolid` line. A truncated file is not recognized. A field that does not take STL still refuses it before anything is sent, with `DASKI_FILE_TYPE_NOT_ACCEPTED`. How PNG, JPEG, SVG and PDF files are recognized is unchanged. The advice for a file over a field's limit now suits a model as well as an image.
- **The package declares the hash of its Circle review module.** `package.json` carries `daski.circleReviewModule`, the hash of the three files that run a Circle wallet review in its child process (`signers/circleReview.ts`, `circleReviewChild.ts`, `circleReviewTransport.ts`). A buyer release whose hash and Circle CLI build are unchanged needs no new live Circle qualification ([conformance](docs/conformance.md#which-buyer-releases-need-a-new-live-qualification)). CI checks the declaration, and the package proof checks that the packed package carries it. No change to what the CLI does.

### @daski/x402-scheme

- Version moves with @daski/pay; no change.

## 0.5.20 — npm `latest` and `next` (2026-12-17)

### @daski/pay

- **`daski free-skill … --file` sends a PDF.** The CLI now reads a file whose bytes start with the `%PDF-` signature as `application/pdf`, the way the provider reads it, so a field that takes PDFs, such as a certified translation's `documentUrl` in `prepare-translation`, gets the file instead of `DASKI_FILE_TYPE_UNRECOGNIZED`. A field that takes only images still refuses a PDF before anything is sent, with `DASKI_FILE_TYPE_NOT_ACCEPTED`. `DASKI_FILE_TYPE_UNRECOGNIZED` now means the bytes are not PNG, JPEG, SVG or PDF. Seen on the sandbox on 2026-12-17: an agent buying a certified translation had to post its PDF to the provider's upload address by hand.

### @daski/x402-scheme

- Version moves with @daski/pay; no change.

## 0.5.19 — npm `latest` and `next` (2026-11-30)

### @daski/pay

- **`daski free-skill … --file <field>=<path>`: attach a local file to a free skill instead of hosting it.** A free skill can declare an input field that takes a link to a file, such as a merchandise preview's `logoUrl`, as a file input: `freeSkills[].fileInputs` in the gateway's public service registry, with the field, the accepted `mediaTypes`, `maxBytes` and the provider's `uploadUrl`. The CLI reads a declaration by the gateway's rules, only when every part of it is valid: 1 to 4 entries, each exactly `field`, `mediaTypes`, `maxBytes` and `uploadUrl`, with distinct fields; lowercase RFC 6838 media types without parameters or wildcards; a whole number of bytes up to 100 MB; an https `uploadUrl` of at most 2,048 characters on the agent card's own origin, without credentials, control characters or any `#`, read in its normalized form. A malformed one is left out whole and the skill is still listed. Before the gateway is read, the CLI refuses a file that is not a readable, non-empty regular file of at most 100 MB, and a field `--input` also sets. After reading the declaration and before calling the provider, it refuses, in this order, a field the skill does not declare, a file over `maxBytes`, and a file whose bytes are not a type the field takes. The type comes from the bytes (PNG and JPEG signatures, the start of an SVG's text), never the file name. It then posts the bytes alone to `uploadUrl` with `Content-Type` and `Content-Length`; a redirect answer is reported, never followed. It merges the `input` the provider returns (for a logo, `logoId`) into the skill input in place of the field. It refuses a returned input that is not a small object of plain values, names a file field, sets a field `--input` sets, or repeats a key another upload returned. The output adds `uploads`, one `{field, mediaType, bytes, sha256}` per file, and `uploadedInput`, the merged references; to run the skill again with the same file, put `uploadedInput` in `--input` instead of `--file`. An error after an upload carries both; when two uploads returned the same key, `uploadedInputs` lists each upload's input by field instead, so neither reference is lost. Errors name a file by its field, never its local path. New error codes: `DASKI_FILE_UNREADABLE`, `DASKI_FILE_INPUT_NOT_DECLARED` (which says to give an https link in `--input` instead), `DASKI_FILE_INPUT_CONFLICT`, `DASKI_FILE_TOO_LARGE` (also the provider's 413), `DASKI_FILE_TYPE_UNRECOGNIZED`, `DASKI_FILE_TYPE_NOT_ACCEPTED` (also the provider's 415), `DASKI_FILE_INVALID` (400), `DASKI_FILE_INPUT_NOT_FOUND` (404), `DASKI_FILE_UPLOAD_RATE_LIMITED` (429), `DASKI_FILE_UPLOAD_FAILED` (5xx, retryable), `DASKI_FILE_UPLOAD_REFUSED` (other 4xx), `DASKI_FILE_UPLOAD_REDIRECTED` (not retryable), `DASKI_FILE_UPLOAD_INTERRUPTED` (the connection closed mid-send: the provider may have refused the upload early, for example for a rate limit, so wait before retrying), `DASKI_FILE_UPLOAD_UNREACHABLE` and `DASKI_FILE_UPLOAD_UNREADABLE`. The provider's code and message are kept as data, and 429 and 5xx answers carry `retryAfterSeconds` from `Retry-After`. `--file` repeats for different fields. Seen on 2026-11-30: an agent holding a generated logo and no link to it could not get a merchandise preview.
- **A flag named like a built-in JavaScript property is an unknown flag.** `--constructor`, `--toString`, `--__proto__` and the like are refused with `DASKI_UNKNOWN_FLAG` on every command, including `--__proto__`, which earlier releases ignored.

### @daski/x402-scheme

- Version moves with @daski/pay; no change.

## 0.5.18 — npm `latest` and `next` (2026-11-27)

### @daski/pay

- **`daski requirements --provider <id> --outcome <id> [--request <file.json>] --json`: what a request still needs, before any quote.** It reads the gateway's requirements tool (`daski_get_outcome_requirements`) with the same request file `daski buy` takes, and prints the fields still missing or wrong (`fieldErrors`), the selectors to supply first (`selectorsRequired`), the values only the provider knows (`providerValues`, such as a server's `planId` or the inference terms version to accept) and `nextRequest`, the request with those values filled in. When those values change the request (a missing `planId`, a guessed terms version), it reads the requirements again with `nextRequest` and reports that answer. `complete: true` means it can be quoted: no field errors, no selectors missing, and the provider not answering `supported: false`. Using `nextRequest` with a filled-in `acceptTerms` accepts the provider's terms, and the `next` text names their URL. Nothing is signed, quoted or ordered. Seen on the sandbox on 2026-11-27: without it, an agent found the required fields by sending trial requests to `daski buy`.
- **A payment the gateway cannot confirm yet says when to check again.** When the gateway answers a submitted purchase with `PAYMENT_PENDING_RECONCILIATION` and names `until`, the time by which it expects its recovery to have proven the payment or closed the order as not settled, the CLI records it with the order as `checkAgainAfter` (only a full ISO 8601 instant at most a day ahead; a sales pause's `until`, when sales reopen, is not taken). `daski buy`'s `DASKI_PAYMENT_PENDING_RECONCILIATION` then says "Do not sign again" and "The gateway expects to know the outcome by <time>: run daski order reconcile <intentId> after that, and again later if it is still pending", with `checkAgainAfter` in its details. `daski order reconcile` repeats the time while the payment is in flight or ambiguous (`checkAgainAfter` and the `next` text; once the time has passed and the payment is still pending, "again in a few minutes"). A new purchase with the same terms is refused with the same time while the payment is unresolved. The time is dropped as soon as the order leaves `PENDING_RECONCILIATION`, whichever command read it. A gateway that names no `until` gets the previous wording, with "later" after a read that found the payment pending. Seen on the sandbox on 2026-11-27: an agent told only to "check again" stopped a minute before the gateway closed its order as not settled.

### @daski/x402-scheme

- Version moves with @daski/pay; no change.

## 0.5.17 — npm `next` (2026-11-26)

### @daski/pay

- No change to the CLI. Its offline wire tests now also pass against an older gateway's fixtures, which the release engine runs them with for the gateway a rollback returns to. When that gateway publishes no `deliveryState` entries in `standard-rail-error.json` or no `order-artifact-deliverables.json`, the two tests check that the CLI reads the older answer (the refusal's message; an artifact read without deliverables) instead of failing on the missing fixture. 0.5.16, published under npm's `next` tag on 2026-11-26, failed that check against the testnet's serving gateway, so no gateway pins it.

### @daski/x402-scheme

- Version moves with @daski/pay; no change.

## 0.5.16 — npm `next` only (2026-11-26), superseded by 0.5.17

### @daski/pay

- **`daski order deliverables <handle> [--output-dir <dir>] --json`: one command gets what any order delivered.** After `FULFILLED`, it reads the order's artifact and the `deliverables` the gateway lists beside it: the artifact first, then each provider owner action that holds the rest, such as an inference account's API key (`deliver-inference-key`) or an entity's documents (`download-entity-document`). The CLI names no action: it runs whatever the order lists. It saves the artifact, runs each owner action with the same challenge, signature and retry as `daski asset action`, for any signer, and writes each result to its own mode-600 file in `~/.daski/results/<handle>/` (under `DASKI_HOME` when set, mode 700), beside a `manifest.json`. A result that is a one-time download link is fetched at once, only over https from the provider's own origin (its agent cards' origin in the gateway's public registry), without following a redirect and up to 50 MiB. It prints the manifest: `complete: true|false`, then per item its kind, label, file and field names; no value is printed. An order still being delivered (`deliveryState: delivering`) answers `complete: false` and says to check again. A failed item names its error and `retrySafe`, whether running the command again may fetch it (a temporary refusal or a lost connection; running it again is always safe). A provider failure, or a result with fields the provider answered with null (`emptyFields`, such as a secret past its delivery window), also lists the provider's other owner actions on that kind of asset (`otherActions`, a destructive one marked as such); none is run. Running it again is safe: an action already run is recovered with the gateway's `recover-action` follow-up where the provider keeps its result, and otherwise runs again. Each completed action is recorded as it completes, so a run cut short loses nothing a later run could recover. A signer that cannot sign stops the command at that action, before it is sent, and names the files already saved. A listed deliverable this CLI cannot read is counted in `ignoredDeliverables` and makes the order incomplete. A gateway without the field lists nothing, and the artifact is then the whole order. The exit code is non-zero when the order is not complete, except while it is still being delivered.
- **The next step is the same for every fulfilled order.** `order status` and `order confirm` now say `Get what you bought: daski order deliverables <handle> --json` for any order that is fulfilled or completed after recovery, and `daski buy` names both commands. This replaces 0.5.15's `resultStep`, which looked for an action name in the order's result on the status read; the gateway never puts the result in a status read, so it could not name a step for a real order.
- **`daski asset action --order` is removed**, for the same reason. `asset action --provider <id> --asset <providerAssetId|identifier>` stays for managing an asset, such as a rotation, DNS or a top-up. `--order` now fails with `DASKI_FLAG_REMOVED`, naming `daski order deliverables`.
- A wallet signing failure carries `signingFailed: true` in its details.
- The outcome summary no longer caches `serviceId`, `skillId` and `persistentAsset`, which only the result step read.
- The offline tests parse the gateway's `order-artifact-deliverables.json` wire fixture and run the command against it.

### @daski/x402-scheme

- Version moves with @daski/pay; no change.

## 0.5.15 — unreleased

### @daski/pay

- **A fulfilled order whose result is behind an owner action names the step that gets it.** An inference account's order result carries its `keyId`; the key itself comes from the provider's `get-inference-key` action, and agents that read `FULFILLED` stopped without it. `order status` and `order confirm` now print `resultStep` and a `next` step with the exact command, for example `daski asset action --order <handle> --action get-inference-key --json`, when the order is fulfilled, its outcome creates a persistent asset (`persistentAsset`), the outcome's service lists a non-destructive owner action for that asset type in the gateway's public service registry, and the order's own result names that action. No provider is named in the CLI. A lookup that fails leaves the status read as it was. `daski buy` says in `next` that the purchase ends with the result in hand.
- **`daski asset action`** runs an owner action on an owned asset, as the MCP tool `daski_use_asset` does: provider, action, `providerAssetId` and an input object, under a provider-bound wallet authorization this CLI validates before signing. `--asset` also takes the asset's identifier, found in the payer's own asset list, and `--order <handle>` acts on the asset an order created, with the result field that names it as the default input. The CLI runs the whole challenge, signature and retry itself with the profile's signer, a local key or the Circle agent wallet alike; a signer that cannot sign says so and nothing is sent. The result is written to a file with mode 600 (atomically, replacing a wider file) in `~/.daski/results` or at `--output`, never to stdout or the working tree by default; only its path and the field names of the input and result are printed, errors never carry the result, and an output that cannot be written is refused before anything runs. A destructive action is staged, and its answer names the exact confirm and cancel commands.
- **`daski asset list`** lists the payer's assets per provider, as `daski_list_assets`.
- **`daski free-skill --provider <id> --skill <skillId>`** calls a provider's public free skill, such as a price preview, with the request the provider accepts, only to an https endpoint on the agent card's own origin and without following redirects: JSON-RPC `SendMessage`, `A2A-Version: 1.0`, the input as a `data` part and the skill id in the `https://daski.io/a2a/v1` metadata. The service comes from the gateway's public service registry (`--service <slug>` when the skill is in more than one) and the endpoint from the service's agent card. No wallet is used.
- **Clearer errors without a terminal.** `DASKI_KEY_CREATION_NEEDS_HUMAN` names the exact route once the user authorizes wallet setup, for the backend the host would use, for example `DASKI_KEY_BACKEND=file DASKI_KEYSTORE_PASSPHRASE_FILE=<path> daski wallet create --yes-human-approved --profile sandbox --json`, and carries it in `nonInteractive`. It never declares the host durable for the user: on an undeclared host it says that `DASKI_HOST_CLASS=durable` is the user's statement to make. `DASKI_PASSPHRASE_REQUIRES_TTY` says how to make the passphrase file and which passphrase goes in it.
- Help and both READMEs say plainly that `@daski/pay` is a command-line tool with no API to import.
- **Next steps name the order.** A refused order action or read (`ARTIFACT_NOT_AVAILABLE`, `ORDER_ACTION_UNSUPPORTED`, `ORDER_ACTION_CONFLICT`, `PROVIDER_LIFECYCLE_UNAVAILABLE` and the default) prints `daski order status <the order's handle>` instead of a literal `<handle>`, and a purchase interrupted after submission names its intent in `daski order reconcile`.
- **`ARTIFACT_NOT_AVAILABLE` for a paid order still being delivered reads as such.** The gateway answers an artifact read on a paid order that has no provider task yet with this code and a message saying the order is still being delivered, instead of `INTERNAL_ERROR`. For that answer the CLI marks the error `retryable`, keeps the read capability, and says nothing failed and to read the status again; for an order that ended without a result it says to read the status, and makes no such claim. `daski asset action --order` on a paid order still being delivered says the same (`DASKI_ORDER_NOT_FULFILLED`, `retryable`) and runs nothing. A gateway that sends `deliveryState` on `ARTIFACT_NOT_AVAILABLE` is read by that field instead of its wording: `delivering` reads as above, `awaiting_input` names `inputRequest` and `daski order input`, and `not_delivering` (or a value the CLI does not know) says to read the status. Without the field, as from an older gateway, the message is read as before. The gateway's `standard-rail-error.json` wire fixture is vendored again with the field.

### @daski/x402-scheme

- `validateWalletActionChallenge` takes an optional `providerAgentId`: a provider-bound challenge for another provider is refused with `DASKI_WALLET_PROVIDER_MISMATCH` before anything is signed. No payment-policy change.

## 0.5.14 — unreleased

### @daski/x402-scheme

- **A sign-ready gateway challenge is read instead of refused.** The gateway sends `daski-sign-request` as `{version, signaturePurpose, expiresAt, eip712, submitAs}`, with the typed data under `eip712`. `parseSignRequest` accepted only the bare typed data, so every earlier release refused a sign-ready challenge with `DASKI_SIGN_REQUEST_OPEN_SHAPE`. It now reads the gateway's envelope, versions 1 and 2, and passes `eip712` to the policy validator as before. `submitAs` is never read: the bridge builds and echoes the payment itself.
- New refusals, before anything is signed: `DASKI_SIGN_REQUEST_VERSION_UNSUPPORTED`, `DASKI_SIGN_REQUEST_PURPOSE_UNSUPPORTED`, `DASKI_SIGN_REQUEST_MALFORMED`, `DASKI_SIGN_REQUEST_MALFORMED_EIP712` and `DASKI_SIGN_REQUEST_OPEN_EIP712`.
- Vendors the gateway's `payment-required-sign-ready.json` wire fixture and signs it offline.

### @daski/pay

- Version moves with @daski/x402-scheme; the CLI does not send a sign-ready challenge through this parser.

## 0.5.13 — unreleased

### @daski/pay

- **Reviews work again on Base after its EAS upgrade, and survive the next upgrade that keeps the signing format.** At block 53508490 (2026-11-04T15:32:07Z) Base moved its EAS predeploy from 1.0.1 to 1.4.1-beta.3 (implementation `0xb6288de3f61e3acfaf4f1b0923656e2ab78c1ad4`). Every earlier buyer refuses a review there with `DASKI_CONFIRMATION_EAS_INCOMPATIBLE`, before anything is signed, because each review profile pinned one chain's implementation address and bytecode hash.
  - A review profile is now a signing format: the EIP-712 domain version and the `Attest` and `Revoke` type hashes. The buyer still reads them itself, through its own profile RPC at the final block, and requires Base or Base Sepolia, the EAS predeploy address, and a domain separator computed for that chain and address. It no longer reads or compares the implementation, its bytecode or `version()`.
  - Base's new deployment presents the `eas-native-1.4.1-beta.3` format Base Sepolia's 2026-10-22 upgrade introduced, so reviews on Base sign the payer as `attester` or `revoker`, as on Base Sepolia.
  - An upgrade that changes what is signed still fails closed, before signing, until a buyer that knows the new format is released.
  - The review preflight reads three EAS getters instead of four.
- Vendors the captured Base 1.4.1-beta.3 runtime as `test/fixtures/eas/base-8453-eas-1.4.1-beta.3.json`.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy or wire change.

## 0.5.12 — unreleased

### @daski/pay

- **Circle setup distinguishes an expired login from an empty wallet list.** When no wallet is returned, the signer reads the selected network's session status. An expired or missing session reports `DASKI_CIRCLE_AGENT_LOGIN_REQUIRED`; a valid token with no wallet reports `DASKI_CIRCLE_AGENT_WALLET_MISSING` without claiming initialization succeeded or failed. Known vendor initialization and account-conflict errors carry specific remediation without echoing private vendor output. Doctor and signing never log in, log out or create a wallet.
- Setup guidance checks both saved emails before requesting an OTP and explains that logout clears both networks. An interrupted v2 setup requires an initialization repair; ordinary login/create retries do not repair it. The earlier legacy-login recommendation is withdrawn after a live `Account must use the v2 authentication path` refusal. Offline tests cover that first-step refusal with both sessions preserved, separately from initialization conflicts and failed challenges. Recovery requires a wallet and the usual deployment/signing checks; a successful login or fake API test is not live recovery evidence.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy or wire change.

## 0.5.11 — unreleased

### @daski/pay

- **`@x402/core` moves from 2.24.0 to 2.29.0, past GHSA-mrhx-c7xc-m3w5.** 2.24.0 asks for zod 3, every release of which carries the advisory, so an install of 0.5.10 carried a zod 3 under `@x402/core` and failed `npm audit`. The CLI never loads `@x402/core` or that zod: the MCP SDK already resolved zod 4.6.7 on a clean install. A project with zod 3 at its top level still gives it to the SDK, before and after this change. No payment-policy or wire change.
- The repository lockfile also takes the patched body-parser, fast-uri, ip-address, qs and `@hono/node-server`, and `npm audit` reports no vulnerabilities. An install of the CLI resolves these itself.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change. The `@x402/core` peer range stays `>=2.20.0 <3`.

## 0.5.10 — unreleased

### @daski/pay

- **No runtime change from 0.5.9; the wire tests stay compatible with gateways on either side of Base Sepolia's EAS upgrade.** The release engine runs each buyer's wire tests against the candidate and serving gateways' fixtures. 0.5.9's test expected the new `eas-native-1.4.1-beta.3` profile in the gateway's `confirmation-sponsored-preparation.json`, which a gateway from before the upgrade lacks, so its compatibility boundary failed and 0.5.9 never shipped. The gateway now keeps that file to its two original profiles and emits the new one as `confirmation-sponsored-preparation-eas-1.4.1-beta.3.json`; this buyer checks both, and skips the new one against a gateway that predates it.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.9 — published under `next`, never pinned

### @daski/pay

- **Reviews work again on Base Sepolia after its EAS upgrade.** At block 48858051 (2026-10-22) Base Sepolia moved its EAS predeploy from 1.2.0 to 1.4.1-beta.3, whose EIP-712 signing domain is 1.3.0 and whose signed `Attest` and `Revoke` structs now start with the signer (`attester`, `revoker`). Since then every earlier buyer refuses a review there with `DASKI_CONFIRMATION_EAS_INCOMPATIBLE`, before anything is signed.
  - The buyer pins the new deployment as the profile `eas-native-1.4.1-beta.3` (implementation, code hash, contract and domain versions, type hashes) beside `eas-native-1.2.0`.
  - A chain may now present more than one reviewed profile: the implementation its EAS proxy names selects the candidate, and every other fact must still match it exactly.
  - A sponsored review under the new profile signs the payer's own address as `attester` or `revoker`. The gateway's preparation must name the same address, or the CLI refuses it with `DASKI_CONFIRMATION_MISMATCH`.
  - Direct reviews (contract wallets such as Circle agent wallets) send the same `attest` and `revoke` calls as before: the contract's interface did not change.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.8 — unreleased

### @daski/pay

- **A Circle review runs with any `@circle-fin/cli` from 1.2.0 on, and the buyer trusts the installed CLI, as signing does.** The direct-review adapter admitted only the two builds it was hashed against, 1.1.4 and 1.2.0, so a review refused Circle's current 1.2.2 with `DASKI_CIRCLE_REVIEW_PACKAGE_UNSUPPORTED`. 1.2.1 and 1.2.2 send exactly 1.2.0's review requests. It now runs any release from 1.2.0. As a sanity check, not a proof of the package, the `circle` on PATH must be the entry point the `@circle-fin/cli` package.json declares as its `circle` binary, at a release (not a prerelease) of 1.2.0 or later, and the review child checks this again. 1.1.4 and older are refused. Every request-level check stays as a correctness guard: destination, wallet, chain, ABI parameters, zero value, idempotency, exact calldata and the allowlisted endpoints.
- **Only a qualified build may report that nothing was sent.** `CIRCLE_REVIEW_QUALIFIED_BUILDS` lists each build whose review requests were reviewed, by the SHA-256 of its `dist/index.js`. Today that is 1.2.0 alone, and builds are added only by reviewed buyer releases. The review child records the build it loads, and the journal keeps it (`vendor.build`).
  - On a qualified build, a run that recorded no approval answers `DASKI_CIRCLE_REVIEW_NOT_STARTED` and restores the prepared review, as before.
  - On any other build, such a run may have sent its approval another way, so it answers `DASKI_CIRCLE_REVIEW_UNKNOWN`, keeps its journal for `--resume`, and is not submitted again while the record is open.
  - A run whose CLI never loaded sent nothing on any build.
- **The review child confines the CLI's network, as a correctness aid.** Before the vendor loads, Node's HTTP, HTTPS, HTTP/2, TLS and socket clients, the dispatcher undici clients share and WebSocket refuse every use but the policy's fetch to Circle's endpoint, so a release that moved its requests to one of them fails at that request. This is not a credential boundary: worker threads, child processes, DNS, UDP, native addons, `process.binding` and the inspector are not confined, and code that rewrites the call stack passes the TLS check.
- The signing adapter checks no Circle CLI version, as before; its comments and `docs/signers.md` no longer call the CLI pinned.
- **The offline tests can run a real Circle CLI.** It is found on PATH and verified as for a user, then runs through the review child against a fake of Circle's API (`DASKI_TEST_CIRCLE_CLI`, `npm run test:circle --workspace @daski/pay`). The tests run an estimate, a submission through the bound challenge, a history lookup, and a run Circle refuses before any approval.
  - The new Circle CLI workflow runs them weekly and on demand for any version, with 1.2.0 and Circle's latest release on Node 20, 22 and 24. 1.2.0 and 1.2.2 pass.
  - The workflow is an early warning only: Circle's setup installs its latest release at once, so agents may run a build before CI has seen it.
  - It runs with a read-only token, no persisted checkout credentials, actions pinned by commit and no npm cache.
  - Other offline tests cover fake CLIs that are not qualified and send their approval through a worker thread, a child process, a DNS query, or a TLS connection after forging the call stack. Each run ends `DASKI_CIRCLE_REVIEW_UNKNOWN` with its journal kept.
  - One test sends Node's real fetch to Circle's host through the confinement, with that host resolved to loopback.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.7 — unreleased

### @daski/pay

- **The MCP SDK moves from 1.30.0 to 1.32.1 and viem from 2.21.55 to 2.57.4**, past advisories against the versions 0.5.6 pins. Through 1.30.1 the SDK's OAuth client could send credentials to an authorization server the MCP server chose (GHSA-6qxp-vccf-f47h); the CLI connects without an auth provider, so it never ran that flow. viem 2.21.55 pinned `ws` 8.18.0, which can disclose uninitialized memory (GHSA-58qx-3vcg-4xpx) and be exhausted by tiny fragments (GHSA-96hv-2xvq-fx4p); viem 2.57.4 pins `ws` 8.21.0. The CLI reads the chain over HTTP and opens no WebSocket.
- **Both gateways stay reachable.** They answer `/mcp` with a 307 to another host (`sandbox-gateway.daski.io` to `sandbox.daski.io`, `gateway.daski.io` to `daski.io`), and since 1.32 the SDK follows only same-origin redirects unless told otherwise: with 1.32.1 alone, every gateway command would end `DASKI_GATEWAY_UNREACHABLE`. The CLI and the MCP example leave redirects to fetch, as the SDK did before.
- **A refused RPC request keeps its HTTP status.** viem 2.57 hands on the JSON-RPC error a refused HTTP response carries (a 429, or a 403 such as an archive-state refusal) as the RPC's own answer and drops the status. The chain reader and `wallet balance` fail such a response with its status again, as with 2.21: the message and `httpStatus` name it, `wallet balance` retries it as before, and a signature check refused this way stays unknown (`DASKI_RPC_UNAVAILABLE`) instead of reading as a revert, which is an invalid signature. A refusal without a JSON-RPC error is named by its status text, and no more than 64 KiB of a refused response is read.
- The repository lockfile also takes the patched hono 4.13.13, ip-address 10.7.3 and proxy-addr 2.0.8, which the MCP SDK brings in, and `npm audit` reports no vulnerabilities. An install of the CLI resolves these itself.
- **An order command the provider refuses says what to do.** The gateway now names three provider refusals of an order action that it answered as `INTERNAL_ERROR` before, and each error carries a remediation in this CLI's commands: `ORDER_ACTION_UNSUPPORTED`, the provider does not offer the action and nothing changed, so do not retry it; `ORDER_ACTION_CONFLICT`, the action's identity, such as a support request ID, already holds different content, which the provider keeps, so send a different message as a new request; and `PROVIDER_LIFECYCLE_UNAVAILABLE` (`retryable: true`), the provider could not complete it right now and it may already have taken effect, so wait 10 seconds and run the same command again, at most three times, then read `order status`.
- A status or artifact read refused this way keeps its stored read capability: before, any refusal other than `ARTIFACT_NOT_AVAILABLE` dropped it and signed a new grant-read for a capability the gateway had accepted. A refused `order support` now carries its `requestId`, and the remediation of an unavailable provider names it, because a retry must send the same message under the same ID while the provider may already have recorded it; an ID the CLI generated was lost with the error before.
- The gateway's regenerated `standard-rail-error.json` wire fixture is vendored and parsed offline.
- **A purchase the gateway could not admit is retried, not reconciled.** The gateway now answers a paid submission whose claim its database could not record right now with `PAYMENT_ADMISSION_UNAVAILABLE` (503, `retryable: true`) instead of a non-retryable `INTERNAL_ERROR`, and a listing at its open-order capacity with `OUTCOME_CAPACITY_EXHAUSTED` (409). Both say `paymentMayHaveSettled: false`, so `buy` records the intent as not settled without a reconciliation. The first is retryable here too, with the remediation to run the same command again in a moment, which signs for the same order and its recipe nonce; the second is to be run again later. The regenerated `standard-rail-error.json` fixture is vendored and parsed offline.

### @daski/x402-scheme

- viem moves from 2.21.55 to 2.57.4, with `ws` 8.21.0, as in @daski/pay; no payment-policy change.

## 0.5.6 — unreleased

### @daski/pay

- **`order status` shows what an order waiting for input holds.** When the provider adds an `inputRequest`, the CLI prints it, with control characters removed. It contains every value on file in the order's own request shape, the values `withheld` for privacy (provide them again), and which fields a correction may change. The order's `documents` are listed with the IDs the provider's download action takes. Before this an `INPUT_REQUIRED` order showed only its state. An answer to `order input` prints the next request when more corrections are needed.
- **`order support <handle> --message <text>`** contacts the provider through `daski_contact_order_support`. It checks the message before signing (1 to 4000 characters, no control characters), refuses an unquoted multi-word message instead of sending its first word, and generates and prints the request ID; `--request-id` retries a lost response with the same body.
- An order mutation drops the stored read capability, which the gateway has just invalidated, so the next `order status` does not spend a call on it.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.5 — unreleased

### @daski/pay

- **A Circle direct review executes.** With 0.5.4 Circle accepted the review and its approval, then failed the transaction before broadcasting it (`ESTIMATION_ERROR`): its execution backend cannot encode the review's tuple argument from the CLI's text either, as it refuses the tuple as JSON. Both the estimate and the execution now send the approved call's exact calldata in place of the signature and parameters the CLI builds, and Circle estimates it exactly as it estimated the JSON tuple. Neither earlier attempt reached the chain.
- `--resume` identifies a Circle transaction listed with null parameters, as Circle lists a call executed from calldata, by the transaction ID its challenge named; it reported `vendorLookup: "unmatched"` for it before.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.4 — unreleased

### @daski/pay

- **A Circle direct review can be submitted.** The first live run, on Base Sepolia, found that Circle's two endpoints parse the review's tuple differently: the execution endpoint refuses it as JSON ("Invalid request body") and parses only the CLI's own text, while the estimate endpoint needs the JSON and fails to estimate the text. 0.5.3 sent JSON to both, so every submission answered `DASKI_CIRCLE_REVIEW_NOT_STARTED` having executed nothing. An execution now keeps the CLI's text, still checked to be exactly the approved call before it leaves; an estimate still sends JSON.
- The guides and `DASKI_CIRCLE_EXECUTION_NOT_QUALIFIED` no longer say that `circle wallet execute` cannot send the tuple: it sends Circle's own form. A Circle review still goes through the buyer CLI, because only it journals the submission so it can be resumed and verified.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.3 — unreleased

### @daski/pay

- **A Circle direct review can complete.** The adapter refused the read the pinned Circle CLIs make right after a review is approved, polling the transaction the challenge names (`GET /v1/w3s/transactions/<id>`), so every review Circle executed would have answered `DASKI_CIRCLE_REVIEW_UNKNOWN` with no transaction ID or hash. `--resume` then matched Circle's history on an idempotency key and calldata that the CLIs' `transaction list` never prints, so it could not find the transaction; `--tx` refused a hash for it ("Transaction undefined is already recorded") and `--abandon` refused it, leaving the order's review journal open for good while the review itself landed. The child now permits reads of exactly the transaction the completed challenge names. No Circle review has executed live: the defects were found by replaying the 1.0.0 and 1.1.4 request sequence and printed history from their `dist/index.js`, which the new tests now do.
- A Circle run records, before forwarding each, the steps that decide what Circle can do (the execution request, the challenge, its approval, the transaction and its state) in a private progress file, and a step that cannot be recorded is not forwarded. Circle executes only an approved challenge, so a run that recorded no approval (an expired Circle session, a refused request, or a run that could not create its progress file and so never started) restores the prepared review and answers `DASKI_CIRCLE_REVIEW_NOT_STARTED`. Any other failure keeps the journal with the challenge, transaction ID, state and hash Circle gave. The submission also records the chain's final height before anything is sent. The child's deadline is 210 seconds, covering the CLIs' own challenge and transaction polling.
- `--resume` finds the transaction by the challenge's transaction ID, or by the exact call created after the submission started, re-encoded from the signature and parameters Circle echoes. When that does not close the review, or Circle cannot be read (`vendorLookup: "unavailable"`), it searches the chain for the pinned EAS's event with the payer as attester whose attestation binds to the prepared call (`chainSearch`), in 500-block steps (the limit of Base's public RPC) over the 3,000 blocks after the recorded height. Every candidate is still verified as `--check` verifies one.
- `--tx <hash>` adds a hash to a started Circle execution, which `--check` and `--resume` then verify, instead of refusing it. `--abandon` clears a started Circle execution once Circle reports its transaction `FAILED`, `DENIED` or `CANCELLED` and no recorded hash executed the call; before, it never could.
- A direct review prepared before 0.5.0 saved its hash but not its call, so `--estimate` and `--submit` refused it and a new preparation was refused while it stayed open. Preparing the same choice again now restores it with its call (`restored: true`); a different choice is still refused until `--abandon`.
- `DASKI_CIRCLE_EXECUTION_NOT_QUALIFIED` says that nothing was sent and the prepared review is kept, and to submit again once `daski doctor --json` shows `circleExecute: true`, not with `circle wallet execute`, which passes the tuple argument as a string. After preparation, a Circle agent wallet is pointed at `--estimate`, `--submit --approve-call` and `--resume`, and other wallets at their own tool, `--tx` and `--check`. `daski help` lists `--estimate` and `--submit --approve-call`; an unqualified Circle entrypoint names the install that fixes it.
- The Circle review adapter runs Circle CLI 1.2.0, the version Circle's setup skill installs, as well as 1.1.4, and no longer runs 1.0.0: Circle's own version policy now refuses every command below 1.1.4. 1.2.0 sends exactly the review requests 1.1.4 does; its changes are passkey login, help text, chain tables and a refactor that reads the same `/config`.
- The direct-review guide no longer prints literal `\n` sequences, and describes the recorded progress, recovery and earlier preparations.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.2 — unreleased

### @daski/pay

- Delivery reviews on Base mainnet work with the default public RPC again. The review preflight read six contract values as six separate `eth_call`s, and `https://mainnet.base.org` admits five per client, so mainnet reviews, revocations, estimates and submissions failed with `DASKI_RPC_UNAVAILABLE` nearly every time, and retrying repeated the refusal. The reads now go through Multicall3 in two calls: the order record and EAS nonce at the latest state, and the EAS identity getters at the final block.
- A rate-limit refusal (HTTP 429, or JSON-RPC `-32005` or `-32016`) is reported as `DASKI_RPC_RATE_LIMITED`. Every RPC failure now carries the RPC's own answer, such as an archive-state refusal, with `httpStatus` and `rpcErrorCode` in its details. A refused contract-signature check is reported as unknown instead of being read as a revert, which looked like an invalid signature.
- RPC endpoints are printed as scheme and host only, in errors (including `wallet balance` and unexpected RPC failures, which printed the request URL) and in the `doctor` report, since providers put API keys in the rest of the URL.
- A sponsored review reports its progress under one key, `state`, as a final review already did: `pending` replaces the former `status: "pending"` and adds `pollAfterSeconds` (30 on the sandbox, 120 on Base mainnet), and both carry the gateway's `disposition` and the `operationId`. A review the gateway has parked for its operator now reports `state: "attention"`, whether the gateway answers it as queued or, for an EAS 1.0.1 signature without a deadline (Base mainnet), as still live: neither resuming nor reaffirming moves it, so the next step is to keep the saved signature and contact support with the operation ID. Before, such a review read as pending indefinitely, the error path marked it retryable, and a still-live one was sent to `--reaffirm`, which the gateway refuses.
- The `buy` approval summary shows the provider's legal name and the provider and marketplace terms links again. Since 0.3.0 it read them from the challenge's `daski-order-terms`, which carries only the terms' hash and the commission, so every real approval showed both links as `null` and the provider as its audience. They now come from the catalog outcome, and only when its terms hash to the challenge's `termsHash`; a cached copy that differs is read once more, and a persistent difference refuses the purchase with `DASKI_ORDER_TERMS_MISMATCH` before anything is signed.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## Release tooling — unreleased

- Record a publication once npm serves the new version with its provenance, and
  wait up to 30 minutes for the exact scheme before publishing the CLI: npm took
  about twelve minutes to serve 0.5.2, which failed both jobs on first attempt.
- Prepare exact source tags only after CI and explicit coordinator handover.
- Record published package source, integrity and registry attestation reference;
  preserve the pinned scheme publication barrier.
- Allow the compatibility runner to supply the exact gateway fixture set to
  offline tests. This tooling change does not alter package runtime bytes or
  allocate a new package version.

## 0.5.1 — unreleased

### @daski/pay

- Patch the transitive fast-uri dependency to include its host parsing fix.
- Refresh the compact Bazaar discovery fixtures paired with the gateway.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.5.0 — unreleased

### @daski/pay

- Reconstruct native Base EAS 1.0.1 and Base Sepolia 1.2.0 review signatures from independently checked implementation, domain and type hashes. Negotiate review protocol 2 before signing.
- Retain signed review journals and operation IDs through failures; archive evidenced retirement, and support explicit legacy reaffirmation and acknowledged same-nonce alternatives.
- Add Circle direct-review estimation and callHash-approved execution through a scoped, integrity-pinned child adapter. Save execution identity before invocation; resume only reads and verifies final EAS evidence. Execution remains disabled until the gateway records separate live conformance.

### @daski/x402-scheme

- Version moves with @daski/pay; no payment-policy change.

## 0.4.6 — unreleased

### `@daski/pay`

- Order status presents DNS waiting, capacity queues and paid-order recovery separately from the original financial state. Completed remediation displays "Completed after recovery"; the original failed receipt remains history. Mailbox and support guides explain payer-bound DNS readiness and stable support request IDs with fresh authorizations.
- `daski order status` shows the provider operator's latest reply to a support request as `supportReply`, as provider-authored data. `daski order artifact` on an order that is neither completed nor recovered reports `ARTIFACT_NOT_AVAILABLE` with a pointer to order status, and keeps the stored read capability instead of asking for another signature.

### `@daski/x402-scheme`

- Version moves with `@daski/pay`; no changes.

## 0.4.5 — unreleased

### `@daski/pay`

- **The Circle agent wallet is verified.** On the owner's attestation that its conformance run against the sandbox exists, the `circle-agent` adapter describes itself as `conformance: verified`: `daski doctor` reports `signer.conformance: verified` for it and no longer raises `DASKI_SIGNER_PENDING_CONFORMANCE`. How it signs is unchanged. The CDP and Circle developer-controlled adapters remain candidates pending conformance.

### `@daski/x402-scheme`

- Version moves with `@daski/pay`; no changes.

## 0.4.4 — unreleased

No behaviour of the CLI or the scheme changes. The release carries the repository's side of the three-branch model: continuous integration also runs on a push to `sandbox`, the testnet release branch, so the release merge commit there has its own run, and `docs/release-readiness.md` says that the coordinator merges the release pull request into `sandbox`, tags that merge and publishes through the `Release` workflow, while `main` is production and moves only by fast-forward.

### `@daski/pay`

- Version bump only; no changes.

### `@daski/x402-scheme`

- Version moves with `@daski/pay`; no changes.

## 0.4.3 — unreleased

### `@daski/pay`

- **The Circle agent wallet works on Windows.** npm installs the Circle CLI there as a `circle.cmd` shim and no executable, which the adapter's shell-less spawn could not start: `daski doctor --signer circle-agent` reported `DASKI_CIRCLE_CLI_MISSING` on a machine where `circle --version` ran, so the default signer was unusable from a stock install. The adapter now does what the shim does: it finds the package beside the shim through the package's own `bin` field and runs that entry file with Node (the `node.exe` beside the shim, otherwise the one running `daski`), argument array intact and still no shell (`resolveCircleCommand`, `circleRunner`). A `circle.exe` on PATH is run as it is, and a shim with no package beside it is named in the refusal. Found on 2026-09-16 by the first Windows purchase attempt through the Circle agent wallet.

### `@daski/x402-scheme`

- Version moves with `@daski/pay`; no changes.

## 0.4.2 — unreleased

### `@daski/pay`

- **Circle signing works.** The JSON handed to `circle wallet sign typed-data` and to Circle's `signTypedData` is now the `eth_signTypedData_v4` form: `types` carries the `EIP712Domain` entry derived from the domain (`typedDataV4` in `@daski/x402-scheme`), which Circle requires and Coinbase's SDK adds itself. The hash is unchanged; the validator still refuses a declared `EIP712Domain` on input. Found on 2026-09-16 by the first real purchase through the Circle agent wallet, whose agent patched the installed package to get past it.
- **Circle remediations name Circle's skill and the profile's chain.** A missing CLI points at Circle's setup skill; a failed or timed-out command and a missing wallet point at Circle's login skill, adding `--testnet` and `circle wallet create --testnet` only when the profile's chain is Base Sepolia, where Circle keeps a separate session; `DASKI_NO_USDC` mentions Circle's faucet there. The gateway's setup skill therefore says nothing about environments.

### `@daski/x402-scheme`

- **`typedDataV4(request)`** returns the request with `types.EIP712Domain` derived from the domain's present fields in the standard order; the hash is unchanged.

## 0.4.1 — unreleased

### `@daski/pay`

- **The Circle agent wallet is the default signer on every host.** A profile without a signing key (`DASKI_NO_KEY_FOR_PROFILE`) and doctor's signer fallbacks name the Circle agent wallet first (`DASKI_KEY_BACKEND=circle-agent`, then `daski doctor --json --signer circle-agent`) and a local key only on the user's own machine; the READMEs and the signer reference say the same. Remediation text only: a fresh profile still records `signer: local` until setup sets it.

### `@daski/x402-scheme`

- Version moves with `@daski/pay`; no changes.

## 0.4.0 — unreleased

Both packages move together with the gateway's buyer CLI pin; there is no compatibility with earlier gateways or request shapes.

### `@daski/pay`

- **Key durability.** A local key is written only to a store whose persistence is known by construction: the OS keychain on macOS and Windows, or the encrypted file. On Linux the keyring wrapper is never loaded; `keychain` is refused there (`DASKI_KEYCHAIN_UNSUPPORTED_ON_LINUX`) and the file backend is named. `DASKI_KEY_BACKEND` (`keychain|file|circle-agent|cdp|none`) replaces `DASKI_DISABLE_KEYCHAIN`, which is removed. `DASKI_HOST_CLASS` (`durable|ephemeral`) declares where the CLI runs; no local key is created on an ephemeral host (`DASKI_LOCAL_KEY_REFUSED_ON_HOST`), and `wallet create` runs only for the `local` signer (`DASKI_WALLET_CREATE_LOCAL_ONLY`).
- **Encrypted file store.** A missing file is an empty store; an unreadable, malformed, or permission-denied one is `DASKI_KEYSTORE_UNREADABLE` and refuses creation and use. Updates hold an exclusive lock file, write an owner-only temporary file, flush, rename atomically, flush the directory, and read the new entry back to the expected address before reporting success. The passphrase comes from a terminal or `DASKI_KEYSTORE_PASSPHRASE_FILE` (regular, owner-only, never argv). scrypt now sets its memory ceiling from its parameters: the previous store never did, so Node's 32 MiB default refused the N=2^17 KDF on every file-backend use.
- **Session-keyring detection.** On Linux, `doctor` detects a key an earlier release left in the kernel session keyring (`/proc/keys`, a detector only), reports key durability `session-memory`, and blocks with `DASKI_KEY_NOT_DURABLE`; `buy` and `sign-payment` refuse the same way. There is no override and no migration; create a new wallet with the file backend.
- **Doctor facts.** The report states host class, key backend, key durability, signer kind, account type, `verifiedVia` (`recovery` or `erc1271`), deployment, and conformance separately, plus the gateway's `payerAccounts`, `confirmation`, `confirmationSigning`, and `signerClis`.
- **Contract-account signers.** New `circle-agent` adapter for the Circle agent wallet through the pinned `@circle-fin/cli` (argument arrays, 30-second deadline, only the signature retained, nothing logged); `accountType: contract`, candidate pending conformance. Contract signers must be deployed at `doctor` and `buy` (`DASKI_SIGNER_NOT_DEPLOYED`) and are offered only when the gateway lists `contract` under `payerAccounts.types` (`DASKI_GATEWAY_EOA_ONLY`); their self-test verifies the DaskiDoctor vector through a bounded `isValidSignature` call against the profile RPC. Any signature the CLI validates is `0x` plus even hex of at most 4,096 bytes; ERC-6492 wrappers are refused.
- **Delivery confirmation modes.** Requests carry `submission: sponsored|direct`. Plain wallets keep the sponsored flow with the new semantics (`submissionsUsed`, `revocationAvailable`, `finalAttestation`; `transitionsUsed` is gone): three attestations per order, the third final, revocation of the current one always available. Contract wallets (or `--submission direct`) receive a prepared EAS `attest`/`revoke` call that the CLI validates against chain facts and the profile's pinned EAS, re-encodes, and prints; it never sends a transaction. `--tx <hash>` records a submission immediately as unverified; `--check` advances it to `observed` only on a successful receipt with the matching EAS event, a binding `getAttestation`, and the gateway's finalized read; `--abandon` clears local tracking when nothing can execute. Gateway refusals `CONFIRMATION_SPONSORED_REQUIRES_EOA`, `CONFIRMATION_SPONSORSHIP_LIMIT`, `SIGNATURE_COUNTERFACTUAL_REJECTED`, and `SIGNATURE_VERIFICATION_UNAVAILABLE` (retryable) carry CLI remediations.
- **Direct-mode journal hardening.** `--check` marks a submission observed only when the gateway's finalized block is at or past the receipt's block, so a finalized read from before the transaction (which for a revocation carries a different uid) is never taken as evidence. Evidence is bound to one finalized view: the profile RPC's finalized height is read first, the receipt's block is compared with the RPC's canonical block at its height only once that height is final there (`receipt: "reorganized"` when it differs, "not finalized yet" before), attestations are read pinned to that finalized height, and the gateway's finalized block must be canonical at its height, so the receipt's block is a finalized ancestor of the anchor. A revert can be abandoned only once its block is finalized and canonical; before that the transaction may be re-included. Every matching event in a batched receipt is tried and the one whose attestation binds is taken, so another order's event first in a smart-wallet batch neither blocks verification nor lets the receipt be abandoned as unrelated. Whether an attestation is the final one is decided from chain facts in both modes; a gateway response whose count or `finalAttestation` flag disagrees is refused (`DASKI_CONFIRMATION_MISMATCH`). A hash recorded by mistake can be corrected: `--tx` replaces it and `--abandon` clears it once the recorded transaction is finalized and carries no matching EAS event (`DASKI_CONFIRMATION_TX_UNFINALIZED` until then); missing, pending, and matching receipts keep the record. One order's confirmation record is updated under a per-order lock file (`DASKI_ORDER_LOCKED` after ten seconds), so concurrent preparations cannot overwrite each other's tracking, and every write to `orders.json` runs under a store-wide lock (`DASKI_ORDER_STORE_LOCKED`), so commands for different orders cannot discard each other's updates. Locks are created atomically and already populated (a staging file hard-linked into place), record their owner process, and are reclaimed only when it is gone, never by age (a live command may be waiting on a passphrase); reclamation is serialized through a reclaim lock so two waiters cannot both unlink, and a reclaim left by a dead process is reported for manual removal rather than recovered; a lock is released only by its owner; the signer is resolved before the order lock so no prompt runs inside it. A sponsored submission refused before the gateway reserves anything (`CONFIRMATION_SPONSORSHIP_LIMIT`, `CONFIRMATION_SIGNATURE_INVALID`, `CONFIRMATION_SPONSORED_REQUIRES_EOA`, `CONFIRMATION_REQUEST_INVALID`) no longer blocks a direct preparation. The confirmation requests the CLI sends are proved offline against the gateway's vendored `confirmation-request-shapes.json`.
- **Wire and journal fixes from the develop audit.** The direct call the gateway prepares carries a zero outer `value`; the validator requires exactly its six fields and is proved against the gateway's own `confirmation-direct-call.json` fixture. A finalized, bound receipt closes a direct record as `observed` even when the wallet revoked or replaced the review afterwards, with `review: current | superseded` reported separately, so a superseded review never leaves the journal pending. A direct submission still prepared or submitted blocks a new preparation in either mode, so a sponsored review cannot be signed over an unresolved direct one. `--check` without a direct record reports the gateway's finalized state of a sponsored review. `order import` walks the whole history, refuses a cursor that repeats, and above 10,000 orders returns a partial result with `--cursor` to continue. Native keychain setup runs under a lock keyed on the OS entry, outside `DASKI_HOME`, so two concurrent setups yield one key. The provider agent wallet on the order record is the attestation recipient; a zero wallet is refused instead of falling back to the provider owner.
- **Check after an observed direct review.** `--check` verifies a direct record only while it is prepared or submitted; once it is observed (or none is tracked) it asks the gateway for the order's current state, reporting the observed record next to it as `directRecord`, so a review submitted afterwards is never hidden behind the retained receipt. `--submission direct` returns the recorded evidence of that record and `--submission sponsored` asks the gateway explicitly.
- **Finality follows the chain.** "Final" is the profile chain's finality tag: the sandbox treats Base Sepolia's `safe` tag as final and mainnet keeps `finalized`, the rule the gateway applies through `CHAIN_FINALITY_TAG`. `--check`, `--tx` replacement, and `--abandon` wait for that tag; messages say "final" and name the tag's lag. The chain reader takes the tag (`finalityTagFor(chainId)`) and `getFinalBlockNumber` replaces `getFinalizedBlockNumber`.
- **Conformance suite.** Records the payment identifier the gateway pinned in the challenge as the intent, submits a `Confirmed` review with `--confirm` (waiting for the order's reputation record), and stops at the validated call for a contract signer.
- **Profiles pin `easAddress`** (default `0x4200000000000000000000000000000000000021` on Base and Base Sepolia); the gateway's `confirmationSigning.eas` must equal it (`DASKI_EAS_ADDRESS_MISMATCH`).
- **Lazy signer on the read path.** Order commands build the signer only for a signature, so a stored, unexpired read capability serves reads without opening the key store; the signer must match the order's recorded payer. `daski order import --json` rehydrates `orders.json` from `daski_list_my_orders`.
- **Order store integrity.** A missing `orders.json` is an empty ledger; one that exists but cannot be read, parsed, or trusted (truncated by a crash, malformed JSON, another version, a record without its identifier or a decimal amount, permission denied) is `DASKI_ORDER_STORE_UNREADABLE`: every read and write refuses, the bytes are never overwritten, the budget total is never reported as zero, and `doctor` reports it as a blocking issue with `sessionAuthorizedAtomic: null`. A write flushes the temporary file before the rename and the directory after it, as the keystore does. Previously every read failure was an empty ledger and the next write replaced the file.
- **A stale preparation on `--resume` is ambiguous.** `CONFIRMATION_PREPARATION_STALE` no longer clears the retained sponsored submission: the gateway also answers it once its 300 s preparation TTL has passed for a submission it admitted earlier, so a resumed submit that receives it says nothing about the operation. The journal is kept, the remediation says to keep running `--resume` or `--check` until the gateway reports the operation's state, and a new preparation in either mode is refused meanwhile (`DASKI_CONFIRMATION_PENDING`). The paired gateway answers a consumed preparation's state before it checks expiry.
- **Doctor and the well-known document.** For a contract signer an unreadable `/.well-known/mcp.json` is blocking (`DASKI_GATEWAY_METADATA_UNAVAILABLE`, retryable), because `buy` and `sign-payment` read `payerAccounts` from it before anything is signed; for a plain wallet it stays a warning. A document without `confirmationSigning` (`DASKI_GATEWAY_CONFIRMATION_PINS_MISSING`: delivery confirmations are refused) or without `payerAccounts` (`DASKI_GATEWAY_PAYER_ACCOUNTS_MISSING`) is a warning that names the missing block. A confirmation against a gateway without the pins is refused with `DASKI_GATEWAY_CONFIRMATION_PINS_MISSING`, no longer `DASKI_CONFIRMATION_MISMATCH`. `DASKI_GATEWAY_TOOLS_MISSING` now requires `daski_get_payment_challenge` and `daski_get_order_access` beside `daski_buy_outcome`.
- **Lock owner identity.** Lock tokens record where the owner runs: on Linux the kernel boot id, the pid namespace, and the process start time (field 22 of `/proc/<pid>/stat`, which a reused pid does not repeat); elsewhere the hostname. A lock is reclaimed only when that identity is verifiable from the waiting process and shows the owner gone (same boot and namespace with `/proc/<pid>` absent or a different start time; same hostname with ESRCH). A lock from another boot, pid namespace, or host, from an unreadable `/proc`, or without an identity fails closed with the existing manual-removal remediation. Previously `process.kill(pid, 0)` alone decided, so a live owner in another pid namespace (a container mount, or Windows and WSL sharing `DASKI_HOME`) looked dead and its lock was reclaimed.
- **Circle signer hardening.** The vendor CLI is spawned with this process's environment minus every `DASKI_*` variable, so `DASKI_PAYER_PRIVATE_KEY` and `DASKI_KEYSTORE_PASSPHRASE_FILE` never reach it. Every signature the adapter returns is refused when it carries the ERC-6492 suffix (`DASKI_SIGNER_NOT_DEPLOYED`), not only the doctor's self-test vector.
- **Keystore file mode.** `doctor` warns (`DASKI_KEYSTORE_NOT_PRIVATE`) when `keystore.json` is group- or world-readable on POSIX; the entries are encrypted, so it is a posture warning, not a refusal.
- **No old-gateway negotiation.** `daski_get_payment_challenge` is the only source of a challenge and `daski_get_order_access` (grant-read) the only read path; a gateway without either is `DASKI_GATEWAY_UNSUPPORTED`, never read around with an unpaid `daski_buy_outcome` or per-action read signatures, and the reader no longer accepts a bare `PaymentRequired` body as a challenge. A challenge without `payment-identifier.info.id` is refused (`DASKI_PAYMENT_IDENTIFIER_MISSING`) instead of being given a minted identifier. Only a paid-retry refusal carrying `paymentMayHaveSettled: false` is definitive; one without the flag, or with a body this CLI cannot read, is reconciled as ambiguous (the historical code list is gone). Order-history rows without a string `paymentIdentifier` or a decimal `grossAmount` are `DASKI_ORDER_HISTORY_UNREADABLE` in reconciliation and `order import`, never matched on other invariants, keyed by their handle, or recorded with amount `0`, and nothing from that page is recorded. One table maps the gateway's order states to the ledger: `order status`, mutations, `order import`, reconciliation, and `buy` record the gateway's own order state (`orderState` beside a dispatched order's provider task state) and refuse a state this release does not know (`DASKI_ORDER_STATE_UNREADABLE`) instead of recording `SUBMITTED`; `order status --json` reports that state as `state`. `--legacy-arg`, `reconcileAmbiguousPurchase`, `newIntentId`, and the `challengeSource` field of `buy` are removed; `readPayerOrderRows`, `localOrderState`, and `readSettlement` are exported. The conformance suite asserts one call budget of six and records it as `callBudget`.

### `@daski/x402-scheme`

- `SignerDescription.accountType` is `eoa | contract | unknown` (`smart-contract` is gone).
- The `recipe-bound-v1` binding is retired: `parseOrderBinding` accepts only `recipe-bound-v2` (version 2), `deriveBindingNonce` computes only the V2 nonce, and `OrderBindingV1`, `RecipeNonceV1Input`, `recipeNonce`, and `RECIPE_NONCE_DOMAIN_V1` are removed. Fresh contracts, listings, and databases issue V2 only.

## 0.3.0 — unreleased

- New profiles approve each paid quote without default per-order or cumulative budgets. Existing settings survive upgrades; `daski budget` can explicitly change or remove them.
- `buy` and `sign-payment` share an approval identifier bound to the request, provider, payer, network, token, recipient, amount, and published terms. Use `--approve <approval.id>` after approval; unchanged terms can survive quote refresh. This replaces `buy --yes`.
- Purchase preflight reports the actual funding shortfall and terms. The full `buy` regression path signs and submits the gateway-issued payment identifier.
- Automatic reconciliation uses the exact identifier and preserves in-flight or ambiguous states. Similar price/time rows no longer establish settlement or absence.
- Order reads use the gateway's `grant-read` action and `readCapability` field. Delivery reviews now support explicit labels, final-transition acknowledgment, revocation, and resuming the same signed submission.
- Setup and command documentation use native doctor paths, reuse existing signers, and describe authorized setup and recoverable errors directly.

Release coordination: publish both buyer packages before deploying the gateway's 0.3.0 pin. Deploy provider intake support before the gateway workflow and refresh the entity service registration so its schema and descriptions stay aligned. A develop push does not perform these release steps.

## 0.2.0 — 2026-09-04

### `@daski/pay`

- **`buy` carries the gateway's payment identifier.** 0.1.2 fixed
  `sign-payment` but left `buy` minting a fresh identifier after the
  challenge; its own mismatch check then refused every challenge with
  `DASKI_PAYMENT_IDENTIFIER_MISMATCH` before signing. The 0.1.2 changelog
  claimed `buy` proposed its identifier at challenge time and the gateway
  echoed it: the gateway never accepted a proposal, and `buy` never sent one.
  Neither published release could complete a purchase through `buy`; the
  harness proves the CLI through `sign-payment` only, which is why this was
  not caught (2026-09-04). Both commands now take the issued identifier as
  the ledger key, so the local record and `daski_list_my_orders` agree.
- **Reconciliation follows the gateway's `paymentMayHaveSettled` flag.** The
  ambiguous-code list (`PAYMENT_PENDING_RECONCILIATION`,
  `PAYMENT_OUTCOME_PENDING`) is now only the fallback for gateways without
  the flag. A `PAYMENT_IDENTIFIER_CONFLICT` flagged settled-maybe was recorded
  as `PENDING_RECONCILIATION` without reconciling, and `order status` on that
  intent told the operator to re-run `daski buy`, which an agent did against
  a gateway answer that said "do not re-sign" (2026-09-04). A refusal that
  says nothing settled (`paymentMayHaveSettled: false`, for example the
  gateway's new `PAYMENT_IDENTIFIER_UNKNOWN`) records the intent as
  `NOT_SETTLED`: it consumes no session budget and may be signed for again
  once the cause is fixed.
- **`order reconcile <handle|intentId>`.** The gateway's own answer for one
  payment identifier through `daski_list_my_orders` (filtered server-side,
  signing only the wallet-action read): the order's handle and state when it
  exists, `NOT_SETTLED` when the gateway lists nothing for the identifier,
  and "in flight" or "ambiguous" when the money is still moving. This is the
  remediation `order status` now names for an intent without a handle; the
  old text told the operator to re-run `daski buy`.
- **`doctor` blocks on an outdated release.** It reads the gateway's pinned
  buyer CLI from `/.well-known/mcp.json` (`buyerCli`, gateway 2026-09-04 and
  later) and reports `DASKI_CLI_OUTDATED` when this install is older; the
  report carries the pin under `gateway.pinnedCli`. A 0.1.0 install ran
  against a 0.1.2 pin unnoticed on 2026-09-04 because the pin lived only in
  the setup guide's prose. A gateway without the field reads as no pin.

### `@daski/x402-scheme`

- The `DASKI_POLICY_IDENTIFIER_ALREADY_ORDERED` remediation names
  `daski order reconcile <identifier>` instead of `order status <handle>`,
  which cannot run for an intent that never received a handle.

## 0.1.2 — 2026-09-03

### `@daski/pay`

- **`sign-payment` carries the gateway's payment identifier.** A challenge the
  caller obtained itself already has an identifier bound by the gateway
  (`payment-identifier.info.id`); 0.1.1 minted a fresh one, and the gateway,
  which looks a paid submission up by identifier, refused every such payment
  with `PAYMENT_IDENTIFIER_CONFLICT` before settlement. Found by the harness's
  published-CLI acceptance lane on its first live run against gateway v0.31.0
  (2026-09-03). The signed payload and the local order record now use the
  issued identifier; a fresh one is minted only for a challenge without one.
  A challenge bound to a different identifier than the one a purchase
  proposed is refused (`DASKI_PAYMENT_IDENTIFIER_MISMATCH`), never signed.
  *Correction (2026-09-04): this entry originally said `buy` was unaffected
  because it proposed its identifier at challenge time and the gateway echoed
  it. `buy` never sent a proposal and the gateway never accepted one, so
  0.1.2's `buy` refuses every gateway challenge with that mismatch before
  signing; see Unreleased.*

### `@daski/x402-scheme`

- Version bump only; `@daski/pay` pins it exactly.

## 0.1.1 — 2026-09-03

### `@daski/pay`

- **Reads gateway results from `structuredContent`.** Gateway v0.28.0
  (2026-09-01) moved every ordinary tool payload into MCP `structuredContent`
  and left a one-line summary in the text block; 0.1.0 read text only, so every
  gateway call parsed as empty and each site reported its own wrong diagnosis
  (`DASKI_OUTCOME_NOT_FOUND` for an outcome that existed, `DASKI_PURCHASE_FAILED`
  with `gateway: null`). `structuredContent` is now authoritative, with the JSON
  text block as the fallback, so the CLI reads gateways on either side of the
  change.
- **Reads the prepare tool's challenge.** `daski_get_payment_challenge` nests
  the x402 challenge under `paymentRequired` beside a `preflight`; 0.1.0
  expected a bare challenge and failed step one on every gateway that
  advertised the tool. The challenge is now read from `_meta`, the nested body,
  or a bare body, in that order, and `sign-payment` accepts the prepare tool's
  saved output as a challenge file.
- **Preflight is honoured.** A prepare result with `sufficient: false` stops
  with `DASKI_INSUFFICIENT_USDC` naming the payer, balance, network, and price
  before anything is signed; the gateway's one-sentence `approvalSummary` leads
  the approval prompt.
- **An unreadable success is never a refusal.** A result without an error and
  without a payload this CLI can read is `DASKI_GATEWAY_RESULT_UNREADABLE`, with
  the raw result attached and a remediation that depends on whether a signature
  has left the process. After a paid submit it routes into reconciliation
  instead of failing; `gateway: null` is gone from every error.
- **`doctor` proves the protocol.** One read-only MCP round trip
  (`daski_get_setup_guide`, else `daski_list_outcomes`) parsed with the CLI's
  own reader; `DASKI_GATEWAY_PROTOCOL_MISMATCH`, `DASKI_GATEWAY_MCP_UNREACHABLE`,
  and `DASKI_GATEWAY_TOOLS_MISSING` block. `/health/ready` alone had reported
  `ok: true` for a CLI that could not complete one call.
- **Key creation no longer advertises its bypass.** The non-TTY refusal tells
  the operator that a human must run `daski wallet create` in their own
  terminal; it no longer names `--yes-human-approved`, which an agent read as an
  instruction.
- **Windows:** the world-writable warning is skipped on `win32`, where Node's
  synthetic mode bits made it a permanent false positive.
- **Wire contract tests.** The gateway's wire fixtures are vendored under
  `test/fixtures/gateway-wire/` and every parser runs over them offline, so a
  gateway shape change fails a unit test here before it fails a purchase.

### `@daski/x402-scheme`

- **Sign-ready lifecycle challenges validate.** The gateway attaches the
  complete EIP-712 proposal as `signRequest` beside every wallet and
  order-action challenge; 0.1.0's closed-shape check refused that field as an
  open shape, so every order read, lifecycle action, and wallet query against
  the live gateway failed. The proposal is now set aside for the shape check and
  compared, field for field, with the typed data the validator recomputes;
  a difference is `DASKI_LIFECYCLE_SIGN_REQUEST_MISMATCH` and is refused. The
  bridge still signs only its own recomputation. `OrderActionExpectations`
  gains an optional `chainId` so the proposal's domain is checked too.

## 0.1.0 — 2026-09-02

Initial release.

### `@daski/x402-scheme`

- Composite Exact-EVM client plugin for the modular x402 v2 SDK. It wraps the
  stock handler rather than replacing it, keeps the `exact` scheme name, and
  delegates any challenge without `daski-order-binding` untouched.
- The policy validator: chain pinning, the closed 6-field
  `TransferWithAuthorization` type set, payer match, a splitter corroborated by
  two catalog sources, amount and human-owned caps, a sane window, an unused
  payment identifier, and lifecycle URIs and request hashes recomputed rather
  than accepted. Every failure is a structured `PolicyRefusal`, never a
  repaired payload.
- Recipe nonce recomputation (`recipe-bound-v1`, `recipe-bound-v2`), pinned by
  tests against an independently produced vector.

### `@daski/pay`

- The `daski` CLI: `doctor`, `wallet create|address|balance`, `buy`,
  `order status|artifact|confirm|input|cancel`, `sign-payment`. `--json`
  everywhere; every failure carries a stable code and a remediation.
- Caps that live only in `~/.daski/config.json` and that no flag or
  environment variable can raise; interrupted purchases reconciled, never
  re-signed; orders that survive the process that placed them.
- Key storage: OS keychain first, an scrypt + AES-256-GCM file as the
  fallback, and a sandbox-only environment variable that `doctor` flags.
- Signer adapters: `local`, verified by the conformance suite; `cdp` and
  `circle` as candidates pending conformance. The Circle adapter accepts EOA
  wallets only and refuses smart-contract accounts, whose ERC-1271 signatures
  the gateway's plain ECDSA recovery cannot verify.
- A `doctor` self-test for every signer: it signs a fixed, unsettleable
  vector, and the signature must recover to the adapter's own address with a
  low-s value before the signer is reported usable.
- A network-agnostic funding message from `doctor`: one sentence on every
  chain, naming only the address and the network.
- The conformance suite (`npm run conformance`), which spends testnet USDC and
  therefore refuses to start without `DASKI_CONFORMANCE_SPEND_OK=1`.
