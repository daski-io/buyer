/**
 * The command surface an agent reads: `daski help` says the package is a
 * command-line tool with no library API and lists the asset and free-skill
 * commands; `--input` takes one JSON object, inline or from a file; `--file`
 * repeats, one `<field>=<path>` each.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertKnownFlags, inputFlag, listFlag, parseArgs } from "../src/cli/args.js";
import { CliError } from "../src/cli/errors.js";
import { gatewayRefusalRemediation, stillBeingDelivered } from "../src/gateway/client.js";
import { purchaseFailure } from "../src/gateway/purchase.js";

const code = (wanted: string) => (error: unknown): boolean => error instanceof CliError && error.code === wanted;
const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "bin", "daski.js");

function daski(args: string[]): { stdout: string; status: number } {
  const home = mkdtempSync(join(tmpdir(), "daski-cli-surface-"));
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], {
      encoding: "utf8", env: { ...process.env, DASKI_HOME: home }, stdio: ["ignore", "pipe", "pipe"],
    });
    return { stdout, status: 0 };
  } catch (error) {
    const failed = error as { stdout?: string; status?: number };
    return { stdout: failed.stdout ?? "", status: failed.status ?? 1 };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test("help says it is a command-line tool, not a library, and lists the deliverables, asset and free-skill commands", () => {
  const { stdout, status } = daski(["help"]);
  assert.equal(status, 0);
  assert.match(stdout, /@daski\/pay is a command-line tool, not a library/);
  assert.match(stdout, /It has no API to import from a script\./);
  assert.match(stdout, /order deliverables <handle> \[--output-dir <dir>\]/);
  assert.doesNotMatch(stdout, /--order/);
  assert.match(stdout, /asset action --provider <id> --asset <providerAssetId\|identifier> --action <actionId>/);
  assert.match(stdout, /asset list \[--provider <id>\]/);
  assert.match(stdout, /free-skill --provider <id> --skill <skillId>/);
  assert.match(stdout, /\[--file <field>=<path>\]\.\.\./);
  assert.match(stdout, /--file logoUrl=\.\/logo\.png/);
});

test("--file repeats, each value a <field>=<path>, and a bad one is refused before anything is fetched", () => {
  const parsed = parseArgs(["free-skill", "--file", "logoUrl=./a.png", "--file=backUrl=./b=c.svg", "--json"]);
  assert.deepEqual(listFlag(parsed.lists, "file"), ["logoUrl=./a.png", "backUrl=./b=c.svg"]);
  assert.equal(parsed.flags.file, "backUrl=./b=c.svg", "the last value stays the flag's value");
  assert.deepEqual(listFlag(parsed.lists, "absent"), []);
  assert.throws(() => listFlag(parseArgs(["--file"]).lists, "file"), code("DASKI_FLAG_NEEDS_VALUE"));

  const base = ["free-skill", "--provider", "8327", "--skill", "preview-merchandise", "--json"];
  const malformed = daski([...base, "--file", "logo.png"]);
  assert.notEqual(malformed.status, 0);
  assert.equal(JSON.parse(malformed.stdout).error, "DASKI_FLAG_INVALID");
  const twice = daski([...base, "--file", "logoUrl=a.png", "--file", "logoUrl=b.png"]);
  assert.equal(JSON.parse(twice.stdout).error, "DASKI_FLAG_INVALID");
  const missing = daski([...base, "--file", "logoUrl=/nonexistent/daski-logo.png"]);
  assert.equal(JSON.parse(missing.stdout).error, "DASKI_FILE_UNREADABLE");
  const conflict = daski([...base, "--input", '{"logoUrl":"https://example.com/l.png"}', "--file", "logoUrl=/nonexistent/l.png"]);
  assert.equal(JSON.parse(conflict.stdout).error, "DASKI_FILE_INPUT_CONFLICT");
});

test("the new commands refuse unknown flags and missing values before doing anything", () => {
  const missing = daski(["free-skill", "--skill", "get-pricing", "--json"]);
  assert.notEqual(missing.status, 0);
  assert.equal(JSON.parse(missing.stdout).error, "DASKI_FLAG_REQUIRED");
  const unknown = daski(["asset", "action", "--action", "get-server", "--asset-id", "x", "--json"]);
  assert.equal(JSON.parse(unknown.stdout).error, "DASKI_UNKNOWN_FLAG");
  // 0.5.15's --order names the one command that replaced it.
  const removed = daski(["asset", "action", "--order", "ord_9", "--action", "get-inference-key", "--json"]);
  assert.notEqual(removed.status, 0);
  assert.equal(JSON.parse(removed.stdout).error, "DASKI_FLAG_REMOVED");
  assert.match(JSON.parse(removed.stdout).remediation, /daski order deliverables ord_9 --json/);
  const deliverables = daski(["order", "deliverables", "ord_9", "--output", "x", "--json"]);
  assert.equal(JSON.parse(deliverables.stdout).error, "DASKI_UNKNOWN_FLAG");
  const subcommand = daski(["asset", "use", "--json"]);
  assert.equal(JSON.parse(subcommand.stdout).error, "DASKI_UNKNOWN_SUBCOMMAND");
  const wait = daski(["free-skill", "--provider", "8327", "--skill", "get-pricing", "--wait", "soon", "--json"]);
  assert.equal(JSON.parse(wait.stdout).error, "DASKI_FLAG_INVALID");
});

test("a flag named like a built-in property is an unknown flag, never an inherited one", () => {
  const names = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "isPrototypeOf"];
  for (const name of names) {
    const parsed = parseArgs(["doctor", `--${name}`, "x", "--json"]);
    assert.throws(() => assertKnownFlags(parsed.flags, ["json"]),
      (error: unknown) => code("DASKI_UNKNOWN_FLAG")(error) && (error as CliError).message.includes(`--${name}`), name);
    assert.deepEqual(listFlag(parsed.lists, name), ["x"], name);
  }
  assert.deepEqual(listFlag(parseArgs([]).lists, "constructor"), [], "no flag given, no value");
  for (const [command, name] of [["free-skill", "constructor"], ["free-skill", "__proto__"], ["doctor", "toString"],
    ["budget", "valueOf"], ["order", "hasOwnProperty"]] as const) {
    const run = daski([command, ...(command === "order" ? ["status", "ord_9"] : []), `--${name}`, "--json"]);
    assert.notEqual(run.status, 0, `${command} --${name}`);
    assert.equal(JSON.parse(run.stdout).error, "DASKI_UNKNOWN_FLAG", `${command} --${name}`);
  }
});

test("--input is one JSON object, inline or from --input-file, never both", () => {
  assert.equal(inputFlag({}), undefined);
  assert.deepEqual(inputFlag({ input: '{"keyId":"inf_1"}' }), { keyId: "inf_1" });
  const dir = mkdtempSync(join(tmpdir(), "daski-input-"));
  try {
    const file = join(dir, "input.json");
    writeFileSync(file, '{"vcpu": 2}\n');
    assert.deepEqual(inputFlag({ "input-file": file }), { vcpu: 2 });
    assert.throws(() => inputFlag({ input: "{}", "input-file": file }), code("DASKI_INPUT_INVALID"));
    assert.throws(() => inputFlag({ "input-file": join(dir, "missing.json") }), code("DASKI_INPUT_INVALID"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.throws(() => inputFlag({ input: "keyId=inf_1" }), code("DASKI_INPUT_INVALID"));
  assert.throws(() => inputFlag({ input: "[1]" }), code("DASKI_INPUT_INVALID"));
  assert.throws(() => inputFlag({ input: true }), code("DASKI_FLAG_NEEDS_VALUE"));
});

test("next-step commands name the real order or intent when the CLI knows it", () => {
  const refusal = { content: [], isError: true, structuredContent: { code: "SETTLEMENT_TIMEOUT", message: "unknown outcome" } };
  assert.ok(purchaseFailure(refusal, { afterSubmit: true, intentId: "int_abc" }).remediation.includes("daski order reconcile int_abc"));
  assert.ok(gatewayRefusalRemediation("ORDER_ACTION_UNSUPPORTED", undefined, "ord_9")!.includes("daski order status ord_9"));
  assert.ok(gatewayRefusalRemediation("ARTIFACT_NOT_AVAILABLE", undefined, "ord_9")!.includes("daski order status ord_9 --json"));
  assert.ok(gatewayRefusalRemediation("ARTIFACT_NOT_AVAILABLE", { message: "The order is paid and still being delivered; it has no artifact yet" },
    "ord_9")!.includes("nothing failed"));
  assert.ok(gatewayRefusalRemediation("PROVIDER_LIFECYCLE_UNAVAILABLE", undefined)!.includes("daski order status <handle>"),
    "without a known order the placeholder stays");
  assert.ok(stillBeingDelivered("ARTIFACT_NOT_AVAILABLE", { message: "The order is paid and still being delivered; it has no artifact yet" }));
  assert.equal(stillBeingDelivered("ARTIFACT_NOT_AVAILABLE", { message: "The order has no artifact: it is neither completed nor recovered" }),
    false, "an order that ended without a result is not 'still being delivered'");
  // A gateway that states deliveryState is read by it, not by its wording.
  assert.ok(stillBeingDelivered("ARTIFACT_NOT_AVAILABLE", { message: "No artifact yet", deliveryState: "delivering" }));
  assert.equal(stillBeingDelivered("ARTIFACT_NOT_AVAILABLE",
    { message: "The order is paid and still being delivered; it has no artifact yet", deliveryState: "not_delivering" }), false);
});
