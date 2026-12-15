// Package only the pinned release build and its notices, never workspace executables.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const temp = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "greglint-build-"),
);
const revision = "fa923c05a7bfdd624d54a51f4f1b6d0cb30e4975";
const git = (...args) =>
  execFileSync("git", args, { cwd: temp, encoding: "utf8" }).trim();
try {
  git("init", "-q");
  git(
    "fetch",
    "--depth=1",
    process.env.GREGLINT_REPOSITORY ||
      "https://github.com/mleem97/gregLint.git",
    revision,
  );
  git("checkout", "-q", "--detach", revision);
  if (git("rev-parse", "HEAD") !== revision)
    throw new Error("Unexpected GregLint revision");
  const dest = path.resolve("tools/greglint");
  fs.mkdirSync(dest, { recursive: true });
  fs.mkdirSync("tools/docs", { recursive: true });
  const release = path.join(temp, "release");
  execFileSync(
    "dotnet",
    [
      "publish",
      "GregLint",
      "-c",
      "Release",
      "-p:UseAppHost=false",
      "-o",
      release,
    ],
    { cwd: temp, stdio: "inherit" },
  );
  for (const name of [
    "greglint.dll",
    "greglint.deps.json",
    "greglint.runtimeconfig.json",
    "Mono.Cecil.dll",
    "Mono.Cecil.Mdb.dll",
    "Mono.Cecil.Pdb.dll",
    "Mono.Cecil.Rocks.dll",
  ])
    fs.copyFileSync(path.join(release, name), path.join(dest, name));
  for (const file of [
    "GregLint/README.md",
    "VERSION",
    "NOTICE",
    "LICENSE",
    "SECURITY.md",
  ])
    fs.copyFileSync(
      path.join(temp, file),
      path.join(dest, path.basename(file)),
    );
  fs.copyFileSync(
    "scripts/Mono.Cecil-LICENSE.txt",
    path.join(dest, "Mono.Cecil-LICENSE.txt"),
  );
  fs.copyFileSync(
    path.join(temp, "docs/coverage.md"),
    "tools/docs/coverage.md",
  );
  const version = execFileSync(
    "dotnet",
    [path.join(dest, "greglint.dll"), "--version"],
    { encoding: "utf8" },
  ).trim();
  if (
    version !==
    "greglint " + fs.readFileSync(path.join(dest, "VERSION"), "utf8").trim()
  )
    throw new Error("Bundled CLI version mismatch");
  console.log(version, revision);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
