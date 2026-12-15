import { constants } from "node:fs";
import { copyFile, cp, link, lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { readThemeText } from "./themeBuildRequest";
import { BundleSource, UnityTarget, checkUnityEditorVersion, findBuiltBundle, gregUiUnityVersion, portableEditors, resolveUnityEditor, runUnityBundle } from "./unityBundleBuild";

export async function copyTrustedAssets(source: string, destination: string): Promise<void> {
  await cp(source, destination, {
    recursive: true, errorOnExist: true, force: false,
    filter: async entry => {
      const item = await lstat(entry);
      if (!item.isDirectory() && !item.isFile())
        throw new Error("Build inputs must contain only regular files and directories.");
      return true;
    },
  });
}

export async function buildPortableBundle(
  packageDirectory: string, editorPath: string, target: UnityTarget, outputDirectory: string, outputName: string,
  prepare: (project: string, embedded: string, signal: AbortSignal) => Promise<BundleSource>,
): Promise<void> {
  const baseline = await realpath(packageDirectory);
  const metadata = JSON.parse(await readThemeText(path.join(baseline, "package.json"), 64 * 1024, baseline));
  if (metadata?.name !== "com.gregframework.ui" || metadata.unity !== "6000.4" || metadata.unityRelease !== "12f1")
    throw new Error("Select the trusted com.gregframework.ui package for Unity " + gregUiUnityVersion + ".");
  const editor = await resolveUnityEditor(editorPath);
  const version = await checkUnityEditorVersion(editor, portableEditors);

  const destination = path.join(await realpath(outputDirectory), outputName);
  const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (existing) throw new Error("Choose an output directory without an existing " + outputName + ".");

  const project = await mkdtemp(path.join(tmpdir(), "gregui-portable-"));
  const log = path.join(project, "Unity.log");
  const controller = new AbortController();
  const cancel = () => controller.abort(new Error("GregUI build cancelled."));
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  let succeeded = false;
  try {
    const packages = path.join(project, "Packages");
    const settings = path.join(project, "ProjectSettings");
    await Promise.all([mkdir(packages), mkdir(settings), mkdir(path.join(project, "Assets"))]);
    const embedded = path.join(packages, "com.gregframework.ui");
    await copyTrustedAssets(baseline, embedded);
    await Promise.all([
      writeFile(path.join(packages, "manifest.json"), JSON.stringify({ dependencies: metadata.dependencies })),
      writeFile(path.join(settings, "ProjectVersion.txt"), `m_EditorVersion: ${version}\n`),
    ]);
    const source = await prepare(project, embedded, controller.signal);
    await runUnityBundle(editor, project, target, source, log, controller.signal);
    const artifact = await findBuiltBundle(project, target, source, log, version);
    // Stage on the destination volume so concurrent requests cannot overwrite each other.
    const delivery = await mkdtemp(path.join(path.dirname(destination), ".gregui-"));
    try {
      const staged = path.join(delivery, path.basename(destination));
      await copyFile(artifact, staged, constants.COPYFILE_EXCL);
      controller.signal.throwIfAborted();
      await link(staged, destination);
    } finally { await rm(delivery, { recursive: true, force: true }); }
    succeeded = true;
    console.log(destination);
  } catch (error) {
    console.error(`Build workspace and Unity log retained at ${project}.`);
    throw error;
  } finally {
    process.off("SIGTERM", cancel);
    process.off("SIGINT", cancel);
    if (succeeded) await rm(project, { recursive: true, force: true });
  }
}
