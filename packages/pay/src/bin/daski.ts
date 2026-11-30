#!/usr/bin/env node
/**
 * The `daski` entry point.
 *
 * Every command supports `--json`. Every failure exits non-zero with a code
 * and a remediation. Nothing here signs anything: the commands do, and only
 * through the §4 validator.
 */
import { assertKnownFlags, boolFlag, inputFlag, listFlag, parseArgs, requireFlag, stringFlag } from "../cli/args.js";
import { CliError } from "../cli/errors.js";
import { emit, emitError } from "../cli/output.js";
import { runBuy } from "../commands/buy.js";
import { runDoctor } from "../commands/doctor.js";
import {
  orderArtifact, orderCancel, orderConfirm, orderImport, orderInput, orderStatus, orderSupport,
  orderReconcile,
} from "../commands/order.js";
import { assetAction, assetList } from "../commands/asset.js";
import { orderDeliverables } from "../commands/deliverables.js";
import { runFreeSkill } from "../commands/freeSkill.js";
import { runRequirements } from "../commands/requirements.js";
import { runSignPayment } from "../commands/signPayment.js";
import { createWallet, walletAddress, walletBalance } from "../commands/wallet.js";
import { CLI_VERSION } from "../version.js";
import { configureBudgets } from "../config.js";

/** Flags every command accepts. */
const GLOBAL_FLAGS = [
  "json", "profile", "signer", "cdp-account", "circle-wallet",
  "max-per-order", "session-cap",
] as const;

const USAGE = `daski ${CLI_VERSION} — the Daski buyer bridge

  The server proposes; this bridge validates against its own expectations and
  recomputes; your wallet signs; the gateway never sees your key.

  @daski/pay is a command-line tool, not a library: run these commands and
  read their --json output. It has no API to import from a script.

Commands
  doctor                              Readiness report, with a remediation per issue
  wallet create                       Generate a local EOA (requires human confirmation)
  wallet address                      Print the active payer address
  wallet balance                      Print native + USDC balances
  budget [--per-order <usdc|none>] [--total <usdc|none>] [--approval-above <usdc>]
                                      View or change optional spending settings
  requirements --provider <id> --outcome <id> [--request <file.json>]
                                      What the request still needs before a quote: missing or
                                      wrong fields, and the values only the provider knows
                                      (a planId, the terms version); prints nextRequest.
                                      Nothing is signed, quoted or ordered
  buy --provider <id> --outcome <id> --request <file.json> [--payer <addr>]
                                      Challenge, approve, validate, sign, submit, record
                                      After quote approval: repeat with --approve <approval.id>
  order status <handle>               Read an order's state
  order artifact <handle> [--output <file>]
                                      Write the result bytes to a file (never to stdout)
  order deliverables <handle> [--output-dir <dir>]
                                      After FULFILLED, get what you bought: the artifact and
                                      every owner action the order lists (an API key, a
                                      document), each in its own mode-600 file under
                                      ~/.daski/results/<handle>/; prints a manifest with
                                      complete: true|false, never a secret. Safe to run again
  order confirm <handle> --choice <Confirmed|NotConfirmed> [--submission <sponsored|direct>]
                                      Record the user's delivery review; the mode follows the signer
  order revoke-confirmation <handle>  Withdraw the active review
  order confirm <handle> --estimate   Circle: estimate the saved direct review; sends nothing
  order confirm <handle> --submit --approve-call <callHash>
                                      Circle: submit the approved direct review once the
                                      gateway advertises confirmation.directReview.circleExecute
  order confirm <handle> --resume     Reconcile a pending sponsored or Circle submission; never executes again
  order confirm <handle> --tx <hash>  Direct mode: record the hash the wallet's tool reported
  order confirm <handle> --check      Direct mode: verify the receipt, attestation and final state
  order confirm <handle> --abandon    Direct mode: drop a record with no executable transaction
  order input <handle> --request <file.json>
                                      Submit requested customer input
  order support <handle> --message <text> [--request-id <id>]
                                      Ask the provider for help with the order
  order cancel <handle>               Request cancellation
  order reconcile <handle|intentId>   Ask the gateway whether a payment settled; never re-signs
  order import                        Rehydrate the local order store from the gateway's history
  asset list [--provider <id>] [--cursor <cursor>]
                                      The assets this payer owns at its providers
  asset action --provider <id> --asset <providerAssetId|identifier> --action <actionId>
               [--input '<json>' | --input-file <file.json>] [--output <file>]
                                      Run an owner action on an asset you own (daski_use_asset),
                                      such as rotate or top-up: the CLI signs the gateway's
                                      challenge itself, with any signer; the result goes to a
                                      mode-600 file under ~/.daski/results (or --output), never
                                      to stdout
  free-skill --provider <id> --skill <skillId> [--service <slug>] [--input '<json>' | --input-file <file.json>]
             [--file <field>=<path>]... [--output <file>] [--wait <seconds>]
                                      Call a provider's public free skill, such as get-pricing;
                                      no wallet, nothing is paid or ordered. --file attaches a
                                      local file to a field the skill declares as a file input
                                      (e.g. --file logoUrl=./logo.png): its size and type are
                                      checked, it is uploaded to the provider, and the reference
                                      returned takes the field's place in the input
  sign-payment --challenge <file.json> [--provider <id> --outcome <id>]
                                      Validate, recompute, sign; print the paymentPayload

Global flags
  --json                              Machine-readable output
  --profile <name>                    Config profile (default: sandbox)
  --signer <local|circle-agent|cdp|circle>
                                      Override the profile's signer
  --cdp-account <name>                CDP account for --signer cdp (or DASKI_CDP_ACCOUNT)
  --circle-wallet <id|address>        Circle wallet id for --signer circle (or DASKI_CIRCLE_WALLET);
                                      the agent wallet address to select for --signer circle-agent
  --max-per-order <usdc>              Apply a temporary per-order budget
  --session-cap <usdc>                Apply a temporary total budget

Environment: DASKI_HOST_CLASS (durable|ephemeral), DASKI_KEY_BACKEND
(keychain|file|circle-agent|cdp|none), DASKI_KEYSTORE_PASSPHRASE_FILE (a mode-600
file holding the keystore passphrase, for sessions without a terminal).
New profiles use quote approval, with optional budgets. Doctor reports the
active configuration path. See https://github.com/daski-io/buyer#readme
`;

async function main(argv: string[]): Promise<number> {
  const { command, flags, lists } = parseArgs(argv);
  const json = boolFlag(flags, "json");
  const output = { json };

  if (command.length === 0 || command[0] === "help" || boolFlag(flags, "help")) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (command[0] === "version" || boolFlag(flags, "version")) {
    emit({ version: CLI_VERSION }, output);
    return 0;
  }

  const shared = {
    profile: stringFlag(flags, "profile"),
    signerOverride: stringFlag(flags, "signer"),
    cdpAccount: stringFlag(flags, "cdp-account"),
    circleWallet: stringFlag(flags, "circle-wallet"),
    maxPerOrderUsdc: stringFlag(flags, "max-per-order"),
    sessionCapUsdc: stringFlag(flags, "session-cap"),
  };

  switch (command[0]) {
    case "budget": {
      assertKnownFlags(flags, ["json", "profile", "per-order", "total", "approval-above"]);
      emit(configureBudgets({ profile: shared.profile, perOrder: stringFlag(flags, "per-order"),
        total: stringFlag(flags, "total"), approvalAbove: stringFlag(flags, "approval-above") }), output);
      return 0;
    }
    case "doctor": {
      assertKnownFlags(flags, GLOBAL_FLAGS);
      const report = await runDoctor(shared);
      emit({ ...report }, output);
      return report.ok ? 0 : 1;
    }

    case "wallet": {
      assertKnownFlags(flags, [...GLOBAL_FLAGS, "yes-human-approved"]);
      const walletOptions = {
        profile: shared.profile,
        signerOverride: shared.signerOverride,
        cdpAccount: shared.cdpAccount,
        circleWallet: shared.circleWallet,
        yesHumanApproved: boolFlag(flags, "yes-human-approved"),
      };
      switch (command[1]) {
        case "create": emit(await createWallet(walletOptions), output); return 0;
        case "address": emit(await walletAddress(walletOptions), output); return 0;
        case "balance": emit(await walletBalance(walletOptions), output); return 0;
        default:
          throw unknownSubcommand("wallet", command[1], ["create", "address", "balance"]);
      }
    }

    case "buy": {
      assertKnownFlags(flags, [...GLOBAL_FLAGS, "provider", "outcome", "request", "payer", "approve"]);
      const result = await runBuy({
        ...shared,
        providerAgentId: requireFlag(flags, "provider"),
        outcomeId: requireFlag(flags, "outcome"),
        requestFile: requireFlag(flags, "request"),
        payer: stringFlag(flags, "payer"),
        approved: stringFlag(flags, "approve"),
        json,
      });
      emit(result, output);
      return 0;
    }

    case "order": {
      if (command[1] === "import") {
        assertKnownFlags(flags, [...GLOBAL_FLAGS, "cursor"]);
        emit(await orderImport({ ...shared, json, cursor: stringFlag(flags, "cursor") }), output);
        return 0;
      }
      const handle = command[2];
      if (!handle) {
        throw new CliError({
          code: "DASKI_ORDER_HANDLE_REQUIRED",
          message: `\`daski order ${command[1] ?? "<action>"}\` needs an order handle.`,
          remediation: "Pass the handle printed by `daski buy`, or its intent id.",
        });
      }
      const base = { ...shared, handle, json };
      switch (command[1]) {
        case "status":
          assertKnownFlags(flags, GLOBAL_FLAGS);
          emit(await orderStatus(base), output);
          return 0;
        case "artifact":
          assertKnownFlags(flags, [...GLOBAL_FLAGS, "output"]);
          emit(await orderArtifact({ ...base, output: stringFlag(flags, "output") }), output);
          return 0;
        case "deliverables": {
          assertKnownFlags(flags, [...GLOBAL_FLAGS, "output-dir"]);
          const manifest = await orderDeliverables({ ...base, outputDir: stringFlag(flags, "output-dir") });
          emit(manifest, output);
          // Still being delivered is not a failure; an order left incomplete for any other reason is.
          return manifest.complete === true || manifest.state === "delivering" ? 0 : 1;
        }
        case "confirm":
        case "revoke-confirmation":
          assertKnownFlags(flags, [...GLOBAL_FLAGS, "choice", "resume", "acknowledge-final-transition",
            "submission", "tx", "check", "abandon", "reaffirm", "supersedes-operation", "supersedes-preparation", "acknowledge-same-nonce", "estimate", "submit", "approve-call", "qualify-circle-execution"]);
          emit(await orderConfirm({ ...base, confirmation: stringFlag(flags, "choice"),
            revoke: command[1] === "revoke-confirmation", resume: boolFlag(flags, "resume"),
            acknowledgeFinalTransition: boolFlag(flags, "acknowledge-final-transition"),
            qualifyCircleExecution: boolFlag(flags, "qualify-circle-execution"),
            estimate: boolFlag(flags, "estimate"), submit: boolFlag(flags, "submit"), approveCallHash: stringFlag(flags, "approve-call"),
            reaffirm: boolFlag(flags, "reaffirm"), supersedesOperationId: stringFlag(flags, "supersedes-operation"),
            supersedesPreparationId: stringFlag(flags, "supersedes-preparation"), acknowledgeSameNonce: boolFlag(flags, "acknowledge-same-nonce"),
            submission: stringFlag(flags, "submission"), tx: stringFlag(flags, "tx"),
            check: boolFlag(flags, "check"), abandon: boolFlag(flags, "abandon") }), output);
          return 0;
        case "cancel":
          assertKnownFlags(flags, GLOBAL_FLAGS);
          emit(await orderCancel(base), output);
          return 0;
        case "input":
          assertKnownFlags(flags, [...GLOBAL_FLAGS, "request"]);
          emit(await orderInput({ ...base, requestFile: requireFlag(flags, "request") }), output);
          return 0;
        case "support":
          assertKnownFlags(flags, [...GLOBAL_FLAGS, "message", "request-id"]);
          if (command.length > 3) {
            // An unquoted message would otherwise be cut at its first word.
            throw new CliError({
              code: "DASKI_UNEXPECTED_ARGUMENT",
              message: `Unexpected argument "${command[3]}" after the order handle.`,
              remediation: 'Quote the whole message as one argument: --message "<text>".',
            });
          }
          emit(await orderSupport({ ...base, message: requireFlag(flags, "message"),
            requestId: stringFlag(flags, "request-id") }), output);
          return 0;
        case "reconcile":
          assertKnownFlags(flags, GLOBAL_FLAGS);
          emit(await orderReconcile(base), output);
          return 0;
        default:
          throw unknownSubcommand("order", command[1],
            ["status", "artifact", "deliverables", "confirm", "revoke-confirmation", "input", "support", "cancel", "reconcile", "import"]);
      }
    }

    case "asset": {
      if (command[1] === "list") {
        assertKnownFlags(flags, [...GLOBAL_FLAGS, "provider", "cursor"]);
        emit(await assetList({ ...shared, json, providerAgentId: stringFlag(flags, "provider"),
          cursor: stringFlag(flags, "cursor") }), output);
        return 0;
      }
      if (command[1] === "action") {
        if ("order" in flags) {
          // 0.5.15 had --order; what an order delivered now comes from one command.
          const handle = typeof flags.order === "string" && /^[\w-]{1,128}$/.test(flags.order) ? flags.order : "<handle>";
          throw new CliError({
            code: "DASKI_FLAG_REMOVED",
            message: "`daski asset action --order` was removed in 0.5.16.",
            remediation: `To get what an order delivered, run: daski order deliverables ${handle} --json`,
          });
        }
        assertKnownFlags(flags, [...GLOBAL_FLAGS, "provider", "asset", "action", "input", "input-file", "output"]);
        emit(await assetAction({ ...shared, json, actionId: requireFlag(flags, "action"),
          providerAgentId: stringFlag(flags, "provider"), asset: stringFlag(flags, "asset"),
          input: inputFlag(flags), output: stringFlag(flags, "output") }), output);
        return 0;
      }
      throw unknownSubcommand("asset", command[1], ["list", "action"]);
    }

    case "requirements": {
      assertKnownFlags(flags, ["json", "profile", "provider", "outcome", "request"]);
      emit(await runRequirements({ profile: shared.profile, json, providerAgentId: requireFlag(flags, "provider"),
        outcomeId: requireFlag(flags, "outcome"), requestFile: stringFlag(flags, "request") }), output);
      return 0;
    }

    case "free-skill": {
      assertKnownFlags(flags, ["json", "profile", "provider", "skill", "service", "input", "input-file", "file", "output", "wait"]);
      const wait = stringFlag(flags, "wait");
      if (wait !== undefined && !/^\d{1,3}$/.test(wait)) {
        throw new CliError({ code: "DASKI_FLAG_INVALID", message: "--wait takes whole seconds, 0 to 999.",
          remediation: "Pass e.g. --wait 30." });
      }
      emit(await runFreeSkill({ profile: shared.profile, json, providerAgentId: requireFlag(flags, "provider"),
        skillId: requireFlag(flags, "skill"), service: stringFlag(flags, "service"), input: inputFlag(flags),
        files: listFlag(lists, "file"), output: stringFlag(flags, "output"),
        waitSeconds: wait === undefined ? undefined : Number(wait) }), output);
      return 0;
    }

    case "sign-payment": {
      assertKnownFlags(flags, [...GLOBAL_FLAGS, "challenge", "provider", "outcome", "approve"]);
      emit(await runSignPayment({
        ...shared,
        challengeFile: requireFlag(flags, "challenge"),
        providerAgentId: stringFlag(flags, "provider"),
        outcomeId: stringFlag(flags, "outcome"),
        approved: stringFlag(flags, "approve"),
        json,
      }), output);
      return 0;
    }

    default:
      throw new CliError({
        code: "DASKI_UNKNOWN_COMMAND",
        message: `Unknown command "${command[0]}".`,
        remediation: "Run `daski help` to see the available commands.",
      });
  }
}

function unknownSubcommand(group: string, given: string | undefined, known: string[]): CliError {
  return new CliError({
    code: "DASKI_UNKNOWN_SUBCOMMAND",
    message: `Unknown \`daski ${group}\` subcommand: ${given ?? "(none)"}`,
    remediation: `Use one of: ${known.map((name) => `daski ${group} ${name}`).join(", ")}`,
  });
}

const json = process.argv.includes("--json");
main(process.argv.slice(2))
  .then((code) => { process.exitCode = code; })
  .catch((error: unknown) => { process.exitCode = emitError(error, { json }); });
