// gregCore Mod Tools — thin vscode glue. All logic lives in the
// pure modules (./data/luaApi, ./lua, ./scaffold, ./greglint)
// so it stays unit-testable without the vscode host.

import * as path from "node:path";
import * as fs from "node:fs";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { completeFor, dottedPrefix, lookup } from "./lua";
import { scaffold, isValidModId } from "./scaffold";
import { registerProblems } from "./problems";
import { buildArgs, lintProcess } from "./greglint";
import { auditAll, AuditFinding } from "./audit";
import { generateUiCode, isPortableLayoutText, normalizeUiTree } from "./uiExport";
import { GREGCORE_RUNTIME_SCREENS } from "./uiTemplates";
import { validateGregCoreLayout } from "./uiCompatibility";
import { buildGameBundle, exportThemeBuildRequest } from "./unityBundleCommand";
import { chooseUguiImage, linkedUssReferences, maxPreviewPngBytes, maxPreviewImages, readLinkedLayoutStyles, readLinkedTemplates, readPreviewImage, readThemeArtworkPreview, readUguiPreviewImage, resolveLinkedStylesheet, uguiResourceFolders } from "./uiPreviewImages";

function templatesDir(ctx: vscode.ExtensionContext): string {
  return path.join(ctx.extensionPath, "templates");
}

function cfg<T>(key: string, fallback: T): T {
  try {
    const v = vscode.workspace.getConfiguration("gregcore").get<T>(key);
    return v === undefined || v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

function normalizeDocumentEol(text: string, document: vscode.TextDocument): string {
  const eol = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
  return text.replace(/\r\n|\r|\n/g, eol);
}

function luaEnabled(): boolean {
  return cfg<boolean>("luaIntelliSense", true);
}

function lintExecution(ctx: vscode.ExtensionContext, args: string[]): vscode.ProcessExecution {
  const { executable, argv } = lintProcess(ctx.extensionPath, cfg<string>("greglintPath", ""), args);
  return new vscode.ProcessExecution(executable, argv);
}

export function activate(ctx: vscode.ExtensionContext): void {
  registerProblems(ctx);
  const auditResults =
    vscode.languages.createDiagnosticCollection("gregcore");
  ctx.subscriptions.push(auditResults);
  ctx.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      "lua",
      {
        provideCompletionItems(doc, pos) {
          if (!luaEnabled()) return undefined;
          const line = doc.lineAt(pos.line).text.slice(0, pos.character);
          const prefix = dottedPrefix(line);
          if (prefix === null) return undefined;
          return completeFor(prefix).map((c) => {
            const item = new vscode.CompletionItem(
              c.label,
              c.kind === "module"
                ? vscode.CompletionItemKind.Module
                : c.kind === "snippet"
                  ? vscode.CompletionItemKind.Snippet
                  : vscode.CompletionItemKind.Function
            );
            item.detail = c.detail;
            item.documentation = new vscode.MarkdownString(c.doc);
            item.insertText = new vscode.SnippetString(c.snippet);
            // Replace the whole dotted prefix with the snippet.
            const start = Math.max(0, pos.character - prefix.length);
            item.range = new vscode.Range(pos.line, start, pos.line, pos.character);
            return item;
          });
        },
      },
      "."
    ),
    vscode.languages.registerHoverProvider("lua", {
      provideHover(doc, pos) {
        if (!luaEnabled()) return undefined;
        const range = doc.getWordRangeAtPosition(pos, /[\w.]+/);
        if (!range) return undefined;
        const hit = lookup(doc.getText(range));
        if (!hit) return undefined;
        return new vscode.Hover(
          new vscode.MarkdownString(`\`${hit.signature}\`\n\n${hit.doc}`)
        );
      },
    }),
    vscode.commands.registerCommand("gregcore.newLuaMod", () =>
      newMod(ctx, "lua-mod", "UserData/gregCore/Mods/Lua")
    ),
    vscode.commands.registerCommand("gregcore.newJsMod", () =>
      newMod(ctx, "js-mod", "UserData/gregCore/Mods/JS")
    ),
    vscode.commands.registerCommand("gregcore.newRustMod", () =>
      newMod(ctx, "rust-mod", undefined)
    ),
    vscode.commands.registerCommand("gregcore.setupJsIntelliSense", () =>
      setupJs(ctx)
    ),
    vscode.commands.registerCommand("gregcore.lintMod", () => lintMod(ctx)),
    vscode.commands.registerCommand("gregcore.greglintVersion", () =>
      vscode.tasks.executeTask(new vscode.Task(
        { type: "greglint-version" }, vscode.TaskScope.Global, "GregLint version",
        "greglint", lintExecution(ctx, ["--version"]), []
      ))
    ),
    vscode.commands.registerCommand("gregcore.auditMod", () =>
      auditMod(ctx, auditResults)
    ),
    vscode.commands.registerCommand("gregcore.openUiBuilder", () => openUiBuilder(ctx)),
    vscode.commands.registerCommand("gregcore.createVisualLayout", () => createVisualLayout()),
    vscode.commands.registerCommand("gregcore.createUiToolkitLayout", () => createUiFile("uxml")),
    vscode.commands.registerCommand("gregcore.createGregFullscreenLayout", () => createGregCoreRuntimeLayout(ctx)),
    vscode.commands.registerCommand("gregcore.buildUiGameBundle", () => buildGameBundle(ctx)),
    vscode.commands.registerCommand("gregcore.exportUiThemeBuildRequest", () => exportThemeBuildRequest()),
    vscode.commands.registerCommand("gregcore.createUssStyleSheet", () => createUiFile("uss")),
    vscode.commands.registerCommand("gregcore.createUguiExample", () => createUiFile("ugui")),
    vscode.commands.registerCommand("gregcore.createImguiExample", () => createUiFile("imgui")),
    vscode.tasks.registerTaskProvider("greglint", {
      provideTasks() {
        return [];
      },
      resolveTask(task) {
        const def = task.definition as {
          path?: string;
          severityFloor?: string;
          fix?: boolean;
          rules?: string[];
        };
        if (!def || typeof def.path !== "string" || !def.path || def.path.startsWith("-")) return undefined;
        if (def.severityFloor !== undefined && !["info", "warning", "error"].includes(def.severityFloor)) return undefined;
        if (def.rules !== undefined && (!Array.isArray(def.rules) ||
            !def.rules.every(id => typeof id === "string" && /^GL[0-9]{3}$/.test(id)))) return undefined;
        const args = buildArgs(def.path, {
          severityFloor: (def.severityFloor as "info" | "warning" | "error") ?? "error",
          fix: def.fix === true,
          rules: def.rules,
        });
        return new vscode.Task(
          task.definition,
          task.scope ?? vscode.TaskScope.Workspace,
          task.name,
          "greglint",
          lintExecution(ctx, args),
          "$greglint"
        );
      },
    })
  );
}

async function openUiBuilder(ctx: vscode.ExtensionContext, requestedDoc?: vscode.TextDocument, starterRoot?: string): Promise<void> {
  let doc = requestedDoc ?? vscode.window.activeTextEditor?.document;
  const isPortableLayout = (candidate: vscode.TextDocument): boolean => {
    const path = candidate.uri.path.toLowerCase();
    if (path.endsWith(".gregui.json")) return true;
    if (candidate.languageId !== "json") return false;
    const lastLine = candidate.lineAt(candidate.lineCount - 1);
    if (candidate.offsetAt(lastLine.range.end) > 512_000) return false;
    const text = candidate.getText();
    if (!text.trimStart().startsWith("{")) return false;
    try { return JSON.parse(text).format === "gregui-layout-v1"; } catch { return false; }
  };
  if (!doc || (doc.languageId !== "greg-uxml" && !isPortableLayout(doc))) {
    const chosen = await vscode.window.showOpenDialog({
      canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
      filters: { "GregUI layouts": ["uxml", "gregui.json"] }, openLabel: "Open in GregUI Builder",
    });
    if (!chosen?.[0]) return;
    doc = await vscode.workspace.openTextDocument(chosen[0]);
  }
  const expectedRoot = starterRoot ?? GREGCORE_RUNTIME_SCREENS.find(screen =>
    doc.uri.path.endsWith(`/com.gregframework.ui/Runtime/Screens/${screen.file}`))?.root;

  const panel = vscode.window.createWebviewPanel(
    "gregcore.uiLayoutBuilder", "GregUI Layout Builder", vscode.ViewColumn.Beside,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, "media")] }
  );
  const nonce = getNonce();
  const fieldsScript = panel.webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, "media", "ui-fields.js"));
  const previewScript = panel.webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, "media", "ui-preview.js"));
  const stylesScript = panel.webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, "media", "ui-styles.js"));
  const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, "media", "ui-builder.js"));
  const style = panel.webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, "media", "ui-builder.css"));
  panel.webview.html = `<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}';"><link rel="stylesheet" href="${style}"><title>GregUI Builder</title></head><body><header><div class="editor-identity"><span class="editor-mark" aria-hidden="true"></span><div><strong>GregUI Builder</strong><span id="layout-title"></span></div></div><div class="toolbar"><button id="undo" title="Undo">↶</button><button id="redo" title="Redo">↷</button><button id="code">UXML</button><button id="styles">USS</button><button id="exportUgui" title="Generate uGUI C#">uGUI C#</button><button id="exportImgui" title="Generate IMGUI C#">IMGUI C#</button><button id="exportImguiGame" title="Generate fixed IMGUI C# for Data Center mods" hidden>Data Center IMGUI C#</button><button id="validateGregCore" title="Check required GregCore screen structure">GregCore check</button><button id="save">Save UXML</button></div><div id="status" role="status">Opening layout…</div></header><nav id="palette"><strong>Blocks</strong><button data-tag="VisualElement">Container</button><button data-tag="Label">Text</button><button data-tag="Button">Button</button><button data-tag="ScrollView">Scroll view</button><button data-tag="Image">Image</button><button data-tag="Toggle">Toggle</button><button data-tag="TextField">Text field</button><button data-tag="Slider">Slider</button><button id="custom">Custom element…</button></nav><main><aside><div class="section-title">HIERARCHY</div><div id="tree"></div><div class="tree-actions"><button id="up">↑ Move up</button><button id="down">↓ Move down</button><button id="remove">Remove</button></div></aside><section id="work"><div class="section-title">PREVIEW <span id="zoom">UXML and selected USS rules</span></div><div id="canvas-wrap"><div id="canvas"></div></div><section id="styleSource" aria-label="USS stylesheet editor" hidden><div class="style-head"><span id="styleFile">No USS file selected</span><div><button id="chooseStyle">Open USS…</button><button id="saveStyle" disabled>Save USS</button><button id="closeStyle">Close</button></div></div><textarea id="uss" spellcheck="false" aria-label="USS stylesheet source"></textarea></section></section><aside id="inspector"><div class="section-title">INSPECTOR</div><div id="properties"><p>Select an element to edit its name, class and attributes.</p></div></aside></main><div id="source" hidden><textarea id="xml"></textarea><button id="apply">Apply valid UXML</button></div><script nonce="${nonce}" src="${fieldsScript}"></script><script nonce="${nonce}" src="${previewScript}"></script><script nonce="${nonce}" src="${stylesScript}"></script><script nonce="${nonce}" src="${script}"></script></body></html>`;

  let current = doc;
  let styleDoc: vscode.TextDocument | undefined;
  let linkedStyle: { workspace: vscode.WorkspaceFolder; source: string; filename: string } | undefined;
  let styleGeneration = 0;
  let layoutVersion = current.version;
  const documentFormat = isPortableLayout(current) ? "portable" : "uxml";
  let saveInProgress = false;
  let codeExportInProgress = false;
  let styleChooseInProgress = false;
  let imagesInProgress = false;
  let imageChoiceInProgress = false;
  let themeArtInProgress = false;
  let stackInProgress = false;
  let templatesInProgress = false;
  const linkedWorkspace = () => current.uri.scheme === "file" && vscode.workspace.isTrusted && documentFormat === "uxml"
    ? vscode.workspace.getWorkspaceFolder(current.uri) : undefined;
  const isLinkedStyleCurrent = async (link: NonNullable<typeof linkedStyle>): Promise<boolean> => {
    if (linkedWorkspace()?.uri.toString() !== link.workspace.uri.toString()) return false;
    return await resolveLinkedStylesheet(link.workspace.uri.fsPath, current.uri.fsPath, link.source) === link.filename;
  };
  const sendAttachedStyle = (): void => {
    const attached = styleDoc;
    if (!attached) return;
    const lastLine = attached.lineAt(attached.lineCount - 1);
    if (attached.offsetAt(lastLine.range.end) > 512_000) {
      panel.webview.postMessage({ type: "styleError", uri: attached.uri.toString(), generation: styleGeneration, message: "The attached stylesheet now exceeds the 512 KB Builder limit. Its draft is preserved." });
      return;
    }
    const text = attached.getText();
    panel.webview.postMessage({ type: "styleDocument", text, version: attached.version, generation: styleGeneration,
      uri: attached.uri.toString(), name: attached.uri.fsPath.split(/[\\/]/).pop(), linkedSource: linkedStyle?.source });
  };
  const messageListener = panel.webview.onDidReceiveMessage(async message => {
    if (message?.type === "previewThemeArtwork") {
      const { id, version } = message;
      if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) return;
      const workspace = linkedWorkspace();
      const currentTheme = () => Boolean(expectedRoot && workspace?.uri.scheme === "file" && !current.isClosed
        && current.version === version && layoutVersion === version && vscode.workspace.textDocuments.includes(current)
        && linkedWorkspace()?.uri.toString() === workspace?.uri.toString());
      const reply = (result: object) => panel.webview.postMessage({ type: "themeArtworkPreview", id, version, ...result });
      if (themeArtInProgress || !workspace || !currentTheme()) {
        void reply({ error: "Theme artwork preview requires a saved GregCore screen in a trusted local workspace." });
        return;
      }
      themeArtInProgress = true;
      try {
        const [directory] = await vscode.window.showOpenDialog({
          canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
          defaultUri: vscode.Uri.file(path.join(path.dirname(path.dirname(current.uri.fsPath)), "Art")),
          openLabel: "Preview Theme Artwork",
        }) ?? [];
        if (!directory) { void reply({ cancelled: true }); return; }
        if (directory.scheme !== "file" || !currentTheme()) {
          void reply({ error: "The layout changed while selecting artwork." });
          return;
        }
        const result = await readThemeArtworkPreview(directory.fsPath, workspace.uri.fsPath);
        if (!currentTheme()) { void reply({ error: "The layout changed while reading artwork." }); return; }
        void reply(result);
      } catch (error) {
        void reply({ error: error instanceof Error ? error.message : "Could not read the theme artwork." });
      } finally { themeArtInProgress = false; }
      return;
    }

    if (message?.type === "chooseUguiImage") {
      const { id, version } = message;
      if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) return;
      const root = current.uri.scheme === "file" ? vscode.workspace.getWorkspaceFolder(current.uri) : undefined;
      const currentLayout = () => Boolean(root?.uri.scheme === "file" && vscode.workspace.isTrusted
        && documentFormat === "portable" && !current.isClosed && current.version === version && layoutVersion === version
        && vscode.workspace.textDocuments.includes(current)
        && vscode.workspace.getWorkspaceFolder(current.uri)?.uri.toString() === root?.uri.toString());
      const reply = (result: object) => panel.webview.postMessage({ type: "uguiImageChosen", id, version, ...result });
      if (imageChoiceInProgress || !root || !currentLayout() ||
        current.offsetAt(current.lineAt(current.lineCount - 1).range.end) > 512_000) {
        void reply({ error: "Select an image from a saved uGUI layout in a trusted local workspace." });
        return;
      }
      const text = current.getText();
      if (!isPortableLayoutText(text) || JSON.parse(text).system !== "ugui") {
        void reply({ error: "This layout is no longer a uGUI layout." });
        return;
      }
      imageChoiceInProgress = true;
      try {
        const [resources] = await uguiResourceFolders(root.uri.fsPath, current.uri.fsPath);
        if (!currentLayout()) { void reply({ error: "The layout changed while selecting an image." }); return; }
        const [file] = await vscode.window.showOpenDialog({
          canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
          defaultUri: vscode.Uri.file(resources ?? path.dirname(current.uri.fsPath)),
          filters: { "uGUI images": ["png", "svg"] }, openLabel: "Use Image",
        }) ?? [];
        if (!file) { void reply({ cancelled: true }); return; }
        if (!currentLayout() || file.scheme !== "file") {
          void reply({ error: "The layout changed while selecting an image." });
          return;
        }
        const image = await chooseUguiImage(root.uri.fsPath, current.uri.fsPath, file.fsPath);
        if (!currentLayout()) { void reply({ error: "The layout changed while selecting an image." }); return; }
        void reply(image ?? { error: "Choose an unambiguous .png or .svg in Resources beside the layout or in Assets/Resources." });
      } catch {
        void reply({ error: "Could not read the selected Resources image." });
      } finally { imageChoiceInProgress = false; }
      return;
    }

    if (message?.type === "previewTemplates") {
      if (typeof message.id !== "string" || !/^[a-f0-9-]{36}$/.test(message.id)) return;
      const workspace = linkedWorkspace();
      const version = message.version;
      const isCurrent = () => Boolean(workspace?.uri.scheme === "file" && !current.isDirty && !current.isClosed
        && current.version === version && layoutVersion === version && vscode.workspace.textDocuments.includes(current)
        && linkedWorkspace()?.uri.toString() === workspace?.uri.toString());
      const reply = (payload: object) =>
        panel.webview.postMessage({ type: "templatePreview", id: message.id, version, ...payload });
      if (templatesInProgress || !workspace || !isCurrent()) {
        void reply({ error: "Template preview requires a saved layout in a trusted local workspace." });
        return;
      }
      const lastLine = current.lineAt(current.lineCount - 1);
      if (current.offsetAt(lastLine.range.end) > 512_000) {
        void reply({ error: "Layout exceeds the Builder preview limit." });
        return;
      }
      templatesInProgress = true;
      try {
        const snapshot = await readLinkedTemplates(workspace.uri.fsPath, current.uri.fsPath, current.getText(), isCurrent);
        void reply(isCurrent() ? snapshot : { error: "The layout changed during the template load. Refresh the preview." });
      } catch {
        void reply({ error: "The linked templates could not be read." });
      } finally {
        templatesInProgress = false;
      }
      return;
    }
    if (message?.type === "previewLinkedStyles") {
      if (typeof message.id !== "string" || !/^[a-f0-9-]{36}$/.test(message.id)) return;
      const workspace = linkedWorkspace();
      const requestedVersion = message.version;
      const currentLayout = () => Boolean(workspace?.uri.scheme === "file" && !current.isClosed
        && vscode.workspace.textDocuments.includes(current) && !current.isDirty && current.version === requestedVersion && layoutVersion === requestedVersion
        && linkedWorkspace()?.uri.toString() === workspace?.uri.toString());
      const respond = (payload: object) =>
        panel.webview.postMessage({ type: "linkedStylesPreview", id: message.id, version: requestedVersion, ...payload });
      if (stackInProgress || !currentLayout() || !workspace) {
        void respond({ error: "Linked preview requires a saved layout in a trusted local workspace. Wait for any current preview to finish." });
        return;
      }
      stackInProgress = true;
      try {
        const line = current.lineAt(current.lineCount - 1);
        const refs = current.offsetAt(line.range.end) <= 512_000 ? [...linkedUssReferences(current.getText())] : [];
        if (!Array.isArray(message.sources) || message.sources.length !== refs.length ||
          refs.some((source, index) => message.sources[index] !== source)) {
          void respond({ error: "Save the changed Style links in the layout before previewing them." });
          return;
        }
        const { stylesheetPaths, ...snapshot } = await readLinkedLayoutStyles(workspace.uri.fsPath, current.uri.fsPath, refs, currentLayout);
        void respond(currentLayout() ? { ...snapshot, uris: stylesheetPaths.map(filename => vscode.Uri.file(filename).toString()) }
          : { error: "The layout changed while loading its styles." });
      } catch {
        void respond({ error: "The linked stylesheet cascade could not be read." });
      } finally {
        stackInProgress = false;
      }
      return;
    }
    if (message?.type === "previewImages") {
      if (typeof message.id !== "string" || !/^[a-f0-9-]{36}$/.test(message.id)) return;
      if (imagesInProgress) {
        void panel.webview.postMessage({ type: "previewImages", id: message.id, version: message.version, busy: true });
        return;
      }
      const root = current.uri.scheme === "file" ? vscode.workspace.getWorkspaceFolder(current.uri) : undefined;
      const requestedVersion = message.version;
      const currentPreview = () => Boolean(root?.uri.scheme === "file" && vscode.workspace.isTrusted
        && !current.isClosed && vscode.workspace.textDocuments.includes(current)
        && current.version === requestedVersion && layoutVersion === requestedVersion
        && vscode.workspace.getWorkspaceFolder(current.uri)?.uri.toString() === root?.uri.toString());
      let ugui = false;
      if (documentFormat === "portable" && currentPreview() && current.offsetAt(current.lineAt(current.lineCount - 1).range.end) <= 512_000) {
        const sourceText = current.getText();
        ugui = isPortableLayoutText(sourceText) && JSON.parse(sourceText).system === "ugui";
      }
      const isEligible = () => currentPreview() && (documentFormat === "uxml" || ugui);
      const readImage = ugui ? readUguiPreviewImage : readPreviewImage;
      const attached = styleDoc;
      const isStyleEligible = () => Boolean(root && attached?.uri.scheme === "file" && !attached.isClosed
        && vscode.workspace.textDocuments.includes(attached) && attached === styleDoc
        && attached.version === message.styleVersion && styleGeneration === message.styleGeneration
        && vscode.workspace.getWorkspaceFolder(attached.uri)?.uri.toString() === root.uri.toString());
      const images: Array<{ source: string; background: boolean } & ({ data: string } | { svg: string })> = [];
      const sources: unknown = message.sources;
      const backgrounds: unknown = message.backgrounds;
      const validSources = (value: unknown): value is string[] => Array.isArray(value) && value.length <= maxPreviewImages
        && value.every(source => typeof source === "string" && source.length <= 256);
      if (isEligible() && root && validSources(sources) && validSources(backgrounds) &&
        (!ugui || backgrounds.length === 0) && sources.length + backgrounds.length <= maxPreviewImages) {
        imagesInProgress = true;
        try {
          let remaining = Math.ceil(maxPreviewPngBytes * 4 * 4 / 3);
          const groups = [
            { document: current, references: sources, background: false },
            { document: attached, references: backgrounds, background: true },
          ];
          for (const group of groups) {
            if (!group.document || (group.background && !isStyleEligible())) continue;
            for (const source of new Set(group.references)) {
              if (remaining <= 0 || !isEligible() || (group.background && !isStyleEligible())) break;
              const asset = await readImage(root.uri.fsPath, group.document.uri.fsPath, source);
              const size = !asset ? 0 : "data" in asset ? asset.data.length : Buffer.byteLength(asset.svg, "utf8");
              if (asset && size <= remaining) {
                remaining -= size;
                images.push({ source, background: group.background, ...asset });
              }
            }
          }
        } finally {
          imagesInProgress = false;
        }
      }
      const eligible = isEligible();
      void panel.webview.postMessage({ type: "previewImages", id: message.id, eligible, version: requestedVersion,
        images: eligible ? images.filter(image => !image.background || isStyleEligible()) : [] });
      return;
    }
    if (message?.type === "validateGregCore") {
      const requestId = Number.isSafeInteger(message.requestId) ? message.requestId as number : -1;
      const revision = Number.isSafeInteger(message.revision) ? message.revision as number : -1;
      const respond = (issues: string[]) => panel.webview.postMessage({ type: "gregCoreValidation", requestId, revision, issues });
      if (documentFormat !== "uxml" || current.languageId !== "greg-uxml") {
        respond(["Open a UI Toolkit UXML document to run GregCore checks"]);
        return;
      }
      if (message.version !== layoutVersion || current.version !== layoutVersion || requestId < 0 || revision < 0) {
        respond(["The UXML source changed outside the Builder; reopen it before validating"]);
        return;
      }
      respond(validateGregCoreLayout(message.layout, message.sourceLength, expectedRoot));
      return;
    }
    if (message?.type === "ready") {
      if (current.version !== layoutVersion) {
        sendAttachedStyle();
        panel.webview.postMessage({ type: "error", message: "This file changed while the Builder was opening. Reopen it to avoid stale edits." });
        return;
      }
      const lastLine = current.lineAt(current.lineCount - 1);
      if (current.offsetAt(lastLine.range.end) > 512_000) {
        panel.webview.postMessage({ type: "error", message: "This layout exceeds the 512 KB builder limit. Edit the source in VS Code." });
        return;
      }
      const text = current.getText();
      panel.webview.postMessage({ type: "document", text, format: documentFormat, version: current.version,
        name: current.uri.fsPath.split(/[\\/]/).pop(), runtimeScreen: Boolean(expectedRoot) });
      sendAttachedStyle();
      return;
    }
    if (message?.type === "chooseStyle" || message?.type === "chooseLinkedStyle") {
      if (saveInProgress || styleChooseInProgress) {
        panel.webview.postMessage({ type: "styleError", message: "Wait for the current file operation to finish before attaching USS." });
        return;
      }
      styleChooseInProgress = true;
      try {
        let chosenUri: vscode.Uri;
        let pendingLink: typeof linkedStyle;
        if (message.type === "chooseLinkedStyle") {
          const workspace = linkedWorkspace();
          if (!workspace || workspace.uri.scheme !== "file" || current.isClosed ||
            current.version !== layoutVersion || message.version !== layoutVersion ||
            typeof message.source !== "string" || message.source.length > 256) {
            panel.webview.postMessage({ type: "styleError", message: "Linked USS requires a saved layout in a trusted local workspace." });
            return;
          }
          const source = message.source;
          const lastLine = current.lineAt(current.lineCount - 1);
          if (current.offsetAt(lastLine.range.end) > 512_000 || !linkedUssReferences(current.getText()).has(source)) {
            panel.webview.postMessage({ type: "styleError", message: "Save the layout with this root Style link before opening its USS." });
            return;
          }
          const filename = await resolveLinkedStylesheet(workspace.uri.fsPath, current.uri.fsPath, source);
          if (!filename) {
            panel.webview.postMessage({ type: "styleError", message: "The linked USS is missing, too large, or outside this workspace." });
            return;
          }
          pendingLink = { workspace, source, filename };
          chosenUri = vscode.Uri.file(filename);
        } else {
          const chosenStyle = await vscode.window.showOpenDialog({
            canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
            filters: { "Unity style sheets": ["uss"] }, openLabel: "Attach USS to Builder",
          });
          if (!chosenStyle?.[0]) {
            panel.webview.postMessage({ type: "styleCancelled" });
            return;
          }
          chosenUri = chosenStyle[0];
        }
        if (chosenUri.scheme !== "file" || !chosenUri.path.toLowerCase().endsWith(".uss")) {
          panel.webview.postMessage({ type: "styleError", message: "Choose a local .uss file." });
          return;
        }
        const openedStyle = await vscode.workspace.openTextDocument(chosenUri);
        if (pendingLink && (!await isLinkedStyleCurrent(pendingLink) || current.isClosed || current.version !== message.version)) {
          panel.webview.postMessage({ type: "styleError", message: "The layout or linked stylesheet changed while opening it." });
          return;
        }
        const lastLine = openedStyle.lineAt(openedStyle.lineCount - 1);
        if (openedStyle.offsetAt(lastLine.range.end) > 512_000) {
          panel.webview.postMessage({ type: "styleError", message: "This stylesheet exceeds the 512 KB Builder limit." });
          return;
        }
        if (saveInProgress) {
          panel.webview.postMessage({ type: "styleError", message: "A file operation started while the stylesheet was opening. Try again." });
          return;
        }
        styleDoc = openedStyle;
        linkedStyle = pendingLink;
        styleGeneration++;
        sendAttachedStyle();
      } catch {
        panel.webview.postMessage({ type: "styleError", message: "Could not open that stylesheet." });
      } finally {
        styleChooseInProgress = false;
      }
      return;
    }
    if (message?.type === "exportCode") {
      if (codeExportInProgress || saveInProgress || styleChooseInProgress) {
        panel.webview.postMessage({ type: "exportError", message: "Wait for the current Builder file operation to finish before exporting." });
        return;
      }
      codeExportInProgress = true;
      try {
        if (message.version !== layoutVersion || current.version !== layoutVersion) throw new Error("The layout file changed in VS Code. Reopen the Builder before exporting it.");
        if (message.target !== "ugui" && message.target !== "imgui" && message.target !== "imgui-game")
          throw new Error("Choose uGUI, Unity IMGUI or Data Center IMGUI as the export target.");
        const tree = normalizeUiTree(message.layout);
        const fileBase = path.basename(current.uri.fsPath, path.extname(current.uri.fsPath));
        const code = generateUiCode(message.target, tree, fileBase);
        if (code.length > 512_000) throw new Error("Generated C# exceeds the 512 KB editor limit.");
        const output = await vscode.workspace.openTextDocument({ language: "csharp", content: code });
        await vscode.window.showTextDocument(output, vscode.ViewColumn.Beside);
        panel.webview.postMessage({ type: "exported", target: message.target });
      } catch (error) {
        panel.webview.postMessage({ type: "exportError", message: error instanceof Error ? error.message : "Could not generate the Unity C# layout." });
      } finally {
        codeExportInProgress = false;
      }
      return;
    }
    if (message?.type === "save" && typeof message.text === "string" && message.text.length <= 512_000) {
      if (message.format !== documentFormat) {
        panel.webview.postMessage({ type: "saved", ok: false, conflict: true });
        return;
      }
      const openDocument = vscode.workspace.textDocuments.find(document => document.uri.toString() === current.uri.toString());
      if (current.isClosed || openDocument !== current) {
        panel.webview.postMessage({ type: "saved", ok: false, conflict: true });
        return;
      }
      if (documentFormat === "portable") {
        if (!isPortableLayoutText(message.text)) {
          panel.webview.postMessage({ type: "saved", ok: false, conflict: true });
          return;
        }
      } else if (message.text.trimStart().startsWith("{")) {
        panel.webview.postMessage({ type: "saved", ok: false, conflict: true });
        return;
      }
      if (saveInProgress || styleChooseInProgress) {
        panel.webview.postMessage({ type: "saved", ok: false, busy: true });
        return;
      }
      if (message.version !== layoutVersion || current.version !== layoutVersion) {
        panel.webview.postMessage({ type: "saved", ok: false, conflict: true });
        return;
      }
      saveInProgress = true;
      try {
        const expectedText = normalizeDocumentEol(message.text, current);
        if (expectedText.length > 512_000) {
          panel.webview.postMessage({ type: "saved", ok: false, oversized: true });
          return;
        }
        const edit = new vscode.WorkspaceEdit();
        edit.replace(current.uri, new vscode.Range(current.positionAt(0), current.positionAt(current.getText().length)), expectedText);
        const applied = await vscode.workspace.applyEdit(edit);
        if (!applied || current.isClosed || !vscode.workspace.textDocuments.includes(current) || current.getText() !== expectedText) {
          panel.webview.postMessage({ type: "saved", ok: false, conflict: true });
          return;
        }
        const appliedVersion = current.version;
        const wasUntitled = current.isUntitled;
        const persisted = await current.save();
        if (persisted && wasUntitled) {
          panel.webview.postMessage({ type: "saved", ok: true, reopenSavedFile: true });
          return;
        }
        const stable = !current.isClosed && current.version === appliedVersion && current.getText() === expectedText;
        if (stable) layoutVersion = appliedVersion;
        panel.webview.postMessage({
          type: "saved", ok: persisted && stable, conflict: !stable,
          diskSaveFailed: !persisted, retryable: stable, version: layoutVersion,
        });
      } catch {
        panel.webview.postMessage({ type: "saved", ok: false, conflict: false, diskSaveFailed: true });
      } finally {
        saveInProgress = false;
      }
    }
    if (message?.type === "saveStyle" && typeof message.text === "string" && message.text.length <= 512_000) {
      if (!styleDoc) {
        panel.webview.postMessage({ type: "styleSaved", ok: false, missing: true, generation: styleGeneration });
        return;
      }
      if (saveInProgress || styleChooseInProgress) {
        panel.webview.postMessage({ type: "styleSaved", ok: false, busy: true, generation: styleGeneration });
        return;
      }
      const target = styleDoc;
      const targetGeneration = styleGeneration;
      const targetLink = linkedStyle;
      if (message.generation !== targetGeneration || message.version !== target.version) {
        panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: true, generation: targetGeneration });
        return;
      }
      const openTarget = vscode.workspace.textDocuments.find(document => document.uri.toString() === target.uri.toString());
      if (target.isClosed || openTarget !== target) {
        panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: true, generation: targetGeneration });
        return;
      }
      saveInProgress = true;
      try {
        if (targetLink && (!await isLinkedStyleCurrent(targetLink) || target.isClosed || target.version !== message.version
          || styleDoc !== target || targetGeneration !== styleGeneration)) {
          panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: true, generation: targetGeneration });
          return;
        }
        const expectedText = normalizeDocumentEol(message.text, target);
        if (expectedText.length > 512_000) {
          panel.webview.postMessage({ type: "styleSaved", ok: false, oversized: true, generation: targetGeneration });
          return;
        }
        const edit = new vscode.WorkspaceEdit();
        edit.replace(target.uri, new vscode.Range(target.positionAt(0), target.positionAt(target.getText().length)), expectedText);
        const applied = await vscode.workspace.applyEdit(edit);
        const liveAfterEdit = vscode.workspace.textDocuments.find(document => document.uri.toString() === target.uri.toString());
        if (!applied || target.isClosed || liveAfterEdit !== target || target.getText() !== expectedText) {
          panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: true, generation: targetGeneration });
          return;
        }
        const liveBeforeSave = vscode.workspace.textDocuments.find(document => document.uri.toString() === target.uri.toString());
        if (target.isClosed || liveBeforeSave !== target || styleGeneration !== targetGeneration || styleDoc !== target) {
          panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: true, generation: targetGeneration });
          return;
        }
        const appliedVersion = target.version;
        if (targetLink && (!await isLinkedStyleCurrent(targetLink) || target.isClosed || target.version !== appliedVersion
          || styleDoc !== target || targetGeneration !== styleGeneration)) {
          panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: true, generation: targetGeneration });
          return;
        }
        const persisted = await target.save();
        const stillOpenTarget = vscode.workspace.textDocuments.find(document => document.uri.toString() === target.uri.toString());
        const stable = !target.isClosed && stillOpenTarget === target && target.version === appliedVersion && target.getText() === expectedText && styleGeneration === targetGeneration && styleDoc === target;
        panel.webview.postMessage({ type: "styleSaved", ok: persisted && stable, conflict: !stable, diskSaveFailed: !persisted, version: target.version, generation: targetGeneration });
      } catch {
        panel.webview.postMessage({ type: "styleSaved", ok: false, conflict: false, diskSaveFailed: true, generation: targetGeneration });
      } finally {
        saveInProgress = false;
      }
    }
  });
  panel.onDidDispose(() => messageListener.dispose());
}

async function createGregCoreRuntimeLayout(ctx: vscode.ExtensionContext): Promise<void> {
  const selected = await vscode.window.showQuickPick(GREGCORE_RUNTIME_SCREENS.map(screen => ({ ...screen, description: screen.file })), {
    placeHolder: "Choose a GregCore runtime screen",
  });
  if (!selected) return;

  const starter = vscode.Uri.joinPath(ctx.extensionUri, "templates", "gregui-runtime", selected.file);
  const bytes = await vscode.workspace.fs.readFile(starter);
  const doc = await vscode.workspace.openTextDocument({ language: "greg-uxml", content: Buffer.from(bytes).toString("utf8") });
  await vscode.window.showTextDocument(doc);
  await openUiBuilder(ctx, doc, selected.root);
}

async function createUiFile(kind: "uxml" | "uss" | "ugui" | "imgui"): Promise<void> {
  const namespaceName = "GregMod.UI";
  const text = kind === "uxml" ? `<?xml version="1.0" encoding="utf-8"?>\n<ui:UXML xmlns:ui="UnityEngine.UIElements">\n    <Style src="NewScreen.uss" />\n    <ui:VisualElement name="root" class="screen">\n        <ui:Label text="New GregUI screen" />\n        <ui:Button name="confirm" class="action" text="Continue" />\n    </ui:VisualElement>\n</ui:UXML>\n` : kind === "uss" ? `.screen {\n    flex-grow: 1;\n    padding: 24px;\n    background-color: rgb(18, 28, 40);\n    color: rgb(235, 241, 248);\n}\n\n.action {\n    min-height: 40px;\n    margin-top: 12px;\n    padding-left: 16px;\n    padding-right: 16px;\n    border-radius: 8px;\n    background-color: rgb(39, 59, 80);\n    color: rgb(235, 241, 248);\n}\n\n.action:hover {\n    background-color: rgb(54, 78, 103);\n}\n` : kind === "ugui" ? `using UnityEngine;\nusing UnityEngine.UI;\n\nnamespace ${namespaceName}\n{\n    /// <summary>Attach to a GameObject under a Canvas. Assign references in the Inspector.</summary>\n    public sealed class UguiScreen : MonoBehaviour\n    {\n        [SerializeField] private Button confirmButton;\n        [SerializeField] private Text statusText;\n\n        private void OnEnable() => confirmButton.onClick.AddListener(OnConfirm);\n        private void OnDisable() => confirmButton.onClick.RemoveListener(OnConfirm);\n        private void OnConfirm() => statusText.text = "Ready";\n    }\n}\n` : `using UnityEngine;\n\nnamespace ${namespaceName}\n{\n    /// <summary>Immediate-mode example. Keep game state outside OnGUI where practical.</summary>\n    public sealed class ImguiWindow : MonoBehaviour\n    {\n        private Rect window = new Rect(24, 24, 360, 180);\n        private bool visible = true;\n\n        private void OnGUI()\n        {\n            if (!visible) return;\n            window = GUI.Window(GetInstanceID(), window, DrawWindow, "GregUI · IMGUI");\n        }\n\n        private void DrawWindow(int id)\n        {\n            GUILayout.Label("Immediate-mode controls");\n            if (GUILayout.Button("Close")) visible = false;\n            GUI.DragWindow();\n        }\n    }\n}\n`;
  const language = kind === "uxml" ? "greg-uxml" : kind === "uss" ? "greg-uss" : "csharp";
  const document = await vscode.workspace.openTextDocument({ language, content: text });
  await vscode.window.showTextDocument(document);
  if (kind === "uxml") await vscode.commands.executeCommand("gregcore.openUiBuilder");
}

async function createVisualLayout(): Promise<void> {
  const system = await vscode.window.showQuickPick([
    { label: "uGUI", description: "Canvas components, RectTransforms and layout groups", value: "ugui" },
    { label: "IMGUI", description: "OnGUI controls and immediate layout groups", value: "imgui" },
  ], { title: "Choose a Unity UI system", placeHolder: "Create a visual block layout" });
  if (!system) return;
  const initial = {
    format: "gregui-layout-v1",
    system: system.value,
    nodes: [{ type: system.value === "ugui" ? "Panel" : "VerticalGroup", name: "root", text: "", value: "", className: "", style: "padding: 24px;", attributes: {}, children: [
      { type: system.value === "ugui" ? "Text" : "Label", name: "title", text: "New screen", value: "", className: "", style: "", attributes: {}, children: [] },
      { type: "Button", name: "confirm", text: "Continue", value: "", className: "", style: "", attributes: {}, children: [] },
    ] }],
  };
  const document = await vscode.workspace.openTextDocument({ language: "json", content: `${JSON.stringify(initial, null, 2)}\n` });
  await vscode.window.showTextDocument(document);
  await vscode.commands.executeCommand("gregcore.openUiBuilder");
}

function getNonce(): string {
  return randomBytes(24).toString("base64");
}

async function pickTargetDir(hint?: string): Promise<string | undefined> {
  const folders = vscode.workspace.workspaceFolders;
  const defaultUri =
    folders && folders.length > 0
      ? vscode.Uri.joinPath(folders[0].uri, ...(hint ? hint.split("/") : []))
      : undefined;
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri,
    openLabel: "Select target folder",
  });
  return picked && picked.length > 0 ? picked[0].fsPath : undefined;
}

async function newMod(
  ctx: vscode.ExtensionContext,
  template: string,
  hint: string | undefined
): Promise<void> {
  const parent = await pickTargetDir(hint);
  if (!parent) return;
  const modId = await vscode.window.showInputBox({
    prompt: "Mod id (lowercase, folder name)",
    validateInput: (v) =>
      isValidModId(v) ? null : "Lowercase letters, digits, _ . - only.",
  });
  if (!modId) return;
  const author = cfg<string>("defaultAuthor", "");
  const vars = {
    modId,
    modName: modId,
    author,
    description: `${modId} — gregCore mod`,
  };
  try {
    const written = scaffold(
      path.join(templatesDir(ctx), template),
      parent,
      vars
    );
    const first = written.find(
      (f) =>
        f.endsWith("main.lua") || f.endsWith("main.js") || f.endsWith("lib.rs")
    );
    if (first) {
      const doc = await vscode.workspace.openTextDocument(first);
      await vscode.window.showTextDocument(doc);
    }
    vscode.window.showInformationMessage(`gregCore mod created: ${modId}`);
  } catch (ex) {
    vscode.window.showErrorMessage(
      `Scaffold failed: ${ex instanceof Error ? ex.message : String(ex)}`
    );
  }
}

async function setupJs(ctx: vscode.ExtensionContext): Promise<void> {
  const dir = await pickTargetDir("UserData/gregCore/Mods/JS");
  if (!dir) return;
  try {
    fs.copyFileSync(
      path.join(templatesDir(ctx), "js-mod", "greg.d.ts"),
      path.join(dir, "greg.d.ts")
    );
    const jsconfig = path.join(dir, "jsconfig.json");
    if (!fs.existsSync(jsconfig)) {
      fs.writeFileSync(
        jsconfig,
        JSON.stringify(
          {
            compilerOptions: {
              target: "es2020",
              allowJs: true,
              checkJs: false,
            },
            include: ["*.js", "greg.d.ts"],
          },
          null,
          2
        ) + "\n",
        "utf8"
      );
    }
    vscode.window.showInformationMessage(
      "JS IntelliSense ready (greg.d.ts + jsconfig.json)."
    );
  } catch (ex) {
    vscode.window.showErrorMessage(
      `Setup failed: ${ex instanceof Error ? ex.message : String(ex)}`
    );
  }
}

async function lintMod(ctx: vscode.ExtensionContext): Promise<void> {
  const active = vscode.window.activeTextEditor?.document.uri;
  let fallback: string | undefined;
  if (active?.scheme === "file") {
    fallback = path.dirname(active.fsPath);
  } else if (vscode.workspace.workspaceFolders?.length) {
    fallback = vscode.workspace.workspaceFolders[0].uri.fsPath;
  }
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: true,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: fallback ? vscode.Uri.file(fallback) : undefined,
    openLabel: "Lint this mod / folder",
  });
  const target = picked && picked.length > 0 ? picked[0].fsPath : fallback;
  if (!target) return;
  const task = new vscode.Task(
    { type: "greglint", path: target, severityFloor: "error" },
    vscode.TaskScope.Workspace,
    "greglint",
    "greglint",
    lintExecution(ctx, [target]),
    "$greglint"
  );
  task.presentationOptions = {
    reveal: vscode.TaskRevealKind.Silent,
    clear: true,
  };
  await vscode.tasks.executeTask(task);
}

export function deactivate(): void {
  // No background work to stop.
}

function toVscodeSeverity(
  s: AuditFinding["severity"]
): vscode.DiagnosticSeverity {
  return s === "error"
    ? vscode.DiagnosticSeverity.Error
    : s === "warning"
      ? vscode.DiagnosticSeverity.Warning
      : vscode.DiagnosticSeverity.Information;
}

async function auditMod(
  ctx: vscode.ExtensionContext,
  collection: vscode.DiagnosticCollection
): Promise<void> {
  void ctx;
  const fallback = pickAuditRoot();
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: fallback ? vscode.Uri.file(fallback) : undefined,
    openLabel: "Audit this mod / project",
  });
  const root = picked && picked.length > 0 ? picked[0].fsPath : fallback;
  if (!root) return;
  let findings: AuditFinding[];
  try {
    findings = auditAll(root);
  } catch (ex) {
    vscode.window.showErrorMessage(
      `Audit failed: ${ex instanceof Error ? ex.message : String(ex)}`
    );
    return;
  }
  collection.clear();
  const byFile = new Map<string, vscode.Diagnostic[]>();
  for (const f of findings) {
    const target = path.isAbsolute(f.file) ? f.file : path.join(root, f.file);
    const uri = vscode.Uri.file(target);
    const list = byFile.get(uri.toString()) ?? [];
    const range = new vscode.Range(
      Math.max(0, f.line),
      0,
      Math.max(0, f.line),
      Number.MAX_SAFE_INTEGER
    );
    const diag = new vscode.Diagnostic(
      range,
      `${f.message} (${f.rule})`,
      toVscodeSeverity(f.severity)
    );
    diag.source = "gregcore-audit";
    diag.code = f.rule;
    list.push(diag);
    byFile.set(uri.toString(), list);
  }
  for (const [key, diags] of byFile) {
    collection.set(vscode.Uri.parse(key), diags);
  }
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  vscode.window.showInformationMessage(
    findings.length === 0
      ? "gregCore audit: clean."
      : `gregCore audit: ${errors} error(s), ${warnings} warning(s). See Problems panel.`
  );
}

function pickAuditRoot(): string | undefined {
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active?.scheme === "file") {
    return path.dirname(active.fsPath);
  }
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    return folders[0].uri.fsPath;
  }
  return undefined;
}
