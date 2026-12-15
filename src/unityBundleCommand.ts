import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { BundleSource, PrefabDestination, checkUnityEditorVersion, findBuiltBundle, gregUiUnityVersion, publishPrefabBundle, resolvePrefabOutput, resolveUnityEditor, resolveUnityPrefab, resolveUnityProject, runUnityBundle, unityTargets } from "./unityBundleBuild";

import { createThemeBuildRequest } from "./themeBuildRequest";

let building = false;

export async function exportThemeBuildRequest(): Promise<void> {
  const folders = (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri).filter(uri => uri.scheme === "file");
  if (!vscode.workspace.isTrusted || folders.length === 0) {
    void vscode.window.showWarningMessage("Open the theme source inside a trusted workspace.");
    return;
  }
  try {
    const active = vscode.window.activeTextEditor?.document.uri;
    const directory = (await vscode.window.showOpenDialog({
      title: "Choose the Screens folder containing the saved UXML and USS files",
      canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
      defaultUri: active?.scheme === "file" ? vscode.Uri.file(path.dirname(active.fsPath)) : folders[0],
    }))?.[0];
    if (directory?.scheme !== "file" || !vscode.workspace.isTrusted) return;
    const artwork = await vscode.window.showQuickPick([
      { label: "Use artwork from the build host", include: false },
      { label: "Include custom PNG or SVG artwork", description: "Start logo, backdrop, F1 mark, language icon or monitor", include: true },
    ], { title: "GregCore theme artwork", ignoreFocusOut: true });
    if (!artwork || !vscode.workspace.isTrusted) return;
    let artDirectory: string | undefined;
    if (artwork.include) {
      const art = (await vscode.window.showOpenDialog({
        title: "Choose the folder with custom GregCore images",
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
        defaultUri: vscode.Uri.file(path.join(path.dirname(directory.fsPath), "Art")),
      }))?.[0];
      if (art?.scheme !== "file" || !vscode.workspace.isTrusted) return;
      artDirectory = art.fsPath;
    }
    const request = await createThemeBuildRequest(directory.fsPath, folders.map(folder => folder.fsPath), artDirectory);
    const file = await vscode.window.showSaveDialog({
      title: "Export saved theme source for a Unity build host",
      defaultUri: vscode.Uri.joinPath(directory, "gregcore-theme.gregui-build.json"),
      filters: { "GregUI build request": ["json"] },
    });
    if (file?.scheme !== "file" || !vscode.workspace.isTrusted) return;
    await writeFile(file.fsPath, request, { flag: "wx" });
    void vscode.window.showInformationMessage("Theme build request saved. Send this file to your Unity build operator.");
  } catch (error) {
    const existing = (error as NodeJS.ErrnoException).code === "EEXIST";
    void vscode.window.showErrorMessage(existing ? "Choose a new file name for the theme build request."
      : error instanceof Error ? error.message : "Could not export the theme build request.");
  }
}

export async function buildGameBundle(ctx: vscode.ExtensionContext): Promise<void> {
  const folders = (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri).filter(uri => uri.scheme === "file");
  if (!vscode.workspace.isTrusted || folders.length === 0) {
    void vscode.window.showWarningMessage("Building a game bundle requires a trusted local Unity project workspace.");
    return;
  }
  if (building) {
    void vscode.window.showInformationMessage("A GregUI bundle build is already in progress.");
    return;
  }

  building = true;
  let logFile: string | undefined;
  let temporaryOutput: string | undefined;
  try {
    const mode = await vscode.window.showQuickPick([
      { label: "GregCore runtime theme", description: "Start, Pause, Onboarding, F1 workspace and HUD", type: "theme" as const },
      { label: "uGUI prefab bundle", description: "A saved Unity prefab for GregUguiView.Mount", type: "prefab" as const },
    ], { title: "Build GregUI game bundle", ignoreFocusOut: true });
    if (!mode) return;

    const project = await pickProject(folders);
    if (!project) return;

    const target = await vscode.window.showQuickPick(unityTargets, { title: "Game platform", ignoreFocusOut: true });
    if (!target) return;

    let source: BundleSource = { type: "theme" };
    let destination: PrefabDestination | undefined;
    if (mode.type === "prefab") {
      const file = (await vscode.window.showOpenDialog({
        title: "Choose a saved uGUI prefab", canSelectFiles: true, canSelectMany: false,
        defaultUri: vscode.Uri.file(path.join(project, "Assets")), filters: { "Unity prefab": ["prefab"] },
      }))?.[0];
      if (!file || file.scheme !== "file") return;
      const assetPath = await resolveUnityPrefab(project, file.fsPath);
      const suggestedId = path.basename(assetPath, ".prefab").toLowerCase().replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^[^a-z0-9]+/, "").slice(0, 64) || "my-mod-view";
      const fileName = await vscode.window.showSaveDialog({
        title: "Save uGUI game bundle", defaultUri: vscode.Uri.file(path.join(project, suggestedId + ".bundle")),
        filters: { "Unity asset bundle": ["bundle"] },
      });
      if (!fileName || fileName.scheme !== "file") return;
      destination = await resolvePrefabOutput(fileName.fsPath);
      source = { type: "prefab", assetPath, output: destination.path };
    }

    const editor = await pickEditor(ctx);
    if (!editor) return;
    const confirmed = await vscode.window.showInformationMessage(
      `Build with Unity ${gregUiUnityVersion} for ${target.label}?`,
      { modal: true, detail: [
        `Project: ${project}`, `Editor: ${editor}`,
        source.type === "prefab" ? `Prefab: ${source.assetPath}\nOutput: ${source.output}` : "Output: Build/GregCoreTheme/",
        "Unity can run Editor scripts from the trusted project. The build uses saved files.",
      ].join("\n") },
      "Build Bundle",
    );
    if (confirmed !== "Build Bundle" || !vscode.workspace.isTrusted) return;

    await checkUnityEditorVersion(editor);
    if (!vscode.workspace.isTrusted) return;

    const logFolder = ctx.globalStorageUri.scheme === "file" ? ctx.globalStorageUri.fsPath : tmpdir();
    await mkdir(logFolder, { recursive: true });
    const run = await mkdtemp(path.join(logFolder, "gregui-"));
    logFile = path.join(run, "Unity.log");
    let input = source;
    if (source.type === "prefab") {
      temporaryOutput = path.join(run, "output");
      await mkdir(temporaryOutput);
      input = { ...source, output: path.join(temporaryOutput, path.basename(source.output)) };
    }
    const controller = new AbortController();
    try {
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification, title: `Building GregUI bundle for ${target.label}`, cancellable: true,
      }, async (_, token) => {
        const cancellation = token.onCancellationRequested(() => controller.abort());
        if (token.isCancellationRequested) controller.abort();
        try { await runUnityBundle(editor, project, target, input, logFile!, controller.signal); }
        finally { cancellation.dispose(); }
      });
    } catch (error) {
      if (!controller.signal.aborted) throw error;
      return;
    }
    const built = await findBuiltBundle(project, target, input, logFile);
    const result = destination ? await publishPrefabBundle(built, destination) : built;
    const action = await vscode.window.showInformationMessage("GregUI bundle build finished.", "Reveal Build", "Open Log");
    if (action === "Reveal Build") void vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(result));
    if (action === "Open Log") await showLog(logFile);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Unity bundle build failed.";
    const action = await vscode.window.showErrorMessage(message, ...(logFile && existsSync(logFile) ? ["Open Unity Log"] : []));
    if (action === "Open Unity Log" && logFile) await showLog(logFile);
  } finally {
    building = false;
    if (temporaryOutput) await rm(temporaryOutput, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function pickProject(folders: vscode.Uri[]): Promise<string | undefined> {
  const trusted = folders.map(folder => folder.fsPath);
  const candidates = folders.flatMap(folder => [folder.fsPath, path.join(folder.fsPath, "unity", "GregUI")]);
  const detected = candidates.find(folder => existsSync(path.join(folder, "ProjectSettings", "ProjectVersion.txt")));
  const folder = (await vscode.window.showOpenDialog({
    title: "Choose the GregUI Unity project folder", canSelectFiles: false, canSelectFolders: true,
    canSelectMany: false, defaultUri: detected ? vscode.Uri.file(detected) : folders[0],
  }))?.[0];
  return folder?.scheme === "file" ? resolveUnityProject(folder.fsPath, trusted) : undefined;
}

async function pickEditor(ctx: vscode.ExtensionContext): Promise<string | undefined> {
  const hub = process.platform === "win32" ? path.join(process.env.ProgramFiles || "C:\\Program Files", "Unity", "Hub", "Editor")
    : process.platform === "darwin" ? "/Applications/Unity/Hub/Editor" : path.join(homedir(), "Unity", "Hub", "Editor");
  const editorFile = process.platform === "win32" ? ["Editor", "Unity.exe"]
    : process.platform === "darwin" ? ["Unity.app", "Contents", "MacOS", "Unity"] : ["Editor", "Unity"];
  const savedEditor = ctx.globalState.get<string>("gregui.unityEditor");
  const fallback = path.join(hub, gregUiUnityVersion, ...editorFile);
  const editor = (await vscode.window.showOpenDialog({
    title: `Choose Unity ${gregUiUnityVersion} executable`, canSelectFiles: true, canSelectFolders: false,
    canSelectMany: false, defaultUri: vscode.Uri.file(savedEditor || fallback),
  }))?.[0];
  if (!editor || editor.scheme !== "file") return undefined;
  const verified = await resolveUnityEditor(editor.fsPath);
  await ctx.globalState.update("gregui.unityEditor", verified);
  return verified;
}

async function showLog(log: string): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(log)));
}
