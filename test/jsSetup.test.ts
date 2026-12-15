import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, TestContext } from "node:test";
import { setupJsFiles } from "../src/jsSetup";

function fixture(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "greg-js-setup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "workspace");
  fs.mkdirSync(dir);
  const bundled = path.join(root, "bundled.d.ts");
  fs.writeFileSync(bundled, "declare const greg: object;\n");
  return { dir, bundled, declaration: path.join(dir, "greg.d.ts"), config: path.join(dir, "jsconfig.json") };
}

test("creates missing files and leaves them unchanged on repeated setup", (t) => {
  const { dir, bundled, declaration, config } = fixture(t);
  assert.match(setupJsFiles(dir, bundled), /Created greg\.d\.ts\. Created jsconfig/);
  const before = [fs.readFileSync(declaration), fs.readFileSync(config)];
  assert.deepEqual(before[0], fs.readFileSync(bundled));
  assert.deepEqual(JSON.parse(before[1].toString()).include, ["*.js", "greg.d.ts"]);
  assert.match(setupJsFiles(dir, bundled), /Kept existing/);
  assert.deepEqual([fs.readFileSync(declaration), fs.readFileSync(config)], before);
});

test("keeps both custom files and identifies unverified config inclusion", (t) => {
  const { dir, bundled, declaration, config } = fixture(t);
  fs.writeFileSync(declaration, "// custom declaration\n");
  fs.writeFileSync(config, '{"include":["nested/**/*.js"]}\n');
  const before = [fs.readFileSync(declaration), fs.readFileSync(config)];
  assert.match(setupJsFiles(dir, bundled), /Check that it includes greg\.d\.ts/);
  assert.deepEqual([fs.readFileSync(declaration), fs.readFileSync(config)], before);
});

test("creates a missing config without replacing user declarations", (t) => {
  const { dir, bundled, declaration, config } = fixture(t);
  fs.writeFileSync(declaration, "// preserve\n");
  assert.match(setupJsFiles(dir, bundled), /Kept existing greg\.d\.ts\. Created jsconfig/);
  assert.equal(fs.readFileSync(declaration, "utf8"), "// preserve\n");
  assert.ok(fs.existsSync(config));
});

test("rejects a directory at the declaration path without creating a config", (t) => {
  const { dir, bundled, declaration, config } = fixture(t);
  fs.mkdirSync(declaration);
  assert.throws(() => setupJsFiles(dir, bundled), /Expected a regular file/);
  assert.equal(fs.existsSync(config), false);
});
