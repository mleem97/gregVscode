import { execFile, spawn } from "node:child_process";
import { access, copyFile, link, lstat, mkdtemp, open, realpath, rename, rm, stat } from "node:fs/promises";
import { constants } from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const gregUiUnityVersion = "6000.4.12f1";
export const portableEditors = [gregUiUnityVersion, "6000.6.12f1"];
export const unityTargets = [
  { label: "Windows / Proton", target: "Win64", directory: "Windows64", editorTarget: "StandaloneWindows64" },
  { label: "Native Linux", target: "Linux64", directory: "Linux64", editorTarget: "StandaloneLinux64" },
  { label: "macOS", target: "OSXUniversal", directory: "macOS", editorTarget: "StandaloneOSX" },
] as const;

export type UnityTarget = (typeof unityTargets)[number];

export type BundleSource = { type: "theme" } | { type: "prefab"; bakePortable?: true; assetPath: string; output: string };

function isWithin(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

export async function resolveUnityProject(selected: string, trustedFolders: string[]): Promise<string> {
  const project = await realpath(selected);
  const roots = await Promise.all(trustedFolders.map(folder => realpath(folder).catch(() => undefined)));
  if (!roots.some(root => root && isWithin(root, project))) {
    throw new Error("Open the Unity project as part of a trusted local workspace first.");
  }
  const settings = await realpath(path.join(project, "ProjectSettings", "ProjectVersion.txt")).catch(() => undefined);
  if (!settings || !isWithin(project, settings)) throw new Error("Select the folder containing the Unity project's ProjectSettings.");
  const versionFile = await open(settings, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const metadata = await versionFile.stat();
    if (!metadata.isFile() || metadata.size > 4096) throw new Error("Invalid Unity ProjectVersion.txt.");
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await versionFile.read(buffer);
    const version = /^m_EditorVersion:\s*([^\s]+)\s*$/m.exec(buffer.toString("utf8", 0, bytesRead))?.[1];
    if (version !== gregUiUnityVersion) throw new Error(`GregUI bundles require a Unity ${gregUiUnityVersion} project. Found ${version ?? "no editor version"}.`);
  } finally { await versionFile.close(); }
  return project;
}

export async function resolveUnityEditor(selected: string): Promise<string> {
  const editor = await realpath(selected);
  if (!/^Unity(?:\.exe)?$/i.test(path.basename(editor)) || !(await stat(editor)).isFile())
    throw new Error("Select the Unity Editor executable.");
  await access(editor, constants.X_OK);
  return editor;
}

export async function checkUnityEditorVersion(editor: string, supported = [gregUiUnityVersion]): Promise<string> {
  const { stdout } = await execFileAsync(editor, ["-version"], { timeout: 10_000, maxBuffer: 8_192, windowsHide: true });
  const version = /^\d+\.\d+\.\d+[abfp]\d+$/m.exec(stdout)?.[0];
  if (!version || !supported.includes(version))
    throw new Error(`The selected Unity Editor reported ${version ?? "no version"}. Choose ${supported.join(" or ")}.`);
  return version;
}

export async function resolveUnityPrefab(project: string, file: string): Promise<string> {
  const prefab = await realpath(file);
  const assets = path.join(project, "Assets");
  if (!isWithin(assets, prefab) || path.extname(prefab) !== ".prefab" || !(await stat(prefab)).isFile())
    throw new Error("Select a saved .prefab inside the Unity project's Assets folder.");
  return path.relative(project, prefab).split(path.sep).join("/");
}

export type PrefabDestination = { path: string; revision?: string };

export async function resolvePrefabOutput(file: string): Promise<PrefabDestination> {
  const name = path.basename(file);
  if (!/^[a-z0-9][a-z0-9_-]{0,63}\.bundle$/.test(name))
    throw new Error("Use a lowercase mod-specific name ending in .bundle, such as my-mod-inventory.bundle.");
  const destination = path.join(await realpath(path.dirname(file)), name);
  const target = await lstat(destination, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (target && !target.isFile()) throw new Error("Choose a regular file as the bundle destination.");
  return {
    path: destination,
    revision: target && [target.dev, target.ino, target.size, target.mtimeNs, target.ctimeNs].join(":"),
  };
}

export function unityBundleArgs(project: string, target: UnityTarget, source: BundleSource, logFile: string): string[] {
  const method = source.type === "theme" ? "gregCore.UI.Packages.Editor.RuntimeThemeBuilder.Build"
    : source.bakePortable ? "GregGenerated_Portable_Ugui_Screen.BuildPortablePrefab"
    : "gregCore.UI.Packages.Editor.GregUiPrefabBundleBuilder.BuildFromCommandLine";
  const args = [
    "-batchmode", "-nographics", "-quit", "-projectPath", project, "-buildTarget", target.target,
    "-executeMethod", method, "-logFile", logFile,
  ];
  if (source.type === "prefab") args.push(
    "-greguiPrefab", source.assetPath, "-greguiOutput", source.output, "-greguiExpectedTarget", target.editorTarget,
  );
  return args;
}

export async function runUnityBundle(
  editor: string, project: string, target: UnityTarget, source: BundleSource, logFile: string, signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const grouped = process.platform !== "win32";
  await new Promise<void>((resolve, reject) => {
    const child = spawn(editor, unityBundleArgs(project, target, source, logFile), {
      cwd: project, shell: false, windowsHide: true, stdio: "ignore", detached: grouped,
    });
    let processError: Error | undefined;
    let forceStop: NodeJS.Timeout | undefined;
    const stop = (killSignal: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        if (grouped) process.kill(-child.pid, killSignal);
        else child.kill(killSignal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH" && !processError)
          processError = error instanceof Error ? error : new Error("Could not stop Unity.");
      }
    };
    const cancel = () => {
      stop("SIGTERM");
      forceStop = setTimeout(() => stop("SIGKILL"), 4_000);
    };
    signal.addEventListener("abort", cancel, { once: true });
    child.once("error", error => { processError = error; });
    child.once("close", code => {
      signal.removeEventListener("abort", cancel);
      clearTimeout(forceStop);
      if (signal.aborted) {
        if (grouped) stop("SIGKILL");
        reject(signal.reason);
      } else if (processError) reject(processError);
      else if (code !== 0) reject(new Error(`Unity exited with code ${code ?? "unknown"}.`));
      else resolve();
    });
  });
}

export async function findBuiltBundle(project: string, target: UnityTarget, source: BundleSource, logPath: string, editorVersion = gregUiUnityVersion): Promise<string> {
  const log = await open(logPath, "r");
  let text: string;
  try {
    const { size } = await log.stat();
    const buffer = Buffer.alloc(Math.min(size, 512 * 1024));
    const { bytesRead } = await log.read(buffer, 0, buffer.length, size - buffer.length);
    text = buffer.toString("utf8", 0, bytesRead);
  } finally { await log.close(); }

  let artifact: string;
  if (source.type === "prefab") {
    if (!text.split(/\r?\n/).includes(`GregUI uGUI bundle built for ${target.editorTarget} at ${source.output}`))
      throw new Error("Unity did not confirm the requested uGUI bundle in its log.");
    artifact = source.output;
  } else {
    const run = text.split(/\r?\n/).find(line => line.startsWith(`GregCore runtime theme built with Unity ${editorVersion} at `));
    const parts = run?.split(" at ")[1]?.split(/[\\/]/);
    if (!parts || parts.length !== 5 || parts[0] !== "Build" || parts[1] !== "GregCoreTheme" ||
      parts[2] !== target.directory || !/^[0-9a-f]{32}$/.test(parts[3]) || parts[4] !== "gregcore-runtime-theme")
      throw new Error("Unity did not report a runtime theme bundle for the chosen game platform.");
    artifact = await realpath(path.join(project, ...parts));
    if (!isWithin(project, artifact)) throw new Error("The runtime theme bundle was written outside the Unity project.");
  }
  const file = await open(artifact, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const header = Buffer.alloc(7);
    if (!(await file.stat()).isFile() || (await file.read(header)).bytesRead !== header.length || header.toString() !== "UnityFS")
      throw new Error("The reported output is not a Unity AssetBundle.");
  } finally { await file.close(); }
  return artifact;
}


export async function publishPrefabBundle(built: string, destination: PrefabDestination): Promise<string> {
  const confirmDestination = async () => {
    const current = await resolvePrefabOutput(destination.path);
    if (current.path !== destination.path || current.revision !== destination.revision)
      throw new Error("The selected bundle destination changed during the build.");
  };
  await confirmDestination();
  const staging = await mkdtemp(path.join(path.dirname(destination.path), ".gregui-"));
  const file = path.join(staging, path.basename(destination.path));
  try {
    await copyFile(built, file, constants.COPYFILE_EXCL);
    await confirmDestination();
    if (destination.revision === undefined) await link(file, destination.path);
    else await rename(file, destination.path);
    return destination.path;
  } finally { await rm(staging, { recursive: true, force: true }); }
}
