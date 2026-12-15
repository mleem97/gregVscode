// Pure workspace/mod audit (node fs/path only — no vscode dependency).
// Complements greglint (which needs its binary): this runs inside the
// extension with zero setup and covers configs, JSON, changelogs,
// missing files and formatting.
//
// Finding codes (GA = Greg Audit):
//   Mod level: GA001 missing mod.json, GA002 entry missing,
//     GA003 invalid JSON, GA004 id problems, GA005 name/version,
//     GA006 missing README, GA007 rust without Cargo, GA020 formatting.
//   Repo level: GA010 README, GA011 CHANGELOG, GA012 Unreleased,
//     GA013 VERSION file, GA014 version mismatch.

import * as fs from "node:fs";
import * as path from "node:path";

export type AuditSeverity = "error" | "warning" | "info";

export interface AuditFinding {
  rule: string;
  file: string;
  line: number;
  severity: AuditSeverity;
  message: string;
}

export type ModKind = "lua" | "js" | "rust" | "csharp";

const MOD_ID_RE = /^[a-z0-9][a-z0-9_.-]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[\w.]+)?(\+[\w.]+)?$/;

function find(
  out: AuditFinding[],
  rule: string,
  file: string,
  severity: AuditSeverity,
  message: string,
  line = 0
): void {
  out.push({ rule, file, line, severity, message });
}

function readText(file: string): string | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function listFiles(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

function listDirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/** Best-effort line number from a JSON SyntaxError ("... at position N"). */
export function jsonErrorLine(text: string, err: unknown): number {
  try {
    const msg = err instanceof Error ? err.message : String(err);
    const m = /at position (\d+)/.exec(msg);
    if (!m) return 0;
    const pos = Math.min(parseInt(m[1], 10), text.length);
    return text.slice(0, pos).split("\n").length - 1;
  } catch {
    return 0;
  }
}

/** Canonical form mirroring `greglint --fix` (sorted keys, 2-space, trailing newline). */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value), null, 2) + "\n";
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

function normNewlines(s: string): string {
  return s.replace(/\r\n/g, "\n");
}

/** Which mod kind a folder looks like (null = no mod markers). */
export function detectModKind(dir: string): ModKind | null {
  const files = listFiles(dir);
  const has = (n: string): boolean =>
    files.some((f) => f.toLowerCase() === n);
  if (has("mod.json") || has("main.lua")) return "lua";
  if (
    files.some((f) => f.endsWith(".js")) ||
    fs.existsSync(path.join(dir, "jsconfig.json"))
  )
    return "js";
  if (
    has("cargo.toml") ||
    fs.existsSync(path.join(dir, "src", "lib.rs"))
  )
    return "rust";
  if (files.some((f) => f.endsWith(".csproj"))) return "csharp";
  return null;
}

export function looksLikeMod(dir: string): boolean {
  return detectModKind(dir) !== null;
}

function checkJsonFile(
  out: AuditFinding[],
  file: string,
  rel: (p: string) => string
): Record<string, unknown> | null {
  const raw = readText(file);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      normNewlines(raw).trimEnd() + "\n" !==
      normNewlines(canonicalJson(parsed))
    ) {
      // Only flag formatting on files we own the convention for.
      const base = path.basename(file).toLowerCase();
      if (base === "mod.json" || base === "manifest.json") {
        find(
          out,
          "GA020",
          rel(file),
          "info",
          `${path.basename(file)} is not normalized (run greglint --fix).`
        );
      }
    }
    return parsed;
  } catch (err) {
    find(
      out,
      "GA003",
      rel(file),
      "error",
      `Invalid JSON: ${
        err instanceof Error ? err.message.split("\n")[0] : String(err)
      }.`,
      jsonErrorLine(raw, err)
    );
    return null;
  }
}

/** Audits a single mod folder. Pure; safe to run on any directory. */
export function auditModFolder(dir: string): AuditFinding[] {
  const out: AuditFinding[] = [];
  const rel = (p: string): string => path.relative(dir, p) || ".";
  const kind = detectModKind(dir);
  if (kind === null) return out;

  // --- mod.json ---
  const modJson = path.join(dir, "mod.json");
  const modRaw = readText(modJson);
  if (modRaw === null) {
    if (kind === "lua" || kind === "js") {
      find(
        out,
        "GA001",
        rel(modJson),
        "warning",
        "No mod.json (id, version and entry are implicit)."
      );
    }
  } else {
    const parsed = checkJsonFile(out, modJson, rel);
    if (parsed) {
      const id = typeof parsed["id"] === "string" ? parsed["id"] : "";
      const entry =
        typeof parsed["entry"] === "string"
          ? parsed["entry"]
          : typeof parsed["entrypoint"] === "string"
            ? parsed["entrypoint"]
            : "main.lua";
      if (!id) {
        find(out, "GA004", rel(modJson), "error", 'Missing required "id".');
      } else {
        if (!MOD_ID_RE.test(id)) {
          find(
            out,
            "GA004",
            rel(modJson),
            "error",
            `Invalid id "${id}" (lowercase letters, digits, _ . -).`
          );
        } else if (id !== path.basename(path.resolve(dir))) {
          find(
            out,
            "GA004",
            rel(modJson),
            "warning",
            `id "${id}" differs from folder name (convention: folder name).`
          );
        }
      }
      if (!fs.existsSync(path.join(dir, entry))) {
        find(
          out,
          "GA002",
          rel(modJson),
          "error",
          `Entry file "${entry}" not found.`
        );
      }
      if (typeof parsed["name"] !== "string" || !parsed["name"]) {
        find(out, "GA005", rel(modJson), "warning", 'Missing "name".');
      }
      if (typeof parsed["version"] !== "string" || !parsed["version"]) {
        find(out, "GA005", rel(modJson), "warning", 'Missing "version".');
      } else if (!SEMVER_RE.test(parsed["version"] as string)) {
        find(
          out,
          "GA005",
          rel(modJson),
          "warning",
          `Version "${parsed["version"]}" is not SemVer.`
        );
      }
    }
  }

  // --- language specifics ---
  if (kind === "rust" && !fs.existsSync(path.join(dir, "Cargo.toml"))) {
    find(
      out,
      "GA007",
      rel(path.join(dir, "Cargo.toml")),
      "error",
      "Rust mod without Cargo.toml (crate-type cdylib required)."
    );
  }

  // --- other JSON configs in the mod root ---
  for (const name of ["manifest.json", "jsconfig.json", "tsconfig.json"]) {
    const file = path.join(dir, name);
    if (fs.existsSync(file) && name !== "mod.json") {
      checkJsonFile(out, file, rel);
    }
  }

  // --- README ---
  const files = listFiles(dir);
  if (!files.some((f) => /^readme(\.md)?$/i.test(f))) {
    find(out, "GA006", rel(dir), "info", "No README.md in the mod folder.");
  }

  return out.sort(compare);
}

/** Audits project-root files (README, CHANGELOG, VERSION + consistency). */
export function auditRepo(root: string): AuditFinding[] {
  const out: AuditFinding[] = [];
  const rel = (p: string): string => path.relative(root, p) || ".";
  const files = listFiles(root);
  const has = (n: string): boolean =>
    files.some((f) => f.toLowerCase() === n);

  if (!files.some((f) => /^readme(\.md)?$/i.test(f))) {
    find(out, "GA010", rel(root), "warning", "No README.md at project root.");
  }

  const changelog = ["CHANGELOG.md", "CHANGELOG", "Changelog.md"].find((n) =>
    has(n.toLowerCase())
  );
  if (!changelog) {
    find(out, "GA011", rel(root), "warning", "No CHANGELOG.md at project root.");
  } else {
    const text = readText(path.join(root, changelog)) ?? "";
    if (!/^##\s*\[Unreleased\]/im.test(text)) {
      find(
        out,
        "GA012",
        rel(path.join(root, changelog)),
        "info",
        "CHANGELOG has no Unreleased section."
      );
    }
  }

  const versions = new Map<string, string>();
  const versionFile = path.join(root, "VERSION");
  const versionText = readText(versionFile);
  if (versionText === null) {
    if (
      has("package.json") ||
      has("cargo.toml") ||
      files.some((f) => f.endsWith(".csproj"))
    ) {
      find(out, "GA013", rel(versionFile), "warning", "No VERSION file.");
    }
  } else if (!SEMVER_RE.test(versionText.trim())) {
    find(
      out,
      "GA013",
      rel(versionFile),
      "error",
      `VERSION "${versionText.trim()}" is not SemVer.`
    );
  } else {
    versions.set("VERSION", versionText.trim());
  }

  const pkg = readText(path.join(root, "package.json"));
  if (pkg !== null) {
    try {
      const parsed = JSON.parse(pkg) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version) {
        versions.set("package.json", parsed.version);
      }
    } catch {
      find(out, "GA003", rel(path.join(root, "package.json")), "error", "Invalid JSON.");
    }
  }
  const cargo = readText(path.join(root, "Cargo.toml"));
  if (cargo !== null) {
    const m = /^version\s*=\s*"([^"]+)"/m.exec(cargo);
    if (m) versions.set("Cargo.toml", m[1]);
  }

  const entries = [...versions.entries()];
  for (let i = 1; i < entries.length; i++) {
    if (entries[i][1] !== entries[0][1]) {
      find(
        out,
        "GA014",
        rel(root),
        "warning",
        `Version mismatch: ${entries
          .map(([k, v]) => `${k}=${v}`)
          .join(" vs ")}.`
      );
      break;
    }
  }

  return out.sort(compare);
}

/**
 * Full audit: repo checks on root (unless root itself is a single mod)
 * plus mod checks for every direct child that looks like a mod.
 */
export function auditAll(root: string): AuditFinding[] {
  const out: AuditFinding[] = [];
  if (!looksLikeMod(root)) {
    out.push(...auditRepo(root));
    for (const name of listDirs(root)) {
      if (name.startsWith(".")) continue;
      const sub = path.join(root, name);
      if (looksLikeMod(sub)) out.push(...prefix(sub, root, auditModFolder(sub)));
    }
  } else {
    out.push(...auditModFolder(root));
  }
  return out.sort(compare);
}

function prefix(
  sub: string,
  root: string,
  findings: AuditFinding[]
): AuditFinding[] {
  const base = path.relative(root, sub) || ".";
  return findings.map((f) => ({
    ...f,
    file: f.file === "." ? base : path.join(base, f.file),
  }));
}

export function compare(a: AuditFinding, b: AuditFinding): number {
  const rank = (s: AuditFinding["severity"]): number =>
    s === "error" ? 0 : s === "warning" ? 1 : 2;
  return (
    rank(a.severity) - rank(b.severity) ||
    (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0) ||
    (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
    a.line - b.line
  );
}
