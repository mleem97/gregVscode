import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  auditModFolder,
  auditRepo,
  auditAll,
  detectModKind,
  looksLikeMod,
  jsonErrorLine,
  canonicalJson,
} from "../src/audit.js";

let work: string;

before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), "gregaudit-"));
});

after(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

function modDir(name: string, files: Record<string, string>): string {
  const dir = path.join(work, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

function rules(findings: { rule: string }[]): string[] {
  return findings.map((f) => f.rule).sort();
}

describe("detectModKind", () => {
  it("detects lua/js/rust/csharp/plain", () => {
    assert.equal(detectModKind(modDir("m1", { "main.lua": "" })), "lua");
    assert.equal(
      detectModKind(modDir("m2", { "mod.json": '{"id":"m2"}' })),
      "lua"
    );
    assert.equal(detectModKind(modDir("m3", { "a.js": "" })), "js");
    assert.equal(
      detectModKind(modDir("m4", { "Cargo.toml": "[package]" })),
      "rust"
    );
    assert.equal(detectModKind(modDir("m5b", {})), null);
    assert.equal(looksLikeMod(modDir("m6", { "x.csproj": "" })), true);
  });
});

describe("auditModFolder", () => {
  it("is clean for a complete mod", () => {
    const dir = modDir("good", {
      "main.lua": "-- ok",
      "mod.json":
        JSON.stringify(
          { entry: "main.lua", id: "good", name: "Good", version: "1.0.0" },
          null,
          2
        ) + "\n",
      "README.md": "# Good",
    });
    assert.deepEqual(auditModFolder(dir), []);
  });

  it("flags missing entry, id problems and recommendations", () => {
    const dir = modDir("bad", {
      "main.lua": "",
      "mod.json": JSON.stringify({ name: "Bad", entry: "missing.lua" }),
    });
    const found = rules(auditModFolder(dir));
    assert.ok(found.includes("GA004"));
    assert.ok(found.includes("GA002"));
    assert.ok(found.includes("GA005"));
  });

  it("flags id/folder mismatch and bad semver", () => {
    const dir = modDir("foldername", {
      "main.lua": "",
      "mod.json": JSON.stringify({
        id: "other",
        name: "N",
        version: "nope",
        entry: "main.lua",
      }),
    });
    const findings = auditModFolder(dir);
    assert.ok(
      findings.some(
        (f) => f.rule === "GA004" && f.message.includes("differs")
      )
    );
    assert.ok(
      findings.some((f) => f.rule === "GA005" && f.message.includes("SemVer"))
    );
  });

  it("rejects bad ids", () => {
    const dir = modDir("ok", {
      "main.lua": "",
      "mod.json": JSON.stringify({ id: "Bad Id!", entry: "main.lua" }),
    });
    assert.ok(
      auditModFolder(dir).some(
        (f) => f.rule === "GA004" && f.severity === "error"
      )
    );
  });

  it("flags invalid JSON with a line", () => {
    const dir = modDir("broken", {
      "main.lua": "",
      "mod.json": '{\n"a": "bc"\n}',
    });
    const findings = auditModFolder(dir);
    const hit = findings.find((f) => f.rule === "GA003");
    assert.ok(hit);
    assert.ok(hit.line >= 1);
    assert.equal(hit.severity, "error");
  });

  it("flags rust without Cargo.toml and missing README", () => {
    const dir = modDir("rmod", { "src/lib.rs": "" });
    // src/lib.rs alone does not mark rust (needs Cargo.toml or src/lib.rs at top?) —
    // detectModKind checks top-level src/lib.rs path, so this IS rust.
    const found = rules(auditModFolder(dir));
    assert.ok(found.includes("GA007"));
    assert.ok(found.includes("GA006"));
    assert.ok(!found.includes("GA001"));
  });

  it("ignores non-mod folders", () => {
    assert.deepEqual(auditModFolder(modDir("plain", { "notes.txt": "hi" })), []);
  });
});

describe("auditRepo", () => {
  it("is clean for a complete project", () => {
    const dir = modDir("proj", {
      "README.md": "# P",
      "CHANGELOG.md": "# C\n\n## [Unreleased]\n",
      "VERSION": "1.2.3\n",
      "package.json": JSON.stringify({ name: "p", version: "1.2.3" }),
    });
    assert.deepEqual(auditRepo(dir), []);
  });

  it("flags missing README/CHANGELOG/VERSION", () => {
    const found = rules(auditRepo(modDir("empty", {})));
    assert.ok(found.includes("GA010"));
    assert.ok(found.includes("GA011"));
    // No versioned files -> no GA013.
    assert.ok(!found.includes("GA013"));
  });

  it("flags missing VERSION when versioned files exist", () => {
    const dir = modDir("noversion", {
      "package.json": JSON.stringify({ version: "1.0.0" }),
    });
    assert.ok(rules(auditRepo(dir)).includes("GA013"));
  });

  it("flags bad VERSION and mismatches", () => {
    const dir = modDir("badver", {
      "VERSION": "soon\n",
      "package.json": JSON.stringify({ version: "1.0.0" }),
    });
    const findings = auditRepo(dir);
    assert.ok(
      findings.some((f) => f.rule === "GA013" && f.severity === "error")
    );

    const dir2 = modDir("mismatch", {
      "VERSION": "1.0.0\n",
      "package.json": JSON.stringify({ version: "2.0.0" }),
    });
    assert.ok(rules(auditRepo(dir2)).includes("GA014"));
  });

  it("infos on missing Unreleased section", () => {
    const dir = modDir("nochangelog", {
      "README.md": "# x",
      "CHANGELOG.md": "# C\n\n## [1.0.0]\n",
    });
    const hit = auditRepo(dir).find((f) => f.rule === "GA012");
    assert.ok(hit);
    assert.equal(hit.severity, "info");
  });
});

describe("auditAll", () => {
  it("audits repo plus child mods with prefixed paths", () => {
    const root = modDir("root", { "README.md": "# R" });
    modDir("root/child", {
      "main.lua": "",
      "mod.json": JSON.stringify({ id: "child" }),
    });
    const findings = auditAll(root);
    // Repo findings: CHANGELOG missing; child findings prefixed.
    assert.ok(findings.some((f) => f.rule === "GA011"));
    const childEntry = findings.find(
      (f) => f.rule === "GA005" && f.file.startsWith("child" + path.sep)
    );
    assert.ok(childEntry);
    // Sorted: errors before warnings before infos.
    const rank = (s: string): number =>
      s === "error" ? 0 : s === "warning" ? 1 : 2;
    const ranks = findings.map((f) => rank(f.severity));
    assert.deepEqual([...ranks].sort((a, b) => a - b), ranks);
  });

  it("treats a single mod folder as just a mod", () => {
    const dir = modDir("solo", {
      "main.lua": "",
      "mod.json": JSON.stringify({
        id: "solo",
        name: "S",
        version: "1.0.0",
        entry: "main.lua",
      }),
    });
    // No README -> GA006 info only; no repo-level GA010.
    const found = rules(auditModFolder(dir));
    assert.ok(!found.includes("GA010"));
    const all = rules(auditAll(dir));
    assert.ok(!all.includes("GA010"));
    assert.ok(!all.includes("GA011"));
  });
});

describe("helpers", () => {
  it("jsonErrorLine maps offsets to lines", () => {
    const text = '{\n"a": 1,\n"broken":\n';
    assert.equal(jsonErrorLine(text, new SyntaxError("x at position 14")), 2);
    assert.equal(jsonErrorLine(text, new Error("nope")), 0);
  });

  it("canonicalJson sorts keys deterministically", () => {
    const a = canonicalJson({ z: 1, a: { d: 1, c: 2 } });
    assert.ok(a.indexOf('"a"') < a.indexOf('"z"'));
    assert.ok(a.endsWith("\n"));
    assert.equal(canonicalJson({ x: [3, 1] }), '{\n  "x": [\n    3,\n    1\n  ]\n}\n');
  });
});

it("reports malformed package metadata and independent Cargo version drift", () => {
  const root = modDir("broken-package", {
    VERSION: "1.0.0",
    "package.json": "{",
    "Cargo.toml": 'version = "1.0.1"',
  });
  const found = rules(auditRepo(root));
  assert.ok(found.includes("GA003"));
  assert.ok(found.includes("GA014"));
  const absent = path.join(root, "gone");
  assert.equal(detectModKind(absent), null);
  assert.doesNotThrow(() => auditAll(absent));
  assert.equal(jsonErrorLine("{}", Object.create(null)), 0);
});
