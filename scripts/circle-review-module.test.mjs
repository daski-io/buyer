import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CIRCLE_REVIEW_MODULE_FILES, checkCircleReviewModule, circleReviewModuleHash, declaredCircleReviewModule, writeCircleReviewModule,
} from "./circle-review-module.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** A copy of the review module and the package manifest, to change without touching the checkout. */
function copy(t) {
  const dir = mkdtempSync(join(tmpdir(), "buyer-review-module-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of [...CIRCLE_REVIEW_MODULE_FILES, "packages/pay/package.json"]) cpSync(join(root, path), join(dir, path), { recursive: true });
  return dir;
}

test("@daski/pay declares the hash of the Circle review module it ships", () => {
  const hash = checkCircleReviewModule(root);
  assert.match(hash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(declaredCircleReviewModule(JSON.parse(readFileSync(join(root, "packages/pay/package.json"), "utf8"))), hash);
});

test("a change to any review module file changes the hash, and the check names the fix", t => {
  const dir = copy(t), before = circleReviewModuleHash(dir);
  for (const path of CIRCLE_REVIEW_MODULE_FILES) {
    const file = join(dir, path), original = readFileSync(file, "utf8");
    writeFileSync(file, original + "\n// changed\n");
    assert.notEqual(circleReviewModuleHash(dir), before, path);
    assert.throws(() => checkCircleReviewModule(dir), /hashes to sha256:[a-f0-9]{64}\. Run npm run circle-review-module -- --write\. .*new Circle qualification/);
    writeFileSync(file, original);
  }
  assert.equal(checkCircleReviewModule(dir), before);
});

test("line ends do not change the hash, and --write declares it beside the manifest's other fields", t => {
  const dir = copy(t), before = circleReviewModuleHash(dir), file = join(dir, CIRCLE_REVIEW_MODULE_FILES[0]);
  writeFileSync(file, readFileSync(file, "utf8").replace(/\n/g, "\r\n"));
  assert.equal(circleReviewModuleHash(dir), before);
  const manifest = join(dir, "packages/pay/package.json"), parsed = JSON.parse(readFileSync(manifest, "utf8"));
  delete parsed.daski;
  writeFileSync(manifest, JSON.stringify(parsed, null, 2) + "\n");
  assert.throws(() => checkCircleReviewModule(dir), /declares daski\.circleReviewModule \(none\)/);
  assert.equal(writeCircleReviewModule(dir), before);
  const written = JSON.parse(readFileSync(manifest, "utf8"));
  assert.deepEqual(written, { ...parsed, daski: { circleReviewModule: before } });
  assert.equal(checkCircleReviewModule(dir), before);
  assert.equal(declaredCircleReviewModule({ daski: { circleReviewModule: "sha256:short" } }), undefined);
});
