// The hash of the buyer's Circle review module: the files that run a Circle
// wallet review in its own child process (packages/pay/src/signers/). Every
// published @daski/pay declares it in its package.json as
// daski.circleReviewModule, so a reader of npm's metadata knows, without
// installing anything, whether two buyer versions run the same review code.
// Release tooling qualifies Circle review execution once for a review module
// and a Circle CLI build, not once per buyer version (docs/conformance.md).
//
//   node scripts/circle-review-module.mjs           check the declared hash
//   node scripts/circle-review-module.mjs --write   declare the current hash
//
// The hash is "sha256:" and the SHA-256 of JSON.stringify of an object that
// maps each file's repository path, in the order below, to the SHA-256 (hex)
// of its UTF-8 text with CRLF line ends read as LF.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CIRCLE_REVIEW_MODULE_FILES = Object.freeze([
  "packages/pay/src/signers/circleReview.ts",
  "packages/pay/src/signers/circleReviewChild.ts",
  "packages/pay/src/signers/circleReviewTransport.ts",
]);
const MANIFEST = "packages/pay/package.json";
const HASH = /^sha256:[a-f0-9]{64}$/;
const sha256 = text => createHash("sha256").update(text).digest("hex");

/** The review module's hash as this checkout holds it. */
export function circleReviewModuleHash(root = ROOT) {
  const files = Object.fromEntries(CIRCLE_REVIEW_MODULE_FILES.map(path =>
    [path, sha256(readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n"))]));
  return "sha256:" + sha256(JSON.stringify(files));
}

/** The hash a package.json declares, or undefined. */
export function declaredCircleReviewModule(manifest) {
  const value = manifest?.daski?.circleReviewModule;
  return typeof value === "string" && HASH.test(value) ? value : undefined;
}

/** Throws unless packages/pay/package.json declares the module's current hash. */
export function checkCircleReviewModule(root = ROOT) {
  const actual = circleReviewModuleHash(root);
  const declared = declaredCircleReviewModule(JSON.parse(readFileSync(join(root, MANIFEST), "utf8")));
  if (declared !== actual) {
    throw new Error(`${MANIFEST} declares daski.circleReviewModule ${declared ?? "(none)"}, but the Circle review module ` +
      `(${CIRCLE_REVIEW_MODULE_FILES.join(", ")}) hashes to ${actual}. Run npm run circle-review-module -- --write. ` +
      "A buyer release with a new review module needs a new Circle qualification before agents can run Circle reviews with it (docs/conformance.md).");
  }
  return actual;
}

/** Declares the module's current hash in packages/pay/package.json, keeping its other fields in place. */
export function writeCircleReviewModule(root = ROOT) {
  const path = join(root, MANIFEST), manifest = JSON.parse(readFileSync(path, "utf8"));
  const hash = circleReviewModuleHash(root);
  manifest.daski = { ...(manifest.daski ?? {}), circleReviewModule: hash };
  writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n");
  return hash;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { write: { type: "boolean" } }, strict: true });
  if (values.write) process.stdout.write(`Declared daski.circleReviewModule ${writeCircleReviewModule()}.\n`);
  else process.stdout.write(`${MANIFEST} declares the Circle review module's hash, ${checkCircleReviewModule()}.\n`);
}
