/**
 * `daski free-skill` calls a provider's public free skill with the one
 * request shape the provider accepts: JSON-RPC `SendMessage`, header
 * `A2A-Version: 1.0`, the input as a data part and the skill id in the Daski
 * extension's metadata. The service and its endpoint are resolved through
 * the gateway's public service registry and the service's agent card.
 *
 * `--file <field>=<path>` attaches a local file to a field the skill declares
 * in `freeSkills[].fileInputs`: checked locally, uploaded to the declared
 * address, and the returned input merged before the skill is called.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CliError } from "../src/cli/errors.js";
import { DEFAULT_CONFIG } from "../src/config.js";
import { retryAfterSeconds, sniffMediaType, uploadTimeoutMs } from "../src/commands/fileUpload.js";
import { DASKI_A2A_EXTENSION, runFreeSkill, selectFreeSkill } from "../src/commands/freeSkill.js";
import { parseFileInputs, ServiceDirectory, type PublicService } from "../src/gateway/services.js";

const code = (wanted: string) => (error: unknown): boolean => error instanceof CliError && error.code === wanted;
const GATEWAY = DEFAULT_CONFIG.profiles.sandbox!.gatewayUrl;
const ORIGIN = "https://provider.example";

const service = (slug: string, extra: Record<string, unknown> = {}) => ({
  providerAgentId: "8327", serviceId: `0x${slug.length.toString(16).padStart(2, "0").repeat(32)}`,
  agentCardUrl: `${ORIGIN}/agent-cards/${slug}.json`, service: { slug }, skills: [], ownerActions: [], freeSkills: [], ...extra,
});
const registry = { services: [
  service("ai-inference", { freeSkills: [{ skillId: "get-inference-pricing", name: "Get Inference Pricing", description: "Prices",
    documentationUrl: `${ORIGIN}/skills/ai-inference/get-inference-pricing.md` }] }),
  service("server-hosting", { freeSkills: [{ skillId: "get-pricing", name: "Get Server Pricing", description: "Preview",
    documentationUrl: `${ORIGIN}/skills/server-hosting/get-pricing.md` }] }),
  service("mailboxes", { skills: [
    { skillId: "get-pricing", contract: { paymentRequired: false, requiresAssetOwnership: false, assetType: null }, presentation: { name: "Pricing" } },
    { skillId: "create-mailbox", contract: { paymentRequired: true, requiresAssetOwnership: false, assetType: null } },
    { skillId: "change-password", contract: { paymentRequired: false, requiresAssetOwnership: true, assetType: "mailbox" } },
  ] }),
  service("hosted-elsewhere", { providerAgentId: "10763" }),
  service("logo-merchandise", { freeSkills: [{ skillId: "preview-merchandise", name: "Preview Merchandise", description: "Mockups",
    documentationUrl: null, fileInputs: [{ field: "logoUrl", mediaTypes: ["image/png", "image/jpeg", "image/svg+xml"], maxBytes: 20_971_520,
      uploadUrl: `${ORIGIN}/files/logo-merchandise/preview-merchandise/logoUrl` }] }] }),
  service("print-studio", { freeSkills: [{ skillId: "preview-print", name: "Preview Print", description: "Front and back",
    documentationUrl: null, fileInputs: ["frontUrl", "backUrl"].map((field) => ({ field, mediaTypes: ["image/png"], maxBytes: 1_048_576,
      uploadUrl: `${ORIGIN}/files/print-studio/preview-print/${field}` })) }] }),
] };
const card = (slug: string) => ({ name: slug, supportedInterfaces: [{ url: `${ORIGIN}/a2a/${slug}`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }] });
const task = (state: string, data: unknown, id = "task-1") => ({
  id, status: { state, message: { role: "ROLE_AGENT", parts: [{ kind: "text", text: "Here is the price." }] } },
  artifacts: [
    { artifactId: "a1", name: "pricing_quote", parts: [{ kind: "data", data }] },
    { artifactId: `anonymous_task_access-${id}`, name: "anonymous_task_access", parts: [{ kind: "data", data: { taskAccessToken: "t".repeat(43) } }] },
  ],
});

interface Sent {
  url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | undefined; redirect: string | undefined;
  bytes?: Buffer;
}

type UploadHandler = (bytes: Buffer, headers: Record<string, string>, url: string) => Response;

function fakeFetch(answers: (body: Record<string, unknown>) => unknown, cards: Record<string, unknown> = {}, upload?: UploadHandler) {
  const sent: Sent[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    const bytes = init?.body instanceof Uint8Array ? Buffer.from(init.body) : undefined;
    sent.push({ url, method: init?.method ?? "GET", headers, body, redirect: init?.redirect, ...(bytes ? { bytes } : {}) });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (url.startsWith(`${ORIGIN}/files/`)) {
      if (!upload) throw new Error("no upload expected");
      return upload(bytes!, headers, url);
    }
    if (url.startsWith(`${GATEWAY}/public/v3/services?providerAgentId=`)) {
      const provider = new URL(url).searchParams.get("providerAgentId");
      return json({ services: registry.services.filter((item) => item.providerAgentId === provider) });
    }
    const slug = /\/agent-cards\/([a-z-]+)\.json$/.exec(url)?.[1];
    if (slug) return json(cards[slug] ?? card(slug));
    if (url.startsWith(`${ORIGIN}/a2a/`)) return json(answers(body!));
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  return { impl, sent };
}

async function withHome(run: () => Promise<void>): Promise<void> {
  const previous = process.env.DASKI_HOME;
  const home = mkdtempSync(join(tmpdir(), "daski-free-skill-"));
  process.env.DASKI_HOME = home;
  try { await run(); } finally {
    if (previous === undefined) delete process.env.DASKI_HOME; else process.env.DASKI_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  }
}

test("the request is the one shape the provider accepts, sent to the service's JSON-RPC endpoint", async () => {
  await withHome(async () => {
    const quote = { vcpu: 2, ramGiB: 4, hourlyRateUsd: "0.02" };
    const { impl, sent } = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_COMPLETED", quote) }));
    const input = { vcpu: 2, ramGiB: 4, storageGiB: 32, hours: 1 };
    const printed = await runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting",
      input, fetch: impl });
    assert.equal(printed.endpoint, `${ORIGIN}/a2a/server-hosting`);
    assert.equal(printed.state, "completed");
    assert.deepEqual(printed.result, quote, "the data part, without the anonymous access token");
    assert.equal(printed.providerMessage, "Here is the price.", "the provider's words are labelled as the provider's");
    assert.equal("message" in printed, false);
    assert.ok(!JSON.stringify(printed).includes("t".repeat(43)));

    const call = sent.find((item) => item.method === "POST")!;
    assert.equal(call.headers["A2A-Version"], "1.0");
    assert.equal(call.headers["content-type"], "application/json");
    assert.equal(call.body!.jsonrpc, "2.0");
    assert.equal(call.body!.method, "SendMessage");
    const message = (call.body!.params as { message: Record<string, unknown> }).message;
    assert.deepEqual(message.parts, [{ kind: "data", data: input }]);
    assert.deepEqual(message.metadata, { [DASKI_A2A_EXTENSION]: { skillId: "get-pricing" } });
    assert.equal(message.role, "ROLE_USER");
    assert.equal(typeof message.messageId, "string");
    assert.deepEqual(sent.map((item) => item.method), ["GET", "GET", "POST"], "registry, agent card, the call; nothing signed");
    assert.deepEqual(sent.slice(1).map((item) => item.redirect), ["error", "error"], "the card and the call never follow a redirect");
  });
});

test("the service is found from the provider's free skills; a skill offered twice needs --service", async () => {
  await withHome(async () => {
    const { impl } = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_COMPLETED", { ok: true }) }));
    const printed = await runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-inference-pricing", fetch: impl });
    assert.equal(printed.service, "ai-inference");
    await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", fetch: impl }),
      (error: unknown) => code("DASKI_FREE_SKILL_AMBIGUOUS")(error) &&
        /--service <slug>, one of server-hosting, mailboxes/.test((error as CliError).remediation));
    // A free listing that needs no asset is served the same way; one that needs an asset or payment is not free.
    assert.equal((await runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "mailboxes", fetch: impl })).service,
      "mailboxes");
    for (const skillId of ["create-mailbox", "change-password", "get-inference-key"]) {
      await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId, fetch: impl }),
        (error: unknown) => code("DASKI_FREE_SKILL_NOT_FOUND")(error) &&
          JSON.stringify((error as CliError).details.available).includes("get-inference-pricing"), skillId);
    }
  });
});

test("a refusal, a failed task and an endpoint that is not https are reported, and a working task is polled", async () => {
  await withHome(async () => {
    const refusing = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Missing required fields: hours" } }));
    await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting", fetch: refusing.impl }),
      (error: unknown) => code("DASKI_FREE_SKILL_REFUSED")(error) && !/hours/.test((error as CliError).message) &&
        (error as CliError).details.providerMessage === "Missing required fields: hours" &&
        (error as CliError).remediation.includes(`${ORIGIN}/skills/server-hosting/get-pricing.md`));
    // An answer to another request is not this request's answer.
    const confused = fakeFetch(() => ({ jsonrpc: "2.0", id: "someone-else", result: task("TASK_STATE_COMPLETED", {}) }));
    await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting", fetch: confused.impl }),
      code("DASKI_FREE_SKILL_UNREADABLE"));

    const failing = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_FAILED", {}) }));
    await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting", fetch: failing.impl }),
      code("DASKI_FREE_SKILL_FAILED"));

    // The card decides only an https endpoint on its own origin: never plain http, loopback or another host.
    for (const url of ["http://provider.example/a2a/x", "http://127.0.0.1:8080/a2a/x", "http://localhost/a2a/x",
      "https://elsewhere.example/a2a/x"]) {
      const plain = fakeFetch(() => ({}), { "server-hosting": { supportedInterfaces: [{ url, protocolBinding: "JSONRPC" }] } });
      await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting", fetch: plain.impl }),
        code("DASKI_FREE_SKILL_NO_ENDPOINT"), url);
      assert.equal(plain.sent.some((item) => item.method === "POST"), false, `nothing is sent to ${url}`);
    }

    let polls = 0;
    const slow = fakeFetch((body) => {
      if (body.method === "SendMessage") return { jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_WORKING", {}) };
      polls += 1;
      assert.deepEqual(body.params, { id: "task-1", taskAccessToken: "t".repeat(43) });
      return { jsonrpc: "2.0", id: body.id, result: task(polls < 2 ? "TASK_STATE_WORKING" : "TASK_STATE_COMPLETED", { done: true }) };
    });
    const printed = await runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting",
      fetch: slow.impl, pollMs: 1 });
    assert.equal(printed.state, "completed");
    assert.deepEqual(printed.result, { done: true });
    assert.equal(polls, 2);
  });
});

test("an agent card that is not https is not read", async () => {
  await withHome(async () => {
    const saved = registry.services[1]!.agentCardUrl;
    registry.services[1]!.agentCardUrl = "http://provider.example/agent-cards/server-hosting.json";
    try {
      const { impl, sent } = fakeFetch(() => ({}));
      await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting", fetch: impl }),
        code("DASKI_FREE_SKILL_NO_ENDPOINT"));
      assert.equal(sent.length, 1, "only the registry was read");
    } finally {
      registry.services[1]!.agentCardUrl = saved;
    }
  });
});

test("--output writes the answer to a mode-600 file instead of printing it", async () => {
  await withHome(async () => {
    const dir = mkdtempSync(join(tmpdir(), "daski-free-skill-out-"));
    try {
      const { impl } = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_COMPLETED", { price: "1" }) }));
      const output = join(dir, "pricing.json");
      const printed = await runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting",
        fetch: impl, output });
      assert.equal(printed.resultWrittenTo, output);
      assert.equal("result" in printed, false);
      assert.deepEqual(JSON.parse(readFileSync(output, "utf8")), { price: "1" });
      if (process.platform !== "win32") assert.equal(statSync(output).mode & 0o777, 0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("ids are checked before anything is fetched", async () => {
  const unreachable = (async () => { throw new Error("nothing may be fetched"); }) as unknown as typeof fetch;
  await assert.rejects(runFreeSkill({ json: true, providerAgentId: "abc", skillId: "get-pricing", fetch: unreachable }),
    code("DASKI_PROVIDER_ID_INVALID"));
  await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "Get Pricing", fetch: unreachable }),
    code("DASKI_FREE_SKILL_ID_INVALID"));
  const services = registry.services.slice(0, 2).map((item) => ({ ...item, serviceId: item.serviceId, slug: item.service.slug,
    skills: [], ownerActions: [], freeSkills: item.freeSkills })) as unknown as PublicService[];
  assert.equal(selectFreeSkill(services, "8327", "get-pricing").service.slug, "server-hosting");
});

// ---- --file: file inputs ----

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(56, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 3)]);
const SVG = Buffer.from('﻿<?xml version="1.0"?>\n<!-- Daski -->\n<!DOCTYPE svg>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>\n');
const UPLOAD_URL = `${ORIGIN}/files/logo-merchandise/preview-merchandise/logoUrl`;
const LOGO_ID = "lgo_0123456789abcdef01234567";
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const created = (input: unknown, file?: unknown) => (bytes: Buffer, headers: Record<string, string>) =>
  new Response(JSON.stringify({ input, file: file ?? { mediaType: headers["content-type"], bytes: bytes.length, sha256: sha256(bytes) },
    details: { logo: { format: "png", width: 2400, height: 842, vector: false, notes: [] } } }),
  { status: 201, headers: { "content-type": "application/json" } });
const refusedWith = (status: number, code: string, message: string, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify({ error: { code, message } }), { status, headers: { "content-type": "application/json", ...headers } });
const preview = (body: Record<string, unknown>) =>
  ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_COMPLETED", { logoId: LOGO_ID, previews: [] }) });

async function withFiles(run: (write: (name: string, bytes: Buffer) => string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "daski-free-skill-files-"));
  try {
    await withHome(() => run((name, bytes) => { const path = join(dir, name); writeFileSync(path, bytes); return path; }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const merch = { json: true, providerAgentId: "8327", skillId: "preview-merchandise" } as const;
const noFetch = (async () => { throw new Error("nothing may be fetched"); }) as unknown as typeof fetch;

test("--file uploads the file to the declared address, merges the returned logoId and calls the skill", async () => {
  await withFiles(async (write) => {
    const path = write("logo.png", PNG);
    const { impl, sent } = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
    const selections = [{ product: "mug", colors: ["white"] }];
    const printed = await runFreeSkill({ ...merch, input: { selections }, files: [`logoUrl=${path}`], fetch: impl });

    assert.deepEqual(sent.map((item) => `${item.method} ${item.url.replace(/\?.*$/, "")}`), [
      `GET ${GATEWAY}/public/v3/services`, `GET ${ORIGIN}/agent-cards/logo-merchandise.json`,
      `POST ${UPLOAD_URL}`, `POST ${ORIGIN}/a2a/logo-merchandise`,
    ], "registry, card, the upload, then the skill");
    const upload = sent[2]!;
    assert.deepEqual(upload.bytes, PNG, "the file's bytes and nothing else");
    assert.equal(upload.headers["content-type"], "image/png");
    assert.equal(upload.headers["content-length"], String(PNG.length));
    assert.equal(upload.redirect, "manual", "an upload never follows a redirect: it sees the redirect and reports it");
    const message = (sent[3]!.body!.params as { message: { parts: { data: Record<string, unknown> }[] } }).message;
    assert.deepEqual(message.parts[0]!.data, { selections, logoId: LOGO_ID }, "the returned input takes logoUrl's place");

    assert.deepEqual(printed.uploads, [{ field: "logoUrl", mediaType: "image/png", bytes: PNG.length, sha256: sha256(PNG) }]);
    assert.deepEqual(printed.uploadedInput, { logoId: LOGO_ID }, "the reference, to reuse without uploading again");
    assert.deepEqual(printed.result, { logoId: LOGO_ID, previews: [] });
    assert.ok(!JSON.stringify(printed).includes(path), "the JSON output names no local path");
  });
});

test("an SVG, a JPEG and a PDF are typed by their content, not their name", async () => {
  assert.equal(sniffMediaType(SVG), "image/svg+xml");
  assert.equal(sniffMediaType(Buffer.from("%PDF-1.7\n%\xe2\xe3\n1 0 obj", "latin1")), "application/pdf");
  assert.equal(sniffMediaType(Buffer.from(" %PDF-1.7", "latin1")), null, "the signature starts the file, as the provider reads it");
  assert.equal(sniffMediaType(JPEG), "image/jpeg");
  assert.equal(sniffMediaType(PNG), "image/png");
  assert.equal(sniffMediaType(Buffer.from("<html><svg></svg></html>")), null);
  assert.equal(sniffMediaType(Buffer.from("GIF89a....")), null);
  await withFiles(async (write) => {
    const path = write("logo.png", SVG);
    const { impl, sent } = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
    const printed = await runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: impl });
    assert.equal(sent.find((item) => item.url === UPLOAD_URL)!.headers["content-type"], "image/svg+xml");
    assert.equal((printed.uploads as { mediaType: string }[])[0]!.mediaType, "image/svg+xml");
  });
});

/** A binary STL whose header holds `header` and whose count says `count`; `triangles` are really there. */
function binaryStl(header: string, triangles: number, count = triangles): Buffer {
  const bytes = Buffer.alloc(84 + 50 * triangles);
  bytes.write(header, 0, 80, "latin1");
  bytes.writeUInt32LE(count, 80);
  return bytes;
}
const FACET = "  facet normal 0 0 1\n    outer loop\n      vertex 0 0 0\n      vertex 1.5e+1 0 0\n      vertex 0 -2.5 0\n" +
  "    endloop\n  endfacet\n";
const asciiStl = (body: string, name = " part") => Buffer.from(`solid${name}\n${body}endsolid${name}\n`, "latin1");

test("an STL is typed by its structure: binary first, then ASCII, and never when truncated", () => {
  const typed: [string, Buffer][] = [
    ["binary", binaryStl("Exported by CAD", 12)],
    ["binary, one triangle", binaryStl("", 1)],
    ["binary whose header begins with solid", binaryStl("solid part", 12)],
    ["ASCII", asciiStl(FACET)],
    ["ASCII without a name", asciiStl(FACET, "")],
    ["ASCII with CRLF line ends", Buffer.from(asciiStl(FACET + FACET).toString("latin1").replaceAll("\n", "\r\n"), "latin1")],
    ["ASCII without a final line end", asciiStl(FACET).subarray(0, -1)],
    ["ASCII padded with spaces", Buffer.concat([asciiStl(FACET), Buffer.alloc(9_000, " ")])],
    ["ASCII with an undefined normal", asciiStl(FACET.replace("0 0 1", "nan nan nan"))],
    ["ASCII, two solids, the first empty", Buffer.concat([asciiStl("", " a"), asciiStl(FACET, " b")])],
  ];
  for (const [name, bytes] of typed) assert.equal(sniffMediaType(bytes), "model/stl", name);

  const solid = binaryStl("solid part", 12);
  const text = asciiStl(FACET + FACET);
  const untyped: [string, Buffer][] = [
    ["binary, truncated", binaryStl("part", 12).subarray(0, -1)],
    ["binary, cut inside its preamble", binaryStl("part", 12).subarray(0, 83)],
    ["binary beginning with solid, truncated", solid.subarray(0, -50)],
    ["binary with bytes after its triangles", Buffer.concat([solid, Buffer.alloc(1)])],
    ["binary, zero triangles", binaryStl("solid part", 0)],
    ["binary, a count its size does not match", binaryStl("part", 12, 0xffff_ffff)],
    ["ASCII, cut before endsolid", text.subarray(0, text.lastIndexOf("endsolid"))],
    ["ASCII, cut inside endsolid", text.subarray(0, text.lastIndexOf("endsolid") + 5)],
    ["ASCII, cut inside a facet", text.subarray(0, text.lastIndexOf("vertex"))],
    ["ASCII, zero facets", asciiStl("")],
    ["ASCII, only an incomplete facet", asciiStl(FACET.replace("    endloop\n", ""))],
    ["ASCII, a facet of two vertices", asciiStl(FACET.replace("      vertex 0 0 0\n", ""))],
    ["prose that begins with solid", Buffer.from("solid advice\nendsolid is not enough\n")],
    ["a longer first word", Buffer.concat([Buffer.from("solidify\n"), asciiStl(FACET).subarray(6)])],
  ];
  for (const [name, bytes] of untyped) assert.equal(sniffMediaType(bytes), null, name);
  assert.equal(sniffMediaType(asciiStl(FACET).subarray(0, 40), 400), null, "the first bytes of an ASCII STL do not show it whole");
});

test("an ASCII STL near 10 MB is typed in one pass, also when no facet is complete", () => {
  const limit = 10_000_000;
  const fill = (piece: string, last: string) =>
    asciiStl(piece.repeat(Math.floor((limit - 200 - last.length) / piece.length)) + last);
  // The whole file is read before the answer: many broken facets, with and without a complete one at the end.
  const broken = "facet normal 0 0 1 outer loop vertex 0 0 0 vertex 1 0 0\n";
  const slow: [string, Buffer, string | null][] = [
    ["a model", fill(FACET, ""), "model/stl"],
    ["a complete facet at the very end", fill(broken, FACET), "model/stl"],
    ["no complete facet", fill(broken, ""), null],
    ["one-letter words", fill("f ", ""), null],
    ["one long word", fill("f", "\n"), null],
    ["blank", fill(" ", "\n"), null],
  ];
  for (const [name, bytes, expected] of slow) {
    assert.ok(bytes.length > 9_900_000 && bytes.length <= limit, name);
    const started = performance.now();
    assert.equal(sniffMediaType(bytes), expected, name);
    const took = performance.now() - started;
    // Milliseconds in practice; the margin is for a busy CI machine, and a quadratic pass would take hours.
    assert.ok(took < 5_000, `${name} took ${Math.round(took)} ms`);
  }
});

test("--file sends an STL as model/stl where the field takes one, and refuses it elsewhere before it is sent", async () => {
  const merchService = registry.services.find((item) => item.service.slug === "logo-merchandise")!;
  const declaration = (merchService.freeSkills[0] as unknown as { fileInputs: { mediaTypes: string[]; maxBytes: number }[] }).fileInputs[0]!;
  const saved = { ...declaration };
  await withFiles(async (write) => {
    try {
      declaration.mediaTypes = ["model/stl"];
      // Longer than the first read, so the ASCII file is typed from all of it.
      const ascii = asciiStl(FACET.repeat(200));
      assert.ok(ascii.length > 8_192);
      for (const [name, bytes] of [["binary.stl", binaryStl("solid part", 400)], ["ascii.stl", ascii]] as const) {
        const { impl, sent } = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
        const printed = await runFreeSkill({ ...merch, files: [`logoUrl=${write(name, bytes)}`], fetch: impl });
        const upload = sent.find((item) => item.url === UPLOAD_URL)!;
        assert.equal(upload.headers["content-type"], "model/stl", name);
        assert.deepEqual(upload.bytes, bytes, name);
        assert.deepEqual(printed.uploads, [{ field: "logoUrl", mediaType: "model/stl", bytes: bytes.length, sha256: sha256(bytes) }]);
      }
      // Truncated: not typed, and the advice names the likely cause.
      for (const [name, bytes] of [["cut-binary.stl", binaryStl("solid part", 400).subarray(0, -1)], ["cut-ascii.stl", ascii.subarray(0, -20)]] as const) {
        const { impl, sent } = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
        await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${write(name, bytes)}`], fetch: impl }),
          (error: unknown) => code("DASKI_FILE_TYPE_UNRECOGNIZED")(error) &&
            /PNG, JPEG, SVG, PDF or STL/.test((error as CliError).message) && /truncated STL/.test((error as CliError).remediation), name);
        assert.equal(sent.length, 1, "only the registry was read");
      }
      // Over the field's limit: the advice suits a model too.
      declaration.maxBytes = 1_024;
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${write("big.stl", ascii)}`], fetch: fakeFetch(preview).impl }),
        (error: unknown) => code("DASKI_FILE_TOO_LARGE")(error) && /3D model with fewer triangles/.test((error as CliError).remediation));
      // A field that takes only images refuses it as not accepted.
      Object.assign(declaration, saved);
      const refused = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${write("part.stl", ascii)}`], fetch: refused.impl }),
        (error: unknown) => code("DASKI_FILE_TYPE_NOT_ACCEPTED")(error) && (error as CliError).details.mediaType === "model/stl");
      assert.equal(refused.sent.length, 1, "only the registry was read");
    } finally {
      Object.assign(declaration, saved);
    }
  });
});

test("a file the CLI cannot type, or one the field does not take, is refused before it is sent", async () => {
  await withFiles(async (write) => {
    // Not PNG, JPEG, SVG, PDF or STL by content, whatever its name: refused once the declaration is read, before the provider is called.
    const text = write("logo.png", Buffer.from("not an image"));
    const untyped = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${text}`], fetch: untyped.impl }), code("DASKI_FILE_TYPE_UNRECOGNIZED"));
    assert.equal(untyped.sent.length, 1, "only the registry was read");
    // The declaration is checked first: an undeclared field says so, whatever the file is.
    await assert.rejects(runFreeSkill({ ...merch, files: [`artworkUrl=${text}`], fetch: untyped.impl }),
      code("DASKI_FILE_INPUT_NOT_DECLARED"));

    // Before anything is fetched: a file that is missing, empty, not a regular file, or over 100 MB.
    const empty = write("empty.png", Buffer.alloc(0));
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${empty}`], fetch: noFetch }), code("DASKI_FILE_UNREADABLE"));
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${join(tmpdir(), "daski-no-such-file.png")}`], fetch: noFetch }),
      code("DASKI_FILE_UNREADABLE"));
    const folder = write("folder.png", Buffer.alloc(0));
    rmSync(folder);
    mkdirSync(folder);
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${folder}`], fetch: noFetch }),
      (error: unknown) => code("DASKI_FILE_UNREADABLE")(error) && /not a regular file/.test((error as CliError).message));
    const huge = write("huge.png", PNG);
    truncateSync(huge, 104_857_601); // Sparse: the size is what is checked, before any byte past the head is read.
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${huge}`], fetch: noFetch }),
      (error: unknown) => code("DASKI_FILE_TOO_LARGE")(error) && (error as CliError).details.maxFileInputBytes === 104_857_600 &&
        !("maxBytes" in (error as CliError).details) && /any file input can accept/.test((error as CliError).message) &&
        !/logoUrl takes/.test((error as CliError).message));

    // A JPEG where the declaration takes only PNG: refused after the registry read, before the provider is called.
    const merchService = registry.services.find((item) => item.service.slug === "logo-merchandise")!;
    const declaration = (merchService.freeSkills[0] as unknown as { fileInputs: { mediaTypes: string[]; maxBytes: number }[] }).fileInputs[0]!;
    const saved = { ...declaration, mediaTypes: [...declaration.mediaTypes] };
    try {
      declaration.mediaTypes = ["image/png"];
      const jpeg = write("logo.jpg", JPEG);
      const { impl, sent } = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${jpeg}`], fetch: impl }),
        (error: unknown) => code("DASKI_FILE_TYPE_NOT_ACCEPTED")(error) && (error as CliError).details.mediaType === "image/jpeg");
      assert.equal(sent.length, 1, "only the registry was read");

      // A PDF where the field takes PDFs, as a certified translation's documentUrl does: sent as application/pdf.
      declaration.mediaTypes = ["application/pdf"];
      const pdf = write("certificate.pdf", Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Page >>\nendobj\n%%EOF\n", "latin1"));
      const pdfFetch = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
      const printedPdf = await runFreeSkill({ ...merch, files: [`logoUrl=${pdf}`], fetch: pdfFetch.impl });
      assert.equal(pdfFetch.sent.find((item) => item.url === UPLOAD_URL)!.headers["content-type"], "application/pdf");
      assert.equal((printedPdf.uploads as { mediaType: string }[])[0]!.mediaType, "application/pdf");
      // A PDF where the field takes only images: typed, then refused as not accepted, before the provider is called.
      declaration.mediaTypes = ["image/png"];
      const refusedPdf = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${pdf}`], fetch: refusedPdf.impl }),
        (error: unknown) => code("DASKI_FILE_TYPE_NOT_ACCEPTED")(error) && (error as CliError).details.mediaType === "application/pdf");
      assert.equal(refusedPdf.sent.length, 1, "only the registry was read");

      // Larger than the declared limit: refused from its size, before anything is sent.
      declaration.mediaTypes = saved.mediaTypes;
      declaration.maxBytes = 32;
      const big = write("big.png", PNG);
      const oversize = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${big}`], fetch: oversize.impl }),
        (error: unknown) => code("DASKI_FILE_TOO_LARGE")(error) && (error as CliError).details.maxBytes === 32 &&
          (error as CliError).details.bytes === PNG.length);
      assert.equal(oversize.sent.length, 1, "only the registry was read");
    } finally {
      Object.assign(declaration, saved);
    }
  });
});

test("a field the skill does not declare, or one --input also sets, is refused with the way to give a link", async () => {
  await withFiles(async (write) => {
    const path = write("logo.png", PNG);
    const { impl, sent } = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
    await assert.rejects(runFreeSkill({ ...merch, files: [`artworkUrl=${path}`], fetch: impl }),
      (error: unknown) => code("DASKI_FILE_INPUT_NOT_DECLARED")(error) && /takes no file in "artworkUrl"/.test((error as CliError).message) &&
        /It takes a file in: logoUrl/.test((error as CliError).remediation) && /HTTPS link in --input/.test((error as CliError).remediation));
    await assert.rejects(runFreeSkill({ json: true, providerAgentId: "8327", skillId: "get-pricing", service: "server-hosting",
      files: [`logoUrl=${path}`], fetch: impl }),
    (error: unknown) => code("DASKI_FILE_INPUT_NOT_DECLARED")(error) && /takes no file uploads/.test((error as CliError).remediation) &&
      /--input '\{"logoUrl":"https:\/\/…"\}'/.test((error as CliError).remediation));
    assert.equal(sent.some((item) => item.method === "POST"), false, "nothing was uploaded or called");

    await assert.rejects(runFreeSkill({ ...merch, input: { logoUrl: "https://example.com/logo.png" }, files: [`logoUrl=${path}`],
      fetch: noFetch }), code("DASKI_FILE_INPUT_CONFLICT"));
    // An upload that returns a field --input already sets is not merged over it.
    const clash = fakeFetch(preview, {}, created({ logoId: LOGO_ID }));
    await assert.rejects(runFreeSkill({ ...merch, input: { logoId: "lgo_ffffffffffffffffffffffff" }, files: [`logoUrl=${path}`],
      fetch: clash.impl }),
    (error: unknown) => code("DASKI_FILE_INPUT_CONFLICT")(error) &&
      JSON.stringify((error as CliError).details.uploadedInput) === JSON.stringify({ logoId: LOGO_ID }));
    assert.equal(clash.sent.some((item) => item.url.startsWith(`${ORIGIN}/a2a/`)), false, "the skill was not called");

    for (const files of [["logoUrl"], ["=x.png"], ["logo-url=x.png"], ["logoUrl="], [`logoUrl=${path}`, `logoUrl=${path}`]]) {
      await assert.rejects(runFreeSkill({ ...merch, files, fetch: noFetch }), code("DASKI_FLAG_INVALID"), files.join(" "));
    }
  });
});

test("the provider's 413, 415, 429 and other refusals are reported as its data, and the skill is not called", async () => {
  await withFiles(async (write) => {
    const path = write("logo.png", PNG);
    const cases: [Response | (() => Response), string][] = [
      [refusedWith(413, "file_too_large", "The file is larger than 20 MB."), "DASKI_FILE_TOO_LARGE"],
      [refusedWith(415, "media_type_not_accepted", "Send PNG, JPEG or SVG."), "DASKI_FILE_TYPE_NOT_ACCEPTED"],
      [refusedWith(400, "file_invalid", "The bytes are not an image."), "DASKI_FILE_INVALID"],
      [refusedWith(404, "file_input_not_found", "No such file input."), "DASKI_FILE_INPUT_NOT_FOUND"],
      [refusedWith(411, "length_required", "Content-Length is required."), "DASKI_FILE_UPLOAD_REFUSED"],
      [refusedWith(503, "unavailable", "Try later."), "DASKI_FILE_UPLOAD_FAILED"],
      [refusedWith(422, "unprocessable", "No."), "DASKI_FILE_UPLOAD_REFUSED"],
    ];
    for (const [answer, wanted] of cases) {
      const { impl, sent } = fakeFetch(preview, {}, answer as UploadHandler);
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: impl }), (error: unknown) => {
        const details = (error as CliError).details;
        return code(wanted)(error) && typeof details.providerCode === "string" && typeof details.providerMessage === "string" &&
          !(error as CliError).message.includes(details.providerMessage as string) && /provider-authored data/.test(String(details.note));
      }, wanted);
      assert.equal(sent.some((item) => item.url.startsWith(`${ORIGIN}/a2a/`)), false, `${wanted}: the skill was not called`);
    }

    const limited = fakeFetch(preview, {}, refusedWith(429, "rate_limited", "Too many uploads.", { "retry-after": "120" }));
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: limited.impl }),
      (error: unknown) => code("DASKI_FILE_UPLOAD_RATE_LIMITED")(error) && (error as CliError).details.retryAfterSeconds === 120 &&
        (error as CliError).details.retryable === true && /Retry in 120 seconds/.test((error as CliError).remediation));
    // A 5xx's Retry-After is honoured the same way.
    const busy = fakeFetch(preview, {}, refusedWith(503, "unavailable", "Busy.", { "retry-after": "90" }));
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: busy.impl }),
      (error: unknown) => code("DASKI_FILE_UPLOAD_FAILED")(error) && (error as CliError).details.retryAfterSeconds === 90 &&
        (error as CliError).details.retryable === true && /Retry in 90 seconds/.test((error as CliError).remediation));
    assert.equal(retryAfterSeconds("Wed, 02 Dec 2026 10:00:30 GMT", Date.parse("2026-12-02T10:00:00Z")), 30);
    assert.equal(retryAfterSeconds("soon"), null);
    assert.equal(retryAfterSeconds("9999999"), null);
    assert.ok(uploadTimeoutMs(20_971_520) > 30_000);
  });
});

test("a 201 without a usable input, or about another file, is not merged", async () => {
  await withFiles(async (write) => {
    const path = write("logo.png", PNG);
    for (const answer of [
      created({ logoUrl: "https://elsewhere.example/x.png" }),
      created({ logoId: { nested: true } }),
      created({}),
      created(["lgo_1"]),
      created(Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`k${index}`, "v"]))),
      created({ __proto__x: "1" }),
      created({ logoId: LOGO_ID }, { mediaType: "image/png", bytes: PNG.length, sha256: "0".repeat(64) }),
      () => new Response("x".repeat(70_000), { status: 201 }),
    ]) {
      const { impl, sent } = fakeFetch(preview, {}, answer);
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: impl }), code("DASKI_FILE_UPLOAD_UNREADABLE"));
      assert.equal(sent.some((item) => item.url.startsWith(`${ORIGIN}/a2a/`)), false);
    }
  });
});

test("after an upload, a refused skill says what was uploaded and how to reuse it", async () => {
  await withFiles(async (write) => {
    const path = write("logo.png", PNG);
    const { impl } = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "selections required" } }),
      {}, created({ logoId: LOGO_ID }));
    await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: impl }), (error: unknown) => {
      const details = (error as CliError).details;
      const { remediation } = error as CliError;
      return code("DASKI_FREE_SKILL_REFUSED")(error) && JSON.stringify(details.uploadedInput) === JSON.stringify({ logoId: LOGO_ID }) &&
        (details.uploads as { sha256: string }[])[0]!.sha256 === sha256(PNG) &&
        /put uploadedInput in --input instead of --file/.test(remediation) && !/use --file/.test(remediation);
    });
    // Without a file, the refusal says a file can be attached.
    await assert.rejects(runFreeSkill({ ...merch, input: { logoUrl: "https://example.com/l.png" }, fetch: impl }),
      (error: unknown) => code("DASKI_FREE_SKILL_REFUSED")(error) &&
        /use --file <field>=<path> with logoUrl/.test((error as CliError).remediation));

    // A task still running after an upload says to reuse the reference, not that nothing was created.
    const slow = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_WORKING", {}) }), {}, created({ logoId: LOGO_ID }));
    const running = await runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: slow.impl, waitSeconds: 0 });
    assert.equal(running.state, "working");
    assert.deepEqual(running.uploadedInput, { logoId: LOGO_ID });
    assert.match(String(running.next), /put uploadedInput in --input instead of --file/);
    assert.doesNotMatch(String(running.next), /creates nothing/);
  });
});

test("a file-input declaration is read only when every part is valid; the skill is listed either way", async () => {
  const card = `${ORIGIN}/agent-cards/logo-merchandise.json`;
  const valid = { field: "logoUrl", mediaTypes: ["image/png"], maxBytes: 1024, uploadUrl: `${ORIGIN}/files/m/p/logoUrl` };
  assert.deepEqual(parseFileInputs([valid], card), [valid]);
  assert.deepEqual(parseFileInputs([valid, { ...valid, field: "artworkUrl" }], card).map((item) => item.field), ["logoUrl", "artworkUrl"]);
  for (const [why, declaration, cardUrl] of [
    ["not a list", valid, card],
    ["empty", [], card],
    ["five entries", Array.from({ length: 5 }, (_, index) => ({ ...valid, field: `f${index}` })), card],
    ["a repeated field", [valid, valid], card],
    ["a field that is not a name", [{ ...valid, field: "logo-url" }], card],
    ["a media type with parameters", [{ ...valid, mediaTypes: ["image/svg+xml; charset=utf-8"] }], card],
    ["an upper-case media type", [{ ...valid, mediaTypes: ["Image/PNG"] }], card],
    ["no media types", [{ ...valid, mediaTypes: [] }], card],
    ["17 media types", [{ ...valid, mediaTypes: Array.from({ length: 17 }, (_, index) => `image/x${index}`) }], card],
    ["a size of zero", [{ ...valid, maxBytes: 0 }], card],
    ["a size over 100 MB", [{ ...valid, maxBytes: 104_857_601 }], card],
    ["a fractional size", [{ ...valid, maxBytes: 10.5 }], card],
    ["plain http", [{ ...valid, uploadUrl: "http://provider.example/files/m/p/logoUrl" }], card],
    ["another origin", [{ ...valid, uploadUrl: "https://elsewhere.example/files/m/p/logoUrl" }], card],
    ["another port", [{ ...valid, uploadUrl: "https://provider.example:8443/files/m/p/logoUrl" }], card],
    ["credentials", [{ ...valid, uploadUrl: "https://user:pw@provider.example/files/m/p/logoUrl" }], card],
    ["a fragment", [{ ...valid, uploadUrl: `${ORIGIN}/files/m/p/logoUrl#x` }], card],
    ["an empty fragment", [{ ...valid, uploadUrl: `${ORIGIN}/files/m/p/logoUrl#` }], card],
    ["a # in the query", [{ ...valid, uploadUrl: `${ORIGIN}/files/m/p/logoUrl?a=1#` }], card],
    ["a control character", [{ ...valid, uploadUrl: `${ORIGIN}/files/m/p/logo\tUrl` }], card],
    ["an address over 2,048 characters", [{ ...valid, uploadUrl: `${ORIGIN}/${"a".repeat(2_048)}` }], card],
    ["a wildcard media type", [{ ...valid, mediaTypes: ["image/*"] }], card],
    ["an unknown key", [{ ...valid, description: "Logo" }], card],
    ["a missing key", [{ field: valid.field, mediaTypes: valid.mediaTypes, uploadUrl: valid.uploadUrl }], card],
    ["one invalid entry among valid ones", [valid, { ...valid, field: "artworkUrl", maxBytes: -1 }], card],
    ["a card that is not https", [valid], "http://provider.example/agent-cards/m.json"],
    ["no card", [valid], null],
  ] as [string, unknown, string | null][]) {
    assert.deepEqual(parseFileInputs(declaration, cardUrl), [], why);
  }

  // The address is read in its normalized form, as the gateway publishes it.
  assert.equal(parseFileInputs([{ ...valid, uploadUrl: "https://Provider.Example:443/files/m/p/logoUrl" }], card)[0]!.uploadUrl,
    `${ORIGIN}/files/m/p/logoUrl`);

  const malformed = { services: [service("logo-merchandise", { freeSkills: [{ skillId: "preview-merchandise", name: "Preview",
    fileInputs: [{ ...valid, uploadUrl: "https://elsewhere.example/upload" }] }] })] };
  const directory = new ServiceDirectory(GATEWAY, (async () => new Response(JSON.stringify(malformed))) as unknown as typeof fetch);
  const [parsed] = await directory.forProvider("8327");
  assert.equal(parsed!.freeSkills[0]!.skillId, "preview-merchandise", "the skill is still listed");
  assert.deepEqual(parsed!.freeSkills[0]!.fileInputs, [], "without its malformed declaration");
});

test("the gateway's public services vector: an open free skill's declaration is read as published", async () => {
  // check-sample-photo as the gateway's test/vectors/public-v3-services.json publishes it (gateway 56e1c7d).
  const photo = { field: "photoUrl", mediaTypes: ["image/jpeg", "image/png"], maxBytes: 10485760,
    uploadUrl: "https://provider.example/files/lab-analysis/check-sample-photo/photoUrl" };
  const vector = { services: [{
    providerAgentId: "41", serviceId: `0x${"ab".repeat(32)}`, agentCardUrl: "https://provider.example/agent-cards/lab-analysis.json",
    service: { serviceId: `0x${"ab".repeat(32)}`, slug: "lab-analysis", version: "1" }, skills: [], ownerActions: [],
    freeSkills: [
      { skillId: "get-pricing", name: "Get Pricing", description: "Current analysis prices. Free; call the provider directly.",
        documentationUrl: "https://provider.example/skills/get-pricing.md" },
      { skillId: "check-sample-photo", name: "Check Sample Photo",
        description: "Check a photo of a sample before you send it. Free; call the provider directly.\nGive an HTTPS link in photoUrl, or upload the file and use the returned input.",
        documentationUrl: "https://provider.example/skills/check-sample-photo.md", fileInputs: [photo] },
    ],
  }] };
  const directory = new ServiceDirectory(GATEWAY, (async () => new Response(JSON.stringify(vector))) as unknown as typeof fetch);
  const [parsed] = await directory.forProvider("41");
  assert.deepEqual(parsed!.freeSkills.map((skill) => [skill.skillId, skill.fileInputs]),
    [["get-pricing", []], ["check-sample-photo", [photo]]]);
});

test("a redirect, a connection closed mid-send, a timeout and no connection are told apart", async () => {
  await withFiles(async (write) => {
    const path = write("logo.png", PNG);
    const fail = (cause: Record<string, unknown>, name = "TypeError") => () => {
      throw Object.assign(new Error("fetch failed"), { name, cause: Object.assign(new Error(String(cause.message ?? "")), cause) });
    };
    const cases: [UploadHandler, string, boolean, RegExp][] = [
      [() => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/upload" } }),
        "DASKI_FILE_UPLOAD_REDIRECTED", false, /follows no redirect/],
      [fail({ message: "unexpected redirect" }), "DASKI_FILE_UPLOAD_REDIRECTED", false, /Retrying will not help/],
      [fail({ code: "EPIPE", message: "write EPIPE" }), "DASKI_FILE_UPLOAD_INTERRUPTED", true, /rate limit.*Wait a few minutes/],
      [fail({ code: "ECONNRESET", message: "read ECONNRESET" }), "DASKI_FILE_UPLOAD_INTERRUPTED", true, /may not have processed it/],
      [fail({ code: "UND_ERR_SOCKET", message: "other side closed" }), "DASKI_FILE_UPLOAD_INTERRUPTED", true, /refused the upload/],
      [fail({ code: "ECONNREFUSED", message: "connect ECONNREFUSED" }), "DASKI_FILE_UPLOAD_UNREACHABLE", true, /Check network access/],
      [() => { throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); },
        "DASKI_FILE_UPLOAD_UNREACHABLE", true, /Check network access/],
    ];
    for (const [answer, wanted, retryable, remediation] of cases) {
      const { impl, sent } = fakeFetch(preview, {}, answer);
      await assert.rejects(runFreeSkill({ ...merch, files: [`logoUrl=${path}`], fetch: impl }), (error: unknown) =>
        code(wanted)(error) && (error as CliError).details.retryable === retryable && remediation.test((error as CliError).remediation), wanted);
      assert.equal(sent.some((item) => item.url.startsWith(`${ORIGIN}/a2a/`)), false, `${wanted}: the skill was not called`);
      assert.equal(sent.some((item) => item.url.includes("elsewhere.example")), false, "nothing goes to the redirect's target");
    }
  });
});

test("two files for two declared fields are both uploaded and merged; two uploads returning the same key are refused", async () => {
  await withFiles(async (write) => {
    const front = write("front.png", PNG);
    const back = write("back.png", Buffer.concat([PNG, Buffer.from("back")]));
    const studio = { json: true, providerAgentId: "8327", skillId: "preview-print" } as const;
    const byField = (bytes: Buffer, headers: Record<string, string>, url: string) =>
      created(url.endsWith("/frontUrl") ? { frontId: "art_front" } : { backId: "art_back" })(bytes, headers);
    const { impl, sent } = fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id, result: task("TASK_STATE_COMPLETED", { ok: true }) }), {}, byField);
    const printed = await runFreeSkill({ ...studio, input: { size: "A4" }, files: [`frontUrl=${front}`, `backUrl=${back}`], fetch: impl });
    assert.deepEqual(sent.filter((item) => item.url.includes("/files/")).map((item) => item.url.split("/").pop()), ["frontUrl", "backUrl"]);
    const data = (sent.at(-1)!.body!.params as { message: { parts: { data: unknown }[] } }).message.parts[0]!.data;
    assert.deepEqual(data, { size: "A4", frontId: "art_front", backId: "art_back" });
    assert.deepEqual((printed.uploads as { field: string }[]).map((item) => item.field), ["frontUrl", "backUrl"]);
    assert.deepEqual(printed.uploadedInput, { frontId: "art_front", backId: "art_back" });

    const same = fakeFetch(preview, {}, (bytes, headers, url) => created({ artId: url.endsWith("/frontUrl") ? "art_1" : "art_2" })(bytes, headers));
    await assert.rejects(runFreeSkill({ ...studio, files: [`frontUrl=${front}`, `backUrl=${back}`], fetch: same.impl }), (error: unknown) => {
      const { message, remediation, details } = error as CliError;
      // Neither stored reference is lost: each upload's input, by field.
      return code("DASKI_FILE_INPUT_CONFLICT")(error) && message === "The uploads for frontUrl and backUrl both returned artId." &&
        !/--input/.test(message) && /one of these files at a time/.test(remediation) && /uploadedInputs/.test(remediation) &&
        JSON.stringify(details.uploadedInputs) === JSON.stringify([
          { field: "frontUrl", input: { artId: "art_1" } }, { field: "backUrl", input: { artId: "art_2" } }]) &&
        !("uploadedInput" in details) && (details.uploads as unknown[]).length === 2;
    });
    assert.equal(same.sent.some((item) => item.url.startsWith(`${ORIGIN}/a2a/`)), false, "the skill was not called");
  });
});

test("no error names the local file's path: a file is named by its field", async () => {
  const dir = mkdtempSync(join(tmpdir(), "daski-alice-acme-"));
  try {
    await withHome(async () => {
      const at = (name: string, bytes?: Buffer) => { const path = join(dir, name); if (bytes) writeFileSync(path, bytes); return path; };
      const png = at("acme-logo.png", PNG);
      const runs: [string, Parameters<typeof runFreeSkill>[0]][] = [
        ["missing", { ...merch, files: [`logoUrl=${at("acme-missing.png")}`], fetch: noFetch }],
        ["empty", { ...merch, files: [`logoUrl=${at("acme-empty.png", Buffer.alloc(0))}`], fetch: noFetch }],
        ["folder", { ...merch, files: [`logoUrl=${dir}`], fetch: noFetch }],
        ["untyped", { ...merch, files: [`logoUrl=${at("acme-notes.png", Buffer.from("notes"))}`], fetch: fakeFetch(preview).impl }],
        ["undeclared", { ...merch, files: [`artworkUrl=${png}`], fetch: fakeFetch(preview).impl }],
        ["conflict", { ...merch, input: { logoUrl: "https://example.com/l.png" }, files: [`logoUrl=${png}`], fetch: noFetch }],
        ["413", { ...merch, files: [`logoUrl=${png}`], fetch: fakeFetch(preview, {}, refusedWith(413, "file_too_large", "Too big.")).impl }],
        ["400", { ...merch, files: [`logoUrl=${png}`], fetch: fakeFetch(preview, {}, refusedWith(400, "file_invalid", "Bad.")).impl }],
        ["skill refused", { ...merch, files: [`logoUrl=${png}`], fetch: fakeFetch((body) => ({ jsonrpc: "2.0", id: body.id,
          error: { code: -32602, message: "no" } }), {}, created({ logoId: LOGO_ID })).impl }],
      ];
      const huge = at("acme-huge.png", PNG);
      truncateSync(huge, 104_857_601);
      runs.push(["over 100 MB", { ...merch, files: [`logoUrl=${huge}`], fetch: noFetch }]);
      for (const [why, options] of runs) {
        const error = await runFreeSkill(options).then(() => undefined, (failure: unknown) => failure);
        assert.ok(error instanceof CliError, why);
        const shown = JSON.stringify(error.toJSON());
        assert.ok(!shown.includes(dir) && !shown.includes("acme") && !shown.includes(tmpdir()), `${why}: ${shown}`);
        if (why !== "skill refused") assert.match(`${error.message} ${error.remediation}`, /logoUrl|artworkUrl/, why);
      }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
