# Signer conformance

A signer is *supported* once the conformance suite has passed with it against
the sandbox gateway and the run is recorded with the release; until then
`doctor` reports it as a candidate, and it can still buy. The suite spends real
sandbox USDC, so it refuses to start without `DASKI_CONFORMANCE_SPEND_OK=1`.

## What the owner does once for the Circle agent wallet

The sandbox profile is Base Sepolia, and Circle keeps that session and wallet
apart from its main ones, so every Circle step below carries `--testnet`.

1. Set the wallet up with Circle's skill
   (`curl -sL https://agents.circle.com/skills/setup.md`), in your own
   terminal. Check `circle wallet status` before any login: each `--init`
   sends a new code, and request ids expire after ten minutes.
2. Log in with `--testnet`, create the wallet with
   `circle wallet create --testnet --output json`, deploy it with a zero-value
   transfer to itself, and fund it from Circle's faucet as the skill describes.
3. Run both signers against the sandbox from this repository:

   ```bash
   DASKI_CONFORMANCE_SPEND_OK=1 npm run conformance -- --profile sandbox --signer local --confirm
   DASKI_KEY_BACKEND=circle-agent DASKI_CONFORMANCE_SPEND_OK=1 npm run conformance -- --profile sandbox --signer circle-agent --confirm
   ```

   For the contract signer the suite stops at the validated EAS call. Its
   review goes through this CLI's Circle adapter, never `circle wallet
   execute` directly, which keeps no journal to resume or verify it; see
   [direct reviews](direct-reviews.md) and the qualification below.
4. Record both runs with the release evidence: the exact Circle CLI version
   (`circle --version`), the gateway version from `/.well-known/mcp.json`, and
   the facilitator responses.

## After the evidence exists

0.4.5 flips `circle-agent` to `conformance: verified` in the adapter's
`describe()`, on the owner's attestation that its run exists, which also ends
doctor's pending-conformance warning; the gateway's `signerClis.circle-agent`
moves to the version the run used, together with its pin on this package and
the harness pin. Base mainnet additionally requires
`CONFORMANCE_EVIDENCE_RECORDED=1` next to that evidence.

## Direct review execution qualification

Circle signing conformance does not qualify the new execution adapter. Keep
confirmation.directReview.circleExecute disabled until an explicitly authorized
live run records the shipped buyer and Circle CLI versions, estimation,
callHash-approved submit, timeout/read-only resume, replacement or revocation,
and intent-bound finalized EAS evidence. Use the [direct review workflow](direct-reviews.md).
The adapter runs every Circle CLI release from 1.2.0, so a live qualification
is of the buyer. It exercises the one build the run loaded, which the journal
records (`packageVersion`, `build`). A later build is covered only as far as
the offline adapter tests go. Only a qualified build's run that sent no
approval restores the prepared review
([qualified builds](direct-reviews.md#qualified-builds)), and adding a build
takes a reviewed buyer release. The weekly Circle CLI workflow is an early
warning: Circle's setup installs its latest release at once, so an agent may
run a build before CI has seen it. Dispatch the workflow with the version an
agent reports to check that one.
### Which buyer releases need a new live qualification

A live qualification covers a Circle review module and a Circle CLI build,
not one buyer version (decided 2026-12-19). The review module is the code that
runs a review in its own child process:
`packages/pay/src/signers/circleReview.ts`, `circleReviewChild.ts` and
`circleReviewTransport.ts`. `packages/pay/package.json` declares its hash as
`daski.circleReviewModule`, so every published `@daski/pay` carries it in
npm's metadata (`npm view @daski/pay@<version> daski`). The hash is the
SHA-256 of a JSON object that maps each file's path to the SHA-256 of its
text with LF line ends (`scripts/circle-review-module.mjs`). CI checks the
declaration (`npm run circle-review-module`); after a change to the module,
`npm run circle-review-module -- --write` declares the new hash. The package
proof refuses a packed `@daski/pay` that does not declare its source's hash.

A buyer release needs no live qualification when its declared hash and the
Circle CLI build of the last live run are both unchanged. The release
coordinator then only installs the published package and checks that it
lists that build among its qualified builds: no purchase, no review and no
Circle sign-in. A buyer release needs a new live run when:

- the review module changes, which includes `CIRCLE_REVIEW_QUALIFIED_BUILDS`
  in `circleReview.ts`, so adding a build is such a change; or
- the Circle CLI build the coordinator qualifies with changes.

A release published before the declaration existed (0.5.20 and earlier) is
qualified by its version, as before.

#### What the hash covers, and what guards the rest

The hash covers exactly three files: `packages/pay/src/signers/circleReview.ts`,
`circleReviewChild.ts` and `circleReviewTransport.ts`. It does not cover:

- the submit, restore and resume decisions in `commands/confirmation.ts`
  (`manageCircleReview`, the restore of a prepared review after a run that
  sent nothing, and `resumeCircleReview`);
- `vendorEnvironment` in `signers/circleAgent.ts`, which builds the review
  child's environment;
- the resolved dependencies (the lockfile's tree) and the compiler.

`confirmation.ts` changes often for reasons unrelated to Circle, so hashing it
would bring back a live qualification, and a Circle sign-in, for most buyer
releases. The guard for what the hash does not cover is the command-level
tests in `test/directConfirmation.test.ts`, which every CI run executes. They
run `confirmOrder` with `--submit`, check the journal, then run `--resume`,
through the real review child, a stub `@circle-fin/cli` installed as npm
installs it, and the fake of Circle's API (`test/circleVendorApi.ts`).
Nothing leaves the machine. A stub is no qualified build, so the test that
restores a refused run passes `confirmOrder` its own qualified-builds list,
which names the stub's hash. The other test keeps the buyer's own list and
shows that the stub's refused run stays open and `--resume` only reads.

Follow-up: at the next change to the review module, move the Circle flow of
`confirmation.ts` (submit, restore and resume) into a hashed file, so the
hash covers those decisions too.

If vendor history cannot expose an exact-call transaction ID or idempotency-key
mapping after a timeout, record that limitation and retain the unresolved journal;
do not manufacture a fresh key or claim execution conformance from estimation.

To generate that initial execution evidence while the normal capability is
disabled, an explicitly authorized Base Sepolia run can use the candidate lane
against an already prepared chosen review:

~~~bash
DASKI_CONFORMANCE_SPEND_OK=1 daski order confirm <handle> --submit --approve-call <callHash> --qualify-circle-execution --json
daski order confirm <handle> --resume --json
~~~

The flag requires explicit submit and the exact approved callHash, works only
on chain 84532, and records conformanceCandidate in the durable vendor journal.
It never bypasses mainnet qualification and does not create a new key on resume.
A recorded successful run can then qualify ordinary execution through the
gateway setting; a candidate submission alone is not a conformance result.
