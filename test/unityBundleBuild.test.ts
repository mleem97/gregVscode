import { access, mkdtemp, mkdir, readFile, realpath, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { strict as assert } from "node:assert";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { findBuiltBundle, publishPrefabBundle, resolvePrefabOutput, resolveUnityPrefab, resolveUnityProject, runUnityBundle, unityBundleArgs, unityTargets } from "../src/unityBundleBuild";

it("builds with the approved paths as literal Unity arguments", () => {
  const source = { type: "prefab" as const, assetPath: "Assets/With spaces $(source).prefab", output: "/tmp/with space/ops.bundle" };
  const args = unityBundleArgs("/tmp/project with spaces", unityTargets[0], source, "/tmp/build logs/path.log");
  assert.deepEqual(args.slice(-6), [
    "-greguiPrefab", source.assetPath, "-greguiOutput", source.output, "-greguiExpectedTarget", "StandaloneWindows64",
  ]);
  assert.ok(args.includes("/tmp/project with spaces"));
  assert.ok(args.includes("gregCore.UI.Packages.Editor.GregUiPrefabBundleBuilder.BuildFromCommandLine"));
  assert.ok(unityBundleArgs("/tmp/project", unityTargets[0], { ...source, bakePortable: true }, "-")
    .includes("GregGenerated_Portable_Ugui_Screen.BuildPortablePrefab"));

  assert.ok(unityBundleArgs("/tmp/theme", unityTargets[0], { type: "theme" }, "-").includes("gregCore.UI.Packages.Editor.RuntimeThemeBuilder.Build"));
});

it("checks project version, workspace containment and prefab paths", async () => {
  const workspace = await realpath(await mkdtemp(path.join(tmpdir(), "gregui-plans-")));
  try {
    const project = path.join(workspace, "Game project");
    await mkdir(path.join(project, "ProjectSettings"), { recursive: true });
    const settings = path.join(project, "ProjectSettings", "ProjectVersion.txt");
    await writeFile(settings, "m_EditorVersion: 6000.4.12f1\r\nm_EditorVersionWithRevision: 6000.4.12f1 (abc)\r\n");
    assert.equal(await resolveUnityProject(project, [workspace]), project);
    await assert.rejects(resolveUnityProject(project, [path.join(workspace, "unrelated")]), /trusted local workspace/);
    const assets = path.join(project, "Assets");
    await mkdir(assets);
    const prefab = path.join(assets, "With spaces.prefab");
    await writeFile(prefab, "layout");
    assert.equal(await resolveUnityPrefab(project, prefab), "Assets/With spaces.prefab");
    await assert.rejects(resolveUnityPrefab(project, settings), /saved \.prefab/);
    if (process.platform !== "win32") {
      const linked = path.join(assets, "Outside.prefab");
      await symlink(settings, linked);
      await assert.rejects(resolveUnityPrefab(project, linked), /saved \.prefab/);
    }
    await writeFile(settings, "m_EditorVersion: 6000.5.0f1\n");
    await assert.rejects(resolveUnityProject(project, [workspace]), /require a Unity 6000\.4\.12f1 project/);
    assert.deepEqual(await resolvePrefabOutput(path.join(project, "my-view.bundle")), {
      path: path.join(project, "my-view.bundle"), revision: undefined,
    });
    await assert.rejects(resolvePrefabOutput(path.join(project, "my View.bundle")), /lowercase mod-specific name/);
  } finally { await rm(workspace, { recursive: true, force: true }); }
});

it("requires a real output for the selected bundle and target", async () => {
  const project = await realpath(await mkdtemp(path.join(tmpdir(), "gregui-results-")));
  try {
    const log = path.join(project, "build.log");
    const run = "Build/GregCoreTheme/Windows64/" + "a".repeat(32) + "/gregcore-runtime-theme";
    const artifact = path.join(project, ...run.split("/"));
    await mkdir(path.dirname(artifact), { recursive: true });
    await writeFile(artifact, "UnityFS\0asset data");
    await writeFile(log, `GregCore runtime theme built with Unity 6000.4.12f1 at ${run}\r\n`);
    assert.equal(await findBuiltBundle(project, unityTargets[0], { type: "theme" }, log), artifact);
    await assert.rejects(findBuiltBundle(project, unityTargets[1], { type: "theme" }, log), /chosen game platform/);
    const output = path.join(project, "screen.bundle");
    await writeFile(log, `GregUI uGUI bundle built for StandaloneWindows64 at ${output}\n`);
    await writeFile(output, "invalid asset");
    const source = { type: "prefab" as const, assetPath: "Assets/Example.prefab", output };
    await assert.rejects(findBuiltBundle(project, unityTargets[0], source, log), /Unity AssetBundle/);
    await writeFile(output, "UnityFS\0uGUI data");
    assert.equal(await findBuiltBundle(project, unityTargets[0], source, log), output);
    await assert.rejects(findBuiltBundle(project, unityTargets[1], source, log), /did not confirm/);
    const destination = path.join(project, "existing.bundle");
    const empty = await resolvePrefabOutput(destination);
    await publishPrefabBundle(output, empty);
    assert.equal(await readFile(destination, "utf8"), "UnityFS\0uGUI data");
    await assert.rejects(publishPrefabBundle(output, empty), /destination changed/);
    const previous = await resolvePrefabOutput(destination);
    await writeFile(destination, "previous bundle");
    await assert.rejects(publishPrefabBundle(output, previous), /destination changed/);
    const existing = await resolvePrefabOutput(destination);
    await assert.rejects(publishPrefabBundle(path.join(project, "missing.bundle"), existing));
    assert.equal(await readFile(destination, "utf8"), "previous bundle");
    await publishPrefabBundle(output, existing);
    assert.equal(await readFile(destination, "utf8"), "UnityFS\0uGUI data");
    await writeFile(log, "Unity started\n");
    await assert.rejects(findBuiltBundle(project, unityTargets[0], source, log), /did not confirm/);
  } finally { await rm(project, { recursive: true, force: true }); }
});

it("cancels a Unity process that ignores the first stop signal", { skip: process.platform === "win32" }, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), "gregui-stop-"));
  const controller = new AbortController();
  try {
    const script = path.join(temp, "Unity");
    await writeFile(script, `#!/usr/bin/env node
process.on("SIGTERM", () => {});
require("node:fs").writeFileSync("ready", "");
setInterval(() => {}, 1_000);
`, { mode: 0o700 });
    const running = runUnityBundle(script, temp, unityTargets[0], { type: "theme" }, path.join(temp, "unity.log"), controller.signal);
    const aborted = assert.rejects(running, { name: "AbortError" });
    try {
      for (let attempt = 0; attempt < 100; attempt++) {
        const ready = await access(path.join(temp, "ready")).then(() => true, () => false);
        if (ready) break;
        await delay(20);
      }
      await access(path.join(temp, "ready"));
    } finally { controller.abort(); }
    await aborted;
  } finally { await rm(temp, { recursive: true, force: true }); }
});
